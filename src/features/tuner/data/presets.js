import {
  DEFAULT_A4_FREQ,
  TUNER_MAX_FREQ,
  TUNER_MIN_FREQ
} from '../../../shared/core/constants.js';
import {
  NOTE_NAMES_ASCII_FLAT,
  NOTE_NAMES_ASCII_SHARP,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  midiToFreq,
  midiToNoteName,
  midiToOctave,
  midiToPitchClass
} from '../../../shared/core/musicTheory.js';

export const DEFAULT_TUNER_PRESET_ID = 'guitar';

export const TUNER_INSTRUMENT_GROUPS = Object.freeze([
  'guitar',
  'ukulele',
  'bass',
  'violin',
  'chromatic'
]);

const resolveA4Freq = (a4Freq) => {
  const numeric = Number(a4Freq);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : DEFAULT_A4_FREQ;
};

const roundFreq = (freq) => Math.round(freq * 100) / 100;

const computeFrequencyRange = (midis, a4Freq = DEFAULT_A4_FREQ) => {
  if (!Array.isArray(midis) || midis.length === 0) {
    return Object.freeze({
      minFreq: TUNER_MIN_FREQ,
      maxFreq: TUNER_MAX_FREQ
    });
  }
  const safeA4 = resolveA4Freq(a4Freq);
  const lowestFreq = midiToFreq(Math.min(...midis), safeA4);
  const highestFreq = midiToFreq(Math.max(...midis), safeA4);
  const minFreq = Math.max(TUNER_MIN_FREQ, Math.floor(lowestFreq * 0.75));
  const maxFreq = Math.min(TUNER_MAX_FREQ, Math.ceil(highestFreq * 1.35));
  return Object.freeze({
    minFreq,
    maxFreq: Math.max(minFreq, maxFreq)
  });
};

const createStringSpec = (entry, index, preferFlat, a4Freq = DEFAULT_A4_FREQ) => {
  const safeMidi = Math.round(Number(entry.midi));
  const pc = midiToPitchClass(safeMidi);
  const octave = midiToOctave(safeMidi);
  const note = (preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[pc];
  const asciiNote = (preferFlat ? NOTE_NAMES_ASCII_FLAT : NOTE_NAMES_ASCII_SHARP)[pc];
  const freq = midiToFreq(safeMidi, resolveA4Freq(a4Freq));
  return Object.freeze({
    index,
    stringNumber: entry.stringNumber,
    midi: safeMidi,
    pc,
    note,
    octave,
    label: midiToNoteName(safeMidi, preferFlat, true),
    asciiNote,
    asciiLabel: `${asciiNote}${octave}`,
    preferFlat: Boolean(preferFlat),
    freq,
    displayFreq: roundFreq(freq)
  });
};

const createPreset = (definition) => {
  const preferFlat = Boolean(definition.preferFlat);
  const rawStrings = Array.isArray(definition.strings) ? definition.strings : [];
  const strings = Object.freeze(
    rawStrings.map((entry, index) => createStringSpec(entry, index, preferFlat, DEFAULT_A4_FREQ))
  );
  const midis = strings.map((item) => item.midi);
  const range = computeFrequencyRange(midis, DEFAULT_A4_FREQ);
  const mode = definition.mode === 'chromatic' || strings.length === 0 ? 'chromatic' : 'strings';
  return Object.freeze({
    id: definition.id,
    instrument: definition.instrument,
    mode,
    label: definition.label,
    shortLabel: definition.shortLabel,
    stringCount: strings.length,
    preferFlat,
    minFreq: range.minFreq,
    maxFreq: range.maxFreq,
    strings
  });
};

export const TUNER_PRESETS = Object.freeze([
  createPreset({
    id: 'guitar',
    instrument: 'guitar',
    label: 'Guitar (Standard)',
    shortLabel: 'EADGBE',
    preferFlat: false,
    strings: [
      { stringNumber: 6, midi: 40 },
      { stringNumber: 5, midi: 45 },
      { stringNumber: 4, midi: 50 },
      { stringNumber: 3, midi: 55 },
      { stringNumber: 2, midi: 59 },
      { stringNumber: 1, midi: 64 }
    ]
  }),
  createPreset({
    id: 'guitar_drop_d',
    instrument: 'guitar',
    label: 'Guitar (Drop D)',
    shortLabel: 'DADGBE',
    preferFlat: false,
    strings: [
      { stringNumber: 6, midi: 38 },
      { stringNumber: 5, midi: 45 },
      { stringNumber: 4, midi: 50 },
      { stringNumber: 3, midi: 55 },
      { stringNumber: 2, midi: 59 },
      { stringNumber: 1, midi: 64 }
    ]
  }),
  createPreset({
    id: 'guitar_eb',
    instrument: 'guitar',
    label: 'Guitar (E♭ Standard)',
    shortLabel: 'E♭A♭D♭G♭B♭E♭',
    preferFlat: true,
    strings: [
      { stringNumber: 6, midi: 39 },
      { stringNumber: 5, midi: 44 },
      { stringNumber: 4, midi: 49 },
      { stringNumber: 3, midi: 54 },
      { stringNumber: 2, midi: 58 },
      { stringNumber: 1, midi: 63 }
    ]
  }),
  createPreset({
    id: 'guitar_open_g',
    instrument: 'guitar',
    label: 'Guitar (Open G)',
    shortLabel: 'DGDGBD',
    preferFlat: false,
    strings: [
      { stringNumber: 6, midi: 38 },
      { stringNumber: 5, midi: 43 },
      { stringNumber: 4, midi: 50 },
      { stringNumber: 3, midi: 55 },
      { stringNumber: 2, midi: 59 },
      { stringNumber: 1, midi: 62 }
    ]
  }),
  createPreset({
    id: 'guitar_dadgad',
    instrument: 'guitar',
    label: 'Guitar (DADGAD)',
    shortLabel: 'DADGAD',
    preferFlat: false,
    strings: [
      { stringNumber: 6, midi: 38 },
      { stringNumber: 5, midi: 45 },
      { stringNumber: 4, midi: 50 },
      { stringNumber: 3, midi: 55 },
      { stringNumber: 2, midi: 57 },
      { stringNumber: 1, midi: 62 }
    ]
  }),
  createPreset({
    id: 'ukulele',
    instrument: 'ukulele',
    label: 'Ukulele (Standard)',
    shortLabel: 'GCEA',
    preferFlat: false,
    strings: [
      { stringNumber: 4, midi: 67 },
      { stringNumber: 3, midi: 60 },
      { stringNumber: 2, midi: 64 },
      { stringNumber: 1, midi: 69 }
    ]
  }),
  createPreset({
    id: 'ukulele_low_g',
    instrument: 'ukulele',
    label: 'Ukulele (Low G)',
    shortLabel: 'gCEA',
    preferFlat: false,
    strings: [
      { stringNumber: 4, midi: 55 },
      { stringNumber: 3, midi: 60 },
      { stringNumber: 2, midi: 64 },
      { stringNumber: 1, midi: 69 }
    ]
  }),
  createPreset({
    id: 'bass',
    instrument: 'bass',
    label: 'Bass (4-String)',
    shortLabel: 'EADG',
    preferFlat: false,
    strings: [
      { stringNumber: 4, midi: 28 },
      { stringNumber: 3, midi: 33 },
      { stringNumber: 2, midi: 38 },
      { stringNumber: 1, midi: 43 }
    ]
  }),
  createPreset({
    id: 'violin',
    instrument: 'violin',
    label: 'Violin (Standard)',
    shortLabel: 'GDAE',
    preferFlat: false,
    strings: [
      { stringNumber: 4, midi: 55 },
      { stringNumber: 3, midi: 62 },
      { stringNumber: 2, midi: 69 },
      { stringNumber: 1, midi: 76 }
    ]
  }),
  createPreset({
    id: 'chromatic',
    instrument: 'chromatic',
    mode: 'chromatic',
    label: 'Chromatic',
    shortLabel: 'CHROM',
    preferFlat: false,
    strings: []
  })
]);

export const TUNER_PRESET_IDS = Object.freeze(TUNER_PRESETS.map((preset) => preset.id));

export const TUNER_PRESET_MAP = Object.freeze(
  Object.fromEntries(TUNER_PRESETS.map((preset) => [preset.id, preset]))
);

export function isValidTunerPresetId(presetId) {
  return (
    typeof presetId === 'string' &&
    Object.prototype.hasOwnProperty.call(TUNER_PRESET_MAP, presetId)
  );
}

export function resolveTunerPresetId(presetId) {
  return isValidTunerPresetId(presetId) ? presetId : DEFAULT_TUNER_PRESET_ID;
}

export function getTunerPreset(presetId = DEFAULT_TUNER_PRESET_ID) {
  return TUNER_PRESET_MAP[resolveTunerPresetId(presetId)];
}

export function getTunerPresetList() {
  return TUNER_PRESETS;
}

export function getTunerPresetsByInstrument(instrument) {
  if (typeof instrument !== 'string' || !instrument.trim()) return [];
  const target = instrument.trim().toLowerCase();
  return TUNER_PRESETS.filter((preset) => preset.instrument === target);
}

export function getPresetStrings(presetId = DEFAULT_TUNER_PRESET_ID, a4Freq = DEFAULT_A4_FREQ) {
  const preset = getTunerPreset(presetId);
  if (preset.strings.length === 0) return [];
  const safeA4 = resolveA4Freq(a4Freq);
  return preset.strings.map((spec) => {
    if (safeA4 === DEFAULT_A4_FREQ) {
      return { ...spec };
    }
    const freq = midiToFreq(spec.midi, safeA4);
    return {
      ...spec,
      freq,
      displayFreq: roundFreq(freq)
    };
  });
}

export function getPresetStringByNumber(
  presetId,
  stringNumber,
  a4Freq = DEFAULT_A4_FREQ
) {
  const targetNum = Math.round(Number(stringNumber));
  if (!Number.isFinite(targetNum)) return null;
  const strings = getPresetStrings(presetId, a4Freq);
  return strings.find((item) => item.stringNumber === targetNum) || null;
}

export function getPresetStringByIndex(
  presetId,
  index,
  a4Freq = DEFAULT_A4_FREQ
) {
  const targetIdx = Math.round(Number(index));
  if (!Number.isInteger(targetIdx) || targetIdx < 0) return null;
  const strings = getPresetStrings(presetId, a4Freq);
  return targetIdx < strings.length ? strings[targetIdx] : null;
}

export function getPresetFrequencyRange(
  presetId = DEFAULT_TUNER_PRESET_ID,
  a4Freq = DEFAULT_A4_FREQ
) {
  const preset = getTunerPreset(presetId);
  const safeA4 = resolveA4Freq(a4Freq);
  if (safeA4 === DEFAULT_A4_FREQ) {
    return { minFreq: preset.minFreq, maxFreq: preset.maxFreq };
  }
  const midis = preset.strings.map((spec) => spec.midi);
  const range = computeFrequencyRange(midis, safeA4);
  return { minFreq: range.minFreq, maxFreq: range.maxFreq };
}

export function getPresetArpeggioMidis(presetId = DEFAULT_TUNER_PRESET_ID) {
  const preset = getTunerPreset(presetId);
  return preset.strings.map((spec) => spec.midi);
}

export default TUNER_PRESETS;
