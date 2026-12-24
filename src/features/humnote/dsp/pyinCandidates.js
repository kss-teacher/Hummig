import {
  DEFAULT_A4_FREQ,
  DEFAULT_NOISE_GATE_DB,
  TARGET_ANALYSIS_SR
} from '../../../shared/core/constants.js';
import {
  freqToMidiFloat,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  computeYinCmndf,
  refineTauParabolic
} from '../../../shared/audio/yin.js';

export const DEFAULT_BETA_ALPHA = 2;
export const DEFAULT_BETA_BETA = 12;
export const DEFAULT_NUM_THRESHOLDS = 100;
export const DEFAULT_MAX_CANDIDATES = 5;
export const DEFAULT_MIN_CAND_PROB = 0.005;
export const DEFAULT_MERGE_CENTS = 15;
export const DEFAULT_FALLBACK_WEIGHT = 0.01;
export const DEFAULT_FALLBACK_MAX_CMNDF = 0.45;
export const DEFAULT_REGISTER_GRACE_SEMITONES = 5.5;
export const DEFAULT_REGISTER_SIGMA_SEMITONES = 4.8;
export const DEFAULT_REGISTER_KERNEL_SIGMA = 4.5;
export const DEFAULT_REGISTER_LOCAL_RADIUS = 30;
export const DEFAULT_CENT_OFFSET_MAX_SEMITONES = 0.48;
export const DEFAULT_CENT_OFFSET_MIN_FRAMES = 5;
export const DEFAULT_CENT_OFFSET_MIN_COHERENCE = 0.25;

const MIN_HUMAN_PRIOR_MIDI = 48;
const MAX_HUMAN_PRIOR_MIDI = 72;
const HUMAN_PRIOR_TIE_BONUS = 0.02;

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const toPositiveInt = (value, fallback) => {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const wrapSemitones = (value) => {
  let wrapped = value - Math.round(value);
  if (wrapped > 0.5) wrapped -= 1;
  if (wrapped < -0.5) wrapped += 1;
  return wrapped;
};

const dbToLinear = (db) => {
  const numeric = Number(db);
  if (!Number.isFinite(numeric) || numeric <= -100) return 0;
  return Math.pow(10, numeric / 20);
};

const getFrameCandidates = (frame) => {
  if (!frame || typeof frame !== 'object') return null;
  if (Array.isArray(frame.cands)) return frame.cands;
  if (Array.isArray(frame.candidates)) return frame.candidates;
  return null;
};

const getFrameEnergyWeight = (frame) => {
  const rms = Number(frame && frame.rms);
  if (Number.isFinite(rms) && rms > 0) return rms;
  return dbToLinear(frame && frame.db);
};

const computeLogBetaWeight = (x, alpha, beta) => (
  (alpha - 1) * Math.log(x) + (beta - 1) * Math.log(1 - x)
);

export function buildBetaThresholds(
  numThresholds = DEFAULT_NUM_THRESHOLDS,
  alpha = DEFAULT_BETA_ALPHA,
  beta = DEFAULT_BETA_BETA
) {
  const count = clampNumber(toPositiveInt(numThresholds, DEFAULT_NUM_THRESHOLDS), 8, 512);
  const safeAlpha = toPositiveNumber(alpha, DEFAULT_BETA_ALPHA);
  const safeBeta = toPositiveNumber(beta, DEFAULT_BETA_BETA);
  const thresholds = new Float64Array(count);
  const logWeights = new Float64Array(count);
  let maxLog = -Infinity;

  for (let i = 0; i < count; i += 1) {
    const x = (i + 0.5) / count;
    thresholds[i] = x;
    const lw = computeLogBetaWeight(x, safeAlpha, safeBeta);
    logWeights[i] = lw;
    if (lw > maxLog) maxLog = lw;
  }

  const weights = new Float64Array(count);
  let weightSum = 0;
  for (let i = 0; i < count; i += 1) {
    const w = Math.exp(logWeights[i] - maxLog);
    weights[i] = w;
    weightSum += w;
  }

  const edges = new Float64Array(count + 1);
  edges[0] = 0;
  const invSum = weightSum > 0 ? 1 / weightSum : 1 / count;
  for (let i = 0; i < count; i += 1) {
    weights[i] *= invSum;
    edges[i + 1] = edges[i] + weights[i];
  }
  edges[count] = 1;

  return {
    count,
    alpha: safeAlpha,
    beta: safeBeta,
    thresholds,
    weights,
    edges
  };
}

const DEFAULT_BETA_TABLE = buildBetaThresholds(
  DEFAULT_NUM_THRESHOLDS,
  DEFAULT_BETA_ALPHA,
  DEFAULT_BETA_BETA
);

const resolveBetaTable = (options = {}) => {
  const count = options.numThresholds === undefined
    ? DEFAULT_NUM_THRESHOLDS
    : clampNumber(toPositiveInt(options.numThresholds, DEFAULT_NUM_THRESHOLDS), 8, 512);
  const alpha = options.betaAlpha === undefined
    ? DEFAULT_BETA_ALPHA
    : toPositiveNumber(options.betaAlpha, DEFAULT_BETA_ALPHA);
  const beta = options.betaBeta === undefined
    ? DEFAULT_BETA_BETA
    : toPositiveNumber(options.betaBeta, DEFAULT_BETA_BETA);
  if (
    count === DEFAULT_NUM_THRESHOLDS &&
    alpha === DEFAULT_BETA_ALPHA &&
    beta === DEFAULT_BETA_BETA
  ) {
    return DEFAULT_BETA_TABLE;
  }
  return buildBetaThresholds(count, alpha, beta);
};

const evalThresholdCdf = (table, value) => {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v >= 1) return 1;
  const pos = v * table.count;
  const idx = Math.floor(pos);
  if (idx >= table.count) return 1;
  const frac = pos - idx;
  const e0 = table.edges[idx];
  return e0 + (table.edges[idx + 1] - e0) * frac;
};

export function findCmndfLocalMinima(cmndf, minTau = 2, maxTau = undefined) {
  if (!cmndf || typeof cmndf.length !== 'number' || cmndf.length < 3) {
    return [];
  }
  const safeMinTau = Math.max(1, Math.floor(Number(minTau) || 1));
  const upperLimit = cmndf.length - 1;
  const safeMaxTau = Number.isFinite(Number(maxTau))
    ? Math.min(upperLimit, Math.floor(Number(maxTau)))
    : upperLimit;
  if (safeMaxTau <= safeMinTau) {
    return [];
  }

  const dips = [];
  const interiorEnd = safeMaxTau - 1;

  if (
    safeMinTau > 1 &&
    Number.isFinite(cmndf[safeMinTau]) &&
    Number.isFinite(cmndf[safeMinTau - 1]) &&
    Number.isFinite(cmndf[safeMinTau + 1]) &&
    cmndf[safeMinTau] < cmndf[safeMinTau - 1] &&
    cmndf[safeMinTau] < cmndf[safeMinTau + 1]
  ) {
    dips.push({
      tau: safeMinTau,
      value: cmndf[safeMinTau],
      isBoundary: true
    });
  }

  let tau = safeMinTau + 1;
  while (tau <= interiorEnd) {
    const val = cmndf[tau];
    if (!Number.isFinite(val) || val >= cmndf[tau - 1]) {
      tau += 1;
      continue;
    }
    let end = tau;
    while (end + 1 <= interiorEnd && cmndf[end + 1] === val) {
      end += 1;
    }
    const nextVal = cmndf[end + 1];
    if (Number.isFinite(nextVal) && val < nextVal) {
      dips.push({
        tau: Math.round((tau + end) * 0.5),
        value: val,
        isBoundary: false
      });
    }
    tau = end + 1;
  }

  return dips;
}

const findGlobalMinimum = (cmndf, minTau, maxTau) => {
  let bestTau = -1;
  let bestVal = Infinity;
  for (let tau = minTau; tau <= maxTau; tau += 1) {
    const val = cmndf[tau];
    if (Number.isFinite(val) && val < bestVal) {
      bestVal = val;
      bestTau = tau;
    }
  }
  return bestTau >= 0 ? { tau: bestTau, value: bestVal } : null;
};

const mergeNearbyCandidates = (candidates, mergeSemitones) => {
  if (candidates.length <= 1 || mergeSemitones <= 0) {
    return candidates;
  }
  const sorted = candidates.slice().sort((a, b) => (
    b.prob !== a.prob ? b.prob - a.prob : a.cmndf - b.cmndf
  ));
  const merged = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const cand = sorted[i];
    let target = null;
    for (let j = 0; j < merged.length; j += 1) {
      if (Math.abs(cand.midiFloat - merged[j].midiFloat) <= mergeSemitones) {
        target = merged[j];
        break;
      }
    }
    if (!target) {
      merged.push({ ...cand });
    } else {
      const nextProb = Math.min(1, target.prob + cand.prob);
      if (cand.cmndf < target.cmndf) {
        target.tau = cand.tau;
        target.freq = cand.freq;
        target.midiFloat = cand.midiFloat;
        target.pitchClass = cand.pitchClass;
        target.cmndf = cand.cmndf;
        target.cmndfValue = cand.cmndfValue;
        target.clarity = cand.clarity;
      }
      target.prob = nextProb;
      target.baseProb = nextProb;
    }
  }
  return merged;
};

export function extractPYINCandidates(
  pcm,
  offset = 0,
  winSize = 0,
  minTau = 2,
  maxTau = 0,
  sampleRate = TARGET_ANALYSIS_SR,
  options = {}
) {
  if (!pcm || typeof pcm.length !== 'number' || pcm.length < 4) {
    return [];
  }
  const sr = toPositiveNumber(sampleRate, 0);
  if (sr <= 0) return [];

  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const safeWinSize = Math.floor(Number(winSize) || 0);
  const availableMaxTau = pcm.length - safeOffset - safeWinSize;
  const safeMaxTau = Math.min(availableMaxTau, Math.floor(Number(maxTau) || 0));
  const safeMinTau = Math.max(2, Math.floor(Number(minTau) || 2));
  if (safeWinSize <= 0 || safeMaxTau <= safeMinTau) {
    return [];
  }

  const opts = options && typeof options === 'object' ? options : {};
  const cmndf = computeYinCmndf(pcm, safeOffset, safeWinSize, safeMaxTau, opts.cmndfBuffer || null);
  if (!cmndf || cmndf.length <= safeMaxTau) {
    return [];
  }

  const a4Freq = toPositiveNumber(opts.a4Freq, DEFAULT_A4_FREQ);
  const maxCandidates = toPositiveInt(opts.maxCandidates, DEFAULT_MAX_CANDIDATES);
  const minProb = toNonNegativeNumber(opts.minProb, DEFAULT_MIN_CAND_PROB);
  const mergeSemitones = toNonNegativeNumber(opts.mergeCents, DEFAULT_MERGE_CENTS) / 100;
  const fallbackWeight = clampNumber(
    toNonNegativeNumber(opts.fallbackWeight, DEFAULT_FALLBACK_WEIGHT),
    0,
    0.5
  );
  const fallbackMaxCmndf = clampNumber(
    toNonNegativeNumber(opts.fallbackMaxCmndf, DEFAULT_FALLBACK_MAX_CMNDF),
    0.05,
    0.99
  );
  const minFreq = Number.isFinite(Number(opts.minFreq)) && Number(opts.minFreq) > 0
    ? Number(opts.minFreq)
    : 0;
  const maxFreq = Number.isFinite(Number(opts.maxFreq)) && Number(opts.maxFreq) > 0
    ? Number(opts.maxFreq)
    : Infinity;

  const betaTable = resolveBetaTable(opts);
  const dips = findCmndfLocalMinima(cmndf, safeMinTau, safeMaxTau);
  const globalMin = findGlobalMinimum(cmndf, safeMinTau, safeMaxTau);

  if (dips.length === 0) {
    if (!globalMin || globalMin.value > fallbackMaxCmndf) {
      return [];
    }
    dips.push({
      tau: globalMin.tau,
      value: globalMin.value,
      isBoundary: true
    });
  }

  const dipProbs = new Float64Array(dips.length);
  let bestSoFar = 1;
  let globalDipIdx = -1;
  let globalDipVal = Infinity;

  for (let i = 0; i < dips.length; i += 1) {
    const val = dips[i].value;
    if (val < globalDipVal) {
      globalDipVal = val;
      globalDipIdx = i;
    }
    const clampedVal = clampNumber(val, 0, 1);
    if (clampedVal < bestSoFar) {
      dipProbs[i] += Math.max(0, evalThresholdCdf(betaTable, bestSoFar) - evalThresholdCdf(betaTable, clampedVal));
      bestSoFar = clampedVal;
    }
  }

  if (fallbackWeight > 0 && globalDipIdx >= 0 && globalDipVal <= fallbackMaxCmndf) {
    const residualMass = evalThresholdCdf(betaTable, clampNumber(globalDipVal, 0, 1));
    dipProbs[globalDipIdx] += residualMass * fallbackWeight;
  }

  const rawCandidates = [];
  for (let i = 0; i < dips.length; i += 1) {
    const prob = dipProbs[i];
    if (prob < minProb) continue;
    const dip = dips[i];
    const refinedTau = dip.isBoundary
      ? dip.tau
      : refineTauParabolic(cmndf, dip.tau, safeMinTau, safeMaxTau);
    if (!Number.isFinite(refinedTau) || refinedTau <= 0) continue;
    const freq = sr / refinedTau;
    if (!Number.isFinite(freq) || freq <= 0 || freq < minFreq || freq > maxFreq) continue;
    const midiFloat = freqToMidiFloat(freq, a4Freq);
    if (!Number.isFinite(midiFloat) || midiFloat < 0) continue;
    const cmndfVal = clampNumber(dip.value, 0, 1);
    const clarity = 1 - cmndfVal;
    rawCandidates.push({
      tau: refinedTau,
      freq,
      midiFloat,
      pitchClass: normalizePitchClass(Math.round(midiFloat)),
      cmndf: cmndfVal,
      cmndfValue: cmndfVal,
      clarity,
      prob,
      baseProb: prob
    });
  }

  if (rawCandidates.length === 0) {
    return [];
  }

  const merged = mergeNearbyCandidates(rawCandidates, mergeSemitones);
  merged.sort((a, b) => (
    b.prob !== a.prob ? b.prob - a.prob : a.cmndf - b.cmndf
  ));

  return merged.slice(0, maxCandidates);
}

const collectRegisterAnchors = (rawFrames, gateDb, dbMargin, minProb, minClarity) => {
  const anchors = [];
  for (let i = 0; i < rawFrames.length; i += 1) {
    const frame = rawFrames[i];
    const cands = getFrameCandidates(frame);
    if (!cands || cands.length === 0) continue;
    const db = Number(frame && frame.db);
    if (Number.isFinite(db) && db < gateDb + dbMargin) continue;
    const top = cands[0];
    if (!top || !Number.isFinite(top.midiFloat) || top.midiFloat <= 0) continue;
    const baseProb = Number.isFinite(top.baseProb) ? top.baseProb : Number(top.prob);
    const clarity = Number.isFinite(top.clarity) ? top.clarity : 1 - Number(top.cmndf || 0);
    if (baseProb < minProb || clarity < minClarity) continue;
    const energy = Math.max(0.01, getFrameEnergyWeight(frame));
    anchors.push({
      frameIdx: i,
      midiFloat: top.midiFloat,
      weight: energy * baseProb * Math.max(0.1, clarity)
    });
  }
  return anchors;
};

const computeGaussianRegisterCenter = (anchors, kernelSigma) => {
  let minMidi = Infinity;
  let maxMidi = -Infinity;
  for (let i = 0; i < anchors.length; i += 1) {
    const m = anchors[i].midiFloat;
    if (m < minMidi) minMidi = m;
    if (m > maxMidi) maxMidi = m;
  }
  const startMidi = Math.floor(minMidi) - 2;
  const endMidi = Math.ceil(maxMidi) + 2;
  const invTwoSigmaSq = 1 / (2 * kernelSigma * kernelSigma);

  let bestMidi = anchors[0].midiFloat;
  let bestScore = -1;

  for (let m = startMidi; m <= endMidi; m += 0.5) {
    let density = 0;
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      const diff = a.midiFloat - m;
      density += a.weight * Math.exp(-(diff * diff) * invTwoSigmaSq);
    }
    const humanBonus = (m >= MIN_HUMAN_PRIOR_MIDI && m <= MAX_HUMAN_PRIOR_MIDI)
      ? 1 + HUMAN_PRIOR_TIE_BONUS
      : 1;
    const score = density * humanBonus;
    if (score > bestScore) {
      bestScore = score;
      bestMidi = m;
    }
  }

  let num = 0;
  let den = 0;
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    const diff = a.midiFloat - bestMidi;
    const k = Math.exp(-(diff * diff) * invTwoSigmaSq);
    if (k > 0.25) {
      num += a.midiFloat * a.weight * k;
      den += a.weight * k;
    }
  }
  const centerMidi = den > 0 ? num / den : bestMidi;

  let varNum = 0;
  let varDen = 0;
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    const diff = a.midiFloat - centerMidi;
    if (Math.abs(diff) <= 10) {
      varNum += diff * diff * a.weight;
      varDen += a.weight;
    }
  }
  const spreadSemitones = varDen > 0 ? Math.sqrt(varNum / varDen) : kernelSigma;

  return { centerMidi, spreadSemitones };
};

const computeLocalAnchorCenter = (anchors, frameIdx, radius) => {
  let num = 0;
  let den = 0;
  let count = 0;
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    const dist = Math.abs(a.frameIdx - frameIdx);
    if (dist > radius) {
      if (a.frameIdx > frameIdx + radius) break;
      continue;
    }
    const w = a.weight * (1 - dist / (radius + 1));
    num += a.midiFloat * w;
    den += w;
    count += 1;
  }
  if (count < 3 || den <= 0) return null;
  return num / den;
};

const computeRegisterPenalty = (dist, graceSemitones, sigma) => {
  const excess = Math.max(0, dist - graceSemitones);
  if (excess <= 0) return 1;
  return Math.exp(-0.5 * (excess / sigma) * (excess / sigma));
};

export function reweightCandidatesByRegister(
  rawFrames,
  gateDb = DEFAULT_NOISE_GATE_DB,
  options = {}
) {
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
    return {
      centerMidi: null,
      spreadSemitones: 0,
      activeFrameCount: 0,
      reweightedFrameCount: 0,
      octaveAdjustedCount: 0
    };
  }

  const opts = options && typeof options === 'object' ? options : {};
  const safeGateDb = Number.isFinite(Number(gateDb)) ? Number(gateDb) : DEFAULT_NOISE_GATE_DB;
  const minAnchors = toPositiveInt(opts.minAnchorFrames, 3);
  const kernelSigma = toPositiveNumber(opts.kernelSigma, DEFAULT_REGISTER_KERNEL_SIGMA);
  const graceSemitones = toNonNegativeNumber(opts.graceSemitones, DEFAULT_REGISTER_GRACE_SEMITONES);
  const sigmaSemitones = toPositiveNumber(opts.sigmaSemitones, DEFAULT_REGISTER_SIGMA_SEMITONES);
  const localRadius = toPositiveInt(opts.localRadius, DEFAULT_REGISTER_LOCAL_RADIUS);
  const localBlend = clampNumber(
    opts.localBlend === undefined ? 0.35 : Number(opts.localBlend),
    0,
    1
  );
  const minKeepRatio = clampNumber(
    opts.minKeepRatio === undefined ? 0.45 : Number(opts.minKeepRatio),
    0.1,
    1
  );

  let anchors = collectRegisterAnchors(rawFrames, safeGateDb, 4, 0.35, 0.7);
  if (anchors.length < minAnchors) {
    anchors = collectRegisterAnchors(rawFrames, safeGateDb, 0, 0.2, 0.55);
  }
  if (anchors.length < minAnchors) {
    return {
      centerMidi: null,
      spreadSemitones: 0,
      activeFrameCount: anchors.length,
      reweightedFrameCount: 0,
      octaveAdjustedCount: 0
    };
  }

  const { centerMidi, spreadSemitones } = computeGaussianRegisterCenter(anchors, kernelSigma);
  const effectiveGrace = Math.max(graceSemitones, Math.min(8.5, spreadSemitones * 1.4));
  let reweightedFrameCount = 0;
  let octaveAdjustedCount = 0;

  for (let i = 0; i < rawFrames.length; i += 1) {
    const cands = getFrameCandidates(rawFrames[i]);
    if (!cands || cands.length === 0) continue;

    const prevTopMidi = cands[0].midiFloat;
    const localCenter = localBlend > 0
      ? computeLocalAnchorCenter(anchors, i, localRadius)
      : null;

    let origTotalProb = 0;
    let newTotalProb = 0;
    let bestFactor = 0;
    const weighted = new Float64Array(cands.length);

    for (let j = 0; j < cands.length; j += 1) {
      const cand = cands[j];
      const baseProb = Number.isFinite(cand.baseProb) ? cand.baseProb : Number(cand.prob);
      cand.baseProb = Math.max(0, baseProb);
      origTotalProb += cand.baseProb;

      const globalDist = Math.abs(cand.midiFloat - centerMidi);
      const globalFactor = computeRegisterPenalty(globalDist, effectiveGrace, sigmaSemitones);
      let factor = globalFactor;

      if (localCenter !== null) {
        const localDist = Math.abs(cand.midiFloat - localCenter);
        const localFactor = computeRegisterPenalty(localDist, effectiveGrace + 1.5, sigmaSemitones * 1.4);
        factor = globalFactor * (1 - localBlend + localBlend * localFactor);
      }

      if (factor > bestFactor) bestFactor = factor;
      const w = cand.baseProb * factor;
      weighted[j] = w;
      newTotalProb += w;
    }

    if (origTotalProb <= 0 || newTotalProb <= 0) continue;

    const preserveScale = clampNumber(bestFactor / 0.5, minKeepRatio, 1);
    const targetTotal = Math.min(1, origTotalProb * preserveScale);
    const normFactor = targetTotal / newTotalProb;

    for (let j = 0; j < cands.length; j += 1) {
      cands[j].prob = clampNumber(weighted[j] * normFactor, 0, 1);
    }

    cands.sort((a, b) => (
      b.prob !== a.prob ? b.prob - a.prob : a.cmndf - b.cmndf
    ));

    reweightedFrameCount += 1;
    if (Math.abs(cands[0].midiFloat - prevTopMidi) >= 10) {
      octaveAdjustedCount += 1;
    }
  }

  return {
    centerMidi,
    spreadSemitones,
    activeFrameCount: anchors.length,
    reweightedFrameCount,
    octaveAdjustedCount
  };
}

const collectCentSamples = (rawFrames, gateDb, dbMargin, minProb, minClarity, maxJumpSemitones) => {
  const samples = [];
  let prevMidi = null;

  for (let i = 0; i < rawFrames.length; i += 1) {
    const frame = rawFrames[i];
    const cands = getFrameCandidates(frame);
    if (!cands || cands.length === 0) {
      prevMidi = null;
      continue;
    }
    const db = Number(frame && frame.db);
    if (Number.isFinite(db) && db < gateDb + dbMargin) {
      prevMidi = null;
      continue;
    }
    const top = cands[0];
    if (!top || !Number.isFinite(top.midiFloat) || top.midiFloat <= 0) {
      prevMidi = null;
      continue;
    }
    const prob = Number.isFinite(top.prob) ? top.prob : 0;
    const clarity = Number.isFinite(top.clarity) ? top.clarity : 1 - Number(top.cmndf || 0);
    if (prob < minProb || clarity < minClarity) {
      prevMidi = top.midiFloat;
      continue;
    }
    const stable = maxJumpSemitones === Infinity ||
      prevMidi === null ||
      Math.abs(top.midiFloat - prevMidi) <= maxJumpSemitones;
    prevMidi = top.midiFloat;
    if (!stable) continue;

    const energy = Math.max(0.01, getFrameEnergyWeight(frame));
    samples.push({
      delta: wrapSemitones(top.midiFloat),
      weight: energy * prob * Math.max(0.1, clarity)
    });
  }

  return samples;
};

const computeCircularMean = (samples) => {
  let sumSin = 0;
  let sumCos = 0;
  let totalWeight = 0;
  const twoPi = Math.PI * 2;

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const angle = twoPi * s.delta;
    sumSin += s.weight * Math.sin(angle);
    sumCos += s.weight * Math.cos(angle);
    totalWeight += s.weight;
  }

  if (totalWeight <= 0) {
    return { offsetSemitones: 0, coherence: 0 };
  }

  const offsetSemitones = Math.atan2(sumSin, sumCos) / twoPi;
  const coherence = Math.hypot(sumSin, sumCos) / totalWeight;
  return { offsetSemitones, coherence };
};

export function estimateGlobalCentOffsetDetails(
  rawFrames,
  gateDb = DEFAULT_NOISE_GATE_DB,
  options = {}
) {
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
    return { offsetSemitones: 0, cents: 0, coherence: 0, sampleCount: 0 };
  }

  const opts = options && typeof options === 'object' ? options : {};
  const safeGateDb = Number.isFinite(Number(gateDb)) ? Number(gateDb) : DEFAULT_NOISE_GATE_DB;
  const minFrames = toPositiveInt(opts.minFrames, DEFAULT_CENT_OFFSET_MIN_FRAMES);
  const minCoherence = clampNumber(
    opts.minCoherence === undefined ? DEFAULT_CENT_OFFSET_MIN_COHERENCE : Number(opts.minCoherence),
    0,
    1
  );
  const maxOffset = clampNumber(
    toPositiveNumber(opts.maxOffsetSemitones, DEFAULT_CENT_OFFSET_MAX_SEMITONES),
    0.05,
    0.5
  );
  const minProb = clampNumber(
    opts.minProb === undefined ? 0.4 : Number(opts.minProb),
    0,
    1
  );
  const minClarity = clampNumber(
    opts.minClarity === undefined ? 0.7 : Number(opts.minClarity),
    0,
    1
  );
  const maxJumpSemitones = toPositiveNumber(opts.maxJumpSemitones, 0.35);
  const outlierRadius = clampNumber(
    toPositiveNumber(opts.outlierRadiusSemitones, 0.32),
    0.05,
    0.5
  );

  let samples = collectCentSamples(rawFrames, safeGateDb, 2, minProb, minClarity, maxJumpSemitones);
  if (samples.length < minFrames) {
    samples = collectCentSamples(rawFrames, safeGateDb, 0, Math.min(minProb, 0.25), Math.min(minClarity, 0.6), Infinity);
  }
  if (samples.length < minFrames) {
    return {
      offsetSemitones: 0,
      cents: 0,
      coherence: 0,
      sampleCount: samples.length
    };
  }

  const firstPass = computeCircularMean(samples);
  if (firstPass.coherence < minCoherence) {
    return {
      offsetSemitones: 0,
      cents: 0,
      coherence: firstPass.coherence,
      sampleCount: samples.length
    };
  }

  const refinedSamples = samples.filter(
    (s) => Math.abs(wrapSemitones(s.delta - firstPass.offsetSemitones)) <= outlierRadius
  );
  const activeSamples = refinedSamples.length >= Math.max(minFrames, Math.floor(samples.length * 0.4))
    ? refinedSamples
    : samples;
  const finalPass = activeSamples === samples ? firstPass : computeCircularMean(activeSamples);

  if (finalPass.coherence < minCoherence) {
    return {
      offsetSemitones: 0,
      cents: 0,
      coherence: finalPass.coherence,
      sampleCount: activeSamples.length
    };
  }

  const offsetSemitones = clampNumber(finalPass.offsetSemitones, -maxOffset, maxOffset);
  return {
    offsetSemitones,
    cents: Math.round(offsetSemitones * 100),
    coherence: finalPass.coherence,
    sampleCount: activeSamples.length
  };
}

export function estimateGlobalCentOffset(
  rawFrames,
  gateDb = DEFAULT_NOISE_GATE_DB,
  options = {}
) {
  return estimateGlobalCentOffsetDetails(rawFrames, gateDb, options).offsetSemitones;
}

export default extractPYINCandidates;
