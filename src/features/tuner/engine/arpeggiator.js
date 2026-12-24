import { DEFAULT_A4_FREQ } from '../../../shared/core/constants.js';
import { getA4Freq as getConfiguredA4Freq } from '../../../shared/core/appConfig.js';
import {
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  midiToFreq,
  midiToNoteName,
  midiToOctave,
  midiToPitchClass
} from '../../../shared/core/musicTheory.js';
import { ensureAudioContext as defaultEnsureAudioContext } from '../../../shared/audio/audioContext.js';
import { playTone as defaultPlayTone } from '../../../shared/audio/synth.js';
import {
  DEFAULT_TUNER_PRESET_ID,
  getPresetStringByNumber,
  getPresetStrings,
  getTunerPreset,
  resolveTunerPresetId
} from '../data/presets.js';

export const DEFAULT_NOTE_DURATION_SEC = 1.1;
export const DEFAULT_REF_DURATION_SEC = 1.5;
export const DEFAULT_STEP_INTERVAL_MS = 650;
export const MIN_STEP_INTERVAL_MS = 180;
export const MAX_STEP_INTERVAL_MS = 3000;
export const MIN_TONE_DURATION_SEC = 0.2;
export const MAX_TONE_DURATION_SEC = 6;
export const DEFAULT_GAIN_PEAK = 0.18;
export const DEFAULT_WAVE_TYPE = 'triangle';
export const DEFAULT_DIRECTION = 'up';
export const VALID_DIRECTIONS = Object.freeze(['up', 'down', 'up-down']);
export const VALID_WAVE_TYPES = Object.freeze(['sine', 'triangle', 'square', 'sawtooth']);

const resolvePositive = (value, fallback, min = 0.0001, max = Infinity) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.max(min, Math.min(max, numeric));
};

const resolveGain = (value, fallback = DEFAULT_GAIN_PEAK) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0.01, Math.min(0.6, numeric));
};

const resolveWaveType = (value, fallback = DEFAULT_WAVE_TYPE) => (
  VALID_WAVE_TYPES.includes(value) ? value : fallback
);

const resolveDirection = (value, fallback = DEFAULT_DIRECTION) => (
  VALID_DIRECTIONS.includes(value) ? value : fallback
);

const resolveA4 = (value, fallbackFn = getConfiguredA4Freq) => {
  const direct = Number(value);
  if (Number.isFinite(direct) && direct > 0) return direct;
  if (typeof fallbackFn === 'function') {
    const configured = Number(fallbackFn());
    if (Number.isFinite(configured) && configured > 0) return configured;
  }
  return DEFAULT_A4_FREQ;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const stopVoiceSafe = (voice) => {
  if (!voice || typeof voice.stop !== 'function') return;
  try {
    voice.stop();
  } catch {}
};

const roundFreq = (freq) => Math.round(freq * 100) / 100;

export function orderStrings(strings, direction = DEFAULT_DIRECTION) {
  if (!Array.isArray(strings) || strings.length === 0) return [];
  const items = strings.map((item) => ({ ...item }));
  if (items.length === 1) return items;
  const safeDirection = resolveDirection(direction);
  if (safeDirection === 'down') {
    return items.slice().reverse();
  }
  if (safeDirection === 'up-down') {
    const descending = items.slice(1, items.length - 1).reverse();
    return items.concat(descending);
  }
  return items;
}

const buildAdHocNoteSpec = (midi, a4Freq, preferFlat = false) => {
  const safeMidi = Math.round(Number(midi));
  const pc = midiToPitchClass(safeMidi);
  const octave = midiToOctave(safeMidi);
  const note = (preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[pc];
  const freq = midiToFreq(safeMidi, a4Freq);
  return {
    index: -1,
    stringNumber: null,
    midi: safeMidi,
    pc,
    note,
    octave,
    label: midiToNoteName(safeMidi, preferFlat, true),
    preferFlat: Boolean(preferFlat),
    freq,
    displayFreq: roundFreq(freq)
  };
};

export function createArpeggiator(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const triggerTone = typeof opts.playTone === 'function'
    ? opts.playTone
    : defaultPlayTone;
  const readConfiguredA4 = typeof opts.getA4Freq === 'function'
    ? opts.getA4Freq
    : getConfiguredA4Freq;
  const setTimeoutFn = typeof opts.setTimeout === 'function'
    ? opts.setTimeout
    : (...args) => setTimeout(...args);
  const clearTimeoutFn = typeof opts.clearTimeout === 'function'
    ? opts.clearTimeout
    : (id) => clearTimeout(id);

  let presetId = resolveTunerPresetId(opts.presetId ?? DEFAULT_TUNER_PRESET_ID);
  let a4Freq = resolveA4(opts.a4Freq, readConfiguredA4);
  let noteDurationSec = resolvePositive(
    opts.noteDurationSec,
    DEFAULT_NOTE_DURATION_SEC,
    MIN_TONE_DURATION_SEC,
    MAX_TONE_DURATION_SEC
  );
  let refDurationSec = resolvePositive(
    opts.refDurationSec,
    DEFAULT_REF_DURATION_SEC,
    MIN_TONE_DURATION_SEC,
    MAX_TONE_DURATION_SEC
  );
  let stepIntervalMs = Math.round(
    resolvePositive(
      opts.stepIntervalMs,
      DEFAULT_STEP_INTERVAL_MS,
      MIN_STEP_INTERVAL_MS,
      MAX_STEP_INTERVAL_MS
    )
  );
  let gainPeak = resolveGain(opts.gainPeak, DEFAULT_GAIN_PEAK);
  let waveType = resolveWaveType(opts.waveType, DEFAULT_WAVE_TYPE);
  let loop = Boolean(opts.loop);
  let direction = resolveDirection(opts.direction, DEFAULT_DIRECTION);

  let playing = false;
  let refPlaying = false;
  let sessionId = 0;
  let timerId = null;
  let refTimerId = null;
  let currentStepIndex = -1;
  let activeStringNumber = null;
  let activeMidi = -1;
  let activeNote = null;
  let loopCount = 0;
  let activeSequenceLength = 0;
  let sequenceCompleteHandler = null;
  let sequenceStepHandler = null;
  let activeVoices = new Set();
  let refVoice = null;
  let nextStepAnchorSec = null;

  let onStepHandler = typeof opts.onStep === 'function' ? opts.onStep : null;
  let onRefToneHandler = typeof opts.onRefTone === 'function' ? opts.onRefTone : null;
  let onStateChangeHandler = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  let onCompleteHandler = typeof opts.onComplete === 'function' ? opts.onComplete : null;

  const getState = () => ({
    presetId,
    a4Freq,
    noteDurationSec,
    refDurationSec,
    stepIntervalMs,
    gainPeak,
    waveType,
    loop,
    direction,
    isPlaying: playing,
    isRefPlaying: refPlaying,
    isActive: playing || refPlaying,
    currentStepIndex,
    activeStringNumber,
    activeMidi,
    activeNote: activeNote ? { ...activeNote } : null,
    loopCount,
    sequenceLength: activeSequenceLength
  });

  const emitState = (reason = 'update') => {
    safeInvoke(onStateChangeHandler, { ...getState(), reason });
  };

  const clearSeqTimer = () => {
    if (timerId === null) return;
    clearTimeoutFn(timerId);
    timerId = null;
  };

  const clearRefTimer = () => {
    if (refTimerId === null) return;
    clearTimeoutFn(refTimerId);
    refTimerId = null;
  };

  const stopAllTrackedVoices = () => {
    Array.from(activeVoices).forEach((voice) => {
      activeVoices.delete(voice);
      stopVoiceSafe(voice);
    });
    if (refVoice) {
      const target = refVoice;
      refVoice = null;
      stopVoiceSafe(target);
    }
  };

  const clearActiveMeta = () => {
    currentStepIndex = -1;
    activeStringNumber = null;
    activeMidi = -1;
    activeNote = null;
    activeSequenceLength = 0;
    loopCount = 0;
    nextStepAnchorSec = null;
  };

  const trackVoice = (voice) => {
    if (!voice) return null;
    activeVoices.add(voice);
    const cleanup = () => {
      activeVoices.delete(voice);
    };
    if (voice.osc && typeof voice.osc === 'object') {
      const prevOnEnded = voice.osc.onended;
      voice.osc.onended = (event) => {
        cleanup();
        if (typeof prevOnEnded === 'function') {
          try {
            prevOnEnded(event);
          } catch {}
        }
      };
    }
    return voice;
  };

  const stopRefTone = (reason = 'stop') => {
    if (!refPlaying && !refVoice && refTimerId === null) {
      return false;
    }
    clearRefTimer();
    if (refVoice) {
      const target = refVoice;
      refVoice = null;
      stopVoiceSafe(target);
    }
    refPlaying = false;
    if (!playing) {
      clearActiveMeta();
    }
    emitState(reason);
    return true;
  };

  const stopArpeggio = (reason = 'stop') => {
    if (!playing && timerId === null && activeVoices.size === 0) {
      return false;
    }
    sessionId += 1;
    clearSeqTimer();
    Array.from(activeVoices).forEach((voice) => {
      activeVoices.delete(voice);
      stopVoiceSafe(voice);
    });
    playing = false;
    sequenceStepHandler = null;
    sequenceCompleteHandler = null;
    if (!refPlaying) {
      clearActiveMeta();
    }
    emitState(reason);
    return true;
  };

  const stop = (reason = 'stop') => {
    const hadActivity = playing || refPlaying || timerId !== null || refTimerId !== null || activeVoices.size > 0 || Boolean(refVoice);
    if (!hadActivity) return false;
    sessionId += 1;
    clearSeqTimer();
    clearRefTimer();
    stopAllTrackedVoices();
    playing = false;
    refPlaying = false;
    sequenceStepHandler = null;
    sequenceCompleteHandler = null;
    clearActiveMeta();
    emitState(reason);
    return true;
  };

  const playNote = (target, noteOptions = {}) => {
    const cfg = noteOptions && typeof noteOptions === 'object' ? noteOptions : {};
    const targetA4 = resolveA4(cfg.a4Freq, () => a4Freq);
    const durationSec = resolvePositive(
      cfg.durationSec,
      refDurationSec,
      MIN_TONE_DURATION_SEC,
      MAX_TONE_DURATION_SEC
    );
    const peak = resolveGain(cfg.gainPeak, gainPeak);
    const type = resolveWaveType(cfg.waveType, waveType);

    let spec = null;
    if (typeof target === 'number' && Number.isFinite(target)) {
      spec = buildAdHocNoteSpec(target, targetA4, Boolean(cfg.preferFlat));
    } else if (target && typeof target === 'object' && Number.isFinite(Number(target.midi))) {
      const midi = Math.round(Number(target.midi));
      const freq = midiToFreq(midi, targetA4);
      spec = {
        ...target,
        midi,
        freq,
        displayFreq: roundFreq(freq)
      };
    }

    if (!spec || !Number.isFinite(spec.freq) || spec.freq <= 0) {
      return { ok: false, reason: 'invalid_target' };
    }

    const ctx = ensureCtx();
    if (!ctx) {
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    if (playing || refPlaying || activeVoices.size > 0 || refVoice) {
      sessionId += 1;
      clearSeqTimer();
      clearRefTimer();
      stopAllTrackedVoices();
      playing = false;
      sequenceStepHandler = null;
      sequenceCompleteHandler = null;
    }

    const voice = triggerTone(spec.freq, {
      durationSec,
      gainPeak: peak,
      type,
      attackSec: Math.min(0.018, durationSec * 0.1),
      sustainRatio: 0.65
    });

    if (!voice) {
      refPlaying = false;
      clearActiveMeta();
      emitState('error');
      return { ok: false, reason: 'synth_failed' };
    }

    const activeSession = sessionId;
    refVoice = voice;
    refPlaying = true;
    currentStepIndex = -1;
    activeStringNumber = Number.isFinite(Number(spec.stringNumber))
      ? Number(spec.stringNumber)
      : null;
    activeMidi = spec.midi;
    activeNote = { ...spec };
    activeSequenceLength = 0;
    loopCount = 0;

    const payload = {
      ...spec,
      a4Freq: targetA4,
      durationSec,
      waveType: type,
      isReference: true
    };

    safeInvoke(onRefToneHandler, payload);
    emitState('ref_start');

    refTimerId = setTimeoutFn(() => {
      refTimerId = null;
      if (activeSession !== sessionId) return;
      refVoice = null;
      refPlaying = false;
      if (!playing) {
        clearActiveMeta();
      }
      emitState('ref_end');
    }, Math.max(80, Math.round(durationSec * 1000)));

    return { ok: true, note: payload };
  };

  const playString = (stringNumber, noteOptions = {}) => {
    const cfg = noteOptions && typeof noteOptions === 'object' ? noteOptions : {};
    const targetPresetId = resolveTunerPresetId(cfg.presetId ?? presetId);
    const targetA4 = resolveA4(cfg.a4Freq, () => a4Freq);
    const spec = getPresetStringByNumber(targetPresetId, stringNumber, targetA4);
    if (!spec) {
      return { ok: false, reason: 'string_not_found' };
    }
    return playNote(spec, { ...cfg, a4Freq: targetA4 });
  };

  const playReferenceA4 = (noteOptions = {}) => {
    const cfg = noteOptions && typeof noteOptions === 'object' ? noteOptions : {};
    const targetA4 = resolveA4(cfg.a4Freq, () => a4Freq);
    return playNote(69, { ...cfg, a4Freq: targetA4 });
  };

  const playArpeggio = (overrideOptions = {}) => {
    const cfg = overrideOptions && typeof overrideOptions === 'object' ? overrideOptions : {};
    const targetPresetId = resolveTunerPresetId(cfg.presetId ?? presetId);
    const preset = getTunerPreset(targetPresetId);
    const targetA4 = resolveA4(cfg.a4Freq, () => a4Freq);
    const targetDirection = resolveDirection(cfg.direction, direction);
    const targetLoop = cfg.loop !== undefined ? Boolean(cfg.loop) : loop;
    const targetIntervalMs = Math.round(
      resolvePositive(cfg.stepIntervalMs, stepIntervalMs, MIN_STEP_INTERVAL_MS, MAX_STEP_INTERVAL_MS)
    );
    const targetDurationSec = resolvePositive(
      cfg.noteDurationSec,
      noteDurationSec,
      MIN_TONE_DURATION_SEC,
      MAX_TONE_DURATION_SEC
    );
    const targetGainPeak = resolveGain(cfg.gainPeak, gainPeak);
    const targetWaveType = resolveWaveType(cfg.waveType, waveType);

    const rawStrings = getPresetStrings(targetPresetId, targetA4);
    const sequence = orderStrings(rawStrings, targetDirection);
    if (sequence.length === 0) {
      return { ok: false, reason: 'no_strings', presetId: preset.id };
    }

    const ctx = ensureCtx();
    if (!ctx) {
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    if (playing || refPlaying || timerId !== null || refTimerId !== null || activeVoices.size > 0 || refVoice) {
      sessionId += 1;
      clearSeqTimer();
      clearRefTimer();
      stopAllTrackedVoices();
    }

    presetId = targetPresetId;
    const activeSession = ++sessionId;
    playing = true;
    refPlaying = false;
    loopCount = 0;
    activeSequenceLength = sequence.length;
    sequenceStepHandler = typeof cfg.onStep === 'function' ? cfg.onStep : null;
    sequenceCompleteHandler = typeof cfg.onComplete === 'function' ? cfg.onComplete : null;
    nextStepAnchorSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : null;

    emitState('arp_start');

    const scheduleNext = (delayMs, nextIdx) => {
      timerId = setTimeoutFn(() => {
        timerId = null;
        if (activeSession !== sessionId || !playing) return;
        runStep(nextIdx);
      }, Math.max(0, Math.round(delayMs)));
    };

    const runStep = (idx) => {
      if (activeSession !== sessionId || !playing) return;

      const stepPresetId = targetPresetId;
      const specBase = sequence[idx];
      const liveA4 = resolveA4(cfg.a4Freq, () => a4Freq);
      const liveFreq = midiToFreq(specBase.midi, liveA4);
      const spec = {
        ...specBase,
        freq: liveFreq,
        displayFreq: roundFreq(liveFreq)
      };

      const liveDurationSec = resolvePositive(
        cfg.noteDurationSec,
        noteDurationSec,
        MIN_TONE_DURATION_SEC,
        MAX_TONE_DURATION_SEC
      );
      const liveIntervalMs = Math.round(
        resolvePositive(cfg.stepIntervalMs, stepIntervalMs, MIN_STEP_INTERVAL_MS, MAX_STEP_INTERVAL_MS)
      );
      const liveGainPeak = resolveGain(cfg.gainPeak, gainPeak);
      const liveWaveType = resolveWaveType(cfg.waveType, waveType);
      const liveLoop = cfg.loop !== undefined ? Boolean(cfg.loop) : loop;

      currentStepIndex = idx;
      activeStringNumber = spec.stringNumber;
      activeMidi = spec.midi;
      activeNote = { ...spec };

      const voice = triggerTone(liveFreq, {
        durationSec: liveDurationSec,
        gainPeak: liveGainPeak,
        type: liveWaveType,
        attackSec: Math.min(0.018, liveDurationSec * 0.12),
        sustainRatio: 0.65
      });
      trackVoice(voice);

      const stepPayload = {
        stepIndex: idx,
        totalSteps: sequence.length,
        loopCount,
        presetId: stepPresetId,
        a4Freq: liveA4,
        direction: targetDirection,
        stringNumber: spec.stringNumber,
        midi: spec.midi,
        note: spec.note,
        octave: spec.octave,
        label: spec.label,
        freq: spec.freq,
        displayFreq: spec.displayFreq,
        durationSec: liveDurationSec,
        isLast: idx === sequence.length - 1,
        string: { ...spec }
      };

      safeInvoke(sequenceStepHandler, stepPayload);
      safeInvoke(onStepHandler, stepPayload);
      emitState('arp_step');

      const isLast = idx === sequence.length - 1;
      if (isLast && !liveLoop) {
        const finalWaitMs = Math.max(liveIntervalMs, Math.round(liveDurationSec * 1000));
        timerId = setTimeoutFn(() => {
          timerId = null;
          if (activeSession !== sessionId) return;
          const completedInfo = {
            completed: true,
            presetId: stepPresetId,
            stepsPlayed: sequence.length,
            loopsCompleted: loopCount + 1
          };
          const doneCb = sequenceCompleteHandler;
          playing = false;
          sequenceStepHandler = null;
          sequenceCompleteHandler = null;
          clearActiveMeta();
          emitState('arp_complete');
          safeInvoke(doneCb, completedInfo);
          safeInvoke(onCompleteHandler, completedInfo);
        }, finalWaitMs);
        return;
      }

      const nextIdx = isLast ? 0 : idx + 1;
      if (isLast) {
        loopCount += 1;
      }

      const currentCtx = ensureCtx();
      let delayMs = liveIntervalMs;
      if (currentCtx && Number.isFinite(currentCtx.currentTime) && nextStepAnchorSec !== null) {
        nextStepAnchorSec += liveIntervalMs / 1000;
        const deltaMs = (nextStepAnchorSec - currentCtx.currentTime) * 1000;
        if (deltaMs < -liveIntervalMs * 0.5) {
          nextStepAnchorSec = currentCtx.currentTime + liveIntervalMs / 1000;
          delayMs = liveIntervalMs;
        } else {
          delayMs = Math.max(16, deltaMs);
        }
      }

      scheduleNext(delayMs, nextIdx);
    };

    runStep(0);

    return {
      ok: true,
      presetId: targetPresetId,
      direction: targetDirection,
      loop: targetLoop,
      stepIntervalMs: targetIntervalMs,
      noteDurationSec: targetDurationSec,
      gainPeak: targetGainPeak,
      waveType: targetWaveType,
      sequenceLength: sequence.length
    };
  };

  const toggleArpeggio = (overrideOptions = {}) => {
    if (playing) {
      stop('toggle_stop');
      return { ok: true, isPlaying: false };
    }
    const result = playArpeggio(overrideOptions);
    return { ...result, isPlaying: Boolean(result && result.ok) };
  };

  const toggleString = (stringNumber, noteOptions = {}) => {
    const numeric = Math.round(Number(stringNumber));
    if (refPlaying && activeStringNumber === numeric) {
      stopRefTone('toggle_stop');
      return { ok: true, isRefPlaying: false };
    }
    const result = playString(stringNumber, noteOptions);
    return { ...result, isRefPlaying: Boolean(result && result.ok) };
  };

  const setPreset = (nextPresetId) => {
    const resolved = resolveTunerPresetId(nextPresetId);
    const changed = resolved !== presetId;
    presetId = resolved;
    if (changed && (playing || refPlaying)) {
      stop('preset_change');
    } else if (changed) {
      emitState('preset_change');
    }
    return getTunerPreset(presetId);
  };

  const setA4Freq = (nextA4Freq) => {
    const resolved = resolveA4(nextA4Freq, readConfiguredA4);
    if (resolved !== a4Freq) {
      a4Freq = resolved;
      emitState('a4_change');
    }
    return a4Freq;
  };

  const setDirection = (nextDirection) => {
    const resolved = resolveDirection(nextDirection, direction);
    if (resolved !== direction) {
      direction = resolved;
      emitState('direction_change');
    }
    return direction;
  };

  const setLoop = (nextLoop) => {
    const resolved = Boolean(nextLoop);
    if (resolved !== loop) {
      loop = resolved;
      emitState('loop_change');
    }
    return loop;
  };

  const setStepIntervalMs = (nextMs) => {
    const resolved = Math.round(
      resolvePositive(nextMs, stepIntervalMs, MIN_STEP_INTERVAL_MS, MAX_STEP_INTERVAL_MS)
    );
    if (resolved !== stepIntervalMs) {
      stepIntervalMs = resolved;
      emitState('interval_change');
    }
    return stepIntervalMs;
  };

  const setNoteDurationSec = (nextSec) => {
    const resolved = resolvePositive(
      nextSec,
      noteDurationSec,
      MIN_TONE_DURATION_SEC,
      MAX_TONE_DURATION_SEC
    );
    if (resolved !== noteDurationSec) {
      noteDurationSec = resolved;
      emitState('duration_change');
    }
    return noteDurationSec;
  };

  const setRefDurationSec = (nextSec) => {
    const resolved = resolvePositive(
      nextSec,
      refDurationSec,
      MIN_TONE_DURATION_SEC,
      MAX_TONE_DURATION_SEC
    );
    if (resolved !== refDurationSec) {
      refDurationSec = resolved;
      emitState('ref_duration_change');
    }
    return refDurationSec;
  };

  const setGainPeak = (nextGain) => {
    const resolved = resolveGain(nextGain, gainPeak);
    if (resolved !== gainPeak) {
      gainPeak = resolved;
      emitState('gain_change');
    }
    return gainPeak;
  };

  const setWaveType = (nextWaveType) => {
    const resolved = resolveWaveType(nextWaveType, waveType);
    if (resolved !== waveType) {
      waveType = resolved;
      emitState('wave_change');
    }
    return waveType;
  };

  const configure = (patch = {}) => {
    if (!patch || typeof patch !== 'object') return getState();
    if (Object.prototype.hasOwnProperty.call(patch, 'presetId')) {
      setPreset(patch.presetId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'a4Freq')) {
      setA4Freq(patch.a4Freq);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'direction')) {
      setDirection(patch.direction);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'loop')) {
      setLoop(patch.loop);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'stepIntervalMs')) {
      setStepIntervalMs(patch.stepIntervalMs);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'noteDurationSec')) {
      setNoteDurationSec(patch.noteDurationSec);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'refDurationSec')) {
      setRefDurationSec(patch.refDurationSec);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'gainPeak')) {
      setGainPeak(patch.gainPeak);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'waveType')) {
      setWaveType(patch.waveType);
    }
    return getState();
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStep')) {
      onStepHandler = typeof callbacks.onStep === 'function' ? callbacks.onStep : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onRefTone')) {
      onRefToneHandler = typeof callbacks.onRefTone === 'function' ? callbacks.onRefTone : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStateChange')) {
      onStateChangeHandler = typeof callbacks.onStateChange === 'function' ? callbacks.onStateChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onComplete')) {
      onCompleteHandler = typeof callbacks.onComplete === 'function' ? callbacks.onComplete : null;
    }
  };

  const isPlaying = () => playing;
  const isRefPlaying = () => refPlaying;
  const isActive = () => playing || refPlaying;

  const dispose = () => {
    stop('dispose');
    onStepHandler = null;
    onRefToneHandler = null;
    onStateChangeHandler = null;
    onCompleteHandler = null;
  };

  return Object.freeze({
    playArpeggio,
    playNote,
    playString,
    playReferenceA4,
    toggleArpeggio,
    toggleString,
    stop,
    stopArpeggio,
    stopRefTone,
    setPreset,
    setA4Freq,
    setDirection,
    setLoop,
    setStepIntervalMs,
    setNoteDurationSec,
    setRefDurationSec,
    setGainPeak,
    setWaveType,
    configure,
    setCallbacks,
    getState,
    isPlaying,
    isRefPlaying,
    isActive,
    dispose
  });
}

export const arpeggiator = createArpeggiator();

export const {
  playArpeggio,
  playNote,
  playString,
  playReferenceA4,
  toggleArpeggio,
  toggleString,
  stop,
  stopArpeggio,
  stopRefTone,
  setPreset,
  setA4Freq,
  setDirection,
  setLoop,
  setStepIntervalMs,
  setNoteDurationSec,
  setRefDurationSec,
  setGainPeak,
  setWaveType,
  configure,
  setCallbacks,
  getState,
  isPlaying,
  isRefPlaying,
  isActive,
  dispose
} = arpeggiator;

export default arpeggiator;
