import {
  CALIBRATION_DURATION_MS,
  DEFAULT_NOISE_GATE_DB,
  EVENTS,
  MIC_PROFILES,
  NOISE_GATE_HYSTERESIS_DB,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB,
  TUNER_FFT_SIZE,
  TUNER_MAX_FREQ,
  TUNER_MIN_FREQ,
  VOCAL_FFT_SIZE,
  VOCAL_MAX_FREQ,
  VOCAL_MIN_FREQ
} from '../core/constants.js';
import { eventBus } from '../core/eventBus.js';
import {
  ensureAudioContext as defaultEnsureAudioContext,
  releaseWakeLock as defaultReleaseWakeLock,
  requestWakeLock as defaultRequestWakeLock
} from './audioContext.js';
import { computeRms, detectPitchYIN, rmsToDb } from './yin.js';

const WAKE_LOCK_REASON = 'mic';
const DEFAULT_ANALYSIS_INTERVAL_MS = 36;
const CALIBRATION_HEADROOM_DB = 8;
const SILENCE_DB = -100;

export const MIC_PROFILE_CONFIGS = Object.freeze({
  [MIC_PROFILES.VOCAL]: Object.freeze({
    id: MIC_PROFILES.VOCAL,
    hpfFreq: 75,
    hpfQ: 0.707,
    lpfFreq: 1100,
    lpfQ: 0.707,
    fftSize: VOCAL_FFT_SIZE,
    isTuner: false,
    minFreq: VOCAL_MIN_FREQ,
    maxFreq: VOCAL_MAX_FREQ,
    minClarity: 0.7
  }),
  [MIC_PROFILES.TUNER]: Object.freeze({
    id: MIC_PROFILES.TUNER,
    hpfFreq: 35,
    hpfQ: 0.707,
    lpfFreq: 2400,
    lpfQ: 0.707,
    fftSize: TUNER_FFT_SIZE,
    isTuner: true,
    minFreq: TUNER_MIN_FREQ,
    maxFreq: TUNER_MAX_FREQ,
    minClarity: 0.65
  })
});

const normalizeProfile = (profile) => (
  profile === MIC_PROFILES.TUNER ? MIC_PROFILES.TUNER : MIC_PROFILES.VOCAL
);

const clampNoiseGateDb = (db) => {
  const numeric = Number(db);
  if (!Number.isFinite(numeric)) return DEFAULT_NOISE_GATE_DB;
  return Math.max(NOISE_GATE_MIN_DB, Math.min(NOISE_GATE_MAX_DB, Math.round(numeric)));
};

const isValidFftSize = (size) => (
  Number.isInteger(size) && size >= 32 && size <= 32768 && (size & (size - 1)) === 0
);

const resolveFftSize = (requested, fallback) => (
  isValidFftSize(Number(requested)) ? Number(requested) : fallback
);

const clampFilterFreq = (freq, sampleRate) => {
  const nyquistSafe = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate * 0.45 : 20000;
  return Math.max(10, Math.min(nyquistSafe, freq));
};

const safeDisconnect = (node) => {
  if (!node || typeof node.disconnect !== 'function') return;
  try {
    node.disconnect();
  } catch {}
};

const classifyMicError = (error) => {
  const name = error && typeof error.name === 'string' ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'permission_denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'not_found';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'not_readable';
  }
  return 'start_failed';
};

export function createMicEngine(options = {}) {
  const bus = options.bus || eventBus;
  const ensureCtx = typeof options.ensureAudioContext === 'function'
    ? options.ensureAudioContext
    : defaultEnsureAudioContext;
  const acquireWakeLock = typeof options.requestWakeLock === 'function'
    ? options.requestWakeLock
    : defaultRequestWakeLock;
  const freeWakeLock = typeof options.releaseWakeLock === 'function'
    ? options.releaseWakeLock
    : defaultReleaseWakeLock;
  const win = options.window !== undefined
    ? options.window
    : (typeof window !== 'undefined' ? window : null);
  const nav = options.navigator !== undefined
    ? options.navigator
    : (typeof navigator !== 'undefined' ? navigator : null);
  const nowFn = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  let isRunning = false;
  let isStarting = false;
  let startSeq = 0;
  let currentOwner = null;
  let currentProfile = MIC_PROFILES.VOCAL;
  let onFrameHandler = null;
  let onRevokeHandler = null;
  let emitFramesEnabled = true;
  let analysisPaused = false;
  let analysisIntervalMs = DEFAULT_ANALYSIS_INTERVAL_MS;
  let lastAnalysisMs = 0;
  let startedAtMs = 0;

  let activeCtx = null;
  let mediaStream = null;
  let sourceNode = null;
  let hpfNode = null;
  let lpfNode = null;
  let analyserNode = null;
  let frameBuffer = null;
  let rafId = null;
  let rafIsTimeout = false;
  let boundTrackListeners = [];
  const connectedTaps = new Set();

  let noiseGateDb = clampNoiseGateDb(options.noiseGateDb ?? DEFAULT_NOISE_GATE_DB);
  let gateOpen = false;

  let isCalibrating = false;
  let calibrationSamples = [];
  let calibrationTimerId = null;
  let calibrationResolver = null;

  const getState = () => ({
    isRunning,
    isStarting,
    owner: currentOwner,
    profile: currentProfile,
    fftSize: analyserNode ? analyserNode.fftSize : MIC_PROFILE_CONFIGS[currentProfile].fftSize,
    sampleRate: activeCtx && Number.isFinite(activeCtx.sampleRate) ? activeCtx.sampleRate : 0,
    noiseGateDb,
    gateOpen,
    isCalibrating,
    analysisPaused,
    elapsedMs: isRunning ? Math.max(0, nowFn() - startedAtMs) : 0
  });

  const emitState = (reason = 'update') => {
    if (bus && typeof bus.emit === 'function') {
      bus.emit(EVENTS.MIC_STATE_CHANGE, { ...getState(), reason });
    }
  };

  const emitOwnerChange = (owner, prevOwner) => {
    if (bus && typeof bus.emit === 'function') {
      bus.emit(EVENTS.MIC_OWNER_CHANGE, { owner, prevOwner, profile: currentProfile });
    }
  };

  const cancelFrameLoop = () => {
    if (rafId === null) return;
    if (rafIsTimeout) {
      clearTimeout(rafId);
    } else if (win && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(rafId);
    } else {
      clearTimeout(rafId);
    }
    rafId = null;
    rafIsTimeout = false;
  };

  const scheduleFrameLoop = (callback) => {
    if (win && typeof win.requestAnimationFrame === 'function') {
      rafIsTimeout = false;
      rafId = win.requestAnimationFrame(callback);
      return;
    }
    rafIsTimeout = true;
    rafId = setTimeout(() => callback(nowFn()), 16);
  };

  const finishCalibration = (result) => {
    if (calibrationTimerId !== null) {
      clearTimeout(calibrationTimerId);
      calibrationTimerId = null;
    }
    const resolve = calibrationResolver;
    calibrationResolver = null;
    isCalibrating = false;
    calibrationSamples = [];
    if (resolve) resolve(result);
  };

  const unbindTrackListeners = () => {
    boundTrackListeners.forEach(({ track, handler }) => {
      if (track && typeof track.removeEventListener === 'function') {
        track.removeEventListener('ended', handler);
      }
    });
    boundTrackListeners = [];
  };

  const clearTaps = () => {
    connectedTaps.forEach(({ node, target }) => {
      if (target && typeof target.disconnect === 'function') {
        try {
          target.disconnect(node);
        } catch {}
      }
    });
    connectedTaps.clear();
  };

  const stopTracks = (stream) => {
    if (!stream || typeof stream.getTracks !== 'function') return;
    stream.getTracks().forEach((track) => {
      if (track && typeof track.stop === 'function') {
        try {
          track.stop();
        } catch {}
      }
    });
  };

  const teardownGraph = () => {
    cancelFrameLoop();
    unbindTrackListeners();
    clearTaps();
    stopTracks(mediaStream);
    safeDisconnect(sourceNode);
    safeDisconnect(hpfNode);
    safeDisconnect(lpfNode);
    safeDisconnect(analyserNode);
    mediaStream = null;
    sourceNode = null;
    hpfNode = null;
    lpfNode = null;
    analyserNode = null;
    frameBuffer = null;
    activeCtx = null;
  };

  const applyAnalyserFftSize = (targetSize) => {
    if (!analyserNode) return;
    const safeSize = resolveFftSize(targetSize, MIC_PROFILE_CONFIGS[currentProfile].fftSize);
    if (analyserNode.fftSize !== safeSize) {
      try {
        analyserNode.fftSize = safeSize;
      } catch {
        try {
          analyserNode.fftSize = VOCAL_FFT_SIZE;
        } catch {}
      }
    }
    if (!frameBuffer || frameBuffer.length !== analyserNode.fftSize) {
      frameBuffer = new Float32Array(analyserNode.fftSize);
    }
  };

  const applyProfileToNodes = (profileId, customFftSize = undefined) => {
    const safeProfile = normalizeProfile(profileId);
    currentProfile = safeProfile;
    const cfg = MIC_PROFILE_CONFIGS[safeProfile];
    const sampleRate = activeCtx && Number.isFinite(activeCtx.sampleRate) ? activeCtx.sampleRate : 48000;
    if (hpfNode && hpfNode.frequency) {
      hpfNode.frequency.value = clampFilterFreq(cfg.hpfFreq, sampleRate);
      if (hpfNode.Q) hpfNode.Q.value = cfg.hpfQ;
    }
    if (lpfNode && lpfNode.frequency) {
      lpfNode.frequency.value = clampFilterFreq(cfg.lpfFreq, sampleRate);
      if (lpfNode.Q) lpfNode.Q.value = cfg.lpfQ;
    }
    if (analyserNode) {
      applyAnalyserFftSize(customFftSize ?? cfg.fftSize);
    }
    return cfg;
  };

  const runAnalysisFrame = (now) => {
    if (!isRunning || !analyserNode || !activeCtx) return;
    scheduleFrameLoop(runAnalysisFrame);
    if (analysisPaused) return;
    if (now - lastAnalysisMs < analysisIntervalMs) return;
    lastAnalysisMs = now;

    if (!frameBuffer || frameBuffer.length !== analyserNode.fftSize) {
      frameBuffer = new Float32Array(analyserNode.fftSize);
    }

    if (typeof analyserNode.getFloatTimeDomainData !== 'function') return;
    analyserNode.getFloatTimeDomainData(frameBuffer);

    const rms = computeRms(frameBuffer);
    const db = rms > 1e-6 ? rmsToDb(rms) : SILENCE_DB;

    if (isCalibrating) {
      calibrationSamples.push(db);
    }

    if (!gateOpen && db >= noiseGateDb) {
      gateOpen = true;
    } else if (gateOpen && db < noiseGateDb - NOISE_GATE_HYSTERESIS_DB) {
      gateOpen = false;
    }

    const cfg = MIC_PROFILE_CONFIGS[currentProfile];
    const sampleRate = Number.isFinite(activeCtx.sampleRate) ? activeCtx.sampleRate : 48000;
    const pitch = gateOpen
      ? detectPitchYIN(frameBuffer, sampleRate, {
        isTuner: cfg.isTuner,
        minFreq: cfg.minFreq,
        maxFreq: cfg.maxFreq
      })
      : { freq: -1, clarity: 0, tau: -1, cmndfValue: 1 };

    const valid = gateOpen &&
      pitch.freq >= cfg.minFreq &&
      pitch.freq <= cfg.maxFreq &&
      pitch.clarity >= cfg.minClarity;

    const elapsedMs = Math.max(0, now - startedAtMs);
    const frame = {
      owner: currentOwner,
      profile: currentProfile,
      timestampMs: now,
      elapsedMs,
      elapsedSec: elapsedMs / 1000,
      sampleRate,
      rms,
      db,
      gateOpen,
      noiseGateDb,
      freq: pitch.freq,
      clarity: pitch.clarity,
      tau: pitch.tau,
      cmndfValue: pitch.cmndfValue,
      valid,
      calibrating: isCalibrating
    };

    if (typeof onFrameHandler === 'function') {
      try {
        onFrameHandler(frame);
      } catch {}
    }

    if (emitFramesEnabled && bus && typeof bus.emit === 'function') {
      bus.emit(EVENTS.MIC_FRAME, frame);
    }
  };

  const stop = (owner = null, stopOptions = {}) => {
    const force = Boolean(stopOptions && stopOptions.force);
    const reason = stopOptions && stopOptions.reason ? String(stopOptions.reason) : 'stop';
    if (!force && owner !== null && owner !== undefined && currentOwner !== null && owner !== currentOwner) {
      return false;
    }
    if (!isRunning && !isStarting && !mediaStream) {
      return false;
    }

    startSeq += 1;
    isStarting = false;
    isRunning = false;
    const prevOwner = currentOwner;
    const revokeCb = reason === 'owner_preempted' ? onRevokeHandler : null;

    currentOwner = null;
    onFrameHandler = null;
    onRevokeHandler = null;
    analysisPaused = false;
    gateOpen = false;
    lastAnalysisMs = 0;

    if (isCalibrating) {
      finishCalibration({ ok: false, reason: 'stopped', noiseGateDb });
    }

    teardownGraph();
    freeWakeLock(WAKE_LOCK_REASON);

    if (typeof revokeCb === 'function') {
      try {
        revokeCb(reason);
      } catch {}
    }

    if (prevOwner !== null) {
      emitOwnerChange(null, prevOwner);
    }
    emitState(reason);
    return true;
  };

  const start = async (startOptions = {}) => {
    const owner = startOptions.owner ? String(startOptions.owner) : 'default';
    const profile = normalizeProfile(startOptions.profile);
    const force = Boolean(startOptions.force);
    const nextInterval = Number(startOptions.analysisIntervalMs);
    const intervalMs = Number.isFinite(nextInterval) && nextInterval >= 10
      ? nextInterval
      : DEFAULT_ANALYSIS_INTERVAL_MS;
    const pauseInitially = Boolean(startOptions.analysisPaused);
    const emitFrames = startOptions.emitFrames !== false;
    const nextOnFrame = typeof startOptions.onFrame === 'function' ? startOptions.onFrame : null;
    const nextOnRevoke = typeof startOptions.onRevoke === 'function' ? startOptions.onRevoke : null;

    if ((isRunning || isStarting) && currentOwner && currentOwner !== owner) {
      if (!force) {
        return { ok: false, reason: 'busy', owner: currentOwner };
      }
      stop(null, { force: true, reason: 'owner_preempted' });
    }

    if (isRunning && currentOwner === owner) {
      applyProfileToNodes(profile, startOptions.fftSize);
      analysisIntervalMs = intervalMs;
      emitFramesEnabled = emitFrames;
      onFrameHandler = nextOnFrame;
      onRevokeHandler = nextOnRevoke;
      analysisPaused = pauseInitially;
      if (startOptions.resetTimer) {
        startedAtMs = nowFn();
        lastAnalysisMs = 0;
      }
      emitState('reconfigure');
      return { ok: true, reused: true, ...getState() };
    }

    if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== 'function') {
      return { ok: false, reason: 'https_required' };
    }

    const seq = ++startSeq;
    const prevOwner = currentOwner;
    currentOwner = owner;
    currentProfile = profile;
    isStarting = true;
    emitState('starting');

    let stream = null;
    try {
      const ctx = ensureCtx();
      if (!ctx || typeof ctx.createMediaStreamSource !== 'function' || typeof ctx.createBiquadFilter !== 'function' || typeof ctx.createAnalyser !== 'function') {
        if (seq === startSeq) {
          isStarting = false;
          currentOwner = null;
          emitState('error');
        }
        return { ok: false, reason: 'audio_context_unavailable' };
      }

      stream = await nav.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });

      if (seq !== startSeq) {
        stopTracks(stream);
        return { ok: false, reason: 'cancelled' };
      }

      activeCtx = ctx;
      mediaStream = stream;
      sourceNode = ctx.createMediaStreamSource(stream);
      hpfNode = ctx.createBiquadFilter();
      hpfNode.type = 'highpass';
      lpfNode = ctx.createBiquadFilter();
      lpfNode.type = 'lowpass';
      analyserNode = ctx.createAnalyser();
      analyserNode.smoothingTimeConstant = 0;

      applyProfileToNodes(profile, startOptions.fftSize);

      sourceNode.connect(hpfNode);
      hpfNode.connect(lpfNode);
      lpfNode.connect(analyserNode);

      if (typeof stream.getAudioTracks === 'function') {
        stream.getAudioTracks().forEach((track) => {
          if (!track || typeof track.addEventListener !== 'function') return;
          const handleEnded = () => {
            if (mediaStream === stream) {
              stop(null, { force: true, reason: 'track_ended' });
            }
          };
          track.addEventListener('ended', handleEnded);
          boundTrackListeners.push({ track, handler: handleEnded });
        });
      }

      onFrameHandler = nextOnFrame;
      onRevokeHandler = nextOnRevoke;
      emitFramesEnabled = emitFrames;
      analysisIntervalMs = intervalMs;
      analysisPaused = pauseInitially;
      gateOpen = false;
      startedAtMs = nowFn();
      lastAnalysisMs = 0;
      isStarting = false;
      isRunning = true;

      acquireWakeLock(WAKE_LOCK_REASON);
      emitOwnerChange(currentOwner, prevOwner);
      emitState('started');
      scheduleFrameLoop(runAnalysisFrame);

      return { ok: true, reused: false, ...getState() };
    } catch (error) {
      stopTracks(stream);
      if (seq !== startSeq) {
        return { ok: false, reason: 'cancelled' };
      }
      teardownGraph();
      isStarting = false;
      isRunning = false;
      currentOwner = null;
      onFrameHandler = null;
      onRevokeHandler = null;
      freeWakeLock(WAKE_LOCK_REASON);
      emitState('error');
      return { ok: false, reason: classifyMicError(error), error };
    }
  };

  const setProfile = (profile, owner = null, customFftSize = undefined) => {
    if (owner !== null && owner !== undefined && currentOwner !== null && owner !== currentOwner) {
      return false;
    }
    applyProfileToNodes(profile, customFftSize);
    emitState('profile_change');
    return true;
  };

  const setAnalysisPaused = (paused, owner = null) => {
    if (owner !== null && owner !== undefined && currentOwner !== null && owner !== currentOwner) {
      return false;
    }
    analysisPaused = Boolean(paused);
    if (!analysisPaused) {
      lastAnalysisMs = 0;
    }
    emitState(analysisPaused ? 'paused' : 'resumed');
    return true;
  };

  const resetStartTime = (owner = null) => {
    if (owner !== null && owner !== undefined && currentOwner !== null && owner !== currentOwner) {
      return false;
    }
    startedAtMs = nowFn();
    lastAnalysisMs = 0;
    return true;
  };

  const setNoiseGateDb = (db) => {
    noiseGateDb = clampNoiseGateDb(db);
    emitState('gate_change');
    return noiseGateDb;
  };

  const resetGate = () => {
    gateOpen = false;
  };

  const calibrateNoiseGate = (durationMs = CALIBRATION_DURATION_MS) => {
    if (!isRunning) {
      return Promise.resolve({ ok: false, reason: 'not_running', noiseGateDb });
    }
    if (isCalibrating) {
      finishCalibration({ ok: false, reason: 'superseded', noiseGateDb });
    }
    const safeDuration = Number.isFinite(Number(durationMs)) && Number(durationMs) > 0
      ? Number(durationMs)
      : CALIBRATION_DURATION_MS;
    const prevPaused = analysisPaused;
    analysisPaused = false;
    isCalibrating = true;
    calibrationSamples = [];
    emitState('calibration_start');

    return new Promise((resolve) => {
      calibrationResolver = resolve;
      calibrationTimerId = setTimeout(() => {
        const samples = calibrationSamples.slice();
        analysisPaused = prevPaused;
        let updated = false;
        if (samples.length > 0) {
          const avg = samples.reduce((sum, val) => sum + val, 0) / samples.length;
          noiseGateDb = clampNoiseGateDb(avg + CALIBRATION_HEADROOM_DB);
          updated = true;
        }
        finishCalibration({ ok: true, updated, noiseGateDb, sampleCount: samples.length });
        emitState('calibration_end');
      }, safeDuration);
    });
  };

  const connectTap = (node, afterFilters = false) => {
    if (!node || !isRunning) return false;
    const target = afterFilters ? lpfNode : sourceNode;
    if (!target || typeof target.connect !== 'function') return false;
    try {
      target.connect(node);
      connectedTaps.add({ node, target });
      return true;
    } catch {
      return false;
    }
  };

  const disconnectTap = (node) => {
    if (!node) return false;
    let removed = false;
    Array.from(connectedTaps).forEach((entry) => {
      if (entry.node !== node) return;
      if (entry.target && typeof entry.target.disconnect === 'function') {
        try {
          entry.target.disconnect(entry.node);
        } catch {}
      }
      connectedTaps.delete(entry);
      removed = true;
    });
    return removed;
  };

  const isOwnedBy = (owner) => Boolean(isRunning && currentOwner === owner);
  const isActive = () => isRunning;
  const getOwner = () => currentOwner;
  const getProfile = () => currentProfile;
  const getNoiseGateDb = () => noiseGateDb;
  const isGateOpen = () => gateOpen;
  const isAnalysisPaused = () => analysisPaused;
  const getStream = () => mediaStream;
  const getSourceNode = () => sourceNode;
  const getFilteredNode = () => lpfNode;
  const getAnalyser = () => analyserNode;
  const getAudioContext = () => activeCtx;
  const getSampleRate = () => (activeCtx && Number.isFinite(activeCtx.sampleRate) ? activeCtx.sampleRate : 0);

  const dispose = () => {
    stop(null, { force: true, reason: 'dispose' });
  };

  return Object.freeze({
    start,
    stop,
    setProfile,
    setAnalysisPaused,
    resetStartTime,
    setNoiseGateDb,
    resetGate,
    calibrateNoiseGate,
    connectTap,
    disconnectTap,
    getState,
    isOwnedBy,
    isActive,
    getOwner,
    getProfile,
    getNoiseGateDb,
    isGateOpen,
    isAnalysisPaused,
    getStream,
    getSourceNode,
    getFilteredNode,
    getAnalyser,
    getAudioContext,
    getSampleRate,
    dispose
  });
}

export const micEngine = createMicEngine();

export const {
  start,
  stop,
  setProfile,
  setAnalysisPaused,
  resetStartTime,
  setNoiseGateDb,
  resetGate,
  calibrateNoiseGate,
  connectTap,
  disconnectTap,
  getState,
  isOwnedBy,
  isActive,
  getOwner,
  getProfile,
  getNoiseGateDb,
  isGateOpen,
  isAnalysisPaused,
  getStream,
  getSourceNode,
  getFilteredNode,
  getAnalyser,
  getAudioContext,
  getSampleRate,
  dispose
} = micEngine;

export default micEngine;
