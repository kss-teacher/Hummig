import {
  DEFAULT_BPM,
  DEFAULT_NOTE_MIDI,
  DEFAULT_TIME_SIGNATURE,
  MIDI_MAX,
  MIDI_MIN,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';

export const DEFAULT_DEMO_SONG_ID = 'twinkle';

const clampMidi = (midi) => {
  const numeric = Math.round(Number(midi));
  if (!Number.isFinite(numeric)) return DEFAULT_NOTE_MIDI;
  return Math.max(MIDI_MIN, Math.min(MIDI_MAX, numeric));
};

const computeTicks = (baseBeats, dotted = false, triplet = false) => {
  const factor = (dotted ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
  return Math.max(1, Math.round(baseBeats * factor * TICKS_PER_QUARTER));
};

const n = (midi, baseBeats = 1, extra = {}) => {
  const opts = extra && typeof extra === 'object' ? extra : {};
  const dotted = Boolean(opts.dotted);
  const triplet = Boolean(opts.triplet);
  const ticks = computeTicks(baseBeats, dotted, triplet);
  const beats = ticks / TICKS_PER_QUARTER;
  return Object.freeze({
    midi: clampMidi(midi),
    isRest: false,
    baseBeats,
    dotted,
    triplet,
    beats,
    duration: beats,
    ticks,
    preferFlat: Boolean(opts.preferFlat),
    tieToNext: Boolean(opts.tieToNext),
    repeatStart: Boolean(opts.repeatStart),
    repeatEnd: Boolean(opts.repeatEnd)
  });
};

const r = (baseBeats = 1, extra = {}) => {
  const opts = extra && typeof extra === 'object' ? extra : {};
  const dotted = Boolean(opts.dotted);
  const triplet = Boolean(opts.triplet);
  const ticks = computeTicks(baseBeats, dotted, triplet);
  const beats = ticks / TICKS_PER_QUARTER;
  return Object.freeze({
    midi: DEFAULT_NOTE_MIDI,
    isRest: true,
    baseBeats,
    dotted,
    triplet,
    beats,
    duration: beats,
    ticks,
    preferFlat: false,
    tieToNext: false,
    repeatStart: Boolean(opts.repeatStart),
    repeatEnd: Boolean(opts.repeatEnd)
  });
};

const applyPreferFlat = (notes, preferFlat) => notes.map((note) => (
  note.isRest
    ? note
    : Object.freeze({ ...note, preferFlat: Boolean(preferFlat) })
));

const buildMeasureChords = (bars, slotCount) => {
  const map = {};
  bars.forEach((slots, barIdx) => {
    const normalized = new Array(slotCount).fill(null);
    if (Array.isArray(slots)) {
      for (let i = 0; i < slotCount; i += 1) {
        const val = slots[i];
        normalized[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
      }
    }
    map[barIdx] = Object.freeze({ slots: Object.freeze(normalized) });
  });
  return Object.freeze(map);
};

const createDemoSong = (spec) => {
  const ts = getTimeSignature(spec.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(spec.transposeSemitones || 0);
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof spec.preferFlat === 'boolean'
    ? spec.preferFlat
    : ks.type === 'flat';
  const rawNotes = spec.bars.flat();
  const indexedNotes = applyPreferFlat(rawNotes, preferFlat).map((note, idx) => Object.freeze({
    id: `${spec.id}_${idx}`,
    ...note
  }));
  const barCount = spec.bars.length;
  const totalTicks = indexedNotes.reduce((sum, note) => sum + note.ticks, 0);
  const bpm = Number.isFinite(Number(spec.bpm)) && Number(spec.bpm) > 0
    ? Math.round(Number(spec.bpm))
    : DEFAULT_BPM;

  return Object.freeze({
    id: spec.id,
    title: spec.title,
    composer: spec.composer || 'Traditional',
    keyLabel: spec.keyLabel || ks.name,
    bpm,
    timeSignature: ts.id,
    transposeSemitones,
    preferFlat,
    keySignature: ks,
    barCount,
    noteCount: indexedNotes.length,
    totalTicks,
    isDemo: true,
    notes: Object.freeze(indexedNotes),
    measureChords: buildMeasureChords(spec.chords, ts.beats)
  });
};

const TWINKLE_SONG = createDemoSong({
  id: 'twinkle',
  title: 'Twinkle, Twinkle, Little Star',
  composer: 'Traditional',
  keyLabel: 'C',
  bpm: 100,
  timeSignature: '4/4',
  transposeSemitones: 0,
  preferFlat: false,
  bars: [
    [n(60, 1), n(60, 1), n(67, 1), n(67, 1)],
    [n(69, 1), n(69, 1), n(67, 2)],
    [n(65, 1), n(65, 1), n(64, 1), n(64, 1)],
    [n(62, 1), n(62, 1), n(60, 2)],
    [n(67, 1), n(67, 1), n(65, 1), n(65, 1)],
    [n(64, 1), n(64, 1), n(62, 2)],
    [n(67, 1), n(67, 1), n(65, 1), n(65, 1)],
    [n(64, 1), n(64, 1), n(62, 2)],
    [n(60, 1), n(60, 1), n(67, 1), n(67, 1)],
    [n(69, 1), n(69, 1), n(67, 2)],
    [n(65, 1), n(65, 1), n(64, 1), n(64, 1)],
    [n(62, 1), n(62, 1), n(60, 2)]
  ],
  chords: [
    ['C', null, null, null],
    ['F', null, 'C', null],
    ['F', null, 'C', null],
    ['G7', null, 'C', null],
    ['C', null, 'F', null],
    ['C', null, 'G', null],
    ['C', null, 'F', null],
    ['C', null, 'G7', null],
    ['C', null, null, null],
    ['F', null, 'C', null],
    ['F', null, 'C', null],
    ['G7', null, 'C', null]
  ]
});

const ODE_TO_JOY_SONG = createDemoSong({
  id: 'ode_to_joy',
  title: 'Ode to Joy',
  composer: 'Ludwig van Beethoven',
  keyLabel: 'C',
  bpm: 112,
  timeSignature: '4/4',
  transposeSemitones: 0,
  preferFlat: false,
  bars: [
    [n(64, 1), n(64, 1), n(65, 1), n(67, 1)],
    [n(67, 1), n(65, 1), n(64, 1), n(62, 1)],
    [n(60, 1), n(60, 1), n(62, 1), n(64, 1)],
    [n(64, 1, { dotted: true }), n(62, 0.5), n(62, 2)],
    [n(64, 1), n(64, 1), n(65, 1), n(67, 1)],
    [n(67, 1), n(65, 1), n(64, 1), n(62, 1)],
    [n(60, 1), n(60, 1), n(62, 1), n(64, 1)],
    [n(62, 1, { dotted: true }), n(60, 0.5), n(60, 2)],
    [n(62, 1, { repeatStart: true }), n(62, 1), n(64, 1), n(60, 1)],
    [n(62, 1), n(64, 0.5), n(65, 0.5), n(64, 1), n(60, 1)],
    [n(62, 1), n(64, 0.5), n(65, 0.5), n(64, 1), n(62, 1)],
    [n(60, 1), n(62, 1), n(55, 2)],
    [n(64, 1), n(64, 1), n(65, 1), n(67, 1)],
    [n(67, 1), n(65, 1), n(64, 1), n(62, 1)],
    [n(60, 1), n(60, 1), n(62, 1), n(64, 1)],
    [n(62, 1, { dotted: true }), n(60, 0.5), n(60, 2, { repeatEnd: true })]
  ],
  chords: [
    ['C', null, null, null],
    ['G7', null, null, null],
    ['C', null, null, null],
    ['C', null, 'G', null],
    ['C', null, null, null],
    ['G7', null, null, null],
    ['C', null, null, null],
    ['G7', null, 'C', null],
    ['G', null, 'C', null],
    ['G', null, 'C', null],
    ['G', null, 'C', 'G'],
    ['Am', 'Dm', 'G7', null],
    ['C', null, null, null],
    ['G7', null, null, null],
    ['C', null, null, null],
    ['G7', null, 'C', null]
  ]
});

const AMAZING_GRACE_SONG = createDemoSong({
  id: 'amazing_grace',
  title: 'Amazing Grace',
  composer: 'Traditional',
  keyLabel: 'F',
  bpm: 84,
  timeSignature: '3/4',
  transposeSemitones: 5,
  preferFlat: true,
  bars: [
    [r(2), n(60, 1)],
    [n(65, 2), n(69, 0.5), n(65, 0.5)],
    [n(69, 2), n(67, 1)],
    [n(65, 2), n(62, 1)],
    [n(60, 2), n(60, 1)],
    [n(65, 2), n(69, 0.5), n(65, 0.5)],
    [n(69, 2), n(67, 1)],
    [n(72, 2, { dotted: true, tieToNext: true })],
    [n(72, 2), n(69, 1)],
    [n(72, 2), n(69, 0.5), n(65, 0.5)],
    [n(69, 2), n(67, 1)],
    [n(65, 2), n(62, 1)],
    [n(60, 2), n(60, 1)],
    [n(65, 2), n(69, 0.5), n(65, 0.5)],
    [n(69, 2), n(67, 1)],
    [n(65, 2, { dotted: true })]
  ],
  chords: [
    [null, null, null],
    ['F', null, null],
    ['F', null, 'C7'],
    ['B♭', null, null],
    ['F', null, null],
    ['F', null, null],
    ['Dm', null, 'C7'],
    ['C', null, null],
    ['C', null, 'F'],
    ['F', null, null],
    ['F', null, 'C7'],
    ['B♭', null, null],
    ['F', null, null],
    ['F', null, null],
    ['Dm', null, 'C7'],
    ['F', null, null]
  ]
});

const GREENSLEEVES_SONG = createDemoSong({
  id: 'greensleeves',
  title: 'Greensleeves',
  composer: 'Traditional',
  keyLabel: 'Em',
  bpm: 132,
  timeSignature: '6/8',
  transposeSemitones: 7,
  preferFlat: false,
  bars: [
    [r(1, { dotted: true }), r(1), n(64, 0.5)],
    [n(67, 1), n(69, 0.5), n(71, 0.5, { dotted: true }), n(72, 0.25), n(71, 0.5)],
    [n(69, 1), n(66, 0.5), n(62, 0.5, { dotted: true }), n(64, 0.25), n(66, 0.5)],
    [n(67, 1), n(64, 0.5), n(64, 0.5, { dotted: true }), n(63, 0.25), n(64, 0.5)],
    [n(66, 1), n(63, 0.5), n(59, 1), n(64, 0.5)],
    [n(67, 1), n(69, 0.5), n(71, 0.5, { dotted: true }), n(72, 0.25), n(71, 0.5)],
    [n(69, 1), n(66, 0.5), n(62, 0.5, { dotted: true }), n(64, 0.25), n(66, 0.5)],
    [n(67, 0.5, { dotted: true }), n(66, 0.25), n(64, 0.5), n(63, 0.5, { dotted: true }), n(61, 0.25), n(63, 0.5)],
    [n(64, 2, { dotted: true })],
    [n(74, 1, { dotted: true }), n(74, 0.5, { dotted: true }), n(72, 0.25), n(71, 0.5)],
    [n(69, 1), n(66, 0.5), n(62, 0.5, { dotted: true }), n(64, 0.25), n(66, 0.5)],
    [n(67, 1), n(64, 0.5), n(64, 0.5, { dotted: true }), n(63, 0.25), n(64, 0.5)],
    [n(66, 1), n(63, 0.5), n(59, 1, { dotted: true })],
    [n(74, 1, { dotted: true }), n(74, 0.5, { dotted: true }), n(72, 0.25), n(71, 0.5)],
    [n(69, 1), n(66, 0.5), n(62, 0.5, { dotted: true }), n(64, 0.25), n(66, 0.5)],
    [n(67, 0.5, { dotted: true }), n(66, 0.25), n(64, 0.5), n(63, 0.5, { dotted: true }), n(61, 0.25), n(63, 0.5)],
    [n(64, 2, { dotted: true })]
  ],
  chords: [
    [null, null, null, null, null, null],
    ['Em', null, null, 'G', null, null],
    ['D', null, null, null, null, null],
    ['Em', null, null, null, null, null],
    ['B7', null, null, null, null, null],
    ['Em', null, null, 'G', null, null],
    ['D', null, null, null, null, null],
    ['C', null, null, 'B7', null, null],
    ['Em', null, null, null, null, null],
    ['G', null, null, null, null, null],
    ['D', null, null, null, null, null],
    ['Em', null, null, null, null, null],
    ['B7', null, null, null, null, null],
    ['G', null, null, null, null, null],
    ['D', null, null, null, null, null],
    ['Em', null, null, 'B7', null, null],
    ['Em', null, null, null, null, null]
  ]
});

export const DEMO_SONGS = Object.freeze([
  TWINKLE_SONG,
  ODE_TO_JOY_SONG,
  AMAZING_GRACE_SONG,
  GREENSLEEVES_SONG
]);

export const DEMO_SONG_IDS = Object.freeze(DEMO_SONGS.map((song) => song.id));

export const DEMO_SONG_MAP = Object.freeze(
  Object.fromEntries(DEMO_SONGS.map((song) => [song.id, song]))
);

const cloneNotes = (notes, idPrefix) => notes.map((note, idx) => ({
  ...note,
  id: `${idPrefix}_${idx}`
}));

const cloneMeasureChords = (measureChords, barCount, slotCount) => {
  const result = {};
  for (let barIdx = 0; barIdx < barCount; barIdx += 1) {
    const entry = measureChords && measureChords[barIdx];
    const slots = new Array(slotCount).fill(null);
    if (entry && Array.isArray(entry.slots)) {
      for (let i = 0; i < slotCount; i += 1) {
        const val = entry.slots[i];
        slots[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
      }
    }
    result[barIdx] = { slots };
  }
  return result;
};

export function isValidDemoSongId(id) {
  return (
    typeof id === 'string' &&
    Object.prototype.hasOwnProperty.call(DEMO_SONG_MAP, id)
  );
}

export function resolveDemoSongId(id) {
  return isValidDemoSongId(id) ? id : DEFAULT_DEMO_SONG_ID;
}

export function getDemoSongList() {
  return DEMO_SONGS.map((song) => ({
    id: song.id,
    title: song.title,
    composer: song.composer,
    keyLabel: song.keyLabel,
    bpm: song.bpm,
    timeSignature: song.timeSignature,
    transposeSemitones: song.transposeSemitones,
    preferFlat: song.preferFlat,
    barCount: song.barCount,
    noteCount: song.noteCount,
    isDemo: true
  }));
}

export function getDemoSong(id = DEFAULT_DEMO_SONG_ID) {
  const song = DEMO_SONG_MAP[resolveDemoSongId(id)];
  const ts = getTimeSignature(song.timeSignature);
  const stamp = `${song.id}_${Date.now()}`;
  return {
    id: song.id,
    title: song.title,
    composer: song.composer,
    keyLabel: song.keyLabel,
    bpm: song.bpm,
    timeSignature: song.timeSignature,
    transposeSemitones: song.transposeSemitones,
    preferFlat: song.preferFlat,
    keySignature: { ...song.keySignature, alteredSteps: song.keySignature.alteredSteps.slice() },
    barCount: song.barCount,
    noteCount: song.noteCount,
    totalTicks: song.totalTicks,
    isDemo: true,
    notes: cloneNotes(song.notes, stamp),
    measureChords: cloneMeasureChords(song.measureChords, song.barCount, ts.beats)
  };
}

export function createDemoSongPayload(id = DEFAULT_DEMO_SONG_ID, overrides = {}) {
  const song = getDemoSong(id);
  const opts = overrides && typeof overrides === 'object' ? overrides : {};
  return {
    title: typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : song.title,
    composer: song.composer,
    bpm: Number.isFinite(Number(opts.bpm)) && Number(opts.bpm) > 0
      ? Math.round(Number(opts.bpm))
      : song.bpm,
    timeSignature: song.timeSignature,
    transposeSemitones: song.transposeSemitones,
    preferFlat: song.preferFlat,
    notes: song.notes,
    measureChords: song.measureChords,
    demoId: song.id,
    isDemo: true
  };
}

export default DEMO_SONGS;
