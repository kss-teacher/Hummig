import {
  TUNER_MAX_FREQ,
  TUNER_MIN_FREQ,
  VOCAL_MAX_FREQ,
  VOCAL_MIN_FREQ
} from '../core/constants.js';

const VOCAL_DEFAULTS = Object.freeze({
  minFreq: VOCAL_MIN_FREQ,
  maxFreq: VOCAL_MAX_FREQ,
  threshold: 0.17,
  fallbackThreshold: 0.26,
  minWindowSize: 128,
  maxWindowSize: 1536,
  offset: 0
});

const TUNER_DEFAULTS = Object.freeze({
  minFreq: TUNER_MIN_FREQ,
  maxFreq: TUNER_MAX_FREQ,
  threshold: 0.14,
  fallbackThreshold: 0.26,
  minWindowSize: 128,
  maxWindowSize: 2048,
  offset: 0
});

const MIN_RMS = 1e-6;
const SILENCE_DB = -100;

const emptyResult = () => ({ freq: -1, clarity: 0, tau: -1, cmndfValue: 1 });

const resolveConfig = (isTunerOrOptions) => {
  if (typeof isTunerOrOptions === 'boolean') {
    return isTunerOrOptions ? TUNER_DEFAULTS : VOCAL_DEFAULTS;
  }
  const opts = isTunerOrOptions && typeof isTunerOrOptions === 'object' ? isTunerOrOptions : {};
  const base = opts.isTuner ? TUNER_DEFAULTS : VOCAL_DEFAULTS;
  const minFreq = Number.isFinite(Number(opts.minFreq)) && Number(opts.minFreq) > 0
    ? Number(opts.minFreq)
    : base.minFreq;
  const maxFreq = Number.isFinite(Number(opts.maxFreq)) && Number(opts.maxFreq) > minFreq
    ? Number(opts.maxFreq)
    : base.maxFreq;
  const threshold = Number.isFinite(Number(opts.threshold))
    ? Math.max(0.01, Math.min(0.95, Number(opts.threshold)))
    : base.threshold;
  const fallbackThreshold = Number.isFinite(Number(opts.fallbackThreshold))
    ? Math.max(threshold, Math.min(0.99, Number(opts.fallbackThreshold)))
    : Math.max(threshold, base.fallbackThreshold);
  const minWindowSize = Number.isFinite(Number(opts.minWindowSize))
    ? Math.max(16, Math.floor(Number(opts.minWindowSize)))
    : base.minWindowSize;
  const maxWindowSize = Number.isFinite(Number(opts.maxWindowSize))
    ? Math.max(minWindowSize, Math.floor(Number(opts.maxWindowSize)))
    : base.maxWindowSize;
  const offset = Number.isFinite(Number(opts.offset))
    ? Math.max(0, Math.floor(Number(opts.offset)))
    : 0;
  return {
    minFreq,
    maxFreq,
    threshold,
    fallbackThreshold,
    minWindowSize,
    maxWindowSize,
    offset
  };
};

export function computeRms(buf, offset = 0, length = undefined) {
  if (!buf || typeof buf.length !== 'number' || buf.length === 0) return 0;
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  if (start >= buf.length) return 0;
  const available = buf.length - start;
  const count = Number.isFinite(Number(length))
    ? Math.max(0, Math.min(available, Math.floor(Number(length))))
    : available;
  if (count === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < count; i += 1) {
    const sample = buf[start + i];
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / count);
}

export function rmsToDb(rms) {
  const numeric = Number(rms);
  if (!Number.isFinite(numeric) || numeric <= MIN_RMS) return SILENCE_DB;
  return 20 * Math.log10(numeric);
}

export function computeYinCmndf(buf, offset = 0, winSize = 0, maxTau = 0, out = null) {
  if (!buf || typeof buf.length !== 'number' || buf.length === 0) {
    return new Float32Array(0);
  }
  const safeOffset = Math.floor(Number(offset) || 0);
  const safeWinSize = Math.floor(Number(winSize) || 0);
  const safeMaxTau = Math.floor(Number(maxTau) || 0);
  if (
    safeOffset < 0 ||
    safeWinSize <= 0 ||
    safeMaxTau <= 0 ||
    safeOffset + safeWinSize + safeMaxTau > buf.length
  ) {
    return new Float32Array(0);
  }

  const cmndf = out instanceof Float32Array && out.length >= safeMaxTau + 1
    ? out
    : new Float32Array(safeMaxTau + 1);
  cmndf[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= safeMaxTau; tau += 1) {
    let sum = 0;
    for (let i = 0; i < safeWinSize; i += 1) {
      const idx = safeOffset + i;
      const diff = buf[idx] - buf[idx + tau];
      sum += diff * diff;
    }
    runningSum += sum;
    cmndf[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
  }

  return cmndf;
}

export function refineTauParabolic(cmndf, tau, minTau = 1, maxTau = undefined) {
  if (!cmndf || typeof cmndf.length !== 'number' || cmndf.length === 0) return -1;
  const safeTau = Math.round(Number(tau));
  if (!Number.isFinite(safeTau)) return -1;
  const upperBound = Number.isFinite(Number(maxTau))
    ? Math.min(cmndf.length - 1, Math.floor(Number(maxTau)))
    : cmndf.length - 1;
  const lowerBound = Math.max(0, Math.floor(Number(minTau) || 0));
  if (safeTau <= lowerBound || safeTau >= upperBound || safeTau - 1 < 0 || safeTau + 1 >= cmndf.length) {
    return safeTau;
  }
  const s0 = cmndf[safeTau - 1];
  const s1 = cmndf[safeTau];
  const s2 = cmndf[safeTau + 1];
  const denom = 2 * (s0 - 2 * s1 + s2);
  if (!Number.isFinite(denom) || Math.abs(denom) <= 1e-6) {
    return safeTau;
  }
  const delta = (s0 - s2) / denom;
  if (!Number.isFinite(delta) || Math.abs(delta) > 1) {
    return safeTau;
  }
  return safeTau + delta;
}

export function detectPitchYIN(buf, sampleRate, isTunerOrOptions = false) {
  if (!buf || typeof buf.length !== 'number' || buf.length < 4) {
    return emptyResult();
  }
  const sr = Number(sampleRate);
  if (!Number.isFinite(sr) || sr <= 0) {
    return emptyResult();
  }

  const cfg = resolveConfig(isTunerOrOptions);
  const available = buf.length - cfg.offset;
  if (available < 4) {
    return emptyResult();
  }

  const minTau = Math.max(2, Math.floor(sr / cfg.maxFreq));
  const maxTau = Math.min(Math.floor(available / 2) - 1, Math.floor(sr / cfg.minFreq));
  const winSize = Math.min(cfg.maxWindowSize, available - maxTau - 1);
  if (winSize < cfg.minWindowSize || maxTau <= minTau) {
    return emptyResult();
  }

  const cmndf = computeYinCmndf(buf, cfg.offset, winSize, maxTau);
  if (cmndf.length === 0) {
    return emptyResult();
  }

  let bestTau = -1;
  let bestVal = 1;
  for (let tau = minTau; tau <= maxTau; tau += 1) {
    if (cmndf[tau] < cfg.threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau += 1;
      }
      bestTau = tau;
      bestVal = cmndf[tau];
      break;
    }
  }

  if (bestTau === -1) {
    for (let tau = minTau; tau <= maxTau; tau += 1) {
      if (cmndf[tau] < bestVal) {
        bestVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (bestTau === -1 || bestVal > cfg.fallbackThreshold) {
      return {
        freq: -1,
        clarity: Math.max(0, Math.min(1, 1 - bestVal)),
        tau: -1,
        cmndfValue: bestVal
      };
    }
  }

  const refinedTau = refineTauParabolic(cmndf, bestTau, minTau, maxTau);
  if (!Number.isFinite(refinedTau) || refinedTau <= 0) {
    return emptyResult();
  }

  const freq = sr / refinedTau;
  if (!Number.isFinite(freq) || freq <= 0) {
    return emptyResult();
  }

  return {
    freq,
    clarity: Math.max(0, Math.min(1, 1 - bestVal)),
    tau: refinedTau,
    cmndfValue: bestVal
  };
}
