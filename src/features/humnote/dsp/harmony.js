import {
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  getBeatDurationMs,
  getKeySignature,
  getTimeSignature,
  midiToPitchClass,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { formatChordSymbol } from '../data/chordCatalog.js';
import { noteToTicks } from '../score/noteModel.js';

export const KRUMHANSL_MAJOR_PROFILE = Object.freeze([
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88
]);

export const KRUMHANSL_MINOR_PROFILE = Object.freeze([
  6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17
]);

const createTemplate = (spec) => Object.freeze({
  id: spec.id,
  roman: spec.roman,
  offset: spec.offset,
  qualityId: spec.qualityId,
  degree: spec.degree,
  func: spec.func,
  intervals: Object.freeze(spec.intervals.slice()),
  prior: spec.prior,
  startPrior: spec.startPrior,
  isSecondary: Boolean(spec.isSecondary),
  isSeventh: Boolean(spec.isSeventh)
});

export const MAJOR_CHORD_TEMPLATES = Object.freeze([
  createTemplate({ id: 'I', roman: 'I', offset: 0, qualityId: 'maj', degree: 1, func: 'tonic', intervals: [0, 4, 7], prior: 0.28, startPrior: 0.56 }),
  createTemplate({ id: 'ii', roman: 'ii', offset: 2, qualityId: 'm', degree: 2, func: 'subdominant', intervals: [0, 3, 7], prior: 0.12, startPrior: 0.04 }),
  createTemplate({ id: 'iii', roman: 'iii', offset: 4, qualityId: 'm', degree: 3, func: 'tonic', intervals: [0, 3, 7], prior: 0.07, startPrior: 0.03 }),
  createTemplate({ id: 'IV', roman: 'IV', offset: 5, qualityId: 'maj', degree: 4, func: 'subdominant', intervals: [0, 4, 7], prior: 0.17, startPrior: 0.11 }),
  createTemplate({ id: 'V', roman: 'V', offset: 7, qualityId: 'maj', degree: 5, func: 'dominant', intervals: [0, 4, 7], prior: 0.16, startPrior: 0.07 }),
  createTemplate({ id: 'V7', roman: 'V7', offset: 7, qualityId: '7', degree: 5, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.12, startPrior: 0.03, isSeventh: true }),
  createTemplate({ id: 'vi', roman: 'vi', offset: 9, qualityId: 'm', degree: 6, func: 'tonic', intervals: [0, 3, 7], prior: 0.14, startPrior: 0.14 }),
  createTemplate({ id: 'vii', roman: 'vii°', offset: 11, qualityId: 'dim', degree: 7, func: 'dominant', intervals: [0, 3, 6], prior: 0.03, startPrior: 0.01 }),
  createTemplate({ id: 'V/vi', roman: 'V7/vi', offset: 4, qualityId: '7', degree: 3, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.025, startPrior: 0.005, isSecondary: true, isSeventh: true }),
  createTemplate({ id: 'V/ii', roman: 'V7/ii', offset: 9, qualityId: '7', degree: 6, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.02, startPrior: 0.004, isSecondary: true, isSeventh: true }),
  createTemplate({ id: 'V/V', roman: 'V7/V', offset: 2, qualityId: '7', degree: 2, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.025, startPrior: 0.005, isSecondary: true, isSeventh: true }),
  createTemplate({ id: 'iv', roman: 'iv', offset: 5, qualityId: 'm', degree: 4, func: 'subdominant', intervals: [0, 3, 7], prior: 0.02, startPrior: 0.004, isSecondary: true })
]);

export const MINOR_CHORD_TEMPLATES = Object.freeze([
  createTemplate({ id: 'i', roman: 'i', offset: 0, qualityId: 'm', degree: 1, func: 'tonic', intervals: [0, 3, 7], prior: 0.28, startPrior: 0.58 }),
  createTemplate({ id: 'ii', roman: 'ii°', offset: 2, qualityId: 'dim', degree: 2, func: 'subdominant', intervals: [0, 3, 6], prior: 0.04, startPrior: 0.01 }),
  createTemplate({ id: 'III', roman: 'III', offset: 3, qualityId: 'maj', degree: 3, func: 'tonic', intervals: [0, 4, 7], prior: 0.13, startPrior: 0.09 }),
  createTemplate({ id: 'iv', roman: 'iv', offset: 5, qualityId: 'm', degree: 4, func: 'subdominant', intervals: [0, 3, 7], prior: 0.16, startPrior: 0.09 }),
  createTemplate({ id: 'v', roman: 'v', offset: 7, qualityId: 'm', degree: 5, func: 'dominant', intervals: [0, 3, 7], prior: 0.09, startPrior: 0.03 }),
  createTemplate({ id: 'V', roman: 'V', offset: 7, qualityId: 'maj', degree: 5, func: 'dominant', intervals: [0, 4, 7], prior: 0.15, startPrior: 0.05 }),
  createTemplate({ id: 'V7', roman: 'V7', offset: 7, qualityId: '7', degree: 5, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.11, startPrior: 0.02, isSeventh: true }),
  createTemplate({ id: 'VI', roman: 'VI', offset: 8, qualityId: 'maj', degree: 6, func: 'subdominant', intervals: [0, 4, 7], prior: 0.13, startPrior: 0.08 }),
  createTemplate({ id: 'VII', roman: 'VII', offset: 10, qualityId: 'maj', degree: 7, func: 'subdominant', intervals: [0, 4, 7], prior: 0.12, startPrior: 0.05 }),
  createTemplate({ id: 'V/III', roman: 'V7/III', offset: 10, qualityId: '7', degree: 7, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.025, startPrior: 0.004, isSecondary: true, isSeventh: true }),
  createTemplate({ id: 'V/iv', roman: 'V7/iv', offset: 0, qualityId: '7', degree: 1, func: 'dominant', intervals: [0, 4, 7, 10], prior: 0.02, startPrior: 0.004, isSecondary: true, isSeventh: true })
]);

const MAJOR_TRANSITIONS = Object.freeze({
  I: Object.freeze({ I: 0.24, IV: 0.22, V: 0.18, V7: 0.09, vi: 0.14, ii: 0.07, iii: 0.03, vii: 0.01, 'V/vi': 0.01, 'V/ii': 0.01, 'V/V': 0.01, iv: 0.01 }),
  ii: Object.freeze({ ii: 0.14, V: 0.34, V7: 0.24, vii: 0.05, IV: 0.08, I: 0.08, vi: 0.04, 'V/V': 0.02, iii: 0.01 }),
  iii: Object.freeze({ iii: 0.12, vi: 0.36, IV: 0.24, ii: 0.1, V: 0.08, V7: 0.04, I: 0.04, 'V/ii': 0.02 }),
  IV: Object.freeze({ IV: 0.18, V: 0.26, V7: 0.14, I: 0.22, ii: 0.09, vi: 0.05, iv: 0.03, 'V/V': 0.02, vii: 0.01 }),
  V: Object.freeze({ V: 0.16, I: 0.48, vi: 0.16, V7: 0.06, IV: 0.08, iii: 0.02, ii: 0.02, 'V/vi': 0.01, vii: 0.01 }),
  V7: Object.freeze({ V7: 0.14, I: 0.54, vi: 0.16, IV: 0.06, V: 0.05, iii: 0.02, ii: 0.02, 'V/vi': 0.01 }),
  vi: Object.freeze({ vi: 0.16, IV: 0.28, ii: 0.2, V: 0.14, V7: 0.07, I: 0.07, iii: 0.04, 'V/ii': 0.02, 'V/V': 0.02 }),
  vii: Object.freeze({ vii: 0.1, I: 0.58, vi: 0.16, iii: 0.08, V7: 0.06, IV: 0.02 }),
  'V/vi': Object.freeze({ 'V/vi': 0.08, vi: 0.68, IV: 0.1, ii: 0.06, V: 0.04, I: 0.04 }),
  'V/ii': Object.freeze({ 'V/ii': 0.08, ii: 0.68, V: 0.1, V7: 0.06, IV: 0.04, I: 0.04 }),
  'V/V': Object.freeze({ 'V/V': 0.08, V: 0.44, V7: 0.34, I: 0.06, IV: 0.04, ii: 0.04 }),
  iv: Object.freeze({ iv: 0.12, I: 0.44, V: 0.2, V7: 0.14, ii: 0.05, vi: 0.05 })
});

const MINOR_TRANSITIONS = Object.freeze({
  i: Object.freeze({ i: 0.24, iv: 0.2, V: 0.14, V7: 0.09, VI: 0.12, VII: 0.11, III: 0.06, v: 0.03, ii: 0.02, 'V/iv': 0.01, 'V/III': 0.01 }),
  ii: Object.freeze({ ii: 0.12, V: 0.38, V7: 0.28, v: 0.08, i: 0.08, VI: 0.04, iv: 0.02 }),
  III: Object.freeze({ III: 0.14, VI: 0.3, iv: 0.2, VII: 0.16, i: 0.1, V: 0.05, ii: 0.03, 'V/iv': 0.02 }),
  iv: Object.freeze({ iv: 0.18, V: 0.24, V7: 0.15, i: 0.2, VII: 0.08, VI: 0.06, v: 0.05, ii: 0.04 }),
  v: Object.freeze({ v: 0.14, i: 0.36, VI: 0.18, iv: 0.16, VII: 0.1, III: 0.04, V: 0.02 }),
  V: Object.freeze({ V: 0.14, i: 0.56, VI: 0.15, V7: 0.06, iv: 0.04, VII: 0.03, III: 0.02 }),
  V7: Object.freeze({ V7: 0.12, i: 0.6, VI: 0.16, V: 0.05, iv: 0.03, VII: 0.02, III: 0.02 }),
  VI: Object.freeze({ VI: 0.16, iv: 0.2, ii: 0.08, VII: 0.2, V: 0.13, V7: 0.07, III: 0.09, i: 0.07 }),
  VII: Object.freeze({ VII: 0.14, III: 0.32, i: 0.28, VI: 0.12, iv: 0.06, V: 0.04, v: 0.04 }),
  'V/III': Object.freeze({ 'V/III': 0.08, III: 0.66, VI: 0.1, i: 0.08, VII: 0.04, iv: 0.04 }),
  'V/iv': Object.freeze({ 'V/iv': 0.08, iv: 0.66, i: 0.1, V: 0.06, VI: 0.06, VII: 0.04 })
});

const HALF_BAR_SLOT_PATTERNS = Object.freeze({
  '4/4': Object.freeze([0, 2]),
  '3/4': Object.freeze([0, 2]),
  '2/4': Object.freeze([0, 1]),
  '2/2': Object.freeze([0, 1]),
  '6/8': Object.freeze([0, 3]),
  '9/8': Object.freeze([0, 3, 6]),
  '12/8': Object.freeze([0, 3, 6, 9]),
  '5/4': Object.freeze([0, 3]),
  '7/8': Object.freeze([0, 4])
});

const DEFAULT_FALLBACK_KEY_SIG = getKeySignature(0);

export const DEFAULT_KEY_RESULT = Object.freeze({
  keySemitones: 0,
  relativeMajorKey: 0,
  rootPc: 0,
  mode: 'major',
  name: DEFAULT_FALLBACK_KEY_SIG.name,
  label: DEFAULT_FALLBACK_KEY_SIG.name,
  majorKeyName: DEFAULT_FALLBACK_KEY_SIG.name,
  preferFlat: false,
  fifths: 0,
  keySignature: DEFAULT_FALLBACK_KEY_SIG,
  correlation: 0,
  confidence: 0,
  usedFallback: true
});

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const extractPitchMidi = (item) => {
  if (!item || typeof item !== 'object') return null;
  if (item.isRest || item.voiced === false) return null;
  const candidates = [item.midi, item.smoothedMidi, item.midiFloat, item.rawMidiFloat, item.hmmMidi];
  for (let i = 0; i < candidates.length; i += 1) {
    const raw = candidates[i];
    if (raw === null || raw === undefined) continue;
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric > 0) {
      return Math.round(numeric);
    }
  }
  return null;
};

const extractItemWeight = (item, useConfidence) => {
  let weight = 1;
  if (Number.isFinite(Number(item.durationMs)) && Number(item.durationMs) > 0) {
    weight = Number(item.durationMs);
  } else if (Number.isFinite(Number(item.ticks)) && Number(item.ticks) > 0) {
    weight = Number(item.ticks);
  } else if (
    (Number.isFinite(Number(item.baseBeats)) && Number(item.baseBeats) > 0) ||
    (Number.isFinite(Number(item.beats)) && Number(item.beats) > 0) ||
    (Number.isFinite(Number(item.duration)) && Number(item.duration) > 0)
  ) {
    weight = noteToTicks(item);
  } else if (
    Number.isFinite(Number(item.startMs)) &&
    Number.isFinite(Number(item.endMs)) &&
    Number(item.endMs) > Number(item.startMs)
  ) {
    weight = Number(item.endMs) - Number(item.startMs);
  }

  if (useConfidence && Number.isFinite(Number(item.confidence))) {
    weight *= clampNumber(Number(item.confidence), 0.2, 1);
  }
  return weight;
};

const isDspSegmentInput = (items) => {
  if (!Array.isArray(items) || items.length === 0) return false;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || typeof item !== 'object') continue;
    if (Number.isFinite(Number(item.durationMs)) || (Number.isFinite(Number(item.startMs)) && Number.isFinite(Number(item.endMs)))) {
      return true;
    }
    if (Number.isFinite(Number(item.ticks)) || Number.isFinite(Number(item.baseBeats))) {
      return false;
    }
  }
  return false;
};

const computePearsonCorrelation = (weights, profile, rootShift) => {
  let sumX = 0;
  let sumY = 0;
  for (let pc = 0; pc < 12; pc += 1) {
    sumX += weights[pc];
    sumY += profile[normalizePitchClass(pc - rootShift)];
  }
  const meanX = sumX / 12;
  const meanY = sumY / 12;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let pc = 0; pc < 12; pc += 1) {
    const dx = weights[pc] - meanX;
    const dy = profile[normalizePitchClass(pc - rootShift)] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (!Number.isFinite(denom) || denom <= 1e-12) return 0;
  return clampNumber(num / denom, -1, 1);
};

const formatKeyName = (rootPc, mode, preferFlat) => (
  formatChordSymbol(rootPc, mode === 'minor' ? 'm' : 'maj', null, { preferFlat })
);

const buildFallbackKeyResult = (options = {}, profile = null) => {
  const mode = options.fallbackMode === 'minor' ? 'minor' : 'major';
  const rawFallback = normalizePitchClass(options.fallbackKey ?? 0);
  const relativeMajorKey = mode === 'minor' ? normalizePitchClass(rawFallback + 3) : rawFallback;
  const rootPc = mode === 'minor' ? rawFallback : relativeMajorKey;
  const keySignature = getKeySignature(relativeMajorKey);
  const preferFlat = typeof options.preferFlat === 'boolean'
    ? options.preferFlat
    : keySignature.type === 'flat';
  const name = formatKeyName(rootPc, mode, preferFlat);
  return {
    keySemitones: relativeMajorKey,
    relativeMajorKey,
    rootPc,
    mode,
    name,
    label: name,
    majorKeyName: keySignature.name,
    preferFlat,
    fifths: keySignature.fifths,
    keySignature,
    correlation: 0,
    confidence: 0,
    usedFallback: true,
    pitchClassProfile: profile ? Array.from(profile) : new Array(12).fill(0),
    scores: []
  };
};

export function buildPitchClassProfile(input, options = {}) {
  const weights = new Float64Array(12);
  const opts = options && typeof options === 'object' ? options : {};
  const useConfidence = opts.useConfidence !== false;
  let totalWeight = 0;
  let noteCount = 0;
  let firstPc = -1;
  let lastPc = -1;

  if (!Array.isArray(input) || input.length === 0) {
    return {
      weights: Array.from(weights),
      totalWeight: 0,
      noteCount: 0,
      firstPc: -1,
      lastPc: -1
    };
  }

  for (let i = 0; i < input.length; i += 1) {
    const item = input[i];
    const midi = extractPitchMidi(item);
    if (midi === null) continue;
    const weight = extractItemWeight(item, useConfidence);
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const pc = midiToPitchClass(midi);
    weights[pc] += weight;
    totalWeight += weight;
    noteCount += 1;
    if (firstPc < 0) firstPc = pc;
    lastPc = pc;
  }

  if (opts.normalize && totalWeight > 0) {
    const inv = 1 / totalWeight;
    for (let pc = 0; pc < 12; pc += 1) {
      weights[pc] *= inv;
    }
  }

  return {
    weights: Array.from(weights),
    totalWeight,
    noteCount,
    firstPc,
    lastPc
  };
}

export function detectKeyKrumhansl(input, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const allowMinor = opts.allowMinor !== false;
  const preferMajorOnTie = opts.preferMajorOnTie !== false;
  const majorBias = Number.isFinite(Number(opts.majorBias)) ? Number(opts.majorBias) : 0.02;
  const endingNoteBonus = toNonNegativeNumber(opts.endingNoteBonus, 0.06);
  const startingNoteBonus = toNonNegativeNumber(opts.startingNoteBonus, 0.02);
  const minTotalWeight = toNonNegativeNumber(opts.minTotalWeight, 0);
  const minNotes = Math.max(1, Math.floor(Number(opts.minNotes) || 1));

  const profileData = (
    input &&
    !Array.isArray(input) &&
    Array.isArray(input.weights) &&
    input.weights.length === 12
  )
    ? input
    : (Array.isArray(input) && input.length === 12 && typeof input[0] === 'number'
      ? {
        weights: input.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)),
        totalWeight: input.reduce((sum, v) => sum + (Number.isFinite(v) && v > 0 ? v : 0), 0),
        noteCount: input.filter((v) => Number.isFinite(v) && v > 0).length,
        firstPc: -1,
        lastPc: -1
      }
      : buildPitchClassProfile(input, { useConfidence: opts.useConfidence }));

  const { weights, totalWeight, noteCount, firstPc, lastPc } = profileData;

  if (totalWeight <= minTotalWeight || noteCount < minNotes) {
    return buildFallbackKeyResult(opts, weights);
  }

  let activePcs = 0;
  let dominantPc = 0;
  let maxPcWeight = -1;
  for (let pc = 0; pc < 12; pc += 1) {
    if (weights[pc] > 0) activePcs += 1;
    if (weights[pc] > maxPcWeight) {
      maxPcWeight = weights[pc];
      dominantPc = pc;
    }
  }

  if (activePcs === 1) {
    const mode = opts.fallbackMode === 'minor' ? 'minor' : 'major';
    const relativeMajorKey = mode === 'minor' ? normalizePitchClass(dominantPc + 3) : dominantPc;
    const keySignature = getKeySignature(relativeMajorKey);
    const preferFlat = typeof opts.preferFlat === 'boolean'
      ? opts.preferFlat
      : keySignature.type === 'flat';
    const name = formatKeyName(dominantPc, mode, preferFlat);
    return {
      keySemitones: relativeMajorKey,
      relativeMajorKey,
      rootPc: dominantPc,
      mode,
      name,
      label: name,
      majorKeyName: keySignature.name,
      preferFlat,
      fifths: keySignature.fifths,
      keySignature,
      correlation: 0,
      confidence: 0.25,
      usedFallback: false,
      pitchClassProfile: weights.slice(),
      scores: []
    };
  }

  const candidates = [];
  const modes = allowMinor ? ['major', 'minor'] : ['major'];

  for (let m = 0; m < modes.length; m += 1) {
    const mode = modes[m];
    const template = mode === 'major' ? KRUMHANSL_MAJOR_PROFILE : KRUMHANSL_MINOR_PROFILE;

    for (let rootPc = 0; rootPc < 12; rootPc += 1) {
      const rawCorrelation = computePearsonCorrelation(weights, template, rootPc);
      let score = rawCorrelation;

      if (mode === 'major') {
        score += majorBias;
      }
      if (lastPc === rootPc) {
        score += endingNoteBonus;
      } else if (lastPc === normalizePitchClass(rootPc + 7)) {
        score += endingNoteBonus * 0.25;
      }
      if (firstPc === rootPc) {
        score += startingNoteBonus;
      } else if (firstPc === normalizePitchClass(rootPc + 7)) {
        score += startingNoteBonus * 0.5;
      }

      const relativeMajorKey = mode === 'major' ? rootPc : normalizePitchClass(rootPc + 3);
      const keySignature = getKeySignature(relativeMajorKey);
      const preferFlat = keySignature.type === 'flat';

      candidates.push({
        rootPc,
        mode,
        relativeMajorKey,
        keySemitones: relativeMajorKey,
        name: formatKeyName(rootPc, mode, preferFlat),
        majorKeyName: keySignature.name,
        preferFlat,
        fifths: keySignature.fifths,
        rawCorrelation,
        score
      });
    }
  }

  candidates.sort((a, b) => {
    const diff = b.score - a.score;
    if (Math.abs(diff) > 1e-6) return diff;
    if (preferMajorOnTie && a.mode !== b.mode) {
      return a.mode === 'major' ? -1 : 1;
    }
    return b.rawCorrelation - a.rawCorrelation;
  });

  const best = candidates[0];
  let runnerUpScore = -1;
  for (let i = 1; i < candidates.length; i += 1) {
    if (candidates[i].relativeMajorKey !== best.relativeMajorKey || candidates[i].mode !== best.mode) {
      runnerUpScore = candidates[i].score;
      break;
    }
  }

  const margin = runnerUpScore > -1 ? Math.max(0, best.score - runnerUpScore) : 0;
  const corrStrength = Math.max(0, best.rawCorrelation);
  const confidence = clampNumber(0.65 * corrStrength + 0.35 * clampNumber(margin / 0.25, 0, 1), 0, 1);
  const keySignature = getKeySignature(best.relativeMajorKey);
  const preferFlat = typeof opts.preferFlat === 'boolean' ? opts.preferFlat : best.preferFlat;
  const name = formatKeyName(best.rootPc, best.mode, preferFlat);

  return {
    keySemitones: best.relativeMajorKey,
    relativeMajorKey: best.relativeMajorKey,
    rootPc: best.rootPc,
    mode: best.mode,
    name,
    label: name,
    majorKeyName: keySignature.name,
    preferFlat,
    fifths: keySignature.fifths,
    keySignature,
    correlation: best.rawCorrelation,
    confidence,
    usedFallback: false,
    pitchClassProfile: weights.slice(),
    scores: candidates
  };
}

export const estimateKeySignature = detectKeyKrumhansl;

const resolveKeyInfo = (input, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const explicitKey = opts.keyInfo ?? opts.key;

  if (explicitKey && typeof explicitKey === 'object') {
    const mode = explicitKey.mode === 'minor' ? 'minor' : 'major';
    const hasRoot = Number.isFinite(Number(explicitKey.rootPc));
    const hasRel = Number.isFinite(Number(explicitKey.relativeMajorKey ?? explicitKey.keySemitones));
    const rootPc = hasRoot
      ? normalizePitchClass(explicitKey.rootPc)
      : (hasRel
        ? normalizePitchClass(Number(explicitKey.relativeMajorKey ?? explicitKey.keySemitones) - (mode === 'minor' ? 3 : 0))
        : 0);
    const relativeMajorKey = hasRel
      ? normalizePitchClass(explicitKey.relativeMajorKey ?? explicitKey.keySemitones)
      : (mode === 'minor' ? normalizePitchClass(rootPc + 3) : rootPc);
    const keySignature = getKeySignature(relativeMajorKey);
    const preferFlat = typeof opts.preferFlat === 'boolean'
      ? opts.preferFlat
      : (typeof explicitKey.preferFlat === 'boolean' ? explicitKey.preferFlat : keySignature.type === 'flat');
    const name = formatKeyName(rootPc, mode, preferFlat);
    return {
      ...explicitKey,
      keySemitones: relativeMajorKey,
      relativeMajorKey,
      rootPc,
      mode,
      name,
      label: name,
      majorKeyName: keySignature.name,
      preferFlat,
      fifths: keySignature.fifths,
      keySignature
    };
  }

  const numericKey = explicitKey !== undefined && explicitKey !== null
    ? Number(explicitKey)
    : (opts.keySemitones !== undefined
      ? Number(opts.keySemitones)
      : (opts.transposeSemitones !== undefined ? Number(opts.transposeSemitones) : NaN));

  if (Number.isFinite(numericKey)) {
    const mode = opts.mode === 'minor' ? 'minor' : 'major';
    const normalized = normalizePitchClass(numericKey);
    const relativeMajorKey = mode === 'minor' && opts.keyIsRoot ? normalizePitchClass(normalized + 3) : normalized;
    const rootPc = mode === 'minor' ? normalizePitchClass(relativeMajorKey - 3) : relativeMajorKey;
    const keySignature = getKeySignature(relativeMajorKey);
    const preferFlat = typeof opts.preferFlat === 'boolean' ? opts.preferFlat : keySignature.type === 'flat';
    const name = formatKeyName(rootPc, mode, preferFlat);
    return {
      keySemitones: relativeMajorKey,
      relativeMajorKey,
      rootPc,
      mode,
      name,
      label: name,
      majorKeyName: keySignature.name,
      preferFlat,
      fifths: keySignature.fifths,
      keySignature,
      correlation: 0,
      confidence: 1,
      usedFallback: false,
      pitchClassProfile: new Array(12).fill(0),
      scores: []
    };
  }

  return detectKeyKrumhansl(input, opts);
};

export function buildChordCatalogForKey(keyInfo, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const info = keyInfo && typeof keyInfo === 'object' ? keyInfo : DEFAULT_KEY_RESULT;
  const mode = info.mode === 'minor' ? 'minor' : 'major';
  const rootPc = Number.isFinite(Number(info.rootPc))
    ? normalizePitchClass(info.rootPc)
    : (mode === 'minor'
      ? normalizePitchClass(Number(info.relativeMajorKey ?? info.keySemitones ?? 0) - 3)
      : normalizePitchClass(info.relativeMajorKey ?? info.keySemitones ?? 0));
  const relativeMajorKey = mode === 'minor' ? normalizePitchClass(rootPc + 3) : rootPc;
  const keySignature = getKeySignature(relativeMajorKey);
  const preferFlat = typeof opts.preferFlat === 'boolean'
    ? opts.preferFlat
    : (typeof info.preferFlat === 'boolean' ? info.preferFlat : keySignature.type === 'flat');
  const ascii = Boolean(opts.ascii);
  const includeSeventh = opts.includeSeventh !== false;
  const includeSecondary = opts.includeSecondary !== false;
  const templates = mode === 'minor' ? MINOR_CHORD_TEMPLATES : MAJOR_CHORD_TEMPLATES;

  const catalog = [];
  for (let i = 0; i < templates.length; i += 1) {
    const tpl = templates[i];
    if (!includeSeventh && tpl.isSeventh && !tpl.isSecondary) continue;
    if (!includeSecondary && tpl.isSecondary) continue;
    const chordRootPc = normalizePitchClass(rootPc + tpl.offset);
    const pitchClasses = Array.from(new Set(tpl.intervals.map((iv) => normalizePitchClass(chordRootPc + iv))));
    const triadPitchClasses = Array.from(new Set(tpl.intervals.slice(0, 3).map((iv) => normalizePitchClass(chordRootPc + iv))));
    const chordToneSet = new Set(pitchClasses);
    const intervalSet = new Set(tpl.intervals.map((iv) => normalizePitchClass(iv)));
    const thirdPc = intervalSet.has(4)
      ? normalizePitchClass(chordRootPc + 4)
      : (intervalSet.has(3) ? normalizePitchClass(chordRootPc + 3) : -1);
    const fifthPc = intervalSet.has(7)
      ? normalizePitchClass(chordRootPc + 7)
      : (intervalSet.has(6) ? normalizePitchClass(chordRootPc + 6) : -1);
    const seventhPc = intervalSet.has(10)
      ? normalizePitchClass(chordRootPc + 10)
      : (intervalSet.has(11) ? normalizePitchClass(chordRootPc + 11) : -1);
    const symbol = formatChordSymbol(chordRootPc, tpl.qualityId, null, { preferFlat, ascii });

    catalog.push({
      id: tpl.id,
      roman: tpl.roman,
      rootPc: chordRootPc,
      qualityId: tpl.qualityId,
      symbol,
      degree: tpl.degree,
      func: tpl.func,
      intervals: tpl.intervals,
      intervalSet,
      pitchClasses,
      triadPitchClasses,
      chordToneSet,
      thirdPc,
      fifthPc,
      seventhPc,
      priorProb: tpl.prior,
      startPrior: tpl.startPrior,
      isSecondary: tpl.isSecondary,
      isSeventh: tpl.isSeventh
    });
  }

  return catalog;
}

export function getChordSlotPositions(timeSignature = DEFAULT_TIME_SIGNATURE, resolution = 'auto') {
  const ts = getTimeSignature(timeSignature);
  if (resolution === 'bar') return [0];
  if (resolution === 'beat') {
    const slots = new Array(ts.beats);
    for (let i = 0; i < ts.beats; i += 1) slots[i] = i;
    return slots;
  }
  if (resolution === 'half_bar') {
    const pattern = HALF_BAR_SLOT_PATTERNS[ts.id];
    if (pattern) return Array.from(pattern);
    return ts.beats >= 4 ? [0, Math.floor(ts.beats / 2)] : [0];
  }
  if (ts.id === '2/4' || ts.id === '3/4') {
    return [0];
  }
  const autoPattern = HALF_BAR_SLOT_PATTERNS[ts.id];
  if (autoPattern) return Array.from(autoPattern);
  return ts.beats >= 4 ? [0, Math.floor(ts.beats / 2)] : [0];
}

const buildTimedSpans = (input, ts, bpm, alignToStart, useConfidence) => {
  const spans = [];
  if (!Array.isArray(input) || input.length === 0) {
    return { spans, totalTicks: 0 };
  }

  const slotTicks = ts.ticksPerBar / ts.beats;
  const beatMs = getBeatDurationMs(bpm, ts);
  const ticksPerMs = beatMs > 0 ? slotTicks / beatMs : TICKS_PER_QUARTER / 600;
  const useMsTiming = isDspSegmentInput(input);

  let originMs = 0;
  if (useMsTiming && alignToStart) {
    for (let i = 0; i < input.length; i += 1) {
      const seg = input[i];
      if (!seg || typeof seg !== 'object') continue;
      if (seg.isRest) continue;
      if (Number.isFinite(Number(seg.startMs))) {
        originMs = Math.max(0, Number(seg.startMs));
      }
      break;
    }
  }

  let cursorTicks = 0;
  let totalTicks = 0;

  for (let i = 0; i < input.length; i += 1) {
    const item = input[i];
    if (!item || typeof item !== 'object') continue;

    let startTick = cursorTicks;
    let durationTicks = 0;

    if (useMsTiming) {
      const rawDurMs = Number.isFinite(Number(item.durationMs)) && Number(item.durationMs) >= 0
        ? Number(item.durationMs)
        : (Number.isFinite(Number(item.startMs)) && Number.isFinite(Number(item.endMs))
          ? Math.max(0, Number(item.endMs) - Number(item.startMs))
          : 0);
      const rawStartMs = Number.isFinite(Number(item.startMs))
        ? Math.max(0, Number(item.startMs) - originMs)
        : cursorTicks / ticksPerMs;
      startTick = Math.max(0, rawStartMs * ticksPerMs);
      durationTicks = rawDurMs * ticksPerMs;
      cursorTicks = Math.max(cursorTicks, startTick + durationTicks);
    } else {
      durationTicks = noteToTicks(item);
      startTick = cursorTicks;
      cursorTicks += durationTicks;
    }

    const endTick = startTick + durationTicks;
    if (endTick > totalTicks) totalTicks = endTick;

    const midi = extractPitchMidi(item);
    if (midi === null || durationTicks <= 0) continue;

    const conf = useConfidence && Number.isFinite(Number(item.confidence))
      ? clampNumber(Number(item.confidence), 0.2, 1)
      : 1;

    spans.push({
      midi,
      pc: midiToPitchClass(midi),
      startTick,
      endTick,
      durationTicks,
      confidence: conf
    });
  }

  return { spans, totalTicks };
};

export function buildHarmonicWindows(input, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ts = getTimeSignature(opts.timeSignature || DEFAULT_TIME_SIGNATURE);
  const bpm = toPositiveNumber(opts.bpm, DEFAULT_BPM);
  const resolution = opts.resolution || 'auto';
  const slotPositions = getChordSlotPositions(ts.id, resolution);
  const slotTicks = ts.ticksPerBar / ts.beats;
  const alignToStart = opts.alignToStart !== false;
  const useConfidence = opts.useConfidence !== false;

  const { spans, totalTicks } = buildTimedSpans(input, ts, bpm, alignToStart, useConfidence);
  if (spans.length === 0 || totalTicks <= 0) {
    return [];
  }

  const barCount = Math.max(1, Math.ceil(totalTicks / ts.ticksPerBar - 1e-6));
  const windows = [];

  for (let barIdx = 0; barIdx < barCount; barIdx += 1) {
    const barStart = barIdx * ts.ticksPerBar;
    for (let k = 0; k < slotPositions.length; k += 1) {
      const slotIdx = slotPositions[k];
      const nextSlotIdx = k + 1 < slotPositions.length ? slotPositions[k + 1] : ts.beats;
      const winStart = barStart + slotIdx * slotTicks;
      const winEnd = barStart + nextSlotIdx * slotTicks;
      const winLen = Math.max(1, winEnd - winStart);
      const weights = new Float64Array(12);
      const strongWeights = new Float64Array(12);
      let totalWeight = 0;
      let strongTotal = 0;
      let firstPc = -1;
      let lastPc = -1;
      let earliestStart = Infinity;

      for (let i = 0; i < spans.length; i += 1) {
        const sp = spans[i];
        if (sp.endTick <= winStart || sp.startTick >= winEnd) continue;
        const overlap = Math.min(sp.endTick, winEnd) - Math.max(sp.startTick, winStart);
        if (overlap <= 0) continue;
        const w = overlap * sp.confidence;
        weights[sp.pc] += w;
        totalWeight += w;

        const isOnsetInside = sp.startTick >= winStart && sp.startTick < winStart + Math.min(slotTicks, winLen * 0.5);
        const isFirstOverlap = sp.startTick <= winStart && sp.endTick > winStart;
        if (isOnsetInside) {
          strongWeights[sp.pc] += w * 1.2;
          strongTotal += w * 1.2;
        } else if (isFirstOverlap) {
          strongWeights[sp.pc] += w * 0.65;
          strongTotal += w * 0.65;
        }

        if (sp.startTick < earliestStart) {
          earliestStart = sp.startTick;
          firstPc = sp.pc;
        }
        lastPc = sp.pc;
      }

      windows.push({
        barIdx,
        slotIdx,
        startTick: winStart,
        endTick: winEnd,
        weights: Array.from(weights),
        strongWeights: Array.from(strongWeights),
        totalWeight,
        strongTotal,
        firstPc,
        lastPc,
        hasNotes: totalWeight > 0
      });
    }
  }

  return windows;
}

const isPitchClassClashWithChord = (pc, chord) => {
  const interval = normalizePitchClass(pc - chord.rootPc);
  const rel = chord.intervalSet;

  if ((rel.has(4) && interval === 3) || (rel.has(3) && interval === 4)) {
    return true;
  }
  if ((rel.has(10) && interval === 11) || (rel.has(11) && interval === 10)) {
    return true;
  }
  if (rel.has(5) && !rel.has(4) && !rel.has(3) && interval === 4) {
    return true;
  }
  if ((rel.has(8) && interval === 7) || (rel.has(6) && interval === 7)) {
    return true;
  }
  for (let i = 0; i < chord.pitchClasses.length; i += 1) {
    if (pc === normalizePitchClass(chord.pitchClasses[i] + 1)) {
      return true;
    }
  }
  return false;
};

const computeChordWindowFit = (win, chord) => {
  if (!win || win.totalWeight <= 0) {
    return { score: 0, chordToneRatio: 0, clashRatio: 0 };
  }
  const invTotal = 1 / win.totalWeight;
  let chordToneMass = 0;
  let rootMass = 0;
  let thirdMass = 0;
  let seventhMass = 0;
  let clashMass = 0;
  let tensionMass = 0;

  for (let pc = 0; pc < 12; pc += 1) {
    const rawW = win.weights[pc];
    if (rawW <= 0) continue;
    const w = rawW * invTotal;
    if (chord.chordToneSet.has(pc)) {
      chordToneMass += w;
      if (pc === chord.rootPc) rootMass += w;
      else if (pc === chord.thirdPc) thirdMass += w;
      else if (pc === chord.seventhPc) seventhMass += w;
    } else if (isPitchClassClashWithChord(pc, chord)) {
      clashMass += w;
    } else {
      tensionMass += w;
    }
  }

  let strongToneRatio = 0;
  if (win.strongTotal > 0) {
    let strongMatch = 0;
    for (let pc = 0; pc < 12; pc += 1) {
      const sw = win.strongWeights[pc];
      if (sw <= 0) continue;
      if (chord.chordToneSet.has(pc)) {
        strongMatch += pc === chord.rootPc ? sw * 1.15 : sw;
      }
    }
    strongToneRatio = Math.min(1.15, strongMatch / win.strongTotal);
  }

  let score =
    chordToneMass * 2.4 +
    rootMass * 0.7 +
    thirdMass * 0.35 +
    seventhMass * 0.45 +
    tensionMass * 0.25 +
    strongToneRatio * 1.1 -
    clashMass * 2.6;

  if (chord.isSeventh && seventhMass < 0.05) {
    score -= 0.22;
  }
  if (chord.isSecondary) {
    score -= 0.35;
  }
  if (chord.qualityId === 'dim') {
    score -= 0.35;
  }

  return {
    score,
    chordToneRatio: chordToneMass,
    clashRatio: clashMass
  };
};

const buildTransitionLogMatrix = (catalog, mode, changePenalty) => {
  const n = catalog.length;
  const table = mode === 'minor' ? MINOR_TRANSITIONS : MAJOR_TRANSITIONS;
  const logMatrix = new Float64Array(n * n);

  for (let from = 0; from < n; from += 1) {
    const rowMap = table[catalog[from].id] || {};
    let rowSum = 0;
    for (let to = 0; to < n; to += 1) {
      const p = Number.isFinite(rowMap[catalog[to].id]) ? rowMap[catalog[to].id] : 0.015;
      rowSum += p;
    }
    const invSum = rowSum > 0 ? 1 / rowSum : 1 / n;
    for (let to = 0; to < n; to += 1) {
      const rawP = Number.isFinite(rowMap[catalog[to].id]) ? rowMap[catalog[to].id] : 0.015;
      const prob = Math.max(1e-4, rawP * invSum);
      const stayAdjust = from === to ? 0 : -changePenalty;
      logMatrix[to * n + from] = Math.log(prob) + stayAdjust;
    }
  }

  return logMatrix;
};

export function suggestChordsHMM(input, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ts = getTimeSignature(opts.timeSignature || DEFAULT_TIME_SIGNATURE);
  const bpm = toPositiveNumber(opts.bpm, DEFAULT_BPM);
  const resolution = opts.resolution || 'auto';
  const key = resolveKeyInfo(input, opts);
  const catalog = buildChordCatalogForKey(key, opts);
  const windows = buildHarmonicWindows(input, {
    ...opts,
    timeSignature: ts.id,
    bpm,
    resolution
  });

  if (windows.length === 0 || catalog.length === 0) {
    return {
      key,
      keySemitones: key.relativeMajorKey,
      preferFlat: key.preferFlat,
      timeSignature: ts.id,
      resolution,
      barCount: 0,
      measureChords: {},
      chordSequence: [],
      windows: [],
      confidence: 0
    };
  }

  const changePenalty = toNonNegativeNumber(opts.changePenalty, 0.78);
  const endingTonicBonus = toNonNegativeNumber(opts.endingTonicBonus, 0.45);
  const priorWeight = toNonNegativeNumber(opts.priorWeight, 0.28);
  const minWindowWeight = toNonNegativeNumber(opts.minWindowWeight, 0);
  const repeatChordEachBar = opts.repeatChordEachBar !== false;
  const emitRepeatedChords = Boolean(opts.emitRepeatedChords);

  const numWin = windows.length;
  const numStates = catalog.length;
  const logTrans = buildTransitionLogMatrix(catalog, key.mode, changePenalty);
  const backpointers = new Int16Array(numWin * numStates);
  const fitCache = new Array(numWin);

  let prev = new Float64Array(numStates);
  let curr = new Float64Array(numStates);

  let maxScore = -Infinity;
  fitCache[0] = new Array(numStates);
  for (let s = 0; s < numStates; s += 1) {
    const chord = catalog[s];
    const fit = computeChordWindowFit(windows[0], chord);
    fitCache[0][s] = fit;
    const score =
      Math.log(Math.max(1e-4, chord.startPrior)) +
      Math.log(Math.max(1e-4, chord.priorProb)) * priorWeight +
      fit.score;
    prev[s] = score;
    if (score > maxScore) maxScore = score;
  }
  for (let s = 0; s < numStates; s += 1) {
    prev[s] -= maxScore;
  }

  let lastActiveWin = windows[0].totalWeight > minWindowWeight ? 0 : -1;

  for (let t = 1; t < numWin; t += 1) {
    const win = windows[t];
    const isSilent = win.totalWeight <= minWindowWeight;
    if (!isSilent) lastActiveWin = t;

    fitCache[t] = new Array(numStates);
    const bpOffset = t * numStates;
    maxScore = -Infinity;

    for (let to = 0; to < numStates; to += 1) {
      const chord = catalog[to];
      const fit = isSilent ? { score: 0, chordToneRatio: 0, clashRatio: 0 } : computeChordWindowFit(win, chord);
      fitCache[t][to] = fit;
      const trOffset = to * numStates;

      let bestFrom = 0;
      let bestScore = -Infinity;

      for (let from = 0; from < numStates; from += 1) {
        const transScore = isSilent
          ? (from === to ? 0 : -10)
          : logTrans[trOffset + from];
        const candidateScore = prev[from] + transScore;
        if (candidateScore > bestScore) {
          bestScore = candidateScore;
          bestFrom = from;
        }
      }

      const emitScore = isSilent
        ? 0
        : fit.score + Math.log(Math.max(1e-4, chord.priorProb)) * priorWeight;
      const total = bestScore + emitScore;
      curr[to] = total;
      backpointers[bpOffset + to] = bestFrom;
      if (total > maxScore) maxScore = total;
    }

    for (let s = 0; s < numStates; s += 1) {
      curr[s] -= maxScore;
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  let bestLast = 0;
  let bestLastScore = -Infinity;
  const endWin = lastActiveWin >= 0 ? windows[lastActiveWin] : null;
  for (let s = 0; s < numStates; s += 1) {
    let score = prev[s];
    const chord = catalog[s];
    if (
      endingTonicBonus > 0 &&
      endWin &&
      chord.degree === 1 &&
      !chord.isSecondary &&
      endWin.lastPc >= 0 &&
      chord.chordToneSet.has(endWin.lastPc)
    ) {
      score += endingTonicBonus;
    }
    if (score > bestLastScore) {
      bestLastScore = score;
      bestLast = s;
    }
  }

  const states = new Int16Array(numWin);
  states[numWin - 1] = bestLast;
  for (let t = numWin - 1; t >= 1; t -= 1) {
    states[t - 1] = backpointers[t * numStates + states[t]];
  }

  const measureChords = {};
  const chordSequence = [];
  const annotatedWindows = [];
  let lastEmittedSymbol = null;
  let confNum = 0;
  let confDen = 0;
  let maxBarIdx = -1;

  for (let t = 0; t < numWin; t += 1) {
    const win = windows[t];
    const chord = catalog[states[t]];
    const fit = fitCache[t][states[t]];

    if (win.barIdx > maxBarIdx) maxBarIdx = win.barIdx;

    if (win.totalWeight > minWindowWeight) {
      const localFit = clampNumber(fit.chordToneRatio - fit.clashRatio * 0.5, 0, 1);
      confNum += localFit * win.totalWeight;
      confDen += win.totalWeight;
    }

    const barHasNotes = win.hasNotes || windows.some((w) => w.barIdx === win.barIdx && w.hasNotes);
    let emitted = false;

    if (barHasNotes) {
      const isBarStart = win.slotIdx === 0;
      const shouldEmit = isBarStart
        ? (repeatChordEachBar || emitRepeatedChords || chord.symbol !== lastEmittedSymbol)
        : (win.hasNotes && (emitRepeatedChords || chord.symbol !== lastEmittedSymbol));

      if (shouldEmit) {
        if (!measureChords[win.barIdx]) {
          measureChords[win.barIdx] = { slots: new Array(ts.beats).fill(null) };
        }
        measureChords[win.barIdx].slots[win.slotIdx] = chord.symbol;
        lastEmittedSymbol = chord.symbol;
        emitted = true;
      }
    }

    chordSequence.push({
      barIdx: win.barIdx,
      slotIdx: win.slotIdx,
      symbol: chord.symbol,
      roman: chord.roman,
      rootPc: chord.rootPc,
      qualityId: chord.qualityId,
      degree: chord.degree,
      func: chord.func,
      emitted,
      chordToneRatio: fit.chordToneRatio,
      clashRatio: fit.clashRatio
    });

    annotatedWindows.push({
      ...win,
      chord: chord.symbol,
      roman: chord.roman,
      emitted
    });
  }

  const confidence = confDen > 0 ? clampNumber(confNum / confDen, 0, 1) : 0;

  return {
    key,
    keySemitones: key.relativeMajorKey,
    preferFlat: key.preferFlat,
    timeSignature: ts.id,
    resolution,
    barCount: maxBarIdx + 1,
    measureChords,
    chordSequence,
    windows: annotatedWindows,
    confidence
  };
}

export function analyzeHarmony(input, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const key = resolveKeyInfo(input, opts);
  const chords = suggestChordsHMM(input, { ...opts, keyInfo: key });
  return {
    key,
    keySemitones: key.relativeMajorKey,
    preferFlat: key.preferFlat,
    measureChords: chords.measureChords,
    chordSequence: chords.chordSequence,
    barCount: chords.barCount,
    confidence: chords.confidence,
    timeSignature: chords.timeSignature,
    resolution: chords.resolution,
    chords
  };
}

export default analyzeHarmony;
