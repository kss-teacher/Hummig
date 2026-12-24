import {
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  EVENTS,
  MAX_RECORDING_SECONDS,
  MIC_PROFILES,
  VOCAL_FFT_SIZE
} from '../../../shared/core/constants.js';
import { eventBus as defaultEventBus } from '../../../shared/core/eventBus.js';
import {
  getTimeSignature,
  getTimeSignatureUnitFactor
} from '../../../shared/core/musicTheory.js';
import { ensureAudioContext as defaultEnsureAudioContext } from '../../../shared/audio/audioContext.js';
import { playClick as defaultPlayClick } from '../../../shared/audio/synth.js';
import { micEngine as defaultMicEngine } from '../../../shared/audio/micEngine.js';
import { humnoteStore as defaultStore } from '../state/store.js';

const MIC_OWNER = 'humnote';
const WORKLET_PROCESSOR_NAME = 'pcm-capture';
const DEFAULT_CHUNK_SIZE = 2048;
const DEFAULT_ANALYSIS_INTERVAL_MS = 36;
const FLUSH_TIMEOUT_MS = 140;
const ELAPSED_UPDATE_MS = 100;
const COUNT_IN_LOOKAHEAD_MS = 25;
const COUNT_IN_SCHEDULE_AHEAD_SEC = 0.1;
const COUNT_IN_START_DELAY_SEC = 0.04;
const COUNT_IN_ACCENT_FREQ = 1240;
const COUNT_IN_BEAT_FREQ = 880;
const COUNT_IN_ACCENT_GAIN = 0.24;
const COUNT_IN_BEAT_GAIN = 0.2;
const COUNT_IN_CLICK_DURATION_SEC = 0.055;
const FALLBACK_SAMPLE_RATE = 48000;

const loadedWorkletModules = new WeakMap();

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const safeDisconnect = (node) => {
  if (!node || typeof node.disconnect !== 'function') return;
  try {
    node.disconnect();
  } catch {}
};

const defaultNow = () => (
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);

const resolveDefaultWorkletUrl = () => {
  try {
    return new URL('../../../shared/worklets/pcm-capture.worklet.js', import.meta.url).href;
  } catch {
    return '';
  }
};

const normalizeChunkToFloat32 = (bufferOrView) => {
  if (!bufferOrView) return null;
  if (bufferOrView instanceof Float32Array) {
    return bufferOrView.length > 0 ? bufferOrView : null;
  }
  if (bufferOrView instanceof ArrayBuffer) {
    const usableBytes = bufferOrView.byteLength - (bufferOrView.byteLength % 4);
    if (usableBytes <= 0) return null;
    return new Float32Array(bufferOrView, 0, usableBytes / 4);
  }
  if (ArrayBuffer.isView(bufferOrView)) {
    const usableBytes = bufferOrView.byteLength - (bufferOrView.byteLength % 4);
    if (usableBytes <= 0) return null;
    const copy = bufferOrView.buffer.slice(
      bufferOrView.byteOffset,
      bufferOrView.byteOffset + usableBytes
    );
    return new Float32Array(copy);
  }
  return null;
};

export function mergePcmChunks(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return new Float32Array(0);
  }
  let totalLength = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (chunk && typeof chunk.length === 'number' && chunk.length > 0) {
      totalLength += chunk.length;
    }
  }
  if (totalLength <= 0) {
    return new Float32Array(0);
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk || !chunk.length) continue;
    merged.set(chunk instanceof Float32Array ? chunk : new Float32Array(chunk), offset);
    offset += chunk.length;
  }
  return merged;
}

const ensureWorkletModuleLoaded = async (ctx, moduleUrl) => {
  if (!ctx || !ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
    throw new Error('AudioWorklet is not supported.');
  }
  if (!moduleUrl) {
    throw new Error('Worklet module URL is unavailable.');
  }
  const cached = loadedWorkletModules.get(ctx);
  if (cached && cached.url === moduleUrl) {
    return cached.promise;
  }
  const loadPromise = ctx.audioWorklet.addModule(moduleUrl).catch((error) => {
    const current = loadedWorkletModules.get(ctx);
    if (current && current.promise === loadPromise) {
      loadedWorkletModules.delete(ctx);
    }
    throw error;
  });
  loadedWorkletModules.set(ctx, { url: moduleUrl, promise: loadPromise });
  return loadPromise;
};

export function createCaptureBridge(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const bus = opts.bus !== undefined ? opts.bus : defaultEventBus;
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const mic = opts.micEngine || defaultMicEngine;
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const triggerClick = typeof opts.playClick === 'function'
    ? opts.playClick
    : defaultPlayClick;
  const nowFn = typeof opts.now === 'function' ? opts.now : defaultNow;
  const customWorkletUrl = typeof opts.workletUrl === 'string' && opts.workletUrl.trim()
    ? opts.workletUrl.trim()
    : '';
  const WorkletNodeCtor = opts.AudioWorkletNode !== undefined
    ? opts.AudioWorkletNode
    : (typeof AudioWorkletNode === 'function' ? AudioWorkletNode : null);
  const setIntervalFn = typeof opts.setInterval === 'function'
    ? opts.setInterval
    : (...args) => setInterval(...args);
  const clearIntervalFn = typeof opts.clearInterval === 'function'
    ? opts.clearInterval
    : (id) => clearInterval(id);
  const setTimeoutFn = typeof opts.setTimeout === 'function'
    ? opts.setTimeout
    : (...args) => setTimeout(...args);
  const clearTimeoutFn = typeof opts.clearTimeout === 'function'
    ? opts.clearTimeout
    : (id) => clearTimeout(id);

  let defaultMaxSeconds = toPositiveNumber(opts.maxSeconds, MAX_RECORDING_SECONDS);
  let defaultChunkSize = Math.max(128, Math.round(toPositiveNumber(opts.chunkSize, DEFAULT_CHUNK_SIZE)));
  let defaultAnalysisIntervalMs = Math.max(10, Math.round(toPositiveNumber(opts.analysisIntervalMs, DEFAULT_ANALYSIS_INTERVAL_MS)));
  let defaultCaptureAfterFilters = Boolean(opts.captureAfterFilters);
  let defaultAutoStopOnLimit = opts.autoStopOnLimit !== false;
  let defaultForceMic = Boolean(opts.forceMic);

  let sessionSeq = 0;
  let isStarting = false;
  let isCountIn = false;
  let isRecording = false;
  let isFinalizing = false;
  let startedOnDetector = false;
  let activeCaptureMode = null;
  let activeSampleRate = FALLBACK_SAMPLE_RATE;
  let activeMaxSeconds = defaultMaxSeconds;
  let activeMaxSamples = Infinity;
  let activeAutoStopOnLimit = defaultAutoStopOnLimit;
  let activeUseCountIn = false;
  let countInSource = null;
  let countInBeat = 0;
  let countInTotalBeats = 0;
  let recordingStartedAtMs = 0;
  let recElapsedSec = 0;
  let totalSamples = 0;
  let truncated = false;
  let chunks = [];

  let workletNode = null;
  let scriptProcessorNode = null;
  let silentGainNode = null;
  let activeCtx = null;
  let elapsedTimerId = null;
  let flushResolver = null;
  let flushTimerId = null;
  let localCountInCancel = null;
  let busCountInActive = false;

  let onStateChangeHandler = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  let onFrameHandler = typeof opts.onFrame === 'function' ? opts.onFrame : null;
  let onCountInBeatHandler = typeof opts.onCountInBeat === 'function' ? opts.onCountInBeat : null;
  let onRecordingStartHandler = typeof opts.onRecordingStart === 'function' ? opts.onRecordingStart : null;
  let onChunkHandler = typeof opts.onChunk === 'function' ? opts.onChunk : null;
  let onLimitHandler = typeof opts.onLimit === 'function' ? opts.onLimit : null;
  let onElapsedHandler = typeof opts.onElapsed === 'function' ? opts.onElapsed : null;
  let onRevokeHandler = typeof opts.onRevoke === 'function' ? opts.onRevoke : null;
  let onCaptureCompleteHandler = typeof opts.onCaptureComplete === 'function' ? opts.onCaptureComplete : null;

  let sessionOnFrame = null;
  let sessionOnCountInBeat = null;
  let sessionOnRecordingStart = null;
  let sessionOnChunk = null;
  let sessionOnLimit = null;
  let sessionOnElapsed = null;
  let sessionOnRevoke = null;
  let sessionOnCaptureComplete = null;

  let unsubMicState = null;

  const readStoreState = () => (
    store && typeof store.getState === 'function' ? store.getState() : null
  );

  const syncStore = (patch) => {
    if (!store || typeof store.setState !== 'function') return;
    try {
      store.setState(patch, { markDirty: false });
    } catch {}
  };

  const isOwnedMicActive = () => Boolean(
    mic && typeof mic.isOwnedBy === 'function' && mic.isOwnedBy(MIC_OWNER)
  );

  const computeElapsedSec = () => {
    if (isRecording && recordingStartedAtMs > 0) {
      return Math.max(0, (nowFn() - recordingStartedAtMs) / 1000);
    }
    return recElapsedSec;
  };

  const getState = () => ({
    isStarting,
    isCountIn,
    isRecording,
    isFinalizing,
    isActive: isStarting || isCountIn || isRecording,
    captureMode: activeCaptureMode,
    startedOnDetector,
    countInBeat,
    countInTotalBeats,
    sampleRate: activeSampleRate,
    totalSamples,
    durationSec: activeSampleRate > 0 ? totalSamples / activeSampleRate : 0,
    recElapsedSec: computeElapsedSec(),
    maxSeconds: activeMaxSeconds,
    truncated
  });

  const emitState = (reason = 'update') => {
    safeInvoke(onStateChangeHandler, { ...getState(), reason });
  };

  const clearElapsedTimer = () => {
    if (elapsedTimerId !== null) {
      clearIntervalFn(elapsedTimerId);
      elapsedTimerId = null;
    }
  };

  const startElapsedTimer = (activeSessionId) => {
    clearElapsedTimer();
    elapsedTimerId = setIntervalFn(() => {
      if (activeSessionId !== sessionSeq || !isRecording) {
        clearElapsedTimer();
        return;
      }
      recElapsedSec = Math.max(0, (nowFn() - recordingStartedAtMs) / 1000);
      syncStore({ recElapsedSec });
      const payload = {
        elapsedSec: recElapsedSec,
        durationSec: activeSampleRate > 0 ? totalSamples / activeSampleRate : recElapsedSec,
        totalSamples,
        sampleRate: activeSampleRate,
        maxSeconds: activeMaxSeconds
      };
      safeInvoke(sessionOnElapsed, payload);
      safeInvoke(onElapsedHandler, payload);
    }, ELAPSED_UPDATE_MS);
  };

  const resolvePendingFlush = () => {
    if (flushTimerId !== null) {
      clearTimeoutFn(flushTimerId);
      flushTimerId = null;
    }
    const resolve = flushResolver;
    flushResolver = null;
    if (resolve) resolve();
  };

  const clearSessionCallbacks = () => {
    sessionOnFrame = null;
    sessionOnCountInBeat = null;
    sessionOnRecordingStart = null;
    sessionOnChunk = null;
    sessionOnLimit = null;
    sessionOnElapsed = null;
    sessionOnRevoke = null;
    sessionOnCaptureComplete = null;
  };

  const resetCaptureStats = () => {
    chunks = [];
    totalSamples = 0;
    truncated = false;
    recElapsedSec = 0;
    recordingStartedAtMs = 0;
  };

  const resetStoreRecordingFlags = () => {
    syncStore({
      isRecording: false,
      isCountIn: false,
      countInBeat: 0,
      recStartedOnDetector: false,
      recElapsedSec: 0
    });
  };

  const teardownCaptureNodes = () => {
    resolvePendingFlush();
    if (workletNode) {
      const node = workletNode;
      workletNode = null;
      if (node.port) {
        node.port.onmessage = null;
      }
      if (mic && typeof mic.disconnectTap === 'function') {
        mic.disconnectTap(node);
      }
      safeDisconnect(node);
    }
    if (scriptProcessorNode) {
      const node = scriptProcessorNode;
      scriptProcessorNode = null;
      node.onaudioprocess = null;
      if (mic && typeof mic.disconnectTap === 'function') {
        mic.disconnectTap(node);
      }
      safeDisconnect(node);
    }
    if (silentGainNode) {
      const node = silentGainNode;
      silentGainNode = null;
      safeDisconnect(node);
    }
    activeCtx = null;
    activeCaptureMode = null;
  };

  const cancelActiveCountIn = (reason = 'cancelled') => {
    if (typeof localCountInCancel === 'function') {
      const cancelFn = localCountInCancel;
      localCountInCancel = null;
      cancelFn(reason);
    }
    if (busCountInActive) {
      busCountInActive = false;
      if (bus && typeof bus.emit === 'function') {
        bus.emit(EVENTS.METRO_CANCEL_COUNT_IN, { reason });
      }
    }
    countInSource = null;
  };

  const handleLimitReached = (activeSessionId) => {
    if (activeSessionId !== sessionSeq || truncated) return;
    truncated = true;
    const payload = {
      maxSeconds: activeMaxSeconds,
      durationSec: activeSampleRate > 0 ? totalSamples / activeSampleRate : computeElapsedSec(),
      totalSamples,
      sampleRate: activeSampleRate
    };
    safeInvoke(sessionOnLimit, payload);
    safeInvoke(onLimitHandler, payload);
    if (activeAutoStopOnLimit && isRecording && !isFinalizing) {
      stop('limit_reached');
    }
  };

  const appendCapturedChunk = (chunk, sampleRate, reportedTotal, isTruncated, activeSessionId) => {
    if (!chunk || chunk.length <= 0) return;
    if (Number.isFinite(Number(sampleRate)) && Number(sampleRate) > 0) {
      activeSampleRate = Number(sampleRate);
    }
    chunks.push(chunk);
    totalSamples = Number.isFinite(Number(reportedTotal)) && Number(reportedTotal) > totalSamples
      ? Math.floor(Number(reportedTotal))
      : totalSamples + chunk.length;

    const payload = {
      chunk,
      frameCount: chunk.length,
      totalSamples,
      sampleRate: activeSampleRate,
      durationSec: activeSampleRate > 0 ? totalSamples / activeSampleRate : 0,
      truncated: Boolean(isTruncated || truncated)
    };
    safeInvoke(sessionOnChunk, payload);
    safeInvoke(onChunkHandler, payload);

    if (isTruncated && !truncated) {
      handleLimitReached(activeSessionId);
    }
  };

  const handleWorkletMessage = (event, activeSessionId) => {
    const data = event && event.data;
    if (!data || typeof data !== 'object') return;
    const msgType = data.type;

    if (msgType === 'chunk') {
      if (activeSessionId !== sessionSeq && !isFinalizing) return;
      if (!isRecording && !isFinalizing) return;
      const chunk = normalizeChunkToFloat32(data.buffer);
      if (chunk) {
        appendCapturedChunk(chunk, data.sampleRate, data.totalSamples, Boolean(data.truncated), activeSessionId);
      }
      return;
    }

    if (msgType === 'limit') {
      if (activeSessionId !== sessionSeq) return;
      handleLimitReached(activeSessionId);
      return;
    }

    if (msgType === 'stopped' || msgType === 'flushed') {
      resolvePendingFlush();
    }
  };

  const flushAndStopWorklet = () => {
    if (!workletNode || !workletNode.port) {
      return Promise.resolve();
    }
    const port = workletNode.port;
    return new Promise((resolve) => {
      resolvePendingFlush();
      flushResolver = resolve;
      flushTimerId = setTimeoutFn(() => {
        resolvePendingFlush();
      }, FLUSH_TIMEOUT_MS);
      try {
        port.postMessage({ type: 'stop' });
      } catch {
        resolvePendingFlush();
      }
    });
  };

  const setupCaptureGraph = async (ctx, config, activeSessionId) => {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    silentGainNode = gain;
    activeCtx = ctx;

    const moduleUrl = customWorkletUrl || resolveDefaultWorkletUrl();
    const canUseWorklet = Boolean(
      WorkletNodeCtor &&
      ctx.audioWorklet &&
      typeof ctx.audioWorklet.addModule === 'function' &&
      moduleUrl
    );

    if (canUseWorklet) {
      try {
        await ensureWorkletModuleLoaded(ctx, moduleUrl);
        if (activeSessionId !== sessionSeq) {
          teardownCaptureNodes();
          return { ok: false, reason: 'cancelled' };
        }
        const node = new WorkletNodeCtor(ctx, WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          processorOptions: {
            chunkSize: config.chunkSize,
            maxSeconds: config.maxSeconds,
            mixDown: config.mixDown,
            channelIndex: config.channelIndex,
            autoStart: config.autoStart
          }
        });
        node.port.onmessage = (event) => handleWorkletMessage(event, activeSessionId);
        const connected = mic && typeof mic.connectTap === 'function'
          ? mic.connectTap(node, config.captureAfterFilters)
          : false;
        if (!connected) {
          node.port.onmessage = null;
          safeDisconnect(node);
          throw new Error('Failed to connect microphone tap to AudioWorkletNode.');
        }
        node.connect(gain);
        workletNode = node;
        activeCaptureMode = 'worklet';
        return { ok: true, mode: 'worklet' };
      } catch {
        if (activeSessionId !== sessionSeq) {
          teardownCaptureNodes();
          return { ok: false, reason: 'cancelled' };
        }
      }
    }

    if (typeof ctx.createScriptProcessor === 'function') {
      try {
        const procSize = clampNumber(
          Math.pow(2, Math.round(Math.log2(config.chunkSize))),
          256,
          16384
        );
        const proc = ctx.createScriptProcessor(procSize, 1, 1);
        proc.onaudioprocess = (event) => {
          if (activeSessionId !== sessionSeq || !isRecording || truncated) return;
          const input = event && event.inputBuffer;
          if (!input || input.numberOfChannels <= 0) return;
          const chCount = input.numberOfChannels;
          const srcLen = input.length;
          if (srcLen <= 0) return;
          const remaining = activeMaxSamples - totalSamples;
          if (remaining <= 0) {
            handleLimitReached(activeSessionId);
            return;
          }
          const take = Math.min(srcLen, remaining);
          const copy = new Float32Array(take);
          if (config.mixDown && chCount > 1) {
            const channels = [];
            for (let c = 0; c < chCount; c += 1) {
              channels.push(input.getChannelData(c));
            }
            const inv = 1 / chCount;
            for (let i = 0; i < take; i += 1) {
              let sum = 0;
              for (let c = 0; c < chCount; c += 1) {
                sum += channels[c][i];
              }
              copy[i] = sum * inv;
            }
          } else {
            const chIdx = Math.min(chCount - 1, Math.max(0, config.channelIndex));
            copy.set(input.getChannelData(chIdx).subarray(0, take));
          }
          const reachedLimit = Number.isFinite(activeMaxSamples) && totalSamples + take >= activeMaxSamples;
          appendCapturedChunk(copy, input.sampleRate || activeSampleRate, totalSamples + take, reachedLimit, activeSessionId);
        };
        const connected = mic && typeof mic.connectTap === 'function'
          ? mic.connectTap(proc, config.captureAfterFilters)
          : false;
        if (!connected) {
          proc.onaudioprocess = null;
          safeDisconnect(proc);
          throw new Error('Failed to connect microphone tap to ScriptProcessorNode.');
        }
        proc.connect(gain);
        scriptProcessorNode = proc;
        activeCaptureMode = 'scriptprocessor';
        return { ok: true, mode: 'scriptprocessor' };
      } catch (error) {
        teardownCaptureNodes();
        return { ok: false, reason: 'capture_unavailable', error };
      }
    }

    teardownCaptureNodes();
    return { ok: false, reason: 'capture_unavailable' };
  };

  const runLocalCountIn = (cfg, onBeatCb) => {
    const ctx = activeCtx || ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) {
      return Promise.resolve({ ok: false, completed: false, reason: 'audio_context_unavailable' });
    }
    const ts = getTimeSignature(cfg.timeSignature);
    const totalBeats = clampNumber(Math.round(Number(cfg.beats) || ts.beats), 1, 16);
    const beatSec = (60 / clampNumber(Math.round(Number(cfg.bpm) || DEFAULT_BPM), 30, 260)) * getTimeSignatureUnitFactor(ts);
    const muted = Boolean(cfg.muted);

    let nextBeatTime = ctx.currentTime + COUNT_IN_START_DELAY_SEC;
    let beatIndex = 0;
    let finished = false;
    let timerId = null;
    const pendingTimers = new Set();

    return new Promise((resolve) => {
      const cleanup = () => {
        if (timerId !== null) {
          clearIntervalFn(timerId);
          timerId = null;
        }
        pendingTimers.forEach((id) => clearTimeoutFn(id));
        pendingTimers.clear();
        if (localCountInCancel === cancel) {
          localCountInCancel = null;
        }
      };

      const finish = (result) => {
        if (finished) return;
        finished = true;
        cleanup();
        resolve(result);
      };

      const cancel = (reason = 'cancelled') => {
        finish({ ok: false, completed: false, reason });
      };

      const scheduleUi = (delayMs, task) => {
        const id = setTimeoutFn(() => {
          pendingTimers.delete(id);
          if (finished) return;
          task();
        }, Math.max(0, Math.round(delayMs)));
        pendingTimers.add(id);
      };

      const pump = () => {
        if (finished) return;
        while (beatIndex < totalBeats && nextBeatTime < ctx.currentTime + COUNT_IN_SCHEDULE_AHEAD_SEC) {
          const idx = beatIndex;
          const isAccent = idx === 0;
          const scheduledTime = nextBeatTime;
          if (!muted) {
            triggerClick(
              scheduledTime,
              isAccent ? COUNT_IN_ACCENT_FREQ : COUNT_IN_BEAT_FREQ,
              isAccent ? COUNT_IN_ACCENT_GAIN : COUNT_IN_BEAT_GAIN,
              COUNT_IN_CLICK_DURATION_SEC
            );
          }
          const delayMs = Math.max(0, (scheduledTime - ctx.currentTime) * 1000);
          scheduleUi(delayMs, () => {
            onBeatCb({
              beatIdx: idx,
              beatNumber: idx + 1,
              totalBeats,
              remaining: Math.max(0, totalBeats - idx - 1),
              beatUnit: ts.beatUnit,
              isAccent,
              isCountIn: true,
              bpm: cfg.bpm,
              timeSignature: ts.id,
              scheduledTime
            });
          });
          nextBeatTime += beatSec;
          beatIndex += 1;
          if (beatIndex >= totalBeats) {
            if (timerId !== null) {
              clearIntervalFn(timerId);
              timerId = null;
            }
            const endDelayMs = Math.max(0, (nextBeatTime - ctx.currentTime) * 1000);
            scheduleUi(endDelayMs, () => {
              finish({ ok: true, completed: true, resumed: false, startTime: nextBeatTime });
            });
            break;
          }
        }
      };

      localCountInCancel = cancel;
      pump();
      if (!finished && beatIndex < totalBeats) {
        timerId = setIntervalFn(pump, COUNT_IN_LOOKAHEAD_MS);
      }
    });
  };

  const requestCountIn = (cfg, activeSessionId) => {
    const handleBeat = (payload) => {
      if (activeSessionId !== sessionSeq || !isCountIn) return;
      const beatNumber = Number.isInteger(Number(payload && payload.beatNumber))
        ? Number(payload.beatNumber)
        : (Number.isInteger(Number(payload && payload.beatIdx)) ? Number(payload.beatIdx) + 1 : countInBeat + 1);
      countInBeat = beatNumber;
      syncStore({ isCountIn: true, countInBeat });
      safeInvoke(sessionOnCountInBeat, payload);
      safeInvoke(onCountInBeatHandler, payload);
    };

    if (bus && typeof bus.emit === 'function') {
      return new Promise((resolve) => {
        let settled = false;
        const done = (result) => {
          if (settled) return;
          settled = true;
          busCountInActive = false;
          resolve(result);
        };
        const req = {
          beats: cfg.beats,
          bpm: cfg.bpm,
          timeSignature: cfg.timeSignature,
          resumeMetronome: Boolean(cfg.resumeMetronome),
          muted: cfg.muted,
          force: true,
          respectEnabled: false,
          onBeat: handleBeat,
          onComplete: (result) => done(result || { ok: true, completed: true }),
          onResult: (result) => done(result || { ok: false, completed: false, reason: 'cancelled' })
        };
        busCountInActive = true;
        const called = bus.emit(EVENTS.METRO_REQUEST_COUNT_IN, req);
        if (called === 0) {
          busCountInActive = false;
          countInSource = 'local';
          runLocalCountIn(cfg, handleBeat).then(done);
        } else {
          countInSource = 'metronome';
        }
      });
    }

    countInSource = 'local';
    return runLocalCountIn(cfg, handleBeat);
  };

  const handleMicFrame = (frame) => {
    if (!isRecording) return;
    safeInvoke(sessionOnFrame, frame);
    safeInvoke(onFrameHandler, frame);
  };

  const finalizeInternal = async (reason, cancelled = false, notifyRevoke = false) => {
    if (isFinalizing) {
      return { ok: false, reason: 'finalizing' };
    }
    isFinalizing = true;
    sessionSeq += 1;
    clearElapsedTimer();
    cancelActiveCountIn(reason);

    const wasRecording = isRecording;
    const wasStartedOnDetector = startedOnDetector;
    const activeSr = activeSampleRate;
    const elapsedSec = computeElapsedSec();
    const captureMode = activeCaptureMode;
    const doneCb = sessionOnCaptureComplete;
    const revokeCb = sessionOnRevoke;

    let wasTruncated = truncated;
    let mergedPcm = new Float32Array(0);

    if (wasRecording) {
      if (workletNode) {
        await flushAndStopWorklet();
      }
      wasTruncated = truncated;
      mergedPcm = mergePcmChunks(chunks);
    }

    teardownCaptureNodes();
    if (mic && typeof mic.stop === 'function' && (isOwnedMicActive() || reason !== 'owner_preempted')) {
      mic.stop(MIC_OWNER, { reason });
    }

    isStarting = false;
    isCountIn = false;
    isRecording = false;
    startedOnDetector = false;
    activeUseCountIn = false;
    countInBeat = 0;
    countInTotalBeats = 0;
    resetCaptureStats();
    clearSessionCallbacks();
    resetStoreRecordingFlags();
    isFinalizing = false;

    const durationSec = activeSr > 0 ? mergedPcm.length / activeSr : 0;
    const result = {
      ok: true,
      cancelled: Boolean(cancelled),
      reason,
      mode: captureMode,
      pcm: mergedPcm,
      sampleRate: activeSr,
      totalSamples: mergedPcm.length,
      durationSec,
      elapsedSec,
      truncated: wasTruncated,
      startedOnDetector: wasStartedOnDetector,
      shouldTranscribe: !cancelled && wasStartedOnDetector && mergedPcm.length > 0
    };

    emitState(cancelled ? 'cancelled' : 'recording_stop');

    if (notifyRevoke) {
      safeInvoke(revokeCb, result);
      safeInvoke(onRevokeHandler, result);
    }
    if (!cancelled) {
      safeInvoke(doneCb, result);
      safeInvoke(onCaptureCompleteHandler, result);
    }

    return result;
  };

  const handleMicRevoke = (reason) => {
    if (isFinalizing) return;
    if (!isStarting && !isCountIn && !isRecording) return;
    const cancelled = !isRecording;
    finalizeInternal(reason || 'owner_preempted', cancelled, true);
  };

  const handleMicStateChange = (payload) => {
    if (isFinalizing) return;
    if (!isRecording && !isCountIn) return;
    if (payload && payload.owner === MIC_OWNER && payload.isRunning) return;
    if (isOwnedMicActive()) return;
    const reason = (payload && payload.reason) || 'mic_stopped';
    finalizeInternal(reason, !isRecording, reason === 'owner_preempted');
  };

  const stop = (reason = 'user_stop') => {
    const active = isStarting || isCountIn || isRecording || Boolean(workletNode) || Boolean(scriptProcessorNode) || isOwnedMicActive();
    if (!active) {
      return Promise.resolve({
        ok: false,
        cancelled: false,
        reason: 'not_active',
        mode: null,
        pcm: new Float32Array(0),
        sampleRate: activeSampleRate,
        totalSamples: 0,
        durationSec: 0,
        elapsedSec: 0,
        truncated: false,
        startedOnDetector: false,
        shouldTranscribe: false
      });
    }
    const cancelled = !isRecording;
    return finalizeInternal(reason, cancelled, false);
  };

  const cancel = (reason = 'cancelled') => {
    if (!isStarting && !isCountIn && !isRecording && !workletNode && !scriptProcessorNode && !isOwnedMicActive()) {
      return Promise.resolve({ ok: false, cancelled: false, reason: 'not_active' });
    }
    return finalizeInternal(reason, true, false);
  };

  const start = async (startOptions = {}) => {
    const cfg = startOptions && typeof startOptions === 'object' ? startOptions : {};

    if (isFinalizing) {
      return { ok: false, reason: 'finalizing' };
    }

    if (isStarting || isCountIn || isRecording) {
      if (cfg.restart) {
        await cancel('restart');
      } else {
        return { ok: false, reason: 'already_active', ...getState() };
      }
    }

    const st = readStoreState();
    const shouldCountIn = typeof cfg.useCountIn === 'boolean'
      ? cfg.useCountIn
      : Boolean(st && st.useCountIn);
    const detectedStartOnDetector = typeof cfg.startedOnDetector === 'boolean'
      ? cfg.startedOnDetector
      : (st ? st.activeSubView === 'detector' : true);
    const timeSignature = getTimeSignature(cfg.timeSignature || (st && st.timeSignature) || DEFAULT_TIME_SIGNATURE).id;
    const ts = getTimeSignature(timeSignature);
    const bpm = clampNumber(
      Math.round(toPositiveNumber(cfg.bpm ?? (st && st.bpm), DEFAULT_BPM)),
      30,
      260
    );
    const beats = clampNumber(
      Math.round(toPositiveNumber(cfg.beats ?? cfg.countInBeats, ts.beats)),
      1,
      16
    );
    const maxSeconds = toPositiveNumber(cfg.maxSeconds, defaultMaxSeconds);
    const chunkSize = Math.max(128, Math.round(toPositiveNumber(cfg.chunkSize, defaultChunkSize)));
    const mixDown = Boolean(cfg.mixDown);
    const channelIndex = Math.max(0, Math.floor(Number(cfg.channelIndex) || 0));
    const captureAfterFilters = cfg.captureAfterFilters !== undefined
      ? Boolean(cfg.captureAfterFilters)
      : defaultCaptureAfterFilters;
    const analysisIntervalMs = Math.max(10, Math.round(toPositiveNumber(cfg.analysisIntervalMs, defaultAnalysisIntervalMs)));
    const forceMic = cfg.forceMic !== undefined ? Boolean(cfg.forceMic) : defaultForceMic;

    activeAutoStopOnLimit = cfg.autoStopOnLimit !== undefined
      ? Boolean(cfg.autoStopOnLimit)
      : defaultAutoStopOnLimit;
    activeMaxSeconds = maxSeconds;
    activeUseCountIn = shouldCountIn;
    startedOnDetector = detectedStartOnDetector;
    countInBeat = 0;
    countInTotalBeats = shouldCountIn ? beats : 0;
    resetCaptureStats();

    sessionOnFrame = typeof cfg.onFrame === 'function' ? cfg.onFrame : null;
    sessionOnCountInBeat = typeof cfg.onCountInBeat === 'function' ? cfg.onCountInBeat : null;
    sessionOnRecordingStart = typeof cfg.onRecordingStart === 'function' ? cfg.onRecordingStart : null;
    sessionOnChunk = typeof cfg.onChunk === 'function' ? cfg.onChunk : null;
    sessionOnLimit = typeof cfg.onLimit === 'function' ? cfg.onLimit : null;
    sessionOnElapsed = typeof cfg.onElapsed === 'function' ? cfg.onElapsed : null;
    sessionOnRevoke = typeof cfg.onRevoke === 'function' ? cfg.onRevoke : null;
    sessionOnCaptureComplete = typeof cfg.onCaptureComplete === 'function' ? cfg.onCaptureComplete : null;

    const activeSessionId = ++sessionSeq;
    isStarting = true;
    isCountIn = false;
    isRecording = false;
    emitState('starting');

    if (!mic || typeof mic.start !== 'function') {
      isStarting = false;
      startedOnDetector = false;
      clearSessionCallbacks();
      emitState('error');
      return { ok: false, reason: 'start_failed' };
    }

    const micRes = await mic.start({
      owner: MIC_OWNER,
      profile: MIC_PROFILES.VOCAL,
      fftSize: VOCAL_FFT_SIZE,
      force: forceMic,
      analysisIntervalMs,
      emitFrames: false,
      analysisPaused: shouldCountIn,
      onFrame: handleMicFrame,
      onRevoke: handleMicRevoke
    });

    if (activeSessionId !== sessionSeq) {
      if (micRes && micRes.ok && isOwnedMicActive()) {
        mic.stop(MIC_OWNER, { reason: 'cancelled' });
      }
      return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    if (!micRes || !micRes.ok) {
      isStarting = false;
      startedOnDetector = false;
      clearSessionCallbacks();
      resetStoreRecordingFlags();
      emitState('error');
      return {
        ok: false,
        reason: (micRes && micRes.reason) || 'start_failed',
        error: micRes && micRes.error
      };
    }

    const ctx = (typeof mic.getAudioContext === 'function' && mic.getAudioContext()) || ensureCtx();
    if (!ctx) {
      mic.stop(MIC_OWNER, { reason: 'audio_context_unavailable' });
      isStarting = false;
      startedOnDetector = false;
      clearSessionCallbacks();
      resetStoreRecordingFlags();
      emitState('error');
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    activeSampleRate = (typeof mic.getSampleRate === 'function' && mic.getSampleRate()) ||
      (Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : FALLBACK_SAMPLE_RATE);
    activeMaxSamples = Number.isFinite(maxSeconds) && maxSeconds > 0
      ? Math.max(1, Math.floor(maxSeconds * activeSampleRate))
      : Infinity;

    const graphRes = await setupCaptureGraph(ctx, {
      chunkSize,
      maxSeconds,
      mixDown,
      channelIndex,
      autoStart: !shouldCountIn,
      captureAfterFilters
    }, activeSessionId);

    if (activeSessionId !== sessionSeq) {
      teardownCaptureNodes();
      if (isOwnedMicActive()) {
        mic.stop(MIC_OWNER, { reason: 'cancelled' });
      }
      return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    if (!graphRes || !graphRes.ok) {
      teardownCaptureNodes();
      mic.stop(MIC_OWNER, { reason: (graphRes && graphRes.reason) || 'capture_unavailable' });
      isStarting = false;
      startedOnDetector = false;
      clearSessionCallbacks();
      resetStoreRecordingFlags();
      emitState('error');
      return {
        ok: false,
        reason: (graphRes && graphRes.reason) || 'capture_unavailable',
        error: graphRes && graphRes.error
      };
    }

    if (shouldCountIn) {
      isStarting = false;
      isCountIn = true;
      countInBeat = 0;
      syncStore({
        isCountIn: true,
        countInBeat: 0,
        isRecording: false,
        recStartedOnDetector: startedOnDetector,
        recElapsedSec: 0
      });
      emitState('count_in_start');

      const countInRes = await requestCountIn({
        beats,
        bpm,
        timeSignature,
        resumeMetronome: Boolean(cfg.resumeMetronome),
        muted: typeof cfg.mutedCountIn === 'boolean' ? cfg.mutedCountIn : undefined
      }, activeSessionId);

      if (activeSessionId !== sessionSeq) {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }

      countInSource = null;
      if (!countInRes || !countInRes.completed) {
        teardownCaptureNodes();
        if (isOwnedMicActive()) {
          mic.stop(MIC_OWNER, { reason: (countInRes && countInRes.reason) || 'count_in_cancelled' });
        }
        isCountIn = false;
        countInBeat = 0;
        countInTotalBeats = 0;
        startedOnDetector = false;
        clearSessionCallbacks();
        resetStoreRecordingFlags();
        emitState('cancelled');
        return {
          ok: false,
          cancelled: true,
          reason: (countInRes && countInRes.reason) || 'count_in_cancelled'
        };
      }
    }

    resetCaptureStats();
    if (workletNode && workletNode.port) {
      try {
        workletNode.port.postMessage({ type: 'start', reset: true });
      } catch {}
    }
    if (typeof mic.resetStartTime === 'function') {
      mic.resetStartTime(MIC_OWNER);
    }
    if (typeof mic.setAnalysisPaused === 'function') {
      mic.setAnalysisPaused(false, MIC_OWNER);
    }

    recordingStartedAtMs = nowFn();
    isStarting = false;
    isCountIn = false;
    countInBeat = 0;
    isRecording = true;

    syncStore({
      isCountIn: false,
      countInBeat: 0,
      isRecording: true,
      recStartedOnDetector: startedOnDetector,
      recElapsedSec: 0
    });

    startElapsedTimer(activeSessionId);

    const startPayload = {
      ok: true,
      mode: activeCaptureMode,
      sampleRate: activeSampleRate,
      startedOnDetector,
      usedCountIn: activeUseCountIn,
      maxSeconds: activeMaxSeconds
    };
    safeInvoke(sessionOnRecordingStart, startPayload);
    safeInvoke(onRecordingStartHandler, startPayload);
    emitState('recording_start');

    return {
      ...startPayload,
      ...getState()
    };
  };

  const calibrateNoiseGate = async (durationMs = undefined) => {
    if (!mic || typeof mic.calibrateNoiseGate !== 'function') {
      return { ok: false, reason: 'not_supported', noiseGateDb: getNoiseGateDb() };
    }
    syncStore({ isCalibrating: true });
    try {
      const result = await mic.calibrateNoiseGate(durationMs);
      if (result && result.ok && Number.isFinite(Number(result.noiseGateDb))) {
        syncStore({ noiseGateDb: Number(result.noiseGateDb) });
      }
      return result;
    } finally {
      syncStore({ isCalibrating: false });
    }
  };

  const setNoiseGateDb = (db) => {
    const nextDb = mic && typeof mic.setNoiseGateDb === 'function'
      ? mic.setNoiseGateDb(db)
      : Number(db);
    if (Number.isFinite(nextDb)) {
      syncStore({ noiseGateDb: nextDb });
    }
    return nextDb;
  };

  const getNoiseGateDb = () => {
    if (mic && typeof mic.getNoiseGateDb === 'function') {
      return mic.getNoiseGateDb();
    }
    const st = readStoreState();
    return st && Number.isFinite(Number(st.noiseGateDb)) ? Number(st.noiseGateDb) : -40;
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStateChange')) {
      onStateChangeHandler = typeof callbacks.onStateChange === 'function' ? callbacks.onStateChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onFrame')) {
      onFrameHandler = typeof callbacks.onFrame === 'function' ? callbacks.onFrame : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onCountInBeat')) {
      onCountInBeatHandler = typeof callbacks.onCountInBeat === 'function' ? callbacks.onCountInBeat : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onRecordingStart')) {
      onRecordingStartHandler = typeof callbacks.onRecordingStart === 'function' ? callbacks.onRecordingStart : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onChunk')) {
      onChunkHandler = typeof callbacks.onChunk === 'function' ? callbacks.onChunk : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onLimit')) {
      onLimitHandler = typeof callbacks.onLimit === 'function' ? callbacks.onLimit : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onElapsed')) {
      onElapsedHandler = typeof callbacks.onElapsed === 'function' ? callbacks.onElapsed : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onRevoke')) {
      onRevokeHandler = typeof callbacks.onRevoke === 'function' ? callbacks.onRevoke : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onCaptureComplete')) {
      onCaptureCompleteHandler = typeof callbacks.onCaptureComplete === 'function' ? callbacks.onCaptureComplete : null;
    }
  };

  const configure = (patch = {}) => {
    if (!patch || typeof patch !== 'object') return getState();
    if (Object.prototype.hasOwnProperty.call(patch, 'maxSeconds')) {
      defaultMaxSeconds = toPositiveNumber(patch.maxSeconds, defaultMaxSeconds);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'chunkSize')) {
      defaultChunkSize = Math.max(128, Math.round(toPositiveNumber(patch.chunkSize, defaultChunkSize)));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'analysisIntervalMs')) {
      defaultAnalysisIntervalMs = Math.max(10, Math.round(toPositiveNumber(patch.analysisIntervalMs, defaultAnalysisIntervalMs)));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'captureAfterFilters')) {
      defaultCaptureAfterFilters = Boolean(patch.captureAfterFilters);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'autoStopOnLimit')) {
      defaultAutoStopOnLimit = Boolean(patch.autoStopOnLimit);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'forceMic')) {
      defaultForceMic = Boolean(patch.forceMic);
    }
    return getState();
  };

  if (bus && typeof bus.on === 'function') {
    unsubMicState = bus.on(EVENTS.MIC_STATE_CHANGE, handleMicStateChange);
  }

  const dispose = () => {
    if (typeof unsubMicState === 'function') {
      unsubMicState();
      unsubMicState = null;
    }
    sessionSeq += 1;
    clearElapsedTimer();
    cancelActiveCountIn('dispose');
    teardownCaptureNodes();
    if (mic && typeof mic.stop === 'function' && isOwnedMicActive()) {
      mic.stop(MIC_OWNER, { reason: 'dispose' });
    }
    isStarting = false;
    isCountIn = false;
    isRecording = false;
    isFinalizing = false;
    startedOnDetector = false;
    countInBeat = 0;
    countInTotalBeats = 0;
    resetCaptureStats();
    clearSessionCallbacks();
    resetStoreRecordingFlags();
    onStateChangeHandler = null;
    onFrameHandler = null;
    onCountInBeatHandler = null;
    onRecordingStartHandler = null;
    onChunkHandler = null;
    onLimitHandler = null;
    onElapsedHandler = null;
    onRevokeHandler = null;
    onCaptureCompleteHandler = null;
  };

  return Object.freeze({
    start,
    stop,
    cancel,
    calibrateNoiseGate,
    setNoiseGateDb,
    getNoiseGateDb,
    setCallbacks,
    configure,
    isRecording: () => isRecording,
    isCountIn: () => isCountIn,
    isActive: () => isStarting || isCountIn || isRecording,
    getCountInSource: () => countInSource,
    getState,
    dispose
  });
}

export const captureBridge = createCaptureBridge();

export const {
  start,
  stop,
  cancel,
  calibrateNoiseGate,
  setNoiseGateDb,
  getNoiseGateDb,
  setCallbacks,
  configure,
  isRecording,
  isCountIn,
  isActive,
  getCountInSource,
  getState,
  dispose
} = captureBridge;

export default captureBridge;
