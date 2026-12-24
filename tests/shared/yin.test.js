import { describe, expect, it } from 'vitest';
import {
  TUNER_FFT_SIZE,
  VOCAL_FFT_SIZE
} from '../../src/shared/core/constants.js';
import {
  computeRms,
  computeYinCmndf,
  detectPitchYIN,
  refineTauParabolic,
  rmsToDb
} from '../../src/shared/audio/yin.js';

function createSineWave(freq, sampleRate, length, amplitude = 0.5, phaseOffset = 0) {
  const buf = new Float32Array(length);
  const omega = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < length; i += 1) {
    buf[i] = amplitude * Math.sin(omega * i + phaseOffset);
  }
  return buf;
}

function createHarmonicWave(freq, sampleRate, length, harmonics = [1, 0.5, 0.25], amplitude = 0.4) {
  const buf = new Float32Array(length);
  const omega = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < length; i += 1) {
    let sample = 0;
    for (let h = 0; h < harmonics.length; h += 1) {
      sample += harmonics[h] * Math.sin(omega * (h + 1) * i);
    }
    buf[i] = amplitude * sample;
  }
  return buf;
}

function createDeterministicNoise(length, amplitude = 0.5, seedInit = 123456789) {
  const buf = new Float32Array(length);
  let seed = seedInit >>> 0;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    buf[i] = ((seed / 0xffffffff) * 2 - 1) * amplitude;
  }
  return buf;
}

describe('computeRms', () => {
  it('returns 0 for empty or invalid buffers', () => {
    expect(computeRms(null)).toBe(0);
    expect(computeRms(undefined)).toBe(0);
    expect(computeRms(new Float32Array(0))).toBe(0);
    expect(computeRms(new Float32Array([0.5, 0.5]), 4)).toBe(0);
    expect(computeRms(new Float32Array([0.5, 0.5]), 0, 0)).toBe(0);
  });

  it('computes RMS accurately with full buffer and slices', () => {
    const buf = new Float32Array([1, 1, 0.5, -0.5, 0.5, -0.5]);
    expect(computeRms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 6);
    expect(computeRms(buf, 2, 4)).toBeCloseTo(0.5, 6);
    expect(computeRms(buf, 2, 100)).toBeCloseTo(0.5, 6);
  });
});

describe('rmsToDb', () => {
  it('clamps silence and invalid values to -100 dB', () => {
    expect(rmsToDb(0)).toBe(-100);
    expect(rmsToDb(-0.5)).toBe(-100);
    expect(rmsToDb(1e-6)).toBe(-100);
    expect(rmsToDb(Number.NaN)).toBe(-100);
  });

  it('converts valid linear amplitudes to decibels', () => {
    expect(rmsToDb(1)).toBeCloseTo(0, 6);
    expect(rmsToDb(0.1)).toBeCloseTo(-20, 5);
    expect(rmsToDb(0.5)).toBeCloseTo(-6.0206, 3);
  });
});

describe('computeYinCmndf', () => {
  it('returns empty Float32Array for invalid bounds', () => {
    const buf = new Float32Array(128);
    expect(computeYinCmndf(null, 0, 64, 32).length).toBe(0);
    expect(computeYinCmndf(buf, -1, 64, 32).length).toBe(0);
    expect(computeYinCmndf(buf, 0, 0, 32).length).toBe(0);
    expect(computeYinCmndf(buf, 0, 64, 0).length).toBe(0);
    expect(computeYinCmndf(buf, 10, 64, 60).length).toBe(0);
  });

  it('produces deep minimum near true period and sets lag 0 to 1', () => {
    const sr = 48000;
    const freq = 400;
    const expectedTau = sr / freq;
    const buf = createSineWave(freq, sr, 2048);
    const cmndf = computeYinCmndf(buf, 0, 1024, 300);

    expect(cmndf.length).toBe(301);
    expect(cmndf[0]).toBe(1);
    expect(cmndf[expectedTau]).toBeLessThan(0.01);
  });

  it('returns 1 across all lags for silent input', () => {
    const silence = new Float32Array(1024);
    const cmndf = computeYinCmndf(silence, 0, 512, 200);
    expect(cmndf[0]).toBe(1);
    expect(cmndf[100]).toBe(1);
    expect(cmndf[200]).toBe(1);
  });

  it('reuses provided output buffer when large enough and reallocates otherwise', () => {
    const buf = createSineWave(440, 48000, 2048);
    const exactOut = new Float32Array(251);
    const smallOut = new Float32Array(100);

    const reused = computeYinCmndf(buf, 0, 1024, 250, exactOut);
    const allocated = computeYinCmndf(buf, 0, 1024, 250, smallOut);

    expect(reused).toBe(exactOut);
    expect(allocated).not.toBe(smallOut);
    expect(allocated.length).toBe(251);
  });
});

describe('refineTauParabolic', () => {
  it('returns -1 for invalid input arrays or non-finite tau', () => {
    expect(refineTauParabolic(null, 5)).toBe(-1);
    expect(refineTauParabolic(new Float32Array(0), 5)).toBe(-1);
    expect(refineTauParabolic(new Float32Array([1, 0.5, 1]), Number.NaN)).toBe(-1);
  });

  it('interpolates exact minimum of a parabola', () => {
    const target = 10.35;
    const cmndf = new Float32Array(20);
    for (let i = 0; i < cmndf.length; i += 1) {
      cmndf[i] = (i - target) ** 2 + 0.05;
    }
    expect(refineTauParabolic(cmndf, 10, 1, 19)).toBeCloseTo(target, 5);
  });

  it('returns integer tau on boundaries, flat regions, or unstable delta', () => {
    const flat = new Float32Array([1, 0.5, 0.5, 0.5, 1]);
    expect(refineTauParabolic(flat, 2, 1, 4)).toBe(2);
    expect(refineTauParabolic(flat, 1, 1, 4)).toBe(1);
    expect(refineTauParabolic(flat, 4, 1, 4)).toBe(4);

    const concave = new Float32Array([0.1, 0.15, 0.18, 0.5]);
    expect(refineTauParabolic(concave, 1, 0, 3)).toBe(1);
  });
});

describe('detectPitchYIN', () => {
  it('returns empty result for invalid, short, or zero-rate inputs', () => {
    const shortBuf = createSineWave(440, 48000, 200);
    const validBuf = createSineWave(440, 48000, VOCAL_FFT_SIZE);

    expect(detectPitchYIN(null, 48000)).toEqual({ freq: -1, clarity: 0, tau: -1, cmndfValue: 1 });
    expect(detectPitchYIN(validBuf, 0)).toEqual({ freq: -1, clarity: 0, tau: -1, cmndfValue: 1 });
    expect(detectPitchYIN(validBuf, -44100)).toEqual({ freq: -1, clarity: 0, tau: -1, cmndfValue: 1 });
    expect(detectPitchYIN(shortBuf, 48000)).toEqual({ freq: -1, clarity: 0, tau: -1, cmndfValue: 1 });
  });

  it('rejects pure silence and white noise', () => {
    const silence = new Float32Array(VOCAL_FFT_SIZE);
    const noise = createDeterministicNoise(VOCAL_FFT_SIZE, 0.5);

    const silenceRes = detectPitchYIN(silence, 48000);
    const noiseRes = detectPitchYIN(noise, 48000);

    expect(silenceRes.freq).toBe(-1);
    expect(silenceRes.tau).toBe(-1);
    expect(silenceRes.clarity).toBe(0);
    expect(silenceRes.cmndfValue).toBe(1);

    expect(noiseRes.freq).toBe(-1);
    expect(noiseRes.tau).toBe(-1);
    expect(noiseRes.clarity).toBeLessThan(0.4);
  });

  it('detects vocal sine frequencies accurately across sample rates and phases', () => {
    const cases = [
      { freq: 110, sr: 48000, phase: 0, amp: 0.5 },
      { freq: 261.63, sr: 44100, phase: 1.2, amp: 0.4 },
      { freq: 440, sr: 48000, phase: 0.4, amp: 0.02 },
      { freq: 442, sr: 48000, phase: 2.1, amp: 0.5 },
      { freq: 432, sr: 44100, phase: 0, amp: 0.6 },
      { freq: 659.25, sr: 48000, phase: 0.8, amp: 0.5 }
    ];

    cases.forEach(({ freq, sr, phase, amp }) => {
      const buf = createSineWave(freq, sr, VOCAL_FFT_SIZE, amp, phase);
      const res = detectPitchYIN(buf, sr, false);
      expect(res.freq).toBeGreaterThan(0);
      expect(Math.abs(res.freq - freq)).toBeLessThan(0.6);
      expect(res.clarity).toBeGreaterThan(0.95);
      expect(res.tau).toBeGreaterThan(0);
      expect(res.cmndfValue).toBeLessThan(0.05);
    });
  });

  it('locks onto fundamental frequency for harmonic-rich vocal waveforms', () => {
    const sr = 48000;
    const fundamental = 220;
    const buf = createHarmonicWave(fundamental, sr, VOCAL_FFT_SIZE, [1, 0.5, 0.25]);
    const res = detectPitchYIN(buf, sr);

    expect(res.freq).toBeGreaterThan(0);
    expect(Math.abs(res.freq - fundamental)).toBeLessThan(0.8);
    expect(res.clarity).toBeGreaterThan(0.92);
  });

  it('supports bass E1 and high frequencies in tuner mode with 8192 window', () => {
    const sr = 48000;
    const bassE1 = 41.2;
    const guitarE2 = 82.41;
    const highE5 = 659.25;
    const highB5 = 987.77;

    const e1Buf = createSineWave(bassE1, sr, TUNER_FFT_SIZE, 0.5);
    const e1TunerRes = detectPitchYIN(e1Buf, sr, true);
    const e1VocalRes = detectPitchYIN(e1Buf, sr, false);

    expect(Math.abs(e1TunerRes.freq - bassE1)).toBeLessThan(0.4);
    expect(e1TunerRes.clarity).toBeGreaterThan(0.95);
    expect(e1VocalRes.freq).toBe(-1);

    const e2Res = detectPitchYIN(createSineWave(guitarE2, sr, TUNER_FFT_SIZE), sr, { isTuner: true });
    const e5Res = detectPitchYIN(createSineWave(highE5, sr, TUNER_FFT_SIZE), sr, { isTuner: true });
    const b5Res = detectPitchYIN(createSineWave(highB5, sr, TUNER_FFT_SIZE), sr, { isTuner: true });

    expect(Math.abs(e2Res.freq - guitarE2)).toBeLessThan(0.5);
    expect(Math.abs(e5Res.freq - highE5)).toBeLessThan(1.0);
    expect(Math.abs(b5Res.freq - highB5)).toBeLessThan(1.5);
  });

  it('respects offset and fallbackThreshold options', () => {
    const sr = 48000;
    const offset = 2048;
    const signal = createSineWave(440, sr, VOCAL_FFT_SIZE);
    const padded = new Float32Array(offset + VOCAL_FFT_SIZE);
    padded.set(signal, offset);

    const offsetRes = detectPitchYIN(padded, sr, { offset });
    expect(Math.abs(offsetRes.freq - 440)).toBeLessThan(0.5);

    const clean = createSineWave(330, sr, VOCAL_FFT_SIZE, 0.5);
    const noise = createDeterministicNoise(VOCAL_FFT_SIZE, 0.32, 987654321);
    const noisy = new Float32Array(VOCAL_FFT_SIZE);
    for (let i = 0; i < VOCAL_FFT_SIZE; i += 1) {
      noisy[i] = clean[i] + noise[i];
    }

    const strictRes = detectPitchYIN(noisy, sr, {
      threshold: 0.05,
      fallbackThreshold: 0.1
    });
    const looseRes = detectPitchYIN(noisy, sr, {
      threshold: 0.05,
      fallbackThreshold: 0.45
    });

    expect(strictRes.freq).toBe(-1);
    expect(strictRes.tau).toBe(-1);
    expect(Math.abs(looseRes.freq - 330)).toBeLessThan(2.5);
  });
});
