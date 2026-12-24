import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  METRONOME_LOOKAHEAD_MS,
  METRONOME_SCHEDULE_AHEAD_SEC
} from '../../../shared/core/constants.js';
import {
  getTempoMarking,
  getTimeSignature,
  getTimeSignatureUnitFactor
} from '../../../shared/core/musicTheory.js';
import {
  ensureAudioContext as defaultEnsureAudioContext,
  releaseWakeLock as defaultReleaseWakeLock,
  requestWakeLock as defaultRequestWakeLock
} from '../../../shared/audio/audioContext.js';
import { playClick as defaultPlayClick } from '../../../shared/audio/synth.js';

const WAKE_LOCK_REASON = 'metronome';
const INITIAL_START_DELAY_SEC = 0.04;
const LATE_RECOVERY_THRESHOLD_SEC = 0.15;
const LATE_RECOVERY_OFFSET_SEC = 0.02;

const MIN_SUBDIV = 1;
const MAX_SUBDIV = 4;

const CLICK_ACCENT_FREQ = 1180;
const CLICK_GROUP_HEAD_FREQ = 980;
const CLICK_BEAT_FREQ = 880;
const CLICK_SUB_FREQ = 660;
const CLICK_COUNT_IN_ACCENT_FREQ = 1240;
const CLICK_COUNT_IN_BEAT_FREQ = 880;

const CLICK_ACCENT_GAIN = 0.24;
const CLICK_GROUP_HEAD_GAIN = 0.19;
const CLICK_BEAT_GAIN = 0.16;
const CLICK_SUB_GAIN = 0.1;
const CLICK_COUNT_IN_ACCENT_GAIN = 0.24;
const CLICK_COUNT_IN_BEAT_GAIN = 0.2;

const CLICK_DURATION_SEC = 0.055;
const CLICK_SUB_DURATION_SEC = 0.045;

const clampBpm = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_BPM;
  return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(numeric)));
};

const clampSubdiv = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return MIN_SUBDIV;
  return Math.max(MIN_SUBDIV, Math.min(MAX_SUBDIV, Math.round(numeric)));
};

const isCompoundMeterSpec = (beats, beatUnit) => (
  beatUnit === 8 && beats >= 6 && beats % 3 === 0
);

const isGroupHeadBeat = (beatIdx, beats, beatUnit) => (
  isCompoundMeterSpec(beats, beatUnit) ? beatIdx % 3 === 0 : beatIdx === 0
);

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

export function createLookaheadEngine(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const triggerClick = typeof opts.playClick === 'function'
    ? opts.playClick
    : defaultPlayClick;
  const acquireWakeLock = typeof opts.requestWakeLock === 'function'
    ? opts.requestWakeLock
    : defaultRequestWakeLock;
  const freeWakeLock = typeof opts.releaseWakeLock === 'function'
    ? opts.releaseWakeLock
    : defaultReleaseWakeLock;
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

  const lookaheadMs = Number.isFinite(Number(opts.lookaheadMs)) && Number(opts.lookaheadMs) > 0
    ? Number(opts.lookaheadMs)
    : METRONOME_LOOKAHEAD_MS;
  const scheduleAheadSec = Number.isFinite(Number(opts.scheduleAheadSec)) && Number(opts.scheduleAheadSec) > 0
    ? Number(opts.scheduleAheadSec)
    : METRONOME_SCHEDULE_AHEAD_SEC;

  const initialTs = getTimeSignature(opts.timeSignature || DEFAULT_TIME_SIGNATURE);
  let bpm = clampBpm(opts.bpm ?? DEFAULT_BPM);
  let timeSignature = initialTs.id;
  let beats = initialTs.beats;
  let beatUnit = initialTs.beatUnit;
  let subdiv = clampSubdiv(opts.subdiv ?? 1);
  let muted = Boolean(opts.muted);
  let countInEnabled = opts.countInEnabled !== undefined ? Boolean(opts.countInEnabled) : true;

  let mode = 'idle';
  let isRunning = false;
  let isCountIn = false;
  let step = 0;
  let currentBeat = -1;
  let nextNoteTime = 0;
  let schedulerTimerId = null;
  let sessionId = 0;

  let countInTotalBeats = 0;
  let countInIndex = 0;
  let countInSchedulingActive = false;
  let countInResume = false;
  let countInMutedOverride = null;
  let countInBeatHandler = null;
  let countInCompleteHandler = null;
  let countInResolver = null;

  const pendingUiTimers = new Set();
  const pendingVoices = new Set();

  let onBeatHandler = typeof opts.onBeat === 'function' ? opts.onBeat : null;
  let onCountInBeatHandler = typeof opts.onCountInBeat === 'function' ? opts.onCountInBeat : null;
  let onStateChangeHandler = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  let onBpmChangeHandler = typeof opts.onBpmChange === 'function' ? opts.onBpmChange : null;
  let onTimeSigChangeHandler = typeof opts.onTimeSigChange === 'function' ? opts.onTimeSigChange : null;

  const getState = () => ({
    mode,
    isRunning,
    isCountIn,
    bpm,
    tempoMarking: getTempoMarking(bpm),
    timeSignature,
    beats,
    beatUnit,
    subdiv,
    muted,
    countInEnabled,
    step,
    currentBeat,
    isCompoundMeter: isCompoundMeterSpec(beats, beatUnit)
  });

  const emitState = (reason = 'update') => {
    safeInvoke(onStateChangeHandler, { ...getState(), reason });
  };

  const clearSchedulerTimer = () => {
    if (schedulerTimerId === null) return;
    clearIntervalFn(schedulerTimerId);
    schedulerTimerId = null;
  };

  const clearPendingUiTimers = () => {
    pendingUiTimers.forEach((timerId) => clearTimeoutFn(timerId));
    pendingUiTimers.clear();
  };

  const pruneVoices = (currentTime) => {
    Array.from(pendingVoices).forEach((entry) => {
      if (entry.endTime <= currentTime) {
        pendingVoices.delete(entry);
      }
    });
  };

  const stopPendingVoices = () => {
    Array.from(pendingVoices).forEach((entry) => {
      pendingVoices.delete(entry);
      if (entry.voice && typeof entry.voice.stop === 'function') {
        try {
          entry.voice.stop();
        } catch {}
      }
    });
  };

  const scheduleUiTask = (delayMs, task, expectedSessionId) => {
    const safeDelay = Math.max(0, Math.round(Number(delayMs) || 0));
    const timerId = setTimeoutFn(() => {
      pendingUiTimers.delete(timerId);
      if (expectedSessionId !== sessionId) return;
      task();
    }, safeDelay);
    pendingUiTimers.add(timerId);
    return timerId;
  };

  const resolveCountInPromise = (result) => {
    const resolver = countInResolver;
    const onComplete = countInCompleteHandler;
    countInResolver = null;
    countInCompleteHandler = null;
    countInBeatHandler = null;
    countInMutedOverride = null;
    if (result && result.completed) {
      safeInvoke(onComplete, result);
    }
    if (resolver) {
      resolver(result);
    }
  };

  const resetCountInMeta = () => {
    countInTotalBeats = 0;
    countInIndex = 0;
    countInSchedulingActive = false;
    countInResume = false;
  };

  const fireScheduledClick = (ctx, scheduledTime, freq, gainPeak, durationSec, isMuted) => {
    if (isMuted) return;
    pruneVoices(Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0);
    const voice = triggerClick(scheduledTime, freq, gainPeak, durationSec);
    if (voice && typeof voice.stop === 'function') {
      pendingVoices.add({
        voice,
        endTime: scheduledTime + durationSec + 0.04
      });
    }
  };

  const computeBeatSec = () => (60 / bpm) * getTimeSignatureUnitFactor({ beats, beatUnit });

  const scheduleSingleCountInBeat = (ctx, activeSessionId) => {
    const beatIdx = countInIndex;
    const total = countInTotalBeats;
    const isAccent = beatIdx === 0;
    const scheduledTime = nextNoteTime;
    const clickMuted = countInMutedOverride !== null ? countInMutedOverride : muted;
    const freq = isAccent ? CLICK_COUNT_IN_ACCENT_FREQ : CLICK_COUNT_IN_BEAT_FREQ;
    const gain = isAccent ? CLICK_COUNT_IN_ACCENT_GAIN : CLICK_COUNT_IN_BEAT_GAIN;

    fireScheduledClick(ctx, scheduledTime, freq, gain, CLICK_DURATION_SEC, clickMuted);

    const delayMs = Math.max(0, (scheduledTime - ctx.currentTime) * 1000);
    const beatCb = countInBeatHandler;
    const payload = {
      beatIdx,
      beatNumber: beatIdx + 1,
      totalBeats: total,
      remaining: Math.max(0, total - beatIdx - 1),
      beatUnit,
      isAccent,
      isGroupHead: isAccent,
      isSub: false,
      isCountIn: true,
      bpm,
      timeSignature,
      scheduledTime
    };

    scheduleUiTask(delayMs, () => {
      currentBeat = beatIdx;
      safeInvoke(beatCb, payload);
      safeInvoke(onCountInBeatHandler, payload);
      safeInvoke(onBeatHandler, payload);
    }, activeSessionId);

    nextNoteTime += computeBeatSec();
    countInIndex += 1;

    if (countInIndex >= countInTotalBeats) {
      countInSchedulingActive = false;
      const transitionTime = nextNoteTime;
      const endDelayMs = Math.max(0, (transitionTime - ctx.currentTime) * 1000);

      if (countInResume) {
        mode = 'running';
        isRunning = true;
        step = 0;
        scheduleUiTask(endDelayMs, () => {
          isCountIn = false;
          emitState('count_in_complete');
          resolveCountInPromise({
            ok: true,
            completed: true,
            resumed: true,
            startTime: transitionTime
          });
        }, activeSessionId);
        return 'continue';
      }

      clearSchedulerTimer();
      scheduleUiTask(endDelayMs, () => {
        isCountIn = false;
        isRunning = false;
        mode = 'idle';
        currentBeat = -1;
        freeWakeLock(WAKE_LOCK_REASON);
        emitState('count_in_complete');
        resolveCountInPromise({
          ok: true,
          completed: true,
          resumed: false,
          endTime: transitionTime
        });
      }, activeSessionId);
      return 'stop';
    }

    return 'scheduled';
  };

  const scheduleSingleBeat = (ctx, activeSessionId) => {
    const activeSubdiv = subdiv;
    const activeBeats = beats;
    const activeBeatUnit = beatUnit;
    const activeStep = step;
    const beatIdx = Math.floor(activeStep / activeSubdiv) % activeBeats;
    const isSub = activeStep % activeSubdiv !== 0;
    const isAccent = !isSub && beatIdx === 0;
    const isGroupHead = !isSub && isGroupHeadBeat(beatIdx, activeBeats, activeBeatUnit);
    const scheduledTime = nextNoteTime;

    let freq = CLICK_BEAT_FREQ;
    let gain = CLICK_BEAT_GAIN;
    let dur = CLICK_DURATION_SEC;

    if (isSub) {
      freq = CLICK_SUB_FREQ;
      gain = CLICK_SUB_GAIN;
      dur = CLICK_SUB_DURATION_SEC;
    } else if (isAccent) {
      freq = CLICK_ACCENT_FREQ;
      gain = CLICK_ACCENT_GAIN;
    } else if (isGroupHead) {
      freq = CLICK_GROUP_HEAD_FREQ;
      gain = CLICK_GROUP_HEAD_GAIN;
    }

    fireScheduledClick(ctx, scheduledTime, freq, gain, dur, muted);

    const delayMs = Math.max(0, (scheduledTime - ctx.currentTime) * 1000);
    const payload = {
      beatIdx,
      beatNumber: beatIdx + 1,
      totalBeats: activeBeats,
      beatUnit: activeBeatUnit,
      step: activeStep,
      subdiv: activeSubdiv,
      isSub,
      isAccent,
      isGroupHead,
      isCountIn: false,
      bpm,
      timeSignature,
      scheduledTime
    };

    scheduleUiTask(delayMs, () => {
      currentBeat = beatIdx;
      safeInvoke(onBeatHandler, payload);
    }, activeSessionId);

    const secPerStep = computeBeatSec() / activeSubdiv;
    nextNoteTime += secPerStep;
    step += 1;
  };

  const runScheduler = (activeSessionId) => {
    if (activeSessionId !== sessionId) return;
    if (!isRunning && !countInSchedulingActive) return;

    const ctx = ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) return;

    if (nextNoteTime < ctx.currentTime - LATE_RECOVERY_THRESHOLD_SEC) {
      nextNoteTime = ctx.currentTime + LATE_RECOVERY_OFFSET_SEC;
    }

    while (nextNoteTime < ctx.currentTime + scheduleAheadSec) {
      if (countInSchedulingActive) {
        const outcome = scheduleSingleCountInBeat(ctx, activeSessionId);
        if (outcome === 'stop') break;
        if (outcome === 'continue') continue;
        continue;
      }
      if (!isRunning) break;
      scheduleSingleBeat(ctx, activeSessionId);
    }
  };

  const stop = (reason = 'stop') => {
    const hadActivity = isRunning || isCountIn || schedulerTimerId !== null || pendingUiTimers.size > 0 || Boolean(countInResolver);
    if (!hadActivity) return false;

    sessionId += 1;
    clearSchedulerTimer();
    clearPendingUiTimers();
    stopPendingVoices();

    const hadCountIn = Boolean(countInResolver);
    isRunning = false;
    isCountIn = false;
    mode = 'idle';
    step = 0;
    currentBeat = -1;
    nextNoteTime = 0;
    resetCountInMeta();

    freeWakeLock(WAKE_LOCK_REASON);

    if (hadCountIn) {
      resolveCountInPromise({
        ok: false,
        completed: false,
        resumed: false,
        reason
      });
    }

    emitState(reason);
    return true;
  };

  const cancelCountIn = (reason = 'cancelled') => {
    if (!isCountIn && !countInSchedulingActive && !countInResolver) {
      return false;
    }
    return stop(reason);
  };

  const start = () => {
    const ctx = ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) {
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    if (isRunning || isCountIn || schedulerTimerId !== null) {
      sessionId += 1;
      clearSchedulerTimer();
      clearPendingUiTimers();
      stopPendingVoices();
      if (countInResolver) {
        resolveCountInPromise({
          ok: false,
          completed: false,
          resumed: false,
          reason: 'superseded'
        });
      }
      resetCountInMeta();
    }

    const activeSessionId = ++sessionId;
    mode = 'running';
    isRunning = true;
    isCountIn = false;
    step = 0;
    currentBeat = -1;
    nextNoteTime = ctx.currentTime + INITIAL_START_DELAY_SEC;

    acquireWakeLock(WAKE_LOCK_REASON);
    emitState('start');
    runScheduler(activeSessionId);
    schedulerTimerId = setIntervalFn(() => runScheduler(activeSessionId), lookaheadMs);

    return { ok: true, ...getState() };
  };

  const startCountIn = (countInOptions = {}) => {
    const cfg = countInOptions && typeof countInOptions === 'object' ? countInOptions : {};
    const ctx = ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) {
      return Promise.resolve({ ok: false, completed: false, reason: 'audio_context_unavailable' });
    }

    if (isRunning || isCountIn || schedulerTimerId !== null || countInResolver) {
      sessionId += 1;
      clearSchedulerTimer();
      clearPendingUiTimers();
      stopPendingVoices();
      if (countInResolver) {
        resolveCountInPromise({
          ok: false,
          completed: false,
          resumed: false,
          reason: 'superseded'
        });
      }
    }

    const requestedBeats = Number(cfg.beats);
    const totalBeats = Number.isInteger(requestedBeats) && requestedBeats > 0
      ? Math.max(1, Math.min(16, requestedBeats))
      : beats;

    const activeSessionId = ++sessionId;
    mode = 'count-in';
    isRunning = false;
    isCountIn = true;
    step = 0;
    currentBeat = -1;
    nextNoteTime = ctx.currentTime + INITIAL_START_DELAY_SEC;

    countInTotalBeats = totalBeats;
    countInIndex = 0;
    countInSchedulingActive = true;
    countInResume = Boolean(cfg.resumeMetronome);
    countInMutedOverride = typeof cfg.muted === 'boolean' ? cfg.muted : null;
    countInBeatHandler = typeof cfg.onBeat === 'function' ? cfg.onBeat : null;
    countInCompleteHandler = typeof cfg.onComplete === 'function' ? cfg.onComplete : null;

    acquireWakeLock(WAKE_LOCK_REASON);
    emitState('count_in_start');

    return new Promise((resolve) => {
      countInResolver = resolve;
      runScheduler(activeSessionId);
      if (activeSessionId === sessionId && (countInSchedulingActive || isRunning)) {
        schedulerTimerId = setIntervalFn(() => runScheduler(activeSessionId), lookaheadMs);
      }
    });
  };

  const setBpm = (nextBpm) => {
    const clamped = clampBpm(nextBpm);
    const changed = clamped !== bpm;
    bpm = clamped;
    if (changed) {
      safeInvoke(onBpmChangeHandler, bpm, getTempoMarking(bpm));
      emitState('bpm_change');
    }
    return bpm;
  };

  const nudgeBpm = (delta) => setBpm(bpm + (Number(delta) || 0));

  const setTimeSignature = (nextTimeSig) => {
    const ts = getTimeSignature(nextTimeSig);
    const changed = ts.id !== timeSignature || ts.beats !== beats || ts.beatUnit !== beatUnit;
    timeSignature = ts.id;
    beats = ts.beats;
    beatUnit = ts.beatUnit;
    if (changed) {
      if (isRunning && !countInSchedulingActive) {
        step = 0;
        currentBeat = -1;
      }
      safeInvoke(onTimeSigChangeHandler, ts);
      emitState('time_sig_change');
    }
    return ts;
  };

  const setSubdiv = (nextSubdiv) => {
    const clamped = clampSubdiv(nextSubdiv);
    if (clamped === subdiv) return subdiv;
    const prevSubdiv = subdiv;
    subdiv = clamped;
    if (isRunning && !countInSchedulingActive) {
      const beatIndex = Math.floor(step / prevSubdiv) % beats;
      step = beatIndex * subdiv;
    }
    emitState('subdiv_change');
    return subdiv;
  };

  const setMuted = (nextMuted) => {
    const value = Boolean(nextMuted);
    if (value === muted) return muted;
    muted = value;
    emitState('muted_change');
    return muted;
  };

  const setCountInEnabled = (enabled) => {
    const value = Boolean(enabled);
    if (value === countInEnabled) return countInEnabled;
    countInEnabled = value;
    emitState('count_in_toggle');
    return countInEnabled;
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onBeat')) {
      onBeatHandler = typeof callbacks.onBeat === 'function' ? callbacks.onBeat : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onCountInBeat')) {
      onCountInBeatHandler = typeof callbacks.onCountInBeat === 'function' ? callbacks.onCountInBeat : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStateChange')) {
      onStateChangeHandler = typeof callbacks.onStateChange === 'function' ? callbacks.onStateChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onBpmChange')) {
      onBpmChangeHandler = typeof callbacks.onBpmChange === 'function' ? callbacks.onBpmChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onTimeSigChange')) {
      onTimeSigChangeHandler = typeof callbacks.onTimeSigChange === 'function' ? callbacks.onTimeSigChange : null;
    }
  };

  const getBpm = () => bpm;
  const getTimeSignatureId = () => timeSignature;
  const getBeats = () => beats;
  const getSubdiv = () => subdiv;
  const isMuted = () => muted;
  const isCountInEnabled = () => countInEnabled;
  const isActive = () => isRunning || isCountIn;

  const dispose = () => {
    stop('dispose');
    onBeatHandler = null;
    onCountInBeatHandler = null;
    onStateChangeHandler = null;
    onBpmChangeHandler = null;
    onTimeSigChangeHandler = null;
  };

  return Object.freeze({
    start,
    stop,
    startCountIn,
    cancelCountIn,
    setBpm,
    nudgeBpm,
    setTimeSignature,
    setSubdiv,
    setMuted,
    setCountInEnabled,
    setCallbacks,
    getState,
    getBpm,
    getTimeSignatureId,
    getBeats,
    getSubdiv,
    isMuted,
    isCountInEnabled,
    isActive,
    dispose
  });
}

export const lookaheadEngine = createLookaheadEngine();

export const {
  start,
  stop,
  startCountIn,
  cancelCountIn,
  setBpm,
  nudgeBpm,
  setTimeSignature,
  setSubdiv,
  setMuted,
  setCountInEnabled,
  setCallbacks,
  getState,
  getBpm,
  getTimeSignatureId,
  getBeats,
  getSubdiv,
  isMuted,
  isCountInEnabled,
  isActive,
  dispose
} = lookaheadEngine;

export default lookaheadEngine;
