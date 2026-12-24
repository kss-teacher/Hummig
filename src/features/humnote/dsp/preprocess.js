import {
  DEFAULT_NOISE_GATE_DB,
  MAX_RECORDING_SECONDS,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB,
  TARGET_ANALYSIS_SR,
  VOCAL_MAX_FREQ,
  VOCAL_MIN_FREQ
} from '../../../shared/core/constants.js';
import { computeRms, rmsToDb } from '../../../shared/audio/yin.js';

export const DEFAULT_VOCAL_HPF_HZ = 55;
export const DEFAULT_VOCAL_LPF_HZ = 1050;
export const DEFAULT_TARGET_PEAK = 0.9;
export const DEFAULT_MAX_GAIN = 12;
export const DEFAULT_MIN_SIGNAL_PEAK = 1e-4;
export const DEFAULT_FRAME_WIN_SEC = 0.03;
export const DEFAULT_FRAME_HOP_SEC = 0.01;
export const DEFAULT_SILENCE_DB = -100;

const BUTTERWORTH_2_Q = Math.SQRT1_2;
const BUTTERWORTH_4_Q1 = 1 / (2 * Math.cos(Math.PI / 8));
const BUTTERWORTH_4_Q2 = 1 / (2 * Math.cos((3 * Math.PI) / 8));
const ACTIVE_FLOOR_MIN_DB = -95;

const sanitizeSample = (value) => (Number.isFinite(value) ? value : 0);

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const getSampleLength = (input) => {
  if (!input) return 0;
  if (typeof input.getChannelData === 'function' && Number.isInteger(input.numberOfChannels) && input.numberOfChannels > 0) {
    return Number.isInteger(input.length) && input.length >= 0 ? input.length : input.getChannelData(0).length;
  }
  if (Array.isArray(input) && input.length > 0 && (ArrayBuffer.isView(input[0]) || Array.isArray(input[0]))) {
    return input[0].length || 0;
  }
  if (ArrayBuffer.isView(input) || Array.isArray(input)) {
    return input.length || 0;
  }
  return 0;
};

export function toMonoFloat32(input, maxSamples = Infinity) {
  const totalLen = getSampleLength(input);
  if (totalLen <= 0) return new Float32Array(0);
  const limit = Number.isFinite(maxSamples) && maxSamples >= 0
    ? Math.min(totalLen, Math.floor(maxSamples))
    : totalLen;
  if (limit <= 0) return new Float32Array(0);

  const out = new Float32Array(limit);

  if (typeof input.getChannelData === 'function' && Number.isInteger(input.numberOfChannels) && input.numberOfChannels > 0) {
    const channelCount = input.numberOfChannels;
    if (channelCount === 1) {
      const ch0 = input.getChannelData(0);
      for (let i = 0; i < limit; i += 1) {
        out[i] = sanitizeSample(ch0[i]);
      }
      return out;
    }
    const channels = [];
    for (let c = 0; c < channelCount; c += 1) {
      channels.push(input.getChannelData(c));
    }
    const inv = 1 / channelCount;
    for (let i = 0; i < limit; i += 1) {
      let sum = 0;
      for (let c = 0; c < channelCount; c += 1) {
        sum += sanitizeSample(channels[c][i]);
      }
      out[i] = sum * inv;
    }
    return out;
  }

  if (Array.isArray(input) && input.length > 0 && (ArrayBuffer.isView(input[0]) || Array.isArray(input[0]))) {
    const channelCount = input.length;
    if (channelCount === 1) {
      const ch0 = input[0];
      for (let i = 0; i < limit; i += 1) {
        out[i] = sanitizeSample(ch0[i]);
      }
      return out;
    }
    const inv = 1 / channelCount;
    for (let i = 0; i < limit; i += 1) {
      let sum = 0;
      for (let c = 0; c < channelCount; c += 1) {
        const ch = input[c];
        sum += ch && i < ch.length ? sanitizeSample(ch[i]) : 0;
      }
      out[i] = sum * inv;
    }
    return out;
  }

  for (let i = 0; i < limit; i += 1) {
    out[i] = sanitizeSample(input[i]);
  }
  return out;
}

export function computeMean(pcm) {
  if (!pcm || typeof pcm.length !== 'number' || pcm.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    sum += sanitizeSample(pcm[i]);
  }
  return sum / pcm.length;
}

export function computePeak(pcm) {
  if (!pcm || typeof pcm.length !== 'number' || pcm.length === 0) return 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const abs = Math.abs(sanitizeSample(pcm[i]));
    if (abs > peak) peak = abs;
  }
  return peak;
}

const removeDcOffsetInPlace = (buf) => {
  if (!buf || buf.length === 0) return 0;
  const mean = computeMean(buf);
  if (Math.abs(mean) < 1e-8) return mean;
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] -= mean;
  }
  return mean;
};

export function removeDcOffset(input) {
  const buf = toMonoFloat32(input);
  removeDcOffsetInPlace(buf);
  return buf;
}

export function createBiquadCoeffs(type, sampleRate, cutoffFreq, q = BUTTERWORTH_2_Q) {
  const sr = toPositiveNumber(sampleRate, TARGET_ANALYSIS_SR);
  const fc = clampNumber(toPositiveNumber(cutoffFreq, 1000), 1, sr * 0.49);
  const safeQ = toPositiveNumber(q, BUTTERWORTH_2_Q);
  const omega = (2 * Math.PI * fc) / sr;
  const sinW = Math.sin(omega);
  const cosW = Math.cos(omega);
  const alpha = sinW / (2 * safeQ);
  const a0 = 1 + alpha;

  if (type === 'highpass') {
    const half = (1 + cosW) * 0.5;
    return {
      b0: half / a0,
      b1: -(1 + cosW) / a0,
      b2: half / a0,
      a1: (-2 * cosW) / a0,
      a2: (1 - alpha) / a0
    };
  }

  const half = (1 - cosW) * 0.5;
  return {
    b0: half / a0,
    b1: (1 - cosW) / a0,
    b2: half / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0
  };
}

const applyBiquadInPlace = (buf, coeffs) => {
  if (!buf || buf.length === 0 || !coeffs) return buf;
  const { b0, b1, b2, a1, a2 } = coeffs;
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const x = sanitizeSample(buf[i]);
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    buf[i] = y;
  }
  return buf;
};

const applyFilterChainInPlace = (buf, sampleRate, type, cutoffFreq, order = 2) => {
  if (!buf || buf.length === 0) return 0;
  const sr = toPositiveNumber(sampleRate, TARGET_ANALYSIS_SR);
  const rawCutoff = Number(cutoffFreq);
  if (!Number.isFinite(rawCutoff) || rawCutoff <= 0) return 0;
  const effectiveCutoff = clampNumber(rawCutoff, 1, sr * 0.45);
  if (order === 4) {
    applyBiquadInPlace(buf, createBiquadCoeffs(type, sr, effectiveCutoff, BUTTERWORTH_4_Q1));
    applyBiquadInPlace(buf, createBiquadCoeffs(type, sr, effectiveCutoff, BUTTERWORTH_4_Q2));
    return effectiveCutoff;
  }
  applyBiquadInPlace(buf, createBiquadCoeffs(type, sr, effectiveCutoff, BUTTERWORTH_2_Q));
  return effectiveCutoff;
};

export function applyBiquadFilter(input, coeffs) {
  const buf = toMonoFloat32(input);
  applyBiquadInPlace(buf, coeffs);
  return buf;
}

export function applyLowPassFilter(input, sampleRate, cutoffFreq = DEFAULT_VOCAL_LPF_HZ, options = {}) {
  const buf = toMonoFloat32(input);
  const opts = options && typeof options === 'object' ? options : {};
  const order = opts.order === 2 ? 2 : 4;
  applyFilterChainInPlace(buf, sampleRate, 'lowpass', cutoffFreq, order);
  return buf;
}

export function applyHighPassFilter(input, sampleRate, cutoffFreq = DEFAULT_VOCAL_HPF_HZ, options = {}) {
  const buf = toMonoFloat32(input);
  const opts = options && typeof options === 'object' ? options : {};
  const order = opts.order === 4 ? 4 : 2;
  applyFilterChainInPlace(buf, sampleRate, 'highpass', cutoffFreq, order);
  return buf;
}

export function resampleLinear(input, sourceSr, targetSr = TARGET_ANALYSIS_SR) {
  const buf = input instanceof Float32Array ? input : toMonoFloat32(input);
  if (buf.length === 0) return new Float32Array(0);
  const srcRate = toPositiveNumber(sourceSr, TARGET_ANALYSIS_SR);
  const dstRate = toPositiveNumber(targetSr, TARGET_ANALYSIS_SR);
  if (Math.abs(srcRate - dstRate) < 1e-3) {
    return new Float32Array(buf);
  }
  const ratio = srcRate / dstRate;
  const outLen = Math.max(1, Math.floor(buf.length / ratio));
  const out = new Float32Array(outLen);
  const lastIdx = buf.length - 1;
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    if (idx >= lastIdx) {
      out[i] = buf[lastIdx];
    } else {
      const frac = pos - idx;
      const s0 = buf[idx];
      out[i] = s0 + (buf[idx + 1] - s0) * frac;
    }
  }
  return out;
}

const normalizeInPlace = (buf, options = {}) => {
  if (!buf || buf.length === 0) {
    return { originalPeak: 0, originalRms: 0, peak: 0, rms: 0, gainApplied: 1 };
  }
  const opts = options && typeof options === 'object' ? options : {};
  const targetPeak = clampNumber(toPositiveNumber(opts.targetPeak, DEFAULT_TARGET_PEAK), 0.05, 1);
  const maxGain = toPositiveNumber(opts.maxGain, DEFAULT_MAX_GAIN);
  const minSignalPeak = toNonNegativeNumber(opts.minSignalPeak, DEFAULT_MIN_SIGNAL_PEAK);

  const originalPeak = computePeak(buf);
  const originalRms = computeRms(buf);
  if (originalPeak <= minSignalPeak || originalPeak <= 0) {
    return {
      originalPeak,
      originalRms,
      peak: originalPeak,
      rms: originalRms,
      gainApplied: 1
    };
  }

  const gainApplied = Math.min(targetPeak / originalPeak, maxGain);
  if (Math.abs(gainApplied - 1) > 1e-4) {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] *= gainApplied;
    }
  }
  return {
    originalPeak,
    originalRms,
    peak: originalPeak * gainApplied,
    rms: originalRms * gainApplied,
    gainApplied
  };
};

export function normalizePcm(input, options = {}) {
  const pcm = toMonoFloat32(input);
  const stats = normalizeInPlace(pcm, options);
  return { pcm, ...stats };
}

export function computeFrameEnergies(pcm, sampleRate, options = {}) {
  const buf = pcm instanceof Float32Array ? pcm : toMonoFloat32(pcm);
  const sr = toPositiveNumber(sampleRate, TARGET_ANALYSIS_SR);
  const opts = options && typeof options === 'object' ? options : {};
  const minFreq = toPositiveNumber(opts.minFreq, VOCAL_MIN_FREQ);
  const maxFreq = Math.max(minFreq + 1, toPositiveNumber(opts.maxFreq, VOCAL_MAX_FREQ));
  const winSec = toPositiveNumber(opts.winSec, DEFAULT_FRAME_WIN_SEC);
  const hopSec = toPositiveNumber(opts.hopSec, DEFAULT_FRAME_HOP_SEC);
  const minWinSize = Number.isInteger(opts.minWinSize) && opts.minWinSize > 0 ? opts.minWinSize : 256;
  const minHopSize = Number.isInteger(opts.minHopSize) && opts.minHopSize > 0 ? opts.minHopSize : 80;
  const maxTauLimit = Number.isInteger(opts.maxTauLimit) && opts.maxTauLimit > 0 ? opts.maxTauLimit : 400;

  const minTau = Math.max(2, Math.floor(sr / maxFreq));
  const maxTau = Math.min(Math.floor(sr / minFreq), maxTauLimit);
  const winSize = Math.max(minWinSize, Math.round(sr * winSec));
  const hop = Math.max(minHopSize, Math.round(sr * hopSec));
  const totalFrames = Math.max(0, Math.floor((buf.length - winSize - maxTau - 1) / hop));

  const frameRms = new Float32Array(totalFrames);
  const frameDb = new Float32Array(totalFrames);

  for (let f = 0; f < totalFrames; f += 1) {
    const rms = computeRms(buf, f * hop, winSize);
    frameRms[f] = rms;
    frameDb[f] = rms > 1e-6 ? rmsToDb(rms) : DEFAULT_SILENCE_DB;
  }

  return {
    winSize,
    hop,
    minTau,
    maxTau,
    totalFrames,
    frameRms,
    frameDb
  };
}

const computePercentile = (sorted, ratio) => {
  const len = sorted.length;
  if (len === 0) return NaN;
  if (len === 1) return sorted[0];
  const pos = clampNumber(ratio, 0, 1) * (len - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(len - 1, lo + 1);
  const frac = pos - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
};

export function estimateAdaptiveGateDb(frameDbValues, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const minDb = Number.isFinite(Number(opts.minDb)) ? Number(opts.minDb) : NOISE_GATE_MIN_DB;
  const maxDb = Number.isFinite(Number(opts.maxDb)) ? Number(opts.maxDb) : NOISE_GATE_MAX_DB;
  const fallbackDb = clampNumber(
    Number.isFinite(Number(opts.fallbackDb)) ? Number(opts.fallbackDb) : DEFAULT_NOISE_GATE_DB,
    minDb,
    maxDb
  );

  if (!frameDbValues || typeof frameDbValues.length !== 'number' || frameDbValues.length === 0) {
    return fallbackDb;
  }

  const active = [];
  for (let i = 0; i < frameDbValues.length; i += 1) {
    const val = Number(frameDbValues[i]);
    if (Number.isFinite(val) && val > ACTIVE_FLOOR_MIN_DB) {
      active.push(val);
    }
  }

  if (active.length === 0) {
    return fallbackDb;
  }

  active.sort((a, b) => a - b);

  const floorPct = Number.isFinite(Number(opts.floorPercentile)) ? Number(opts.floorPercentile) : 0.15;
  const peakPct = Number.isFinite(Number(opts.peakPercentile)) ? Number(opts.peakPercentile) : 0.9;
  const floorOffsetDb = Number.isFinite(Number(opts.floorOffsetDb)) ? Number(opts.floorOffsetDb) : 10;
  const peakDropDb = Number.isFinite(Number(opts.peakDropDb)) ? Number(opts.peakDropDb) : 26;
  const flatRangeDb = toPositiveNumber(opts.flatRangeDb, 12);
  const silencePeakDb = Number.isFinite(Number(opts.silencePeakDb)) ? Number(opts.silencePeakDb) : -65;
  const quietPeakDb = Number.isFinite(Number(opts.quietPeakDb)) ? Number(opts.quietPeakDb) : -35;

  const floorDb = computePercentile(active, floorPct);
  const peakDb = computePercentile(active, peakPct);
  const rangeDb = peakDb - floorDb;

  let gateDb;
  if (peakDb <= silencePeakDb) {
    gateDb = fallbackDb;
  } else if (rangeDb < flatRangeDb) {
    gateDb = peakDb <= quietPeakDb ? peakDb + 4 : floorDb - 6;
  } else {
    gateDb = Math.max(floorDb + floorOffsetDb, peakDb - peakDropDb);
  }

  const clamped = clampNumber(gateDb, minDb, maxDb);
  return opts.round === false ? clamped : Math.round(clamped);
}

export function prepareVocalPcm16k(input, sampleRate = TARGET_ANALYSIS_SR, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const targetSr = toPositiveNumber(opts.targetSampleRate, TARGET_ANALYSIS_SR);
  const originalSampleRate = toPositiveNumber(sampleRate, targetSr);
  const maxSeconds = toPositiveNumber(opts.maxSeconds, MAX_RECORDING_SECONDS);
  const requestedLpf = opts.lpfFreq === undefined ? DEFAULT_VOCAL_LPF_HZ : Number(opts.lpfFreq);
  const requestedHpf = opts.hpfFreq === undefined ? DEFAULT_VOCAL_HPF_HZ : Number(opts.hpfFreq);
  const filterOrder = opts.lpfOrder === 2 ? 2 : 4;
  const shouldNormalize = opts.normalize !== false;
  const shouldRemoveDc = opts.removeDc !== false;
  const upsample = Boolean(opts.upsample);

  const originalSamples = getSampleLength(input);
  const originalDurationSec = originalSamples / originalSampleRate;
  const maxInputSamples = Math.max(1, Math.floor(maxSeconds * originalSampleRate));
  const truncated = originalSamples > maxInputSamples;

  if (originalSamples <= 0) {
    return {
      pcm: new Float32Array(0),
      sr: targetSr,
      originalSampleRate,
      originalSamples: 0,
      outputSamples: 0,
      originalDurationSec: 0,
      durationSec: 0,
      maxSeconds,
      truncated: false,
      dcOffset: 0,
      originalPeak: 0,
      originalRms: 0,
      peak: 0,
      rms: 0,
      gainApplied: 1,
      antiAliased: false,
      hpfCutoffHz: 0,
      lpfCutoffHz: 0
    };
  }

  let working = toMonoFloat32(input, maxInputSamples);
  const dcOffset = shouldRemoveDc ? removeDcOffsetInPlace(working) : 0;
  const rawPeak = computePeak(working);
  const rawRms = computeRms(working);

  const needsDownsample = originalSampleRate > targetSr + 1;
  const needsUpsample = upsample && originalSampleRate < targetSr - 1;
  let outputSr = originalSampleRate;
  let antiAliased = false;
  let lpfCutoffHz = 0;

  if (needsDownsample) {
    const aaMax = Math.min(originalSampleRate * 0.45, targetSr * 0.42);
    const cutoff = Number.isFinite(requestedLpf) && requestedLpf > 0
      ? Math.min(requestedLpf, aaMax)
      : aaMax;
    lpfCutoffHz = applyFilterChainInPlace(working, originalSampleRate, 'lowpass', cutoff, filterOrder);
    antiAliased = lpfCutoffHz > 0;
    working = resampleLinear(working, originalSampleRate, targetSr);
    outputSr = targetSr;
  } else {
    if (needsUpsample) {
      working = resampleLinear(working, originalSampleRate, targetSr);
      outputSr = targetSr;
    }
    if (Number.isFinite(requestedLpf) && requestedLpf > 0) {
      const maxSafe = outputSr * 0.45;
      lpfCutoffHz = applyFilterChainInPlace(
        working,
        outputSr,
        'lowpass',
        Math.min(requestedLpf, maxSafe),
        filterOrder
      );
    }
  }

  let hpfCutoffHz = 0;
  if (Number.isFinite(requestedHpf) && requestedHpf > 0) {
    const maxHpf = lpfCutoffHz > 0 ? Math.min(outputSr * 0.35, lpfCutoffHz * 0.5) : outputSr * 0.35;
    if (maxHpf > 1) {
      hpfCutoffHz = applyFilterChainInPlace(
        working,
        outputSr,
        'highpass',
        Math.min(requestedHpf, maxHpf),
        2
      );
    }
  }

  let peak = computePeak(working);
  let rms = computeRms(working);
  let gainApplied = 1;

  if (shouldNormalize) {
    const norm = normalizeInPlace(working, {
      targetPeak: opts.targetPeak,
      maxGain: opts.maxGain,
      minSignalPeak: opts.minSignalPeak
    });
    peak = norm.peak;
    rms = norm.rms;
    gainApplied = norm.gainApplied;
  }

  return {
    pcm: working,
    sr: outputSr,
    originalSampleRate,
    originalSamples,
    outputSamples: working.length,
    originalDurationSec,
    durationSec: working.length / outputSr,
    maxSeconds,
    truncated,
    dcOffset,
    originalPeak: rawPeak,
    originalRms: rawRms,
    peak,
    rms,
    gainApplied,
    antiAliased,
    hpfCutoffHz,
    lpfCutoffHz
  };
}

export default prepareVocalPcm16k;
