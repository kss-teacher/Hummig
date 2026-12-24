import {
  BPM_MAX,
  BPM_MIN,
  TAP_TEMPO_MIN_INTERVAL_MS,
  TAP_TEMPO_WINDOW_MS
} from '../../../shared/core/constants.js';
import { getTempoMarking } from '../../../shared/core/musicTheory.js';

const DEFAULT_MAX_TAPS = 8;
const MIN_MAX_TAPS = 2;
const MAX_MAX_TAPS = 32;

const defaultNow = () => (
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);

const resolvePositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const resolveNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const resolveMaxTaps = (value, fallback = DEFAULT_MAX_TAPS) => {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(MIN_MAX_TAPS, Math.min(MAX_MAX_TAPS, numeric));
};

const clampBpm = (value, minBpm, maxBpm) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return minBpm;
  return Math.max(minBpm, Math.min(maxBpm, Math.round(numeric)));
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

export function computeIntervals(timestamps) {
  if (!Array.isArray(timestamps) || timestamps.length < 2) {
    return [];
  }
  const intervals = [];
  for (let i = 1; i < timestamps.length; i += 1) {
    const prev = timestamps[i - 1];
    const curr = timestamps[i];
    if (typeof prev !== 'number' || typeof curr !== 'number') continue;
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;
    const diff = curr - prev;
    if (diff > 0) {
      intervals.push(diff);
    }
  }
  return intervals;
}

export function computeBpmFromIntervals(intervals, minBpm = BPM_MIN, maxBpm = BPM_MAX) {
  if (!Array.isArray(intervals) || intervals.length === 0) {
    return {
      bpm: null,
      rawBpm: null,
      avgIntervalMs: null,
      tempoMarking: null
    };
  }
  let sum = 0;
  let count = 0;
  for (let i = 0; i < intervals.length; i += 1) {
    const value = Number(intervals[i]);
    if (!Number.isFinite(value) || value <= 0) continue;
    sum += value;
    count += 1;
  }
  if (count === 0) {
    return {
      bpm: null,
      rawBpm: null,
      avgIntervalMs: null,
      tempoMarking: null
    };
  }
  const avgIntervalMs = sum / count;
  const rawBpm = 60000 / avgIntervalMs;
  const safeMin = resolvePositiveNumber(minBpm, BPM_MIN);
  const safeMax = Math.max(safeMin, resolvePositiveNumber(maxBpm, BPM_MAX));
  const bpm = clampBpm(rawBpm, safeMin, safeMax);
  return {
    bpm,
    rawBpm,
    avgIntervalMs,
    tempoMarking: getTempoMarking(bpm)
  };
}

export function createTapTempo(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowFn = typeof opts.now === 'function' ? opts.now : defaultNow;
  const windowMs = resolvePositiveNumber(opts.windowMs, TAP_TEMPO_WINDOW_MS);
  const minIntervalMs = resolveNonNegativeNumber(opts.minIntervalMs, TAP_TEMPO_MIN_INTERVAL_MS);
  const maxTaps = resolveMaxTaps(opts.maxTaps, DEFAULT_MAX_TAPS);
  const minBpm = resolvePositiveNumber(opts.minBpm, BPM_MIN);
  const maxBpm = Math.max(minBpm, resolvePositiveNumber(opts.maxBpm, BPM_MAX));

  let taps = [];
  let lastBpm = null;
  let lastRawBpm = null;
  let lastAvgIntervalMs = null;

  let onBpmHandler = typeof opts.onBpm === 'function' ? opts.onBpm : null;
  let onResetHandler = typeof opts.onReset === 'function' ? opts.onReset : null;

  const resolveTimestamp = (timestamp) => {
    if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
      return timestamp;
    }
    const candidate = Number(nowFn());
    return Number.isFinite(candidate) ? candidate : Date.now();
  };

  const isExpired = (timestamp = undefined) => {
    if (taps.length === 0) return false;
    const now = resolveTimestamp(timestamp);
    const diff = now - taps[taps.length - 1];
    return diff < 0 || diff > windowMs;
  };

  const clearHistory = () => {
    taps = [];
    lastBpm = null;
    lastRawBpm = null;
    lastAvgIntervalMs = null;
  };

  const reset = (reason = 'manual') => {
    const hadTaps = taps.length > 0 || lastBpm !== null;
    clearHistory();
    if (hadTaps) {
      safeInvoke(onResetHandler, { reason });
    }
    return hadTaps;
  };

  const tap = (timestamp = undefined) => {
    const ts = resolveTimestamp(timestamp);

    if (taps.length === 0) {
      taps.push(ts);
      lastBpm = null;
      lastRawBpm = null;
      lastAvgIntervalMs = null;
      return {
        bpm: null,
        rawBpm: null,
        tempoMarking: null,
        avgIntervalMs: null,
        tapCount: 1,
        intervals: [],
        ignored: false,
        reset: false
      };
    }

    const elapsed = ts - taps[taps.length - 1];

    if (elapsed < 0 || elapsed > windowMs) {
      taps = [ts];
      lastBpm = null;
      lastRawBpm = null;
      lastAvgIntervalMs = null;
      safeInvoke(onResetHandler, {
        reason: elapsed < 0 ? 'clock_reset' : 'window_expired',
        timestamp: ts
      });
      return {
        bpm: null,
        rawBpm: null,
        tempoMarking: null,
        avgIntervalMs: null,
        tapCount: 1,
        intervals: [],
        ignored: false,
        reset: true
      };
    }

    if (elapsed < minIntervalMs) {
      return {
        bpm: lastBpm,
        rawBpm: lastRawBpm,
        tempoMarking: lastBpm !== null ? getTempoMarking(lastBpm) : null,
        avgIntervalMs: lastAvgIntervalMs,
        tapCount: taps.length,
        intervals: computeIntervals(taps),
        ignored: true,
        reset: false
      };
    }

    taps.push(ts);
    if (taps.length > maxTaps) {
      taps = taps.slice(taps.length - maxTaps);
    }

    const intervals = computeIntervals(taps);
    const calc = computeBpmFromIntervals(intervals, minBpm, maxBpm);
    lastBpm = calc.bpm;
    lastRawBpm = calc.rawBpm;
    lastAvgIntervalMs = calc.avgIntervalMs;

    const result = {
      bpm: calc.bpm,
      rawBpm: calc.rawBpm,
      tempoMarking: calc.tempoMarking,
      avgIntervalMs: calc.avgIntervalMs,
      tapCount: taps.length,
      intervals,
      ignored: false,
      reset: false
    };

    if (calc.bpm !== null) {
      safeInvoke(onBpmHandler, calc.bpm, result);
    }

    return result;
  };

  const getBpm = () => lastBpm;
  const getTapCount = () => taps.length;
  const getIntervals = () => computeIntervals(taps);

  const getState = (timestamp = undefined) => ({
    bpm: lastBpm,
    rawBpm: lastRawBpm,
    tempoMarking: lastBpm !== null ? getTempoMarking(lastBpm) : null,
    avgIntervalMs: lastAvgIntervalMs,
    tapCount: taps.length,
    intervals: computeIntervals(taps),
    isExpired: isExpired(timestamp),
    windowMs,
    minIntervalMs,
    maxTaps,
    minBpm,
    maxBpm
  });

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onBpm')) {
      onBpmHandler = typeof callbacks.onBpm === 'function' ? callbacks.onBpm : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onReset')) {
      onResetHandler = typeof callbacks.onReset === 'function' ? callbacks.onReset : null;
    }
  };

  const dispose = () => {
    clearHistory();
    onBpmHandler = null;
    onResetHandler = null;
  };

  return Object.freeze({
    tap,
    reset,
    isExpired,
    getBpm,
    getTapCount,
    getIntervals,
    getState,
    setCallbacks,
    dispose
  });
}

export const tapTempo = createTapTempo();

export const {
  tap,
  reset,
  isExpired,
  getBpm,
  getTapCount,
  getIntervals,
  getState,
  setCallbacks,
  dispose
} = tapTempo;

export default tapTempo;
