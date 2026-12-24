import {
  DEFAULT_A4_FREQ,
  TUNER_IN_TUNE_CENTS,
  TUNER_MAX_FREQ,
  TUNER_MIN_FREQ,
  TUNER_SILENCE_RESET_MS
} from '../../../shared/core/constants.js';
import {
  NOTE_NAMES_ASCII_FLAT,
  NOTE_NAMES_ASCII_SHARP,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  freqToMidiFloat,
  getCentsOffset,
  midiToFreq,
  midiToNoteName,
  midiToOctave,
  midiToPitchClass
} from '../../../shared/core/musicTheory.js';
import {
  DEFAULT_TUNER_PRESET_ID,
  getPresetFrequencyRange,
  getPresetStringByNumber,
  getPresetStrings,
  getTunerPreset,
  resolveTunerPresetId
} from '../data/presets.js';

export const DEFAULT_MIN_CLARITY = 0.65;
export const DEFAULT_SMOOTHING_ALPHA = 0.35;
export const DEFAULT_MEDIAN_WINDOW = 3;
export const DEFAULT_MAX_DISPLAY_CENTS = 50;
export const DEFAULT_SNAP_SEMITONES = 0.8;
export const DEFAULT_STRING_HYSTERESIS = 0.25;
export const DEFAULT_SETTLED_HOLD_MS = 250;

const defaultNow = () => (
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);

const resolveA4Freq = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : DEFAULT_A4_FREQ;
};

const resolvePositive = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const resolveNonNegative = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const resolveUnitInterval = (value, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(1, numeric));
};

const resolveSmoothingAlpha = (value, fallback = DEFAULT_SMOOTHING_ALPHA) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0.05, Math.min(1, numeric));
};

const resolveMedianWindow = (value, fallback = DEFAULT_MEDIAN_WINDOW) => {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric < 1) return fallback;
  const clamped = Math.min(7, numeric);
  return clamped % 2 === 0 ? clamped - 1 : clamped;
};

const roundTo = (value, digits = 2) => {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

export function clampCents(cents, maxAbs = DEFAULT_MAX_DISPLAY_CENTS) {
  const numeric = Number(cents);
  if (!Number.isFinite(numeric)) return 0;
  const limit = resolvePositive(maxAbs, DEFAULT_MAX_DISPLAY_CENTS);
  return Math.max(-limit, Math.min(limit, numeric));
}

export function computeMedian(values) {
  if (!Array.isArray(values) || values.length === 0) return NaN;
  const sorted = values
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function classifyTuneStatus(cents, inTuneCents = TUNER_IN_TUNE_CENTS) {
  const numeric = Number(cents);
  if (!Number.isFinite(numeric)) return 'idle';
  const threshold = resolveNonNegative(inTuneCents, TUNER_IN_TUNE_CENTS);
  if (Math.abs(numeric) <= threshold) return 'in_tune';
  return numeric < -threshold ? 'flat' : 'sharp';
}

export function getTuneDirection(cents, inTuneCents = TUNER_IN_TUNE_CENTS) {
  const status = classifyTuneStatus(cents, inTuneCents);
  if (status === 'flat') return 'up';
  if (status === 'sharp') return 'down';
  if (status === 'in_tune') return 'ok';
  return 'none';
}

export function computeNeedlePosition(cents, maxAbs = DEFAULT_MAX_DISPLAY_CENTS) {
  const numeric = Number(cents);
  const limit = resolvePositive(maxAbs, DEFAULT_MAX_DISPLAY_CENTS);
  if (!Number.isFinite(numeric)) {
    return { ratio: 0, percent: 50, clampedCents: 0 };
  }
  const clampedCents = Math.max(-limit, Math.min(limit, numeric));
  const ratio = clampedCents / limit;
  const percent = roundTo(50 + ratio * 50, 2);
  return {
    ratio: roundTo(ratio, 4),
    percent,
    clampedCents: roundTo(clampedCents, 2)
  };
}

const buildTargetSpec = (midi, preferFlat, a4Freq, stringMeta = null) => {
  const safeMidi = Math.round(Number(midi));
  const pc = midiToPitchClass(safeMidi);
  const octave = midiToOctave(safeMidi);
  const note = (preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[pc];
  const asciiNote = (preferFlat ? NOTE_NAMES_ASCII_FLAT : NOTE_NAMES_ASCII_SHARP)[pc];
  const freq = midiToFreq(safeMidi, resolveA4Freq(a4Freq));
  return {
    index: stringMeta && Number.isInteger(stringMeta.index) ? stringMeta.index : -1,
    stringNumber: stringMeta && Number.isFinite(Number(stringMeta.stringNumber))
      ? Number(stringMeta.stringNumber)
      : null,
    midi: safeMidi,
    pc,
    note,
    octave,
    label: midiToNoteName(safeMidi, preferFlat, true),
    asciiNote,
    asciiLabel: `${asciiNote}${octave}`,
    preferFlat: Boolean(preferFlat),
    freq,
    displayFreq: roundTo(freq, 2)
  };
};

const buildIdleResult = (options = {}) => {
  const presetId = resolveTunerPresetId(options.presetId);
  const preset = getTunerPreset(presetId);
  const a4Freq = resolveA4Freq(options.a4Freq);
  const rawLocked = options.lockedStringNumber;
  const lockedSpec = rawLocked !== null && rawLocked !== undefined
    ? getPresetStringByNumber(presetId, rawLocked, a4Freq)
    : null;
  const lockedStringNumber = lockedSpec ? lockedSpec.stringNumber : null;
  const mode = preset.mode === 'chromatic' ? 'chromatic' : 'strings';
  const target = lockedSpec ? { ...lockedSpec } : null;

  return {
    hasSignal: false,
    signalActive: false,
    isHeld: false,
    isLockedString: Boolean(lockedSpec),
    presetId,
    instrument: preset.instrument,
    mode,
    a4Freq,
    lockedStringNumber,
    freq: -1,
    displayFreq: 0,
    targetFreq: target ? target.freq : 0,
    targetDisplayFreq: target ? target.displayFreq : 0,
    midiFloat: -1,
    targetMidi: target ? target.midi : -1,
    stringNumber: target ? target.stringNumber : null,
    stringIndex: target ? target.index : -1,
    note: target ? target.note : '—',
    octave: target ? target.octave : null,
    label: target ? target.label : '—',
    asciiNote: target ? target.asciiNote : '-',
    asciiLabel: target ? target.asciiLabel : '-',
    pc: target ? target.pc : -1,
    preferFlat: target ? target.preferFlat : Boolean(preset.preferFlat),
    cents: 0,
    rawCents: 0,
    displayCents: 0,
    semitoneDiff: 0,
    absSemitoneDiff: 0,
    needleRatio: 0,
    needlePercent: 50,
    status: 'idle',
    direction: 'none',
    inTune: false,
    settled: false,
    inTuneDurationMs: 0,
    clarity: 0,
    rms: 0,
    db: -100,
    silenceElapsedMs: resolveNonNegative(options.silenceElapsedMs, 0),
    timestampMs: Number.isFinite(Number(options.timestampMs)) ? Number(options.timestampMs) : 0,
    target
  };
};

export function findNearestPresetString(freq, presetIdOrStrings = DEFAULT_TUNER_PRESET_ID, options = {}) {
  const numericFreq = Number(freq);
  if (!Number.isFinite(numericFreq) || numericFreq <= 0) return null;

  const opts = options && typeof options === 'object' ? options : {};
  const a4Freq = resolveA4Freq(opts.a4Freq);
  const strings = Array.isArray(presetIdOrStrings)
    ? presetIdOrStrings
    : getPresetStrings(presetIdOrStrings, a4Freq);
  if (strings.length === 0) return null;

  const midiFloat = freqToMidiFloat(numericFreq, a4Freq);
  if (midiFloat < 0) return null;

  const prevStringNumber = opts.prevStringNumber !== undefined && opts.prevStringNumber !== null
    ? Number(opts.prevStringNumber)
    : null;
  const hysteresis = resolveNonNegative(opts.stringHysteresis, DEFAULT_STRING_HYSTERESIS);

  let bestSpec = null;
  let bestAbsDiff = Infinity;
  let prevSpec = null;
  let prevAbsDiff = Infinity;

  for (let i = 0; i < strings.length; i += 1) {
    const spec = strings[i];
    if (!spec || !Number.isFinite(Number(spec.midi))) continue;
    const absDiff = Math.abs(midiFloat - Number(spec.midi));
    if (absDiff < bestAbsDiff) {
      bestAbsDiff = absDiff;
      bestSpec = spec;
    }
    if (prevStringNumber !== null && Number(spec.stringNumber) === prevStringNumber) {
      prevAbsDiff = absDiff;
      prevSpec = spec;
    }
  }

  if (!bestSpec) return null;

  const selectedSpec = (
    prevSpec &&
    hysteresis > 0 &&
    prevAbsDiff <= bestAbsDiff + hysteresis
  )
    ? prevSpec
    : bestSpec;

  const targetMidi = Number(selectedSpec.midi);
  const targetFreq = Number.isFinite(Number(selectedSpec.freq)) && Number(selectedSpec.freq) > 0
    ? Number(selectedSpec.freq)
    : midiToFreq(targetMidi, a4Freq);
  const rawCents = (midiFloat - targetMidi) * 100;
  const cents = getCentsOffset(midiFloat, targetMidi);
  const semitoneDiff = midiFloat - targetMidi;
  const inTuneCents = resolveNonNegative(opts.inTuneCents, TUNER_IN_TUNE_CENTS);
  const status = classifyTuneStatus(cents, inTuneCents);

  return {
    string: { ...selectedSpec, freq: targetFreq, displayFreq: roundTo(targetFreq, 2) },
    midiFloat,
    targetMidi,
    targetFreq,
    cents,
    rawCents: roundTo(rawCents, 2),
    semitoneDiff: roundTo(semitoneDiff, 4),
    absSemitoneDiff: roundTo(Math.abs(semitoneDiff), 4),
    status,
    direction: getTuneDirection(cents, inTuneCents),
    inTune: status === 'in_tune'
  };
}

export function analyzeChromaticPitch(freq, options = {}) {
  const numericFreq = Number(freq);
  if (!Number.isFinite(numericFreq) || numericFreq <= 0) return null;

  const opts = options && typeof options === 'object' ? options : {};
  const a4Freq = resolveA4Freq(opts.a4Freq);
  const preferFlat = Boolean(opts.preferFlat);
  const midiFloat = freqToMidiFloat(numericFreq, a4Freq);
  if (midiFloat < 0) return null;

  const targetMidi = Math.round(midiFloat);
  const target = buildTargetSpec(targetMidi, preferFlat, a4Freq);
  const rawCents = (midiFloat - targetMidi) * 100;
  const cents = getCentsOffset(midiFloat, targetMidi);
  const semitoneDiff = midiFloat - targetMidi;
  const inTuneCents = resolveNonNegative(opts.inTuneCents, TUNER_IN_TUNE_CENTS);
  const status = classifyTuneStatus(cents, inTuneCents);

  return {
    string: target,
    midiFloat,
    targetMidi,
    targetFreq: target.freq,
    cents,
    rawCents: roundTo(rawCents, 2),
    semitoneDiff: roundTo(semitoneDiff, 4),
    absSemitoneDiff: roundTo(Math.abs(semitoneDiff), 4),
    status,
    direction: getTuneDirection(cents, inTuneCents),
    inTune: status === 'in_tune'
  };
}

export function analyzeTunerPitch(freq, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const presetId = resolveTunerPresetId(opts.presetId);
  const preset = getTunerPreset(presetId);
  const a4Freq = resolveA4Freq(opts.a4Freq);
  const inTuneCents = resolveNonNegative(opts.inTuneCents, TUNER_IN_TUNE_CENTS);
  const maxDisplayCents = resolvePositive(opts.maxDisplayCents, DEFAULT_MAX_DISPLAY_CENTS);
  const minClarity = resolveUnitInterval(opts.minClarity, DEFAULT_MIN_CLARITY);
  const clarity = Number.isFinite(Number(opts.clarity)) ? resolveUnitInterval(opts.clarity, 0) : 1;
  const rms = Number.isFinite(Number(opts.rms)) && Number(opts.rms) >= 0 ? Number(opts.rms) : 0;
  const db = Number.isFinite(Number(opts.db)) ? Number(opts.db) : -100;
  const timestampMs = Number.isFinite(Number(opts.timestampMs)) ? Number(opts.timestampMs) : 0;
  const preferFlat = typeof opts.preferFlatOverride === 'boolean'
    ? opts.preferFlatOverride
    : (typeof opts.preferFlat === 'boolean' ? opts.preferFlat : Boolean(preset.preferFlat));
  const enforcePresetRange = opts.enforcePresetRange !== false;

  const lockedSpec = (
    preset.mode === 'strings' &&
    opts.lockedStringNumber !== null &&
    opts.lockedStringNumber !== undefined
  )
    ? getPresetStringByNumber(presetId, opts.lockedStringNumber, a4Freq)
    : null;
  const lockedStringNumber = lockedSpec ? lockedSpec.stringNumber : null;

  const presetRange = (preset.mode === 'strings' && !lockedSpec && enforcePresetRange)
    ? getPresetFrequencyRange(presetId, a4Freq)
    : { minFreq: TUNER_MIN_FREQ, maxFreq: TUNER_MAX_FREQ };

  const minFreq = Number.isFinite(Number(opts.minFreq)) && Number(opts.minFreq) > 0
    ? Number(opts.minFreq)
    : presetRange.minFreq;
  const maxFreq = Number.isFinite(Number(opts.maxFreq)) && Number(opts.maxFreq) > minFreq
    ? Number(opts.maxFreq)
    : presetRange.maxFreq;

  const numericFreq = Number(freq);
  if (
    !Number.isFinite(numericFreq) ||
    numericFreq <= 0 ||
    numericFreq < minFreq ||
    numericFreq > maxFreq ||
    clarity < minClarity
  ) {
    return buildIdleResult({
      presetId,
      a4Freq,
      lockedStringNumber,
      timestampMs
    });
  }

  let match = null;

  if (lockedSpec) {
    const midiFloat = freqToMidiFloat(numericFreq, a4Freq);
    if (midiFloat < 0) {
      return buildIdleResult({ presetId, a4Freq, lockedStringNumber, timestampMs });
    }
    const rawCents = (midiFloat - lockedSpec.midi) * 100;
    const cents = getCentsOffset(midiFloat, lockedSpec.midi);
    const semitoneDiff = midiFloat - lockedSpec.midi;
    const status = classifyTuneStatus(cents, inTuneCents);
    match = {
      string: { ...lockedSpec },
      midiFloat,
      targetMidi: lockedSpec.midi,
      targetFreq: lockedSpec.freq,
      cents,
      rawCents: roundTo(rawCents, 2),
      semitoneDiff: roundTo(semitoneDiff, 4),
      absSemitoneDiff: roundTo(Math.abs(semitoneDiff), 4),
      status,
      direction: getTuneDirection(cents, inTuneCents),
      inTune: status === 'in_tune'
    };
  } else if (preset.mode === 'strings') {
    match = findNearestPresetString(numericFreq, presetId, {
      a4Freq,
      inTuneCents,
      prevStringNumber: opts.prevStringNumber,
      stringHysteresis: opts.stringHysteresis
    });
  } else {
    match = analyzeChromaticPitch(numericFreq, {
      a4Freq,
      preferFlat,
      inTuneCents
    });
  }

  if (!match) {
    return buildIdleResult({ presetId, a4Freq, lockedStringNumber, timestampMs });
  }

  const target = match.string;
  const needle = computeNeedlePosition(match.rawCents, maxDisplayCents);
  const displayCents = Math.round(clampCents(match.cents, maxDisplayCents));

  return {
    hasSignal: true,
    signalActive: true,
    isHeld: false,
    isLockedString: Boolean(lockedSpec),
    presetId,
    instrument: preset.instrument,
    mode: preset.mode,
    a4Freq,
    lockedStringNumber,
    freq: numericFreq,
    displayFreq: roundTo(numericFreq, 1),
    targetFreq: target.freq,
    targetDisplayFreq: target.displayFreq,
    midiFloat: roundTo(match.midiFloat, 4),
    targetMidi: target.midi,
    stringNumber: target.stringNumber,
    stringIndex: target.index,
    note: target.note,
    octave: target.octave,
    label: target.label,
    asciiNote: target.asciiNote,
    asciiLabel: target.asciiLabel,
    pc: target.pc,
    preferFlat: target.preferFlat,
    cents: match.cents,
    rawCents: match.rawCents,
    displayCents,
    semitoneDiff: match.semitoneDiff,
    absSemitoneDiff: match.absSemitoneDiff,
    needleRatio: needle.ratio,
    needlePercent: needle.percent,
    status: match.status,
    direction: match.direction,
    inTune: match.inTune,
    settled: false,
    inTuneDurationMs: 0,
    clarity: roundTo(clarity, 3),
    rms: roundTo(rms, 5),
    db: roundTo(db, 1),
    silenceElapsedMs: 0,
    timestampMs,
    target: { ...target }
  };
}

export function createTunerAnalyzer(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowFn = typeof opts.now === 'function' ? opts.now : defaultNow;

  let presetId = resolveTunerPresetId(opts.presetId);
  let a4Freq = resolveA4Freq(opts.a4Freq);
  let lockedStringNumber = null;
  let inTuneCents = resolveNonNegative(opts.inTuneCents, TUNER_IN_TUNE_CENTS);
  let silenceResetMs = resolveNonNegative(opts.silenceResetMs, TUNER_SILENCE_RESET_MS);
  let minClarity = resolveUnitInterval(opts.minClarity, DEFAULT_MIN_CLARITY);
  let smoothingAlpha = resolveSmoothingAlpha(opts.smoothingAlpha, DEFAULT_SMOOTHING_ALPHA);
  let medianWindow = resolveMedianWindow(opts.medianWindow, DEFAULT_MEDIAN_WINDOW);
  let maxDisplayCents = resolvePositive(opts.maxDisplayCents, DEFAULT_MAX_DISPLAY_CENTS);
  let snapSemitones = resolvePositive(opts.snapSemitones, DEFAULT_SNAP_SEMITONES);
  let stringHysteresis = resolveNonNegative(opts.stringHysteresis, DEFAULT_STRING_HYSTERESIS);
  let settledHoldMs = resolveNonNegative(opts.settledHoldMs, DEFAULT_SETTLED_HOLD_MS);
  let preferFlatOverride = typeof opts.preferFlat === 'boolean' ? opts.preferFlat : null;
  let enforcePresetRange = opts.enforcePresetRange !== false;

  if (opts.lockedStringNumber !== null && opts.lockedStringNumber !== undefined) {
    const initialSpec = getPresetStringByNumber(presetId, opts.lockedStringNumber, a4Freq);
    lockedStringNumber = initialSpec ? initialSpec.stringNumber : null;
  }

  let recentMidiFloats = [];
  let smoothedMidiFloat = null;
  let lastValidTimestampMs = null;
  let activeTargetStringNumber = null;
  let activeTargetMidi = null;
  let inTuneStartMs = null;
  let hasActiveResult = false;
  let isHeld = false;
  let lastResult = buildIdleResult({ presetId, a4Freq, lockedStringNumber });

  let onResultHandler = typeof opts.onResult === 'function' ? opts.onResult : null;
  let onResetHandler = typeof opts.onReset === 'function' ? opts.onReset : null;

  const cloneResult = (result) => ({
    ...result,
    target: result && result.target ? { ...result.target } : null
  });

  const makeIdle = (timestampMs = 0, silenceElapsedMs = 0) => buildIdleResult({
    presetId,
    a4Freq,
    lockedStringNumber,
    timestampMs,
    silenceElapsedMs
  });

  const clearTracking = () => {
    recentMidiFloats = [];
    smoothedMidiFloat = null;
    lastValidTimestampMs = null;
    activeTargetStringNumber = null;
    activeTargetMidi = null;
    inTuneStartMs = null;
    hasActiveResult = false;
    isHeld = false;
  };

  const reset = (reason = 'manual', resetOptions = {}) => {
    const shouldEmit = !(resetOptions && resetOptions.emit === false);
    const hadSignal = hasActiveResult || lastResult.hasSignal || isHeld;
    const timestampMs = Number.isFinite(Number(resetOptions && resetOptions.timestampMs))
      ? Number(resetOptions.timestampMs)
      : nowFn();
    const silenceElapsedMs = resolveNonNegative(
      resetOptions && resetOptions.silenceElapsedMs,
      0
    );

    clearTracking();
    lastResult = makeIdle(timestampMs, silenceElapsedMs);

    if (shouldEmit && (hadSignal || reason === 'manual')) {
      safeInvoke(onResetHandler, reason, cloneResult(lastResult));
      safeInvoke(onResultHandler, cloneResult(lastResult));
    }

    return cloneResult(lastResult);
  };

  const resolveTimestamp = (frame) => {
    if (frame && Number.isFinite(Number(frame.timestampMs))) {
      return Number(frame.timestampMs);
    }
    const candidate = Number(nowFn());
    return Number.isFinite(candidate) ? candidate : Date.now();
  };

  const isFrequencyInActiveRange = (freq) => {
    const numericFreq = Number(freq);
    if (!Number.isFinite(numericFreq) || numericFreq <= 0) return false;
    const preset = getTunerPreset(presetId);
    const range = (
      preset.mode === 'strings' &&
      lockedStringNumber === null &&
      enforcePresetRange
    )
      ? getPresetFrequencyRange(presetId, a4Freq)
      : { minFreq: TUNER_MIN_FREQ, maxFreq: TUNER_MAX_FREQ };
    return numericFreq >= range.minFreq && numericFreq <= range.maxFreq;
  };

  const handleSilence = (timestampMs, clarity = 0, rms = 0, db = -100) => {
    if (!hasActiveResult || lastValidTimestampMs === null) {
      return cloneResult(lastResult);
    }

    const elapsed = timestampMs - lastValidTimestampMs;
    if (elapsed < 0 || elapsed >= silenceResetMs) {
      return reset('silence', {
        emit: true,
        timestampMs,
        silenceElapsedMs: Math.max(0, elapsed)
      });
    }

    const transitionedToHold = !isHeld;
    isHeld = true;
    inTuneStartMs = null;

    const heldResult = {
      ...lastResult,
      signalActive: false,
      isHeld: true,
      settled: false,
      inTuneDurationMs: 0,
      clarity: roundTo(clarity, 3),
      rms: roundTo(rms, 5),
      db: roundTo(db, 1),
      silenceElapsedMs: Math.max(0, Math.round(elapsed)),
      timestampMs,
      target: lastResult.target ? { ...lastResult.target } : null
    };

    lastResult = heldResult;
    if (transitionedToHold) {
      safeInvoke(onResultHandler, cloneResult(heldResult));
    }
    return cloneResult(heldResult);
  };

  const checkSilence = (timestampMs = undefined) => {
    const now = Number.isFinite(Number(timestampMs)) ? Number(timestampMs) : nowFn();
    return handleSilence(now);
  };

  const smoothMidiFloat = (rawMidiFloat) => {
    recentMidiFloats.push(rawMidiFloat);
    if (recentMidiFloats.length > medianWindow) {
      recentMidiFloats.shift();
    }

    const candidate = recentMidiFloats.length === 1
      ? rawMidiFloat
      : computeMedian(recentMidiFloats);

    if (!Number.isFinite(candidate) || candidate < 0) {
      return rawMidiFloat;
    }

    if (
      smoothedMidiFloat === null ||
      Math.abs(candidate - smoothedMidiFloat) > snapSemitones
    ) {
      smoothedMidiFloat = candidate;
    } else {
      smoothedMidiFloat += (candidate - smoothedMidiFloat) * smoothingAlpha;
    }

    return smoothedMidiFloat;
  };

  const processFrame = (frame) => {
    const timestampMs = resolveTimestamp(frame);
    const hasFrame = frame && typeof frame === 'object';
    const rms = hasFrame && Number.isFinite(Number(frame.rms)) && Number(frame.rms) >= 0
      ? Number(frame.rms)
      : 0;
    const db = hasFrame && Number.isFinite(Number(frame.db)) ? Number(frame.db) : -100;
    const clarity = hasFrame && Number.isFinite(Number(frame.clarity))
      ? resolveUnitInterval(frame.clarity, 0)
      : 0;
    const freq = hasFrame ? Number(frame.freq) : -1;
    const gateOpen = !hasFrame || frame.gateOpen !== false;
    const flagValid = !hasFrame || frame.valid !== false;

    if (
      !hasFrame ||
      !flagValid ||
      !gateOpen ||
      clarity < minClarity ||
      !isFrequencyInActiveRange(freq)
    ) {
      return handleSilence(timestampMs, clarity, rms, db);
    }

    const rawMidiFloat = freqToMidiFloat(freq, a4Freq);
    if (!Number.isFinite(rawMidiFloat) || rawMidiFloat < 0) {
      return handleSilence(timestampMs, clarity, rms, db);
    }

    const filteredMidiFloat = smoothMidiFloat(rawMidiFloat);
    const filteredFreq = midiToFreq(filteredMidiFloat, a4Freq);

    const analyzed = analyzeTunerPitch(filteredFreq, {
      presetId,
      a4Freq,
      lockedStringNumber,
      inTuneCents,
      maxDisplayCents,
      minClarity,
      clarity,
      rms,
      db,
      timestampMs,
      preferFlatOverride,
      enforcePresetRange,
      prevStringNumber: activeTargetStringNumber,
      stringHysteresis
    });

    if (!analyzed.hasSignal) {
      return handleSilence(timestampMs, clarity, rms, db);
    }

    const targetChanged = (
      analyzed.targetMidi !== activeTargetMidi ||
      analyzed.stringNumber !== activeTargetStringNumber
    );

    if (targetChanged && recentMidiFloats.length > 1) {
      smoothedMidiFloat = filteredMidiFloat;
    }

    activeTargetMidi = analyzed.targetMidi;
    activeTargetStringNumber = analyzed.stringNumber;
    lastValidTimestampMs = timestampMs;
    hasActiveResult = true;
    isHeld = false;

    let inTuneDurationMs = 0;
    let settled = false;
    if (analyzed.inTune && !targetChanged) {
      if (inTuneStartMs === null) {
        inTuneStartMs = timestampMs;
      }
      inTuneDurationMs = Math.max(0, Math.round(timestampMs - inTuneStartMs));
      settled = inTuneDurationMs >= settledHoldMs;
    } else if (analyzed.inTune) {
      inTuneStartMs = timestampMs;
      inTuneDurationMs = 0;
      settled = settledHoldMs === 0;
    } else {
      inTuneStartMs = null;
    }

    const result = {
      ...analyzed,
      rawFreq: freq,
      settled,
      inTuneDurationMs
    };

    lastResult = result;
    safeInvoke(onResultHandler, cloneResult(result));
    return cloneResult(result);
  };

  const analyzeFreq = (freq, extra = {}) => {
    const meta = extra && typeof extra === 'object' ? extra : {};
    return processFrame({
      freq,
      clarity: meta.clarity !== undefined ? meta.clarity : 1,
      rms: meta.rms !== undefined ? meta.rms : 0,
      db: meta.db !== undefined ? meta.db : -20,
      gateOpen: meta.gateOpen !== false,
      valid: meta.valid !== false,
      timestampMs: meta.timestampMs !== undefined ? meta.timestampMs : nowFn()
    });
  };

  const setPreset = (nextPresetId, presetOptions = {}) => {
    const resolved = resolveTunerPresetId(nextPresetId);
    const changed = resolved !== presetId;
    presetId = resolved;
    const preset = getTunerPreset(presetId);

    if (preset.mode !== 'strings') {
      lockedStringNumber = null;
    } else if (lockedStringNumber !== null) {
      const spec = getPresetStringByNumber(presetId, lockedStringNumber, a4Freq);
      lockedStringNumber = spec ? spec.stringNumber : null;
    }

    if (changed || (presetOptions && presetOptions.reset)) {
      reset('preset_change', { emit: true });
    }
    return preset;
  };

  const setA4Freq = (nextA4Freq) => {
    const resolved = resolveA4Freq(nextA4Freq);
    if (resolved !== a4Freq) {
      a4Freq = resolved;
      reset('a4_change', { emit: true });
    }
    return a4Freq;
  };

  const setLockedString = (stringNumber) => {
    const preset = getTunerPreset(presetId);
    let nextLocked = null;

    if (
      preset.mode === 'strings' &&
      stringNumber !== null &&
      stringNumber !== undefined &&
      stringNumber !== ''
    ) {
      const spec = getPresetStringByNumber(presetId, stringNumber, a4Freq);
      nextLocked = spec ? spec.stringNumber : null;
    }

    if (nextLocked !== lockedStringNumber) {
      lockedStringNumber = nextLocked;
      reset('lock_change', { emit: true });
    }
    return lockedStringNumber;
  };

  const toggleLockedString = (stringNumber) => {
    const numeric = Number(stringNumber);
    if (Number.isFinite(numeric) && lockedStringNumber === Math.round(numeric)) {
      return setLockedString(null);
    }
    return setLockedString(stringNumber);
  };

  const configure = (patch = {}) => {
    if (!patch || typeof patch !== 'object') return getState();
    if (Object.prototype.hasOwnProperty.call(patch, 'inTuneCents')) {
      inTuneCents = resolveNonNegative(patch.inTuneCents, TUNER_IN_TUNE_CENTS);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'silenceResetMs')) {
      silenceResetMs = resolveNonNegative(patch.silenceResetMs, TUNER_SILENCE_RESET_MS);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'minClarity')) {
      minClarity = resolveUnitInterval(patch.minClarity, DEFAULT_MIN_CLARITY);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'smoothingAlpha')) {
      smoothingAlpha = resolveSmoothingAlpha(patch.smoothingAlpha, DEFAULT_SMOOTHING_ALPHA);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'medianWindow')) {
      medianWindow = resolveMedianWindow(patch.medianWindow, DEFAULT_MEDIAN_WINDOW);
      if (recentMidiFloats.length > medianWindow) {
        recentMidiFloats = recentMidiFloats.slice(recentMidiFloats.length - medianWindow);
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'maxDisplayCents')) {
      maxDisplayCents = resolvePositive(patch.maxDisplayCents, DEFAULT_MAX_DISPLAY_CENTS);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'snapSemitones')) {
      snapSemitones = resolvePositive(patch.snapSemitones, DEFAULT_SNAP_SEMITONES);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'stringHysteresis')) {
      stringHysteresis = resolveNonNegative(patch.stringHysteresis, DEFAULT_STRING_HYSTERESIS);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'settledHoldMs')) {
      settledHoldMs = resolveNonNegative(patch.settledHoldMs, DEFAULT_SETTLED_HOLD_MS);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'preferFlat')) {
      preferFlatOverride = typeof patch.preferFlat === 'boolean' ? patch.preferFlat : null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'enforcePresetRange')) {
      enforcePresetRange = patch.enforcePresetRange !== false;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'presetId')) {
      setPreset(patch.presetId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'a4Freq')) {
      setA4Freq(patch.a4Freq);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'lockedStringNumber')) {
      setLockedString(patch.lockedStringNumber);
    }
    return getState();
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onResult')) {
      onResultHandler = typeof callbacks.onResult === 'function' ? callbacks.onResult : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onReset')) {
      onResetHandler = typeof callbacks.onReset === 'function' ? callbacks.onReset : null;
    }
  };

  const getState = () => {
    const preset = getTunerPreset(presetId);
    return {
      presetId,
      instrument: preset.instrument,
      mode: preset.mode,
      a4Freq,
      lockedStringNumber,
      inTuneCents,
      silenceResetMs,
      minClarity,
      smoothingAlpha,
      medianWindow,
      maxDisplayCents,
      snapSemitones,
      stringHysteresis,
      settledHoldMs,
      preferFlat: preferFlatOverride !== null ? preferFlatOverride : Boolean(preset.preferFlat),
      enforcePresetRange,
      hasSignal: lastResult.hasSignal,
      signalActive: lastResult.signalActive,
      isHeld,
      lastResult: cloneResult(lastResult)
    };
  };

  const getResult = () => cloneResult(lastResult);

  const dispose = () => {
    clearTracking();
    lastResult = makeIdle(0, 0);
    onResultHandler = null;
    onResetHandler = null;
  };

  return Object.freeze({
    processFrame,
    analyzeFreq,
    checkSilence,
    setPreset,
    setA4Freq,
    setLockedString,
    toggleLockedString,
    configure,
    setCallbacks,
    getState,
    getResult,
    reset,
    dispose
  });
}

export const tunerAnalyzer = createTunerAnalyzer();

export const {
  processFrame,
  analyzeFreq,
  checkSilence,
  setPreset,
  setA4Freq,
  setLockedString,
  toggleLockedString,
  configure,
  setCallbacks,
  getState,
  getResult,
  reset,
  dispose
} = tunerAnalyzer;

export default tunerAnalyzer;
