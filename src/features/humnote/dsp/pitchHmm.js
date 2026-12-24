import {
  DEFAULT_A4_FREQ,
  DEFAULT_NOISE_GATE_DB
} from '../../../shared/core/constants.js';
import { midiToFreq } from '../../../shared/core/musicTheory.js';

export const HMM_MIN_MIDI = 36;
export const HMM_MAX_MIDI = 84;
export const HMM_STEP_SEMITONES = 0.5;
export const HMM_UNVOICED_STATE = 0;
export const HMM_PITCHED_STATES = Math.round((HMM_MAX_MIDI - HMM_MIN_MIDI) / HMM_STEP_SEMITONES) + 1;
export const HMM_TOTAL_STATES = HMM_PITCHED_STATES + 1;

export const DEFAULT_ONSET_PENALTY = 2.6;
export const DEFAULT_EXIT_PENALTY = 2.4;
export const DEFAULT_JUMP_BASE_PENALTY = 0.85;
export const DEFAULT_JUMP_LOG_SCALE = 1.45;
export const DEFAULT_EMISSION_SIGMA = 0.35;
export const DEFAULT_MATCH_RADIUS = 1.25;
export const DEFAULT_MIN_VOICED_PROB = 0.001;
export const DEFAULT_MAX_VOICED_PROB = 0.99;
export const DEFAULT_MEDIAN_WINDOW = 5;
export const DEFAULT_MIN_VOICED_FRAMES = 2;
export const DEFAULT_MAX_GAP_BRIDGE_FRAMES = 2;
export const DEFAULT_BRIDGE_MAX_JUMP = 0.8;

const MIN_EMIT_PROB = 1e-6;
const SILENCE_DB = -100;
const ENERGY_SLOPE_DB = 4;
const SUB_GATE_SPAN_DB = 6;
const SUB_GATE_FLOOR = 0.25;

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const toNonNegativeInt = (value, fallback) => {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const sigmoid = (x) => {
  if (x >= 20) return 1;
  if (x <= -20) return 0;
  return 1 / (1 + Math.exp(-x));
};

const dbToLinear = (db) => {
  const numeric = Number(db);
  if (!Number.isFinite(numeric) || numeric <= SILENCE_DB) return 0;
  return Math.pow(10, numeric / 20);
};

const rmsToDbSafe = (rms) => {
  const numeric = Number(rms);
  if (!Number.isFinite(numeric) || numeric <= 1e-6) return SILENCE_DB;
  return 20 * Math.log10(numeric);
};

const getFrameCandidates = (frame) => {
  if (!frame || typeof frame !== 'object') return [];
  if (Array.isArray(frame.cands)) return frame.cands;
  if (Array.isArray(frame.candidates)) return frame.candidates;
  return [];
};

const getFrameDb = (frame) => {
  if (!frame || typeof frame !== 'object') return SILENCE_DB;
  const db = Number(frame.db);
  if (Number.isFinite(db)) return db;
  const rms = Number(frame.rms);
  if (Number.isFinite(rms) && rms > 0) return rmsToDbSafe(rms);
  return SILENCE_DB;
};

const getFrameRms = (frame, db) => {
  if (frame && typeof frame === 'object') {
    const rms = Number(frame.rms);
    if (Number.isFinite(rms) && rms >= 0) return rms;
  }
  return dbToLinear(db);
};

const resolveHmmConfig = (options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const minMidi = Number.isFinite(Number(opts.minMidi)) ? Number(opts.minMidi) : HMM_MIN_MIDI;
  const rawMaxMidi = Number.isFinite(Number(opts.maxMidi)) ? Number(opts.maxMidi) : HMM_MAX_MIDI;
  const maxMidi = rawMaxMidi > minMidi ? rawMaxMidi : HMM_MAX_MIDI;
  const stepSemitones = clampNumber(toPositiveNumber(opts.stepSemitones, HMM_STEP_SEMITONES), 0.1, 2);
  const pitchedStates = Math.max(1, Math.round((maxMidi - minMidi) / stepSemitones) + 1);
  const totalStates = pitchedStates + 1;
  return {
    minMidi,
    maxMidi,
    stepSemitones,
    pitchedStates,
    totalStates,
    a4Freq: toPositiveNumber(opts.a4Freq, DEFAULT_A4_FREQ),
    onsetPenalty: toNonNegativeNumber(opts.onsetPenalty, DEFAULT_ONSET_PENALTY),
    exitPenalty: toNonNegativeNumber(opts.exitPenalty, DEFAULT_EXIT_PENALTY),
    jumpBasePenalty: toNonNegativeNumber(opts.jumpBasePenalty, DEFAULT_JUMP_BASE_PENALTY),
    jumpLogScale: toNonNegativeNumber(opts.jumpLogScale, DEFAULT_JUMP_LOG_SCALE),
    emissionSigma: clampNumber(toPositiveNumber(opts.emissionSigma, DEFAULT_EMISSION_SIGMA), 0.05, 2),
    matchRadius: clampNumber(toPositiveNumber(opts.matchRadius, DEFAULT_MATCH_RADIUS), 0.25, 4),
    minVoicedProb: clampNumber(toPositiveNumber(opts.minVoicedProb, DEFAULT_MIN_VOICED_PROB), MIN_EMIT_PROB, 0.2),
    maxVoicedProb: clampNumber(toPositiveNumber(opts.maxVoicedProb, DEFAULT_MAX_VOICED_PROB), 0.5, 0.999)
  };
};

const normalizeMedianWindow = (windowSize) => {
  const raw = Math.floor(Number(windowSize));
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_MEDIAN_WINDOW;
  const clamped = Math.min(31, raw);
  if (clamped % 2 === 1) return clamped;
  return clamped + 1 <= 31 ? clamped + 1 : clamped - 1;
};

export function midiToHmmState(
  midi,
  minMidi = HMM_MIN_MIDI,
  maxMidi = HMM_MAX_MIDI,
  stepSemitones = HMM_STEP_SEMITONES
) {
  const numeric = Number(midi);
  if (!Number.isFinite(numeric)) return HMM_UNVOICED_STATE;
  const step = clampNumber(toPositiveNumber(stepSemitones, HMM_STEP_SEMITONES), 0.1, 2);
  const pitchedStates = Math.max(1, Math.round((maxMidi - minMidi) / step) + 1);
  const idx = Math.round((numeric - minMidi) / step);
  if (idx < 0 || idx >= pitchedStates) return HMM_UNVOICED_STATE;
  return idx + 1;
}

export function hmmStateToMidi(
  state,
  minMidi = HMM_MIN_MIDI,
  stepSemitones = HMM_STEP_SEMITONES
) {
  const idx = Math.round(Number(state));
  if (!Number.isFinite(idx) || idx <= HMM_UNVOICED_STATE) return null;
  const step = clampNumber(toPositiveNumber(stepSemitones, HMM_STEP_SEMITONES), 0.1, 2);
  return minMidi + (idx - 1) * step;
};

export function computeMedianValue(values) {
  if (!Array.isArray(values) || values.length === 0) return NaN;
  const valid = [];
  for (let i = 0; i < values.length; i += 1) {
    const numeric = Number(values[i]);
    if (Number.isFinite(numeric)) {
      valid.push(numeric);
    }
  }
  if (valid.length === 0) return NaN;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1
    ? valid[mid]
    : (valid[mid - 1] + valid[mid]) * 0.5;
}

export function medianFilterPitchTrack(values, windowSize = DEFAULT_MEDIAN_WINDOW) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const win = normalizeMedianWindow(windowSize);
  const half = Math.floor(win / 2);
  const out = new Array(values.length);
  const scratch = [];

  for (let i = 0; i < values.length; i += 1) {
    const cur = Number(values[i]);
    if (!Number.isFinite(cur) || half === 0) {
      out[i] = Number.isFinite(cur) ? cur : values[i];
      continue;
    }
    scratch.length = 0;
    const lo = Math.max(0, i - half);
    const hi = Math.min(values.length - 1, i + half);
    for (let j = lo; j <= hi; j += 1) {
      const sample = Number(values[j]);
      if (Number.isFinite(sample)) {
        scratch.push(sample);
      }
    }
    if (scratch.length === 0) {
      out[i] = cur;
      continue;
    }
    scratch.sort((a, b) => a - b);
    const mid = Math.floor(scratch.length / 2);
    out[i] = scratch.length % 2 === 1
      ? scratch[mid]
      : (scratch[mid - 1] + scratch[mid]) * 0.5;
  }

  return out;
}

export function buildHmmTransitionMatrix(options = {}) {
  const cfg = resolveHmmConfig(options);
  const { totalStates, stepSemitones, onsetPenalty, exitPenalty, jumpBasePenalty, jumpLogScale } = cfg;
  const matrix = new Float64Array(totalStates * totalStates);

  matrix[0] = 0;
  for (let from = 1; from < totalStates; from += 1) {
    matrix[from] = -exitPenalty;
  }

  for (let to = 1; to < totalStates; to += 1) {
    const rowOffset = to * totalStates;
    matrix[rowOffset] = -onsetPenalty;
    for (let from = 1; from < totalStates; from += 1) {
      if (from === to) {
        matrix[rowOffset + from] = 0;
      } else {
        const distSemitones = Math.abs(to - from) * stepSemitones;
        matrix[rowOffset + from] = -(jumpBasePenalty + jumpLogScale * Math.log1p(distSemitones * 2));
      }
    }
  }

  return matrix;
}

const DEFAULT_TRANS_MATRIX = buildHmmTransitionMatrix();

const resolveTransitionMatrix = (cfg) => {
  const isDefault = (
    cfg.minMidi === HMM_MIN_MIDI &&
    cfg.maxMidi === HMM_MAX_MIDI &&
    cfg.stepSemitones === HMM_STEP_SEMITONES &&
    cfg.onsetPenalty === DEFAULT_ONSET_PENALTY &&
    cfg.exitPenalty === DEFAULT_EXIT_PENALTY &&
    cfg.jumpBasePenalty === DEFAULT_JUMP_BASE_PENALTY &&
    cfg.jumpLogScale === DEFAULT_JUMP_LOG_SCALE
  );
  return isDefault ? DEFAULT_TRANS_MATRIX : buildHmmTransitionMatrix(cfg);
};

const computeVoicedProbability = (cands, db, gateDb, cfg) => {
  if (!Array.isArray(cands) || cands.length === 0) {
    return { voicedProb: cfg.minVoicedProb, maxCandProb: 0 };
  }

  let probSum = 0;
  let maxCandProb = 0;
  let maxClarity = 0;

  for (let i = 0; i < cands.length; i += 1) {
    const cand = cands[i];
    if (!cand || !Number.isFinite(Number(cand.midiFloat)) || Number(cand.midiFloat) <= 0) continue;
    const prob = Math.max(0, Number(cand.prob) || 0);
    const clarity = Number.isFinite(Number(cand.clarity))
      ? clampNumber(Number(cand.clarity), 0, 1)
      : clampNumber(1 - (Number(cand.cmndf) || 0), 0, 1);
    probSum += prob;
    if (prob > maxCandProb) maxCandProb = prob;
    if (clarity > maxClarity) maxClarity = clarity;
  }

  if (maxCandProb <= 0 || maxClarity <= 0) {
    return { voicedProb: cfg.minVoicedProb, maxCandProb: 0 };
  }

  const dbMargin = db - gateDb;
  const energyScore = sigmoid(dbMargin / ENERGY_SLOPE_DB);
  const clarityScore = clampNumber((maxClarity - 0.45) / 0.45, 0, 1);
  const probScore = clampNumber(Math.sqrt(clampNumber(probSum, 0, 1)), 0, 1);
  const rawVoiced = 0.45 * clarityScore + 0.35 * probScore + 0.2 * energyScore;
  const subGateFactor = dbMargin >= 0
    ? 1
    : clampNumber(SUB_GATE_FLOOR + (1 - SUB_GATE_FLOOR) * ((dbMargin + SUB_GATE_SPAN_DB) / SUB_GATE_SPAN_DB), SUB_GATE_FLOOR, 1);

  return {
    voicedProb: clampNumber(rawVoiced * subGateFactor, cfg.minVoicedProb, cfg.maxVoicedProb),
    maxCandProb
  };
};

const fillEmissionLogProbs = (emitScores, cands, db, gateDb, centOffset, cfg) => {
  const { totalStates, minMidi, stepSemitones, emissionSigma } = cfg;
  const { voicedProb, maxCandProb } = computeVoicedProbability(cands, db, gateDb, cfg);
  const unvoicedProb = clampNumber(1 - voicedProb, MIN_EMIT_PROB, 1);
  const pitchedFloor = Math.max(MIN_EMIT_PROB, voicedProb * 1e-4);
  const logPitchedFloor = Math.log(pitchedFloor);

  emitScores[0] = Math.log(unvoicedProb);
  for (let s = 1; s < totalStates; s += 1) {
    emitScores[s] = logPitchedFloor;
  }

  if (maxCandProb <= 0 || !Array.isArray(cands) || cands.length === 0) {
    return;
  }

  const maxDist = Math.max(1.5, emissionSigma * 3.5);
  const invTwoSigmaSq = 1 / (2 * emissionSigma * emissionSigma);
  const invMaxProb = 1 / maxCandProb;

  for (let i = 0; i < cands.length; i += 1) {
    const cand = cands[i];
    if (!cand) continue;
    const rawMidi = Number(cand.midiFloat);
    if (!Number.isFinite(rawMidi) || rawMidi <= 0) continue;
    const prob = Math.max(0, Number(cand.prob) || 0);
    if (prob <= 0) continue;

    const adjMidi = rawMidi - centOffset;
    const relWeight = clampNumber(prob * invMaxProb, 0, 1);
    const minIdx = Math.max(1, Math.floor((adjMidi - maxDist - minMidi) / stepSemitones) + 1);
    const maxIdx = Math.min(totalStates - 1, Math.ceil((adjMidi + maxDist - minMidi) / stepSemitones) + 1);

    for (let s = minIdx; s <= maxIdx; s += 1) {
      const stateMidi = minMidi + (s - 1) * stepSemitones;
      const dist = adjMidi - stateMidi;
      if (Math.abs(dist) > maxDist) continue;
      const lik = voicedProb * relWeight * Math.exp(-(dist * dist) * invTwoSigmaSq);
      if (lik > pitchedFloor) {
        const logLik = Math.log(lik);
        if (logLik > emitScores[s]) {
          emitScores[s] = logLik;
        }
      }
    }
  }
};

const findMatchingCandidate = (cands, stateMidi, centOffset, matchRadius) => {
  if (!Array.isArray(cands) || cands.length === 0) return null;
  let best = null;
  let bestDist = Infinity;
  let bestMidi = -1;

  for (let i = 0; i < cands.length; i += 1) {
    const cand = cands[i];
    if (!cand) continue;
    const rawMidi = Number(cand.midiFloat);
    if (!Number.isFinite(rawMidi) || rawMidi <= 0) continue;
    const adjMidi = rawMidi - centOffset;
    const dist = Math.abs(adjMidi - stateMidi);
    if (dist <= matchRadius && dist < bestDist) {
      bestDist = dist;
      best = cand;
      bestMidi = adjMidi;
    }
  }

  if (!best) return null;
  const clarity = Number.isFinite(Number(best.clarity))
    ? clampNumber(Number(best.clarity), 0, 1)
    : clampNumber(1 - (Number(best.cmndf) || 0), 0, 1);
  return {
    midiFloat: bestMidi,
    clarity,
    prob: Math.max(0, Number(best.prob) || 0)
  };
};

export function decodeContinuousPitchHMM(
  rawFrames,
  gateDb = DEFAULT_NOISE_GATE_DB,
  centOffset = 0,
  options = {}
) {
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
    return [];
  }

  const cfg = resolveHmmConfig(options);
  const { totalStates, minMidi, stepSemitones, onsetPenalty, a4Freq, matchRadius } = cfg;
  const safeGateDb = Number.isFinite(Number(gateDb)) ? Number(gateDb) : DEFAULT_NOISE_GATE_DB;
  const safeCentOffset = Number.isFinite(Number(centOffset)) ? Number(centOffset) : 0;
  const transMatrix = resolveTransitionMatrix(cfg);
  const frameCount = rawFrames.length;

  let prevScores = new Float64Array(totalStates);
  let currScores = new Float64Array(totalStates);
  const emitScores = new Float64Array(totalStates);
  const backpointers = new Int16Array(frameCount * totalStates);

  const firstFrame = rawFrames[0];
  fillEmissionLogProbs(
    emitScores,
    getFrameCandidates(firstFrame),
    getFrameDb(firstFrame),
    safeGateDb,
    safeCentOffset,
    cfg
  );

  let maxScore = emitScores[0];
  prevScores[0] = emitScores[0];
  for (let s = 1; s < totalStates; s += 1) {
    const score = -onsetPenalty + emitScores[s];
    prevScores[s] = score;
    if (score > maxScore) maxScore = score;
  }
  for (let s = 0; s < totalStates; s += 1) {
    prevScores[s] -= maxScore;
  }

  for (let t = 1; t < frameCount; t += 1) {
    const frame = rawFrames[t];
    fillEmissionLogProbs(
      emitScores,
      getFrameCandidates(frame),
      getFrameDb(frame),
      safeGateDb,
      safeCentOffset,
      cfg
    );

    const bpOffset = t * totalStates;
    maxScore = -Infinity;

    for (let to = 0; to < totalStates; to += 1) {
      const trOffset = to * totalStates;
      let bestPrev = 0;
      let bestScore = prevScores[0] + transMatrix[trOffset];

      for (let from = 1; from < totalStates; from += 1) {
        const candidateScore = prevScores[from] + transMatrix[trOffset + from];
        if (candidateScore > bestScore) {
          bestScore = candidateScore;
          bestPrev = from;
        }
      }

      const finalScore = bestScore + emitScores[to];
      currScores[to] = finalScore;
      backpointers[bpOffset + to] = bestPrev;
      if (finalScore > maxScore) maxScore = finalScore;
    }

    for (let s = 0; s < totalStates; s += 1) {
      currScores[s] -= maxScore;
    }

    const tmp = prevScores;
    prevScores = currScores;
    currScores = tmp;
  }

  let bestLastState = 0;
  let bestLastScore = prevScores[0];
  for (let s = 1; s < totalStates; s += 1) {
    if (prevScores[s] > bestLastScore) {
      bestLastScore = prevScores[s];
      bestLastState = s;
    }
  }

  const states = new Int16Array(frameCount);
  states[frameCount - 1] = bestLastState;
  for (let t = frameCount - 1; t >= 1; t -= 1) {
    states[t - 1] = backpointers[t * totalStates + states[t]];
  }

  const output = new Array(frameCount);
  for (let t = 0; t < frameCount; t += 1) {
    const frame = rawFrames[t] && typeof rawFrames[t] === 'object' ? rawFrames[t] : {};
    const cands = getFrameCandidates(frame);
    const db = getFrameDb(frame);
    const rms = getFrameRms(frame, db);
    const tMs = Number.isFinite(Number(frame.tMs)) ? Number(frame.tMs) : t * 10;
    const state = states[t];

    if (state === HMM_UNVOICED_STATE) {
      output[t] = {
        ...frame,
        tMs,
        rms,
        db,
        cands,
        state: HMM_UNVOICED_STATE,
        voiced: false,
        bridged: false,
        hmmMidi: null,
        rawMidiFloat: null,
        midiFloat: null,
        midi: null,
        freq: 0,
        clarity: 0,
        prob: 0
      };
      continue;
    }

    const hmmMidi = minMidi + (state - 1) * stepSemitones;
    const matched = findMatchingCandidate(cands, hmmMidi, safeCentOffset, matchRadius);
    const midiFloat = matched ? matched.midiFloat : hmmMidi;

    output[t] = {
      ...frame,
      tMs,
      rms,
      db,
      cands,
      state,
      voiced: true,
      bridged: !matched,
      hmmMidi,
      rawMidiFloat: midiFloat,
      midiFloat,
      midi: Math.round(midiFloat),
      freq: midiToFreq(midiFloat, a4Freq),
      clarity: matched ? matched.clarity : 0,
      prob: matched ? matched.prob : 0
    };
  }

  return output;
}

const extractFrameMidi = (frame) => {
  if (!frame || typeof frame !== 'object') return null;
  if (frame.voiced === false) return null;
  const candidates = [frame.midiFloat, frame.rawMidiFloat, frame.hmmMidi, frame.midi];
  for (let i = 0; i < candidates.length; i += 1) {
    const numeric = Number(candidates[i]);
    if (candidates[i] !== null && candidates[i] !== undefined && Number.isFinite(numeric) && numeric > 0) {
      return numeric;
    }
  }
  return null;
};

export function smoothPitchContour10ms(hmmFrames, options = {}) {
  if (!Array.isArray(hmmFrames) || hmmFrames.length === 0) {
    return [];
  }

  const opts = options && typeof options === 'object' ? options : {};
  const medianWindow = normalizeMedianWindow(opts.medianWindow ?? DEFAULT_MEDIAN_WINDOW);
  const minVoicedFrames = toNonNegativeInt(opts.minVoicedFrames, DEFAULT_MIN_VOICED_FRAMES);
  const maxGapBridgeFrames = toNonNegativeInt(opts.maxGapBridgeFrames, DEFAULT_MAX_GAP_BRIDGE_FRAMES);
  const bridgeMaxJump = toPositiveNumber(opts.bridgeMaxJumpSemitones, DEFAULT_BRIDGE_MAX_JUMP);
  const a4Freq = toPositiveNumber(opts.a4Freq, DEFAULT_A4_FREQ);
  const len = hmmFrames.length;

  const result = new Array(len);
  const voiced = new Uint8Array(len);
  const midis = new Float64Array(len);

  for (let i = 0; i < len; i += 1) {
    const src = hmmFrames[i] && typeof hmmFrames[i] === 'object' ? hmmFrames[i] : {};
    const m = extractFrameMidi(src);
    const tMs = Number.isFinite(Number(src.tMs)) ? Number(src.tMs) : i * 10;
    result[i] = { ...src, tMs };
    if (m !== null) {
      voiced[i] = 1;
      midis[i] = m;
    } else {
      voiced[i] = 0;
      midis[i] = NaN;
    }
  }

  if (minVoicedFrames > 1) {
    let i = 0;
    while (i < len) {
      if (!voiced[i]) {
        i += 1;
        continue;
      }
      let end = i;
      while (end + 1 < len && voiced[end + 1]) {
        end += 1;
      }
      if (end - i + 1 < minVoicedFrames) {
        for (let k = i; k <= end; k += 1) {
          voiced[k] = 0;
          midis[k] = NaN;
        }
      }
      i = end + 1;
    }
  }

  if (maxGapBridgeFrames > 0) {
    let i = 0;
    while (i < len) {
      if (voiced[i]) {
        i += 1;
        continue;
      }
      let end = i;
      while (end + 1 < len && !voiced[end + 1]) {
        end += 1;
      }
      const gapLen = end - i + 1;
      const prevIdx = i - 1;
      const nextIdx = end + 1;
      if (
        gapLen <= maxGapBridgeFrames &&
        prevIdx >= 0 &&
        nextIdx < len &&
        voiced[prevIdx] &&
        voiced[nextIdx]
      ) {
        const startMidi = midis[prevIdx];
        const endMidi = midis[nextIdx];
        if (Math.abs(endMidi - startMidi) <= bridgeMaxJump) {
          for (let k = 0; k < gapLen; k += 1) {
            const idx = i + k;
            const alpha = (k + 1) / (gapLen + 1);
            voiced[idx] = 1;
            midis[idx] = startMidi + (endMidi - startMidi) * alpha;
            result[idx].bridged = true;
            result[idx].rawMidiFloat = null;
          }
        }
      }
      i = end + 1;
    }
  }

  let i = 0;
  while (i < len) {
    if (!voiced[i]) {
      const f = result[i];
      f.state = HMM_UNVOICED_STATE;
      f.voiced = false;
      f.midiFloat = null;
      f.smoothedMidi = null;
      f.midi = null;
      f.freq = 0;
      i += 1;
      continue;
    }

    let end = i;
    while (end + 1 < len && voiced[end + 1]) {
      end += 1;
    }

    const runLen = end - i + 1;
    const runValues = new Array(runLen);
    for (let k = 0; k < runLen; k += 1) {
      runValues[k] = midis[i + k];
    }

    const smoothed = medianFilterPitchTrack(runValues, medianWindow);
    for (let k = 0; k < runLen; k += 1) {
      const idx = i + k;
      const val = smoothed[k];
      const f = result[idx];
      f.voiced = true;
      f.midiFloat = val;
      f.smoothedMidi = val;
      f.midi = Math.round(val);
      f.freq = midiToFreq(val, a4Freq);
      if (!Number.isInteger(f.state) || f.state <= 0) {
        f.state = midiToHmmState(val);
      }
      if (!Number.isFinite(Number(f.hmmMidi)) || Number(f.hmmMidi) <= 0) {
        f.hmmMidi = hmmStateToMidi(f.state);
      }
    }

    i = end + 1;
  }

  return result;
}

export default decodeContinuousPitchHMM;
