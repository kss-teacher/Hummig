import { DEFAULT_A4_FREQ } from '../core/constants.js';
import { getA4Freq as getConfiguredA4Freq } from '../core/appConfig.js';
import { midiToFreq } from '../core/musicTheory.js';
import { ensureAudioContext as defaultEnsureAudioContext } from './audioContext.js';

const VALID_WAVE_TYPES = Object.freeze(['sine', 'triangle', 'square', 'sawtooth']);
const MIN_GAIN = 0.0001;
const MIN_VOICE_DURATION_SEC = 0.06;
const MIN_CLICK_DURATION_SEC = 0.02;
const DEFAULT_VOICE_DURATION_SEC = 0.4;
const DEFAULT_VOICE_GAIN = 0.2;
const DEFAULT_CHORD_DURATION_SEC = 0.55;
const DEFAULT_CHORD_STRUM_SEC = 0.012;
const DEFAULT_CHORD_MAX_VOICE_GAIN = 0.085;
const DEFAULT_CHORD_MAX_TOTAL_GAIN = 0.24;
const DEFAULT_CLICK_FREQ = 880;
const DEFAULT_CLICK_GAIN = 0.18;
const DEFAULT_CLICK_DURATION_SEC = 0.055;
const DEFAULT_CLICK_ATTACK_SEC = 0.006;

const normalizeWaveType = (type, fallback = 'triangle') => (
  VALID_WAVE_TYPES.includes(type) ? type : fallback
);

const clampGain = (value, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(MIN_GAIN, Math.min(1, numeric));
};

const safeConnect = (source, target) => {
  if (!source || !target || typeof source.connect !== 'function') return false;
  source.connect(target);
  return true;
};

const safeDisconnect = (node) => {
  if (!node || typeof node.disconnect !== 'function') return;
  try {
    node.disconnect();
  } catch {}
};

export function createSynth(options = {}) {
  const ensureCtx = typeof options.ensureAudioContext === 'function'
    ? options.ensureAudioContext
    : defaultEnsureAudioContext;
  const resolveConfiguredA4 = typeof options.getA4Freq === 'function'
    ? options.getA4Freq
    : getConfiguredA4Freq;
  const activeVoices = new Set();

  const resolveA4 = (overrideA4) => {
    const direct = Number(overrideA4);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const configured = Number(resolveConfiguredA4());
    if (Number.isFinite(configured) && configured > 0) return configured;
    return DEFAULT_A4_FREQ;
  };

  const resolveStartTime = (ctx, startTime, startOffset) => {
    const baseTime = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    if (Number.isFinite(Number(startTime))) {
      return Math.max(baseTime, Number(startTime));
    }
    const offset = Number(startOffset);
    return baseTime + (Number.isFinite(offset) && offset > 0 ? offset : 0);
  };

  const registerVoice = (ctx, osc, gain) => {
    let stopped = false;

    const cleanup = () => {
      stopped = true;
      activeVoices.delete(voice);
      safeDisconnect(osc);
      safeDisconnect(gain);
    };

    const stop = () => {
      if (stopped) return;
      stopped = true;
      activeVoices.delete(voice);
      try {
        const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
        if (typeof gain.gain.cancelScheduledValues === 'function') {
          gain.gain.cancelScheduledValues(now);
        }
        if (typeof gain.gain.setValueAtTime === 'function') {
          const current = Number.isFinite(gain.gain.value) && gain.gain.value > MIN_GAIN
            ? gain.gain.value
            : MIN_GAIN;
          gain.gain.setValueAtTime(current, now);
        }
        if (typeof gain.gain.exponentialRampToValueAtTime === 'function') {
          gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.015);
        }
        if (typeof osc.stop === 'function') {
          osc.stop(now + 0.02);
        }
      } catch {
        safeDisconnect(osc);
        safeDisconnect(gain);
      }
    };

    const voice = Object.freeze({ osc, gain, stop });
    activeVoices.add(voice);
    osc.onended = cleanup;
    return voice;
  };

  const playTone = (freq, toneOptions = {}) => {
    const numericFreq = Number(freq);
    if (!Number.isFinite(numericFreq) || numericFreq <= 0) return null;

    const ctx = ensureCtx();
    if (!ctx || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return null;
    }

    const destination = toneOptions.destination || ctx.destination;
    if (!destination) return null;

    const startAt = resolveStartTime(ctx, toneOptions.startTime, toneOptions.startOffset);
    const rawDuration = Number(toneOptions.durationSec);
    const duration = Math.max(
      MIN_VOICE_DURATION_SEC,
      Number.isFinite(rawDuration) ? rawDuration : DEFAULT_VOICE_DURATION_SEC
    );
    const peakGain = clampGain(toneOptions.gainPeak, DEFAULT_VOICE_GAIN);
    const waveType = normalizeWaveType(toneOptions.type, 'triangle');
    const sustainRatioRaw = Number(toneOptions.sustainRatio);
    const sustainRatio = Number.isFinite(sustainRatioRaw)
      ? Math.max(0.05, Math.min(1, sustainRatioRaw))
      : 0.72;
    const attackRaw = Number(toneOptions.attackSec);
    const attackSec = Number.isFinite(attackRaw) && attackRaw > 0
      ? Math.min(attackRaw, duration * 0.4)
      : Math.min(0.025, duration * 0.15);
    const sustainEndSec = Math.min(
      duration - 0.002,
      Math.max(attackSec + 0.005, duration * 0.82)
    );
    const stopTailSec = Number.isFinite(Number(toneOptions.stopTailSec))
      ? Math.max(0, Number(toneOptions.stopTailSec))
      : 0.02;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = waveType;
      osc.frequency.setValueAtTime(numericFreq, startAt);

      gain.gain.setValueAtTime(MIN_GAIN, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + attackSec);
      gain.gain.linearRampToValueAtTime(Math.max(MIN_GAIN, peakGain * sustainRatio), startAt + sustainEndSec);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startAt + duration);

      safeConnect(osc, gain);
      safeConnect(gain, destination);

      const voice = registerVoice(ctx, osc, gain);
      osc.start(startAt);
      osc.stop(startAt + duration + stopTailSec);
      return voice;
    } catch {
      return null;
    }
  };

  const playSynthVoice = (
    freq,
    durationSec = DEFAULT_VOICE_DURATION_SEC,
    gainPeak = DEFAULT_VOICE_GAIN,
    type = 'triangle',
    startOffset = 0
  ) => playTone(freq, { durationSec, gainPeak, type, startOffset });

  const playMidi = (
    midi,
    durationSec = DEFAULT_VOICE_DURATION_SEC,
    gainPeak = DEFAULT_VOICE_GAIN,
    type = 'triangle',
    startOffset = 0,
    a4Freq = undefined
  ) => {
    const freq = midiToFreq(midi, resolveA4(a4Freq));
    if (freq <= 0) return null;
    return playTone(freq, { durationSec, gainPeak, type, startOffset });
  };

  const playChord = (midis, durationSec = DEFAULT_CHORD_DURATION_SEC, chordOptions = {}) => {
    if (!Array.isArray(midis) || midis.length === 0) return [];
    const validMidis = midis.filter((m) => Number.isFinite(Number(m))).map(Number);
    if (validMidis.length === 0) return [];

    const maxVoiceGain = clampGain(chordOptions.maxVoiceGain, DEFAULT_CHORD_MAX_VOICE_GAIN);
    const maxTotalGain = clampGain(chordOptions.maxTotalGain, DEFAULT_CHORD_MAX_TOTAL_GAIN);
    const perGain = Math.max(MIN_GAIN, Math.min(maxVoiceGain, maxTotalGain / validMidis.length));
    const strumRaw = Number(chordOptions.strumSec);
    const strumSec = Number.isFinite(strumRaw) && strumRaw >= 0 ? strumRaw : DEFAULT_CHORD_STRUM_SEC;
    const baseOffsetRaw = Number(chordOptions.startOffset);
    const baseOffset = Number.isFinite(baseOffsetRaw) && baseOffsetRaw > 0 ? baseOffsetRaw : 0;
    const baseStartTime = Number.isFinite(Number(chordOptions.startTime))
      ? Number(chordOptions.startTime)
      : undefined;
    const waveType = normalizeWaveType(chordOptions.type, 'sine');
    const a4Freq = resolveA4(chordOptions.a4Freq);
    const voices = [];

    validMidis.forEach((midi, index) => {
      const freq = midiToFreq(midi, a4Freq);
      if (freq <= 0) return;
      const offsetDelta = index * strumSec;
      const voice = playTone(freq, {
        durationSec,
        gainPeak: perGain,
        type: waveType,
        startTime: baseStartTime !== undefined ? baseStartTime + offsetDelta : undefined,
        startOffset: baseStartTime === undefined ? baseOffset + offsetDelta : 0,
        destination: chordOptions.destination
      });
      if (voice) voices.push(voice);
    });

    return voices;
  };

  const playClick = (
    startTime,
    freq = DEFAULT_CLICK_FREQ,
    gainPeak = DEFAULT_CLICK_GAIN,
    durationSec = DEFAULT_CLICK_DURATION_SEC
  ) => {
    const numericFreq = Number(freq);
    if (!Number.isFinite(numericFreq) || numericFreq <= 0) return null;

    const ctx = ensureCtx();
    if (!ctx || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
      return null;
    }
    if (!ctx.destination) return null;

    const startAt = resolveStartTime(ctx, startTime, 0);
    const rawDuration = Number(durationSec);
    const duration = Math.max(
      MIN_CLICK_DURATION_SEC,
      Number.isFinite(rawDuration) ? rawDuration : DEFAULT_CLICK_DURATION_SEC
    );
    const peakGain = clampGain(gainPeak, DEFAULT_CLICK_GAIN);
    const attackSec = Math.min(DEFAULT_CLICK_ATTACK_SEC, duration * 0.25);

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(numericFreq, startAt);

      gain.gain.setValueAtTime(MIN_GAIN, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + attackSec);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startAt + duration);

      safeConnect(osc, gain);
      safeConnect(gain, ctx.destination);

      const voice = registerVoice(ctx, osc, gain);
      osc.start(startAt);
      osc.stop(startAt + duration + 0.005);
      return voice;
    } catch {
      return null;
    }
  };

  const stopAllVoices = () => {
    const snapshot = Array.from(activeVoices);
    snapshot.forEach((voice) => voice.stop());
  };

  const getActiveVoiceCount = () => activeVoices.size;

  return Object.freeze({
    playTone,
    playSynthVoice,
    playMidi,
    playChord,
    playClick,
    stopAllVoices,
    getActiveVoiceCount
  });
}

export const synth = createSynth();

export const {
  playTone,
  playSynthVoice,
  playMidi,
  playChord,
  playClick,
  stopAllVoices,
  getActiveVoiceCount
} = synth;

export default synth;
