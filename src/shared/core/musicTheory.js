import {
  DEFAULT_A4_FREQ,
  DEFAULT_TIME_SIGNATURE,
  MIDI_MAX,
  MIDI_MIN,
  TICKS_PER_QUARTER
} from './constants.js';

export const NOTE_NAMES_SHARP = Object.freeze([
  'C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'
]);

export const NOTE_NAMES_FLAT = Object.freeze([
  'C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'
]);

export const NOTE_NAMES_ASCII_SHARP = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'
]);

export const NOTE_NAMES_ASCII_FLAT = Object.freeze([
  'C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'
]);

export const PITCH_CLASS_MAP = Object.freeze({
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11
});

export const MAJOR_SCALE_INTERVALS = Object.freeze([0, 2, 4, 5, 7, 9, 11]);
export const BLACK_KEY_PITCH_CLASSES = Object.freeze([1, 3, 6, 8, 10]);

export const SHARP_STAFF_STEPS = Object.freeze([0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]);
export const FLAT_STAFF_STEPS = Object.freeze([0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]);

export const SHARP_KEY_SIG_STEPS = Object.freeze([8, 5, 9, 6, 3, 7, 4]);
export const FLAT_KEY_SIG_STEPS = Object.freeze([4, 7, 3, 6, 2, 5, 1]);

export const DEFAULT_SOLFEGE_SHARP = Object.freeze([
  'Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'
]);

export const DEFAULT_SOLFEGE_FLAT = Object.freeze([
  'Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'
]);

export const TIME_SIGNATURES = Object.freeze({
  '4/4': Object.freeze({ id: '4/4', label: '4/4 (C)', beats: 4, beatUnit: 4, ticksPerBar: TICKS_PER_QUARTER * 4 }),
  '3/4': Object.freeze({ id: '3/4', label: '3/4', beats: 3, beatUnit: 4, ticksPerBar: TICKS_PER_QUARTER * 3 }),
  '2/4': Object.freeze({ id: '2/4', label: '2/4', beats: 2, beatUnit: 4, ticksPerBar: TICKS_PER_QUARTER * 2 }),
  '2/2': Object.freeze({ id: '2/2', label: '2/2 (₵)', beats: 2, beatUnit: 2, ticksPerBar: TICKS_PER_QUARTER * 4 }),
  '6/8': Object.freeze({ id: '6/8', label: '6/8', beats: 6, beatUnit: 8, ticksPerBar: TICKS_PER_QUARTER * 3 }),
  '9/8': Object.freeze({ id: '9/8', label: '9/8', beats: 9, beatUnit: 8, ticksPerBar: (TICKS_PER_QUARTER * 9) / 2 }),
  '12/8': Object.freeze({ id: '12/8', label: '12/8', beats: 12, beatUnit: 8, ticksPerBar: TICKS_PER_QUARTER * 6 }),
  '5/4': Object.freeze({ id: '5/4', label: '5/4', beats: 5, beatUnit: 4, ticksPerBar: TICKS_PER_QUARTER * 5 }),
  '7/8': Object.freeze({ id: '7/8', label: '7/8', beats: 7, beatUnit: 8, ticksPerBar: (TICKS_PER_QUARTER * 7) / 2 })
});

export const KEY_SIGNATURES = Object.freeze({
  0: Object.freeze({ index: 0, name: 'C', fifths: 0, type: 'none', count: 0, alteredSteps: Object.freeze([]) }),
  1: Object.freeze({ index: 1, name: 'D♭', fifths: -5, type: 'flat', count: 5, alteredSteps: Object.freeze([6, 2, 5, 1, 4]) }),
  2: Object.freeze({ index: 2, name: 'D', fifths: 2, type: 'sharp', count: 2, alteredSteps: Object.freeze([3, 0]) }),
  3: Object.freeze({ index: 3, name: 'E♭', fifths: -3, type: 'flat', count: 3, alteredSteps: Object.freeze([6, 2, 5]) }),
  4: Object.freeze({ index: 4, name: 'E', fifths: 4, type: 'sharp', count: 4, alteredSteps: Object.freeze([3, 0, 4, 1]) }),
  5: Object.freeze({ index: 5, name: 'F', fifths: -1, type: 'flat', count: 1, alteredSteps: Object.freeze([6]) }),
  6: Object.freeze({ index: 6, name: 'F♯', fifths: 6, type: 'sharp', count: 6, alteredSteps: Object.freeze([3, 0, 4, 1, 5, 2]) }),
  7: Object.freeze({ index: 7, name: 'G', fifths: 1, type: 'sharp', count: 1, alteredSteps: Object.freeze([3]) }),
  8: Object.freeze({ index: 8, name: 'A♭', fifths: -4, type: 'flat', count: 4, alteredSteps: Object.freeze([6, 2, 5, 1]) }),
  9: Object.freeze({ index: 9, name: 'A', fifths: 3, type: 'sharp', count: 3, alteredSteps: Object.freeze([3, 0, 4]) }),
  10: Object.freeze({ index: 10, name: 'B♭', fifths: -2, type: 'flat', count: 2, alteredSteps: Object.freeze([6, 2]) }),
  11: Object.freeze({ index: 11, name: 'B', fifths: 5, type: 'sharp', count: 5, alteredSteps: Object.freeze([3, 0, 4, 1, 5]) })
});

const resolveA4 = (a4Freq) => {
  const numeric = Number(a4Freq);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : DEFAULT_A4_FREQ;
};

export function normalizePitchClass(value) {
  const numeric = Math.round(Number(value));
  if (!Number.isFinite(numeric)) return 0;
  return ((numeric % 12) + 12) % 12;
}

export function clampMidi(midi, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const numeric = Math.round(Number(midi));
  if (!Number.isFinite(numeric)) return minMidi;
  return Math.max(minMidi, Math.min(maxMidi, numeric));
}

export function midiToPitchClass(midi) {
  return normalizePitchClass(midi);
}

export function midiToOctave(midi) {
  const numeric = Math.round(Number(midi));
  if (!Number.isFinite(numeric)) return 4;
  return Math.floor(numeric / 12) - 1;
}

export function isBlackKeyPitchClass(midiOrPc) {
  return BLACK_KEY_PITCH_CLASSES.includes(normalizePitchClass(midiOrPc));
}

export function midiToFreq(midi, a4Freq = DEFAULT_A4_FREQ) {
  const numeric = Number(midi);
  if (!Number.isFinite(numeric)) return 0;
  return resolveA4(a4Freq) * Math.pow(2, (numeric - 69) / 12);
}

export function freqToMidiFloat(freq, a4Freq = DEFAULT_A4_FREQ) {
  const numeric = Number(freq);
  if (!Number.isFinite(numeric) || numeric <= 0) return -1;
  return 69 + 12 * Math.log2(numeric / resolveA4(a4Freq));
}

export function freqToNearestMidi(freq, a4Freq = DEFAULT_A4_FREQ) {
  const midiFloat = freqToMidiFloat(freq, a4Freq);
  return midiFloat < 0 ? -1 : Math.round(midiFloat);
}

export function getCentsOffset(midiFloat, targetMidi) {
  const mf = Number(midiFloat);
  const target = Number(targetMidi);
  if (!Number.isFinite(mf) || !Number.isFinite(target)) return 0;
  return Math.round((mf - target) * 100);
}

export function freqToCents(freq, targetMidi, a4Freq = DEFAULT_A4_FREQ) {
  const midiFloat = freqToMidiFloat(freq, a4Freq);
  if (midiFloat < 0) return 0;
  const target = Number.isFinite(Number(targetMidi)) ? Number(targetMidi) : Math.round(midiFloat);
  return getCentsOffset(midiFloat, target);
}

export function noteLetterToPitchClass(letter, accidental = '') {
  if (typeof letter !== 'string') return -1;
  const base = PITCH_CLASS_MAP[letter.toUpperCase()];
  if (base === undefined) return -1;
  if (accidental === '#' || accidental === '♯') return normalizePitchClass(base + 1);
  if (accidental === 'b' || accidental === '♭') return normalizePitchClass(base - 1);
  return base;
}

export function noteNameToMidi(noteName) {
  if (typeof noteName !== 'string') return -1;
  const match = noteName.trim().match(/^([A-Ga-g])([#♯b♭]?)(-?\d+)$/);
  if (!match) return -1;
  const pc = noteLetterToPitchClass(match[1], match[2]);
  if (pc < 0) return -1;
  const octave = Number(match[3]);
  return (octave + 1) * 12 + pc;
}

export function midiToNoteName(midi, preferFlat = false, includeOctave = true) {
  const safeMidi = Math.round(Number(midi));
  if (!Number.isFinite(safeMidi)) return '—';
  const pc = normalizePitchClass(safeMidi);
  const names = preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  return includeOctave ? `${names[pc]}${Math.floor(safeMidi / 12) - 1}` : names[pc];
}

export function isValidTimeSignature(timeSig) {
  return typeof timeSig === 'string' && Object.prototype.hasOwnProperty.call(TIME_SIGNATURES, timeSig);
}

export function getTimeSignature(timeSig = DEFAULT_TIME_SIGNATURE) {
  return isValidTimeSignature(timeSig)
    ? TIME_SIGNATURES[timeSig]
    : TIME_SIGNATURES[DEFAULT_TIME_SIGNATURE];
}

export function getTimeSignatureUnitFactor(timeSigOrObj) {
  const ts = typeof timeSigOrObj === 'string' ? getTimeSignature(timeSigOrObj) : timeSigOrObj;
  const unit = ts && Number.isFinite(ts.beatUnit) ? ts.beatUnit : 4;
  if (unit === 8) return 0.5;
  if (unit === 2) return 2;
  return 1;
}

export function getBeatDurationMs(bpm, timeSigOrObj = DEFAULT_TIME_SIGNATURE) {
  const safeBpm = Math.max(1, Number(bpm) || 100);
  return (60000 / safeBpm) * getTimeSignatureUnitFactor(timeSigOrObj);
}

export function getKeySignature(semitones = 0) {
  return KEY_SIGNATURES[normalizePitchClass(semitones)] || KEY_SIGNATURES[0];
}

export function getDiatonicPitchClasses(keySemitones = 0) {
  const root = normalizePitchClass(keySemitones);
  return MAJOR_SCALE_INTERVALS.map((interval) => normalizePitchClass(root + interval));
}

export function snapMidiToScale(midi, keySemitones = 0, scaleMode = 'diatonic') {
  const safeMidi = Math.round(Number(midi));
  if (!Number.isFinite(safeMidi)) return MIDI_MIN;
  if (scaleMode !== 'diatonic') return safeMidi;
  const allowed = getDiatonicPitchClasses(keySemitones);
  const pc = normalizePitchClass(safeMidi);
  if (allowed.includes(pc)) return safeMidi;
  for (let delta = 1; delta <= 2; delta += 1) {
    if (allowed.includes(normalizePitchClass(pc + delta))) return safeMidi + delta;
    if (allowed.includes(normalizePitchClass(pc - delta))) return safeMidi - delta;
  }
  return safeMidi;
}

export function formatNoteDisplay(midi, preferFlat = false, solfegeLabels = null) {
  const safeMidi = Math.round(Number(midi));
  if (!Number.isFinite(safeMidi)) {
    return { name: '—', noteName: '—', solfege: '—', pc: 0, oct: 0, midi: 0 };
  }
  const pc = normalizePitchClass(safeMidi);
  const oct = Math.floor(safeMidi / 12) - 1;
  const names = preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const hasCustomSharp = Boolean(solfegeLabels && Array.isArray(solfegeLabels.solfege));
  const sharpSet = hasCustomSharp ? solfegeLabels.solfege : DEFAULT_SOLFEGE_SHARP;
  const flatSet = solfegeLabels && Array.isArray(solfegeLabels.solfegeFlat)
    ? solfegeLabels.solfegeFlat
    : (hasCustomSharp ? sharpSet : DEFAULT_SOLFEGE_FLAT);
  const sol = preferFlat ? flatSet : sharpSet;
  const noteName = names[pc];
  return {
    name: `${noteName}${oct}`,
    noteName,
    solfege: sol[pc] || DEFAULT_SOLFEGE_SHARP[pc],
    pc,
    oct,
    midi: safeMidi
  };
}

export function midiToStaffStep(midi, preferFlat = false) {
  const safeMidi = Math.round(Number(midi));
  if (!Number.isFinite(safeMidi)) return 0;
  const oct = Math.floor(safeMidi / 12) - 1;
  const pc = normalizePitchClass(safeMidi);
  const stepInOct = preferFlat ? FLAT_STAFF_STEPS[pc] : SHARP_STAFF_STEPS[pc];
  return (oct - 4) * 7 + stepInOct - 2;
}

export function staffStepToKeyMidi(step, ks = KEY_SIGNATURES[0], minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const safeStep = Math.round(Number(step));
  if (!Number.isFinite(safeStep)) return minMidi;
  const safeKs = ks && Array.isArray(ks.alteredSteps) ? ks : KEY_SIGNATURES[0];
  const absStep = safeStep + 2;
  const octDelta = Math.floor(absStep / 7);
  const letterIdx = ((absStep % 7) + 7) % 7;
  let alt = 0;
  if (safeKs.alteredSteps.includes(letterIdx)) {
    alt = safeKs.type === 'sharp' ? 1 : (safeKs.type === 'flat' ? -1 : 0);
  }
  const midi = 60 + octDelta * 12 + MAJOR_SCALE_INTERVALS[letterIdx] + alt;
  return clampMidi(midi, minMidi, maxMidi);
}

export function getTempoMarking(bpm) {
  const value = Number(bpm);
  if (!Number.isFinite(value) || value < 60) return 'Largo';
  if (value < 80) return 'Adagio';
  if (value < 108) return 'Andante';
  if (value < 124) return 'Moderato';
  if (value < 156) return 'Allegro';
  return 'Presto';
}
