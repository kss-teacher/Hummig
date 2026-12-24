import {
  DEFAULT_BPM,
  DEFAULT_NOTE_MIDI,
  MIDI_MAX,
  MIDI_MIN,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  clampMidi,
  formatNoteDisplay,
  midiToNoteName,
  midiToStaffStep
} from '../../../shared/core/musicTheory.js';

export const DEFAULT_BASE_BEATS = 1;
export const MIN_BASE_BEATS = 0.125;
export const MAX_BASE_BEATS = 8;

export const BASE_DURATIONS = Object.freeze([4, 2, 1, 0.5, 0.25, 0.125]);
export const SELECTABLE_BASE_DURATIONS = Object.freeze([4, 2, 1, 0.5, 0.25]);

export const DURATION_TYPE_MAP = Object.freeze({
  4: 'whole',
  2: 'half',
  1: 'quarter',
  0.5: 'eighth',
  0.25: '16th',
  0.125: '32nd'
});

export const TYPE_TO_BASE_BEATS = Object.freeze({
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125
});

const DEFAULT_ID_PREFIX = 'note';
let noteSeq = 0;

const hasOwn = (obj, key) => (
  obj !== null &&
  typeof obj === 'object' &&
  Object.prototype.hasOwnProperty.call(obj, key)
);

export function getStemAndFlagSpec(baseBeats) {
  const value = Number(baseBeats);
  if (value >= 4) {
    return { isHollowHead: true, hasStem: false, flagCount: 0, hasFlag: false };
  }
  if (value >= 2) {
    return { isHollowHead: true, hasStem: true, flagCount: 0, hasFlag: false };
  }
  if (value >= 1) {
    return { isHollowHead: false, hasStem: true, flagCount: 0, hasFlag: false };
  }
  if (value >= 0.5) {
    return { isHollowHead: false, hasStem: true, flagCount: 1, hasFlag: true };
  }
  if (value >= 0.25) {
    return { isHollowHead: false, hasStem: true, flagCount: 2, hasFlag: true };
  }
  return { isHollowHead: false, hasStem: true, flagCount: 3, hasFlag: true };
}

export function baseBeatsToXmlType(baseBeats) {
  const value = Number(baseBeats);
  if (Object.prototype.hasOwnProperty.call(DURATION_TYPE_MAP, value)) {
    return DURATION_TYPE_MAP[value];
  }
  if (value >= 3) return 'whole';
  if (value >= 1.5) return 'half';
  if (value >= 0.75) return 'quarter';
  if (value >= 0.375) return 'eighth';
  if (value >= 0.1875) return '16th';
  return '32nd';
}

export function xmlTypeToBaseBeats(xmlType) {
  if (typeof xmlType !== 'string') return DEFAULT_BASE_BEATS;
  const key = xmlType.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(TYPE_TO_BASE_BEATS, key)) {
    return TYPE_TO_BASE_BEATS[key];
  }
  return DEFAULT_BASE_BEATS;
}

export function durationSpecToTicks(baseBeats, dotted = false, triplet = false) {
  const safeBase = normalizeBaseBeats(baseBeats);
  const factor = (dotted ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
  return Math.max(1, Math.round(safeBase * factor * TICKS_PER_QUARTER));
}

export const durationToTicks = durationSpecToTicks;

const createDurationSpec = (baseBeats, dotted = false, triplet = false) => {
  const ticks = durationSpecToTicks(baseBeats, dotted, triplet);
  const xmlType = baseBeatsToXmlType(baseBeats);
  const stemSpec = getStemAndFlagSpec(baseBeats);
  return Object.freeze({
    baseBeats,
    dotted: Boolean(dotted),
    triplet: Boolean(triplet),
    ticks,
    beats: ticks / TICKS_PER_QUARTER,
    xmlType,
    glyphKey: xmlType,
    isHollowHead: stemSpec.isHollowHead,
    hasStem: stemSpec.hasStem,
    flagCount: stemSpec.flagCount,
    hasFlag: stemSpec.hasFlag
  });
};

export const STANDARD_DURATION_SPECS = Object.freeze([
  createDurationSpec(4, true, false),
  createDurationSpec(4, false, false),
  createDurationSpec(2, true, false),
  createDurationSpec(2, false, false),
  createDurationSpec(1, true, false),
  createDurationSpec(1, false, false),
  createDurationSpec(0.5, true, false),
  createDurationSpec(0.5, false, false),
  createDurationSpec(0.25, true, false),
  createDurationSpec(0.25, false, false),
  createDurationSpec(0.125, false, false)
]);

export const TRIPLET_DURATION_SPECS = Object.freeze([
  createDurationSpec(4, false, true),
  createDurationSpec(2, false, true),
  createDurationSpec(1, false, true),
  createDurationSpec(0.5, false, true),
  createDurationSpec(0.25, false, true),
  createDurationSpec(0.125, false, true)
]);

export const STANDARD_DURATION_TICKS = Object.freeze(
  STANDARD_DURATION_SPECS.map((spec) => spec.ticks)
);

export const TRIPLET_DURATION_TICKS = Object.freeze(
  TRIPLET_DURATION_SPECS.map((spec) => spec.ticks)
);

const STANDARD_SPEC_BY_TICKS = new Map(
  STANDARD_DURATION_SPECS.map((spec) => [spec.ticks, spec])
);

const TRIPLET_SPEC_BY_TICKS = new Map(
  TRIPLET_DURATION_SPECS.map((spec) => [spec.ticks, spec])
);

export function isStandardBaseBeats(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && BASE_DURATIONS.includes(numeric);
}

export function normalizeBaseBeats(value, fallback = DEFAULT_BASE_BEATS) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return Math.max(MIN_BASE_BEATS, Math.min(MAX_BASE_BEATS, numeric));
}

export function snapToStandardBaseBeats(value, allowed = BASE_DURATIONS) {
  const list = Array.isArray(allowed) && allowed.length > 0 ? allowed : BASE_DURATIONS;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_BASE_BEATS;
  let best = list[0];
  let bestDiff = Math.abs(Math.log2(numeric / best));
  for (let i = 1; i < list.length; i += 1) {
    const candidate = list[i];
    const diff = Math.abs(Math.log2(numeric / candidate));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
}

export function beatsToTicks(beats) {
  const numeric = Number(beats);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.max(1, Math.round(numeric * TICKS_PER_QUARTER));
}

export function ticksToBeats(ticks) {
  const numeric = Number(ticks);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return numeric / TICKS_PER_QUARTER;
}

export function ticksToMs(ticks, bpm = DEFAULT_BPM) {
  const safeTicks = Number(ticks);
  if (!Number.isFinite(safeTicks) || safeTicks <= 0) return 0;
  const numericBpm = Number(bpm);
  const safeBpm = Number.isFinite(numericBpm) && numericBpm > 0 ? numericBpm : DEFAULT_BPM;
  return (safeTicks / TICKS_PER_QUARTER) * (60000 / safeBpm);
}

export function noteToTicks(note) {
  if (!note || typeof note !== 'object') {
    return durationSpecToTicks(DEFAULT_BASE_BEATS, false, false);
  }
  const directTicks = Number(note.ticks);
  if (Number.isFinite(directTicks) && directTicks > 0) {
    return Math.max(1, Math.round(directTicks));
  }
  const baseBeats = note.baseBeats ?? note.beats ?? note.duration ?? DEFAULT_BASE_BEATS;
  return durationSpecToTicks(baseBeats, Boolean(note.dotted), Boolean(note.triplet));
}

export function noteToBeats(note) {
  return ticksToBeats(noteToTicks(note));
}

export function noteToDurationMs(note, bpm = DEFAULT_BPM) {
  return ticksToMs(noteToTicks(note), bpm);
}

const findClosestSpec = (targetTicks, table) => {
  let best = table[0];
  let bestDiff = Math.abs(targetTicks - best.ticks);
  for (let i = 1; i < table.length; i += 1) {
    const candidate = table[i];
    const diff = Math.abs(targetTicks - candidate.ticks);
    if (
      diff < bestDiff ||
      (diff === bestDiff && (
        (best.dotted && !candidate.dotted) ||
        (best.triplet && !candidate.triplet)
      ))
    ) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
};

export function ticksToGlyphSpec(ticks, preferTriplet = false) {
  const safeTicks = Math.max(1, Math.round(Number(ticks) || TICKS_PER_QUARTER));
  let matched = null;

  if (preferTriplet) {
    matched = TRIPLET_SPEC_BY_TICKS.get(safeTicks) || STANDARD_SPEC_BY_TICKS.get(safeTicks) || null;
  } else {
    matched = STANDARD_SPEC_BY_TICKS.get(safeTicks) || TRIPLET_SPEC_BY_TICKS.get(safeTicks) || null;
  }

  if (!matched) {
    matched = findClosestSpec(
      safeTicks,
      preferTriplet ? TRIPLET_DURATION_SPECS : STANDARD_DURATION_SPECS
    );
  }

  return {
    baseBeats: matched.baseBeats,
    dotted: matched.dotted,
    triplet: matched.triplet,
    ticks: safeTicks,
    beats: safeTicks / TICKS_PER_QUARTER,
    xmlType: matched.xmlType,
    glyphKey: matched.glyphKey,
    isHollowHead: matched.isHollowHead,
    hasStem: matched.hasStem,
    flagCount: matched.flagCount,
    hasFlag: matched.hasFlag
  };
}

export function ticksToDurationSpec(ticks, preferTriplet = false) {
  return ticksToGlyphSpec(ticks, preferTriplet);
}

export function noteToGlyphSpec(note) {
  if (!note || typeof note !== 'object') {
    return ticksToGlyphSpec(TICKS_PER_QUARTER, false);
  }
  const ticks = noteToTicks(note);
  const spec = ticksToGlyphSpec(ticks, Boolean(note.triplet));
  return {
    ...spec,
    isRest: Boolean(note.isRest),
    tieToNext: Boolean(!note.isRest && note.tieToNext),
    repeatStart: Boolean(note.repeatStart),
    repeatEnd: Boolean(note.repeatEnd)
  };
}

export function quantizeBeatsToDurationSpec(beats, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const allowDotted = opts.allowDotted !== false;
  const allowTriplets = opts.allowTriplets !== false;
  const minBaseBeats = Number.isFinite(Number(opts.minBaseBeats)) && Number(opts.minBaseBeats) > 0
    ? Number(opts.minBaseBeats)
    : 0.25;
  const maxBaseBeats = Number.isFinite(Number(opts.maxBaseBeats)) && Number(opts.maxBaseBeats) >= minBaseBeats
    ? Number(opts.maxBaseBeats)
    : 4;

  const targetBeats = Number(beats);
  if (!Number.isFinite(targetBeats) || targetBeats <= 0) {
    return { ...STANDARD_SPEC_BY_TICKS.get(TICKS_PER_QUARTER) };
  }
  const targetTicks = Math.max(1, targetBeats * TICKS_PER_QUARTER);

  const candidates = [];
  STANDARD_DURATION_SPECS.forEach((spec) => {
    if (spec.baseBeats < minBaseBeats || spec.baseBeats > maxBaseBeats) return;
    if (spec.dotted && !allowDotted) return;
    candidates.push(spec);
  });
  if (allowTriplets) {
    TRIPLET_DURATION_SPECS.forEach((spec) => {
      if (spec.baseBeats < minBaseBeats || spec.baseBeats > maxBaseBeats) return;
      candidates.push(spec);
    });
  }

  if (candidates.length === 0) {
    return { ...STANDARD_SPEC_BY_TICKS.get(TICKS_PER_QUARTER) };
  }

  const best = findClosestSpec(targetTicks, candidates);
  return { ...best };
}

export function decomposeTicksToStandardDurations(ticks, isTriplet = false) {
  let remaining = Math.round(Number(ticks));
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return [];
  }
  const table = isTriplet ? TRIPLET_DURATION_TICKS : STANDARD_DURATION_TICKS;
  const parts = [];
  for (let i = 0; i < table.length; i += 1) {
    const unit = table[i];
    while (remaining >= unit) {
      parts.push(unit);
      remaining -= unit;
    }
    if (remaining === 0) break;
  }
  if (remaining > 0) {
    parts.push(remaining);
  }
  return parts;
}

export function decomposeTicksToGlyphSpecs(ticks, isTriplet = false) {
  return decomposeTicksToStandardDurations(ticks, isTriplet).map((partTicks) => (
    ticksToGlyphSpec(partTicks, isTriplet)
  ));
}

export function isMidiInRange(midi, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const numeric = Number(midi);
  return Number.isFinite(numeric) && numeric >= minMidi && numeric <= maxMidi;
}

export function createNoteId(prefix = DEFAULT_ID_PREFIX, index = 0) {
  noteSeq += 1;
  const safePrefix = typeof prefix === 'string' && prefix.trim() ? prefix.trim() : DEFAULT_ID_PREFIX;
  return `${safePrefix}_${index}_${noteSeq}`;
}

export function createNoteEvent(raw = {}, options = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const opts = options && typeof options === 'object' ? options : {};
  const index = Number.isInteger(opts.index) ? opts.index : 0;
  const idPrefix = opts.idPrefix || DEFAULT_ID_PREFIX;
  const isRest = Boolean(src.isRest);
  const rawBaseBeats = src.baseBeats ?? src.beats ?? src.duration ?? opts.defaultBaseBeats ?? DEFAULT_BASE_BEATS;
  const dotted = Boolean(src.dotted);
  const triplet = Boolean(src.triplet);
  const hasExplicitTicks = Number.isFinite(Number(src.ticks)) && Number(src.ticks) > 0;
  const ticks = hasExplicitTicks
    ? Math.max(1, Math.round(Number(src.ticks)))
    : durationSpecToTicks(rawBaseBeats, dotted, triplet);
  const derivedSpec = (!hasOwn(src, 'baseBeats') && hasExplicitTicks)
    ? ticksToGlyphSpec(ticks, triplet)
    : null;
  const baseBeats = derivedSpec
    ? derivedSpec.baseBeats
    : normalizeBaseBeats(rawBaseBeats);
  const beats = ticks / TICKS_PER_QUARTER;
  const id = !opts.regenerateId && typeof src.id === 'string' && src.id.trim()
    ? src.id.trim()
    : createNoteId(idPrefix, index);

  return {
    id,
    midi: isRest ? DEFAULT_NOTE_MIDI : clampMidi(src.midi ?? DEFAULT_NOTE_MIDI),
    isRest,
    baseBeats,
    dotted: derivedSpec ? derivedSpec.dotted : dotted,
    triplet: derivedSpec ? derivedSpec.triplet : triplet,
    beats,
    duration: beats,
    ticks,
    preferFlat: isRest ? false : Boolean(src.preferFlat ?? opts.preferFlat ?? false),
    tieToNext: isRest ? false : Boolean(src.tieToNext),
    repeatStart: Boolean(src.repeatStart),
    repeatEnd: Boolean(src.repeatEnd)
  };
}

export function createRestEvent(baseBeats = DEFAULT_BASE_BEATS, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  return createNoteEvent({
    isRest: true,
    baseBeats,
    dotted: Boolean(opts.dotted),
    triplet: Boolean(opts.triplet),
    ticks: opts.ticks,
    repeatStart: Boolean(opts.repeatStart),
    repeatEnd: Boolean(opts.repeatEnd),
    id: opts.id
  }, opts);
}

export function normalizeNoteEvent(raw, options = {}) {
  return createNoteEvent(raw, options);
}

export function normalizeNoteList(rawNotes, options = {}) {
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) return [];
  const opts = options && typeof options === 'object' ? options : {};
  return rawNotes.map((note, index) => createNoteEvent(note, { ...opts, index }));
}

export function cloneNoteEvent(note, options = {}) {
  return createNoteEvent(note, options);
}

export function recalculateNoteTiming(note) {
  const base = createNoteEvent(note);
  const ticks = durationSpecToTicks(base.baseBeats, base.dotted, base.triplet);
  const beats = ticks / TICKS_PER_QUARTER;
  return {
    ...base,
    ticks,
    beats,
    duration: beats
  };
}

export function updateNoteEvent(note, patch = {}) {
  const base = createNoteEvent(note);
  if (!patch || typeof patch !== 'object') return base;

  const hasTimingSpecChange = (
    hasOwn(patch, 'baseBeats') ||
    hasOwn(patch, 'dotted') ||
    hasOwn(patch, 'triplet')
  );
  const hasExplicitTicks = (
    hasOwn(patch, 'ticks') &&
    Number.isFinite(Number(patch.ticks)) &&
    Number(patch.ticks) > 0
  );

  const isRest = hasOwn(patch, 'isRest') ? Boolean(patch.isRest) : base.isRest;
  let baseBeats = hasOwn(patch, 'baseBeats')
    ? normalizeBaseBeats(patch.baseBeats)
    : base.baseBeats;
  let dotted = hasOwn(patch, 'dotted') ? Boolean(patch.dotted) : base.dotted;
  let triplet = hasOwn(patch, 'triplet') ? Boolean(patch.triplet) : base.triplet;
  let ticks = base.ticks;

  if (hasExplicitTicks && !hasTimingSpecChange) {
    ticks = Math.max(1, Math.round(Number(patch.ticks)));
    const spec = ticksToGlyphSpec(ticks, triplet);
    baseBeats = spec.baseBeats;
    dotted = spec.dotted;
    triplet = spec.triplet;
  } else if (hasTimingSpecChange) {
    ticks = hasExplicitTicks
      ? Math.max(1, Math.round(Number(patch.ticks)))
      : durationSpecToTicks(baseBeats, dotted, triplet);
  }

  const beats = ticks / TICKS_PER_QUARTER;
  const midi = isRest
    ? DEFAULT_NOTE_MIDI
    : clampMidi(hasOwn(patch, 'midi') ? patch.midi : base.midi);
  const preferFlat = isRest
    ? false
    : (hasOwn(patch, 'preferFlat') ? Boolean(patch.preferFlat) : base.preferFlat);
  const tieToNext = isRest
    ? false
    : (hasOwn(patch, 'tieToNext') ? Boolean(patch.tieToNext) : base.tieToNext);
  const repeatStart = hasOwn(patch, 'repeatStart') ? Boolean(patch.repeatStart) : base.repeatStart;
  const repeatEnd = hasOwn(patch, 'repeatEnd') ? Boolean(patch.repeatEnd) : base.repeatEnd;
  const id = hasOwn(patch, 'id') && typeof patch.id === 'string' && patch.id.trim()
    ? patch.id.trim()
    : base.id;

  return {
    id,
    midi,
    isRest,
    baseBeats,
    dotted,
    triplet,
    beats,
    duration: beats,
    ticks,
    preferFlat,
    tieToNext,
    repeatStart,
    repeatEnd
  };
}

export function setNoteDuration(note, baseBeats, dotted = false, triplet = false) {
  return updateNoteEvent(note, { baseBeats, dotted, triplet });
}

export function setNotePitch(note, midi, preferFlat = undefined) {
  const patch = { midi, isRest: false };
  if (typeof preferFlat === 'boolean') {
    patch.preferFlat = preferFlat;
  }
  return updateNoteEvent(note, patch);
}

export function toggleNoteRest(note, fallbackMidi = DEFAULT_NOTE_MIDI) {
  const base = createNoteEvent(note);
  if (base.isRest) {
    return updateNoteEvent(base, {
      isRest: false,
      midi: clampMidi(fallbackMidi)
    });
  }
  return updateNoteEvent(base, { isRest: true });
}

export function areNotesEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const na = createNoteEvent(a);
  const nb = createNoteEvent(b);
  return (
    na.isRest === nb.isRest &&
    na.midi === nb.midi &&
    na.baseBeats === nb.baseBeats &&
    na.dotted === nb.dotted &&
    na.triplet === nb.triplet &&
    na.ticks === nb.ticks &&
    na.preferFlat === nb.preferFlat &&
    na.tieToNext === nb.tieToNext &&
    na.repeatStart === nb.repeatStart &&
    na.repeatEnd === nb.repeatEnd
  );
}

export function getNoteStaffStep(note) {
  if (!note || typeof note !== 'object' || note.isRest) {
    return 0;
  }
  return midiToStaffStep(note.midi, Boolean(note.preferFlat));
}

export function getNoteDisplayInfo(note, solfegeLabels = null) {
  if (!note || typeof note !== 'object' || note.isRest) {
    return {
      isRest: true,
      name: 'R',
      noteName: 'R',
      solfege: '—',
      pc: -1,
      oct: null,
      midi: DEFAULT_NOTE_MIDI
    };
  }
  return {
    isRest: false,
    ...formatNoteDisplay(note.midi, Boolean(note.preferFlat), solfegeLabels)
  };
}

export function getNoteName(note, includeOctave = true) {
  if (!note || typeof note !== 'object' || note.isRest) {
    return 'R';
  }
  return midiToNoteName(note.midi, Boolean(note.preferFlat), includeOctave);
}

export function getTotalTicks(notes) {
  if (!Array.isArray(notes) || notes.length === 0) return 0;
  return notes.reduce((sum, note) => sum + noteToTicks(note), 0);
}

export function getTotalBeats(notes) {
  return ticksToBeats(getTotalTicks(notes));
}
