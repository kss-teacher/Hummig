import {
  NOTE_NAMES_ASCII_FLAT,
  NOTE_NAMES_ASCII_SHARP,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  getTimeSignature,
  midiToPitchClass,
  normalizePitchClass,
  noteLetterToPitchClass
} from '../../../shared/core/musicTheory.js';
import {
  DEFAULT_CHORD_QUALITY,
  formatChordSymbol,
  getChordQuality,
  normalizeChordText
} from '../data/chordCatalog.js';
import { noteToTicks } from './noteModel.js';

const CHORD_SYMBOL_REGEX = /^([A-Ga-g])([#b]?)(.*?)(?:\/([A-Ga-g])([#b]?))?$/;

const createExtraQuality = (spec) => Object.freeze({
  id: spec.id,
  suffix: spec.suffix,
  display: spec.display ?? spec.suffix,
  label: spec.label ?? spec.suffix,
  category: spec.category || 'extended',
  isBasic: false,
  xmlKind: spec.xmlKind,
  xmlDegrees: Object.freeze(
    Array.isArray(spec.xmlDegrees)
      ? spec.xmlDegrees.map((deg) => Object.freeze({ ...deg }))
      : []
  ),
  intervals: Object.freeze(spec.intervals.slice()),
  pitchClassOffsets: Object.freeze(
    Array.from(new Set(spec.intervals.map((iv) => normalizePitchClass(iv))))
  ),
  pattern: spec.pattern
});

const EXTRA_QUALITY_SPECS = Object.freeze([
  createExtraQuality({
    id: 'maj',
    suffix: '',
    display: 'Maj',
    label: 'Major',
    category: 'triad',
    xmlKind: 'major',
    intervals: [0, 4, 7],
    pattern: /^M$/
  }),
  createExtraQuality({
    id: 'maj7b5',
    suffix: 'M7b5',
    display: 'M7♭5',
    label: 'Major 7♭5',
    category: 'seventh',
    xmlKind: 'major-seventh',
    xmlDegrees: [{ value: 5, alter: -1, type: 'alter' }],
    intervals: [0, 4, 6, 11],
    pattern: /^(?:M7b5|M7\(b5\)|maj7b5|Maj7b5|MAJ7b5|maj7\(b5\)|Δ7b5)$/
  }),
  createExtraQuality({
    id: 'maj7#5',
    suffix: 'M7#5',
    display: 'M7♯5',
    label: 'Major 7♯5',
    category: 'seventh',
    xmlKind: 'major-seventh',
    xmlDegrees: [{ value: 5, alter: 1, type: 'alter' }],
    intervals: [0, 4, 8, 11],
    pattern: /^(?:M7#5|M7\(#5\)|maj7#5|Maj7#5|MAJ7#5|maj7\(#5\)|Δ7#5)$/
  }),
  createExtraQuality({
    id: 'maj7#11',
    suffix: 'M7#11',
    display: 'M7♯11',
    label: 'Major 7♯11',
    category: 'extended',
    xmlKind: 'major-seventh',
    xmlDegrees: [{ value: 11, alter: 1, type: 'add' }],
    intervals: [0, 4, 7, 11, 18],
    pattern: /^(?:M7#11|M7\(#11\)|maj7#11|Maj7#11|MAJ7#11|maj7\(#11\)|Δ7#11)$/
  }),
  createExtraQuality({
    id: 'dim',
    suffix: 'dim',
    display: 'dim',
    label: 'Diminished',
    category: 'triad',
    xmlKind: 'diminished',
    intervals: [0, 3, 6],
    pattern: /^(?:mb5|m\(b5\)|minb5|min\(b5\)|-b5)$/
  }),
  createExtraQuality({
    id: '7b5',
    suffix: '7b5',
    display: '7♭5',
    label: 'Dominant 7♭5',
    category: 'seventh',
    xmlKind: 'dominant',
    xmlDegrees: [{ value: 5, alter: -1, type: 'alter' }],
    intervals: [0, 4, 6, 10],
    pattern: /^(?:7b5|7\(b5\)|dom7b5)$/i
  }),
  createExtraQuality({
    id: '7b9',
    suffix: '7b9',
    display: '7♭9',
    label: 'Dominant 7♭9',
    category: 'extended',
    xmlKind: 'dominant',
    xmlDegrees: [{ value: 9, alter: -1, type: 'add' }],
    intervals: [0, 4, 7, 10, 13],
    pattern: /^(?:7b9|7\(b9\))$/i
  }),
  createExtraQuality({
    id: '7#9',
    suffix: '7#9',
    display: '7♯9',
    label: 'Dominant 7♯9',
    category: 'extended',
    xmlKind: 'dominant',
    xmlDegrees: [{ value: 9, alter: 1, type: 'add' }],
    intervals: [0, 4, 7, 10, 15],
    pattern: /^(?:7#9|7\(#9\))$/i
  }),
  createExtraQuality({
    id: '7#11',
    suffix: '7#11',
    display: '7♯11',
    label: 'Dominant 7♯11',
    category: 'extended',
    xmlKind: 'dominant',
    xmlDegrees: [{ value: 11, alter: 1, type: 'add' }],
    intervals: [0, 4, 7, 10, 18],
    pattern: /^(?:7#11|7\(#11\))$/i
  }),
  createExtraQuality({
    id: '7b13',
    suffix: '7b13',
    display: '7♭13',
    label: 'Dominant 7♭13',
    category: 'extended',
    xmlKind: 'dominant',
    xmlDegrees: [{ value: 13, alter: -1, type: 'add' }],
    intervals: [0, 4, 7, 10, 20],
    pattern: /^(?:7b13|7\(b13\))$/i
  }),
  createExtraQuality({
    id: 'madd9',
    suffix: 'madd9',
    display: 'madd9',
    label: 'Minor Add 9',
    category: 'extended',
    xmlKind: 'minor',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }],
    intervals: [0, 3, 7, 14],
    pattern: /^(?:madd9|m\(add9\)|minadd9|madd2)$/
  }),
  createExtraQuality({
    id: '6/9',
    suffix: '6/9',
    display: '6/9',
    label: 'Major 6/9',
    category: 'extended',
    xmlKind: 'major-sixth',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }],
    intervals: [0, 4, 7, 9, 14],
    pattern: /^(?:6\/9|69|maj6\/9|M6\/9)$/
  }),
  createExtraQuality({
    id: 'm6/9',
    suffix: 'm6/9',
    display: 'm6/9',
    label: 'Minor 6/9',
    category: 'extended',
    xmlKind: 'minor-sixth',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }],
    intervals: [0, 3, 7, 9, 14],
    pattern: /^(?:m6\/9|m69|min6\/9|min69)$/
  }),
  createExtraQuality({
    id: '11',
    suffix: '11',
    display: '11',
    label: 'Dominant 11',
    category: 'extended',
    xmlKind: 'dominant-11th',
    intervals: [0, 4, 7, 10, 14, 17],
    pattern: /^(?:11|dom11)$/i
  }),
  createExtraQuality({
    id: 'm11',
    suffix: 'm11',
    display: 'm11',
    label: 'Minor 11',
    category: 'extended',
    xmlKind: 'minor-11th',
    intervals: [0, 3, 7, 10, 14, 17],
    pattern: /^(?:m11|min11|Min11|MIN11|-11)$/
  }),
  createExtraQuality({
    id: 'maj13',
    suffix: 'M13',
    display: 'M13',
    label: 'Major 13',
    category: 'extended',
    xmlKind: 'major-13th',
    intervals: [0, 4, 7, 11, 14, 21],
    pattern: /^(?:M13|maj13|Maj13|MAJ13|Δ13)$/
  }),
  createExtraQuality({
    id: 'm13',
    suffix: 'm13',
    display: 'm13',
    label: 'Minor 13',
    category: 'extended',
    xmlKind: 'minor-13th',
    intervals: [0, 3, 7, 10, 14, 21],
    pattern: /^(?:m13|min13|Min13|MIN13|-13)$/
  }),
  createExtraQuality({
    id: '13',
    suffix: '13',
    display: '13',
    label: 'Dominant 13',
    category: 'extended',
    xmlKind: 'dominant-13th',
    intervals: [0, 4, 7, 10, 14, 21],
    pattern: /^(?:13|dom13)$/i
  })
]);

const accidentalToAlter = (acc) => {
  if (acc === '#' || acc === '♯') return 1;
  if (acc === 'b' || acc === '♭') return -1;
  return 0;
};

const extractRawQuality = (rawCompact, cleanMatch) => {
  const rawMatch = rawCompact.match(/^([A-Ga-g])([#♯b♭]?)(.*?)(?:\/([A-Ga-g])([#♯b♭]?))?$/);
  if (rawMatch) {
    return (rawMatch[3] || '').trim();
  }
  return (cleanMatch[3] || '').trim();
};

const resolveQualitySpec = (qualityText, strict = true) => {
  const cleanQuality = normalizeChordText(qualityText);
  if (!cleanQuality) return DEFAULT_CHORD_QUALITY;
  const extra = EXTRA_QUALITY_SPECS.find((spec) => spec.pattern.test(cleanQuality));
  if (extra) return extra;
  const catalogMatch = getChordQuality(cleanQuality);
  if (catalogMatch) return catalogMatch;
  return strict ? null : DEFAULT_CHORD_QUALITY;
};

const resolveNoteName = (pc, preferFlat = false, ascii = false) => {
  const safePc = normalizePitchClass(pc);
  if (ascii) {
    return (preferFlat ? NOTE_NAMES_ASCII_FLAT : NOTE_NAMES_ASCII_SHARP)[safePc];
  }
  return (preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[safePc];
};

const isParsedChordObject = (value) => Boolean(
  value &&
  typeof value === 'object' &&
  Number.isInteger(value.rootPc) &&
  Array.isArray(value.intervals) &&
  Array.isArray(value.chordPitchClasses)
);

const extractBarSlots = (entry, slotCount) => {
  const slots = new Array(slotCount).fill(null);
  const rawSlots = Array.isArray(entry)
    ? entry
    : (entry && Array.isArray(entry.slots) ? entry.slots : null);
  if (!rawSlots) return slots;
  for (let i = 0; i < slotCount; i += 1) {
    const val = rawSlots[i];
    slots[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
  }
  return slots;
};

const createNoteCheckBase = (notePc, chordSymbol, reason, extra = {}) => ({
  isRest: Boolean(extra.isRest),
  isChordTone: Boolean(extra.isChordTone),
  isTension: Boolean(extra.isTension),
  isClash: Boolean(extra.isClash),
  severity: extra.severity || 'none',
  reason,
  interval: Number.isInteger(extra.interval) ? extra.interval : -1,
  notePc,
  chord: chordSymbol
});

export function parseChordSymbol(symbol, options = {}) {
  if (typeof symbol !== 'string') return null;
  const trimmed = symbol.trim();
  if (!trimmed) return null;

  const opts = options && typeof options === 'object' ? options : {};
  const strict = opts.strict !== false;
  const compactRaw = trimmed.replace(/\s+/g, '');
  const clean = normalizeChordText(trimmed);
  const match = clean.match(CHORD_SYMBOL_REGEX);
  if (!match) return null;

  const rootStep = match[1].toUpperCase();
  const rootAccidental = match[2] || '';
  const rootAlter = accidentalToAlter(rootAccidental);
  const rootPc = noteLetterToPitchClass(rootStep, rootAccidental);
  if (rootPc < 0) return null;

  const quality = (match[3] || '').trim();
  const rawQuality = extractRawQuality(compactRaw, match);
  const qualitySpec = resolveQualitySpec(quality, strict);
  if (!qualitySpec) return null;

  const bassStep = match[4] ? match[4].toUpperCase() : null;
  const bassAccidental = match[5] || '';
  const bassAlter = bassStep ? accidentalToAlter(bassAccidental) : 0;
  const bassPc = bassStep ? noteLetterToPitchClass(bassStep, bassAccidental) : null;
  if (bassStep && bassPc < 0) return null;

  const intervals = qualitySpec.intervals.slice();
  const chordPitchClasses = Array.from(new Set(
    intervals.map((iv) => normalizePitchClass(rootPc + iv))
  ));
  const pitchClasses = bassPc !== null && !chordPitchClasses.includes(bassPc)
    ? chordPitchClasses.concat(bassPc)
    : chordPitchClasses.slice();
  const xmlDegrees = Array.isArray(qualitySpec.xmlDegrees)
    ? qualitySpec.xmlDegrees.map((deg) => ({ ...deg }))
    : [];

  return {
    symbol: trimmed,
    clean,
    rootStep,
    rootAccidental,
    rootAlter,
    rootPc,
    quality,
    rawQuality,
    qualityId: qualitySpec.id,
    suffix: qualitySpec.suffix,
    displaySuffix: qualitySpec.display,
    xmlKind: qualitySpec.xmlKind,
    xmlDegrees,
    intervals,
    chordPitchClasses,
    pitchClasses,
    bassStep,
    bassAccidental,
    bassAlter,
    bassPc
  };
}

export function isValidChordSymbol(symbol, options = {}) {
  return parseChordSymbol(symbol, options) !== null;
}

export function parseChordSymbolToMidis(symbol, options = {}) {
  const parsed = isParsedChordObject(symbol) ? symbol : parseChordSymbol(symbol, options);
  if (!parsed) return [];
  const opts = options && typeof options === 'object' ? options : {};
  const rootOctave = Number.isInteger(Number(opts.rootOctave)) ? Number(opts.rootOctave) : 3;
  const bassOctave = Number.isInteger(Number(opts.bassOctave)) ? Number(opts.bassOctave) : 2;
  const base = (rootOctave + 1) * 12 + parsed.rootPc;
  const midis = parsed.intervals.map((iv) => base + iv);
  if (parsed.bassPc !== null) {
    const bassMidi = (bassOctave + 1) * 12 + parsed.bassPc;
    if (!opts.deduplicate || !midis.includes(bassMidi)) {
      midis.unshift(bassMidi);
    }
  }
  return midis;
}

export function getChordPitchClasses(symbol, options = {}) {
  const parsed = isParsedChordObject(symbol) ? symbol : parseChordSymbol(symbol, options);
  if (!parsed) return [];
  const opts = options && typeof options === 'object' ? options : {};
  return opts.includeBass === false
    ? parsed.chordPitchClasses.slice()
    : parsed.pitchClasses.slice();
}

export function formatParsedChord(parsed, options = {}) {
  if (!isParsedChordObject(parsed)) return '';
  const opts = options && typeof options === 'object' ? options : {};
  const preferFlat = typeof opts.preferFlat === 'boolean'
    ? opts.preferFlat
    : (parsed.rootAccidental === 'b' || parsed.bassAccidental === 'b');
  const ascii = Boolean(opts.ascii);

  if (opts.canonicalize) {
    return formatChordSymbol(parsed.rootPc, parsed.qualityId, parsed.bassPc, {
      preferFlat,
      ascii,
      useDisplaySuffix: Boolean(opts.useDisplaySuffix),
      allowSameBass: Boolean(opts.allowSameBass)
    });
  }

  const rootText = resolveNoteName(parsed.rootPc, preferFlat, ascii);
  const suffixText = ascii
    ? (parsed.quality || '')
    : (typeof parsed.rawQuality === 'string' ? parsed.rawQuality : (parsed.quality || ''));
  const bassText = parsed.bassPc !== null
    ? `/${resolveNoteName(parsed.bassPc, preferFlat, ascii)}`
    : '';
  return `${rootText}${suffixText}${bassText}`;
}

export function transposeChordSymbol(symbol, semitones = 0, preferFlatOrOptions = undefined) {
  if (typeof symbol !== 'string') return symbol;
  const trimmed = symbol.trim();
  if (!trimmed) return '';

  const parsed = parseChordSymbol(trimmed);
  if (!parsed) return symbol;

  const opts = preferFlatOrOptions && typeof preferFlatOrOptions === 'object'
    ? preferFlatOrOptions
    : {};
  const hasExplicitFlat = typeof preferFlatOrOptions === 'boolean' || typeof opts.preferFlat === 'boolean';
  const delta = Math.round(Number(semitones) || 0);
  if (delta === 0 && !hasExplicitFlat && !opts.ascii && !opts.canonicalize) {
    return trimmed;
  }

  const preferFlat = typeof preferFlatOrOptions === 'boolean'
    ? preferFlatOrOptions
    : (typeof opts.preferFlat === 'boolean'
      ? opts.preferFlat
      : (parsed.rootAccidental === 'b' || parsed.bassAccidental === 'b'));
  const nextRootPc = normalizePitchClass(parsed.rootPc + delta);
  const nextBassPc = parsed.bassPc !== null ? normalizePitchClass(parsed.bassPc + delta) : null;

  return formatParsedChord({
    ...parsed,
    rootPc: nextRootPc,
    bassPc: nextBassPc
  }, {
    preferFlat,
    ascii: Boolean(opts.ascii),
    canonicalize: Boolean(opts.canonicalize),
    useDisplaySuffix: Boolean(opts.useDisplaySuffix),
    allowSameBass: true
  });
}

export function checkNoteAgainstChord(midiOrNote, chordOrParsed, options = {}) {
  const isNoteObj = midiOrNote !== null && typeof midiOrNote === 'object';
  const chordSymbol = isParsedChordObject(chordOrParsed)
    ? chordOrParsed.symbol
    : (typeof chordOrParsed === 'string' && chordOrParsed.trim() ? chordOrParsed.trim() : null);

  if (isNoteObj && midiOrNote.isRest) {
    return createNoteCheckBase(-1, chordSymbol, 'rest', { isRest: true });
  }

  const rawMidi = isNoteObj ? midiOrNote.midi : midiOrNote;
  const midiNum = Number(rawMidi);
  if (!Number.isFinite(midiNum)) {
    return createNoteCheckBase(-1, chordSymbol, 'invalid_note');
  }

  const notePc = midiToPitchClass(midiNum);
  const parsed = isParsedChordObject(chordOrParsed)
    ? chordOrParsed
    : parseChordSymbol(chordOrParsed, options);
  if (!parsed) {
    return createNoteCheckBase(notePc, chordSymbol, 'no_chord');
  }

  const interval = normalizePitchClass(notePc - parsed.rootPc);
  if (parsed.chordPitchClasses.includes(notePc)) {
    return createNoteCheckBase(notePc, parsed.symbol, 'chord_tone', {
      isChordTone: true,
      interval
    });
  }

  if (parsed.bassPc !== null && notePc === parsed.bassPc) {
    return createNoteCheckBase(notePc, parsed.symbol, 'bass_tone', {
      isChordTone: true,
      interval
    });
  }

  const relIntervals = new Set(parsed.intervals.map((iv) => normalizePitchClass(iv)));

  if (
    (relIntervals.has(4) && interval === 3) ||
    (relIntervals.has(3) && interval === 4)
  ) {
    return createNoteCheckBase(notePc, parsed.symbol, 'third_clash', {
      isClash: true,
      severity: 'clash',
      interval
    });
  }

  if (
    (relIntervals.has(10) && interval === 11) ||
    (relIntervals.has(11) && interval === 10)
  ) {
    return createNoteCheckBase(notePc, parsed.symbol, 'seventh_clash', {
      isClash: true,
      severity: 'clash',
      interval
    });
  }

  if (relIntervals.has(5) && !relIntervals.has(4) && !relIntervals.has(3) && interval === 4) {
    return createNoteCheckBase(notePc, parsed.symbol, 'sus_clash', {
      isClash: true,
      severity: 'clash',
      interval
    });
  }

  if (
    (relIntervals.has(8) && interval === 7) ||
    (relIntervals.has(6) && interval === 7)
  ) {
    return createNoteCheckBase(notePc, parsed.symbol, 'fifth_clash', {
      isClash: true,
      severity: 'clash',
      interval
    });
  }

  const isMinorNinthAboveChordTone = parsed.chordPitchClasses.some(
    (ctPc) => notePc === normalizePitchClass(ctPc + 1)
  );
  if (isMinorNinthAboveChordTone) {
    return createNoteCheckBase(notePc, parsed.symbol, 'avoid_note', {
      isClash: true,
      severity: 'clash',
      interval
    });
  }

  return createNoteCheckBase(notePc, parsed.symbol, 'tension', {
    isTension: true,
    severity: 'tension',
    interval
  });
}

export function isChordNoteClash(midiOrNote, chordOrParsed, options = {}) {
  return checkNoteAgainstChord(midiOrNote, chordOrParsed, options).isClash;
}

const buildActiveSlotTimeline = (measureChords, totalBars, ts, carryOverPrevBar, parseOptions) => {
  const timeline = [];
  const safeMap = measureChords && typeof measureChords === 'object' ? measureChords : {};
  let activeSymbol = null;
  let activeParsed = null;
  let originBarIdx = -1;
  let originSlotIdx = -1;

  for (let barIdx = 0; barIdx < totalBars; barIdx += 1) {
    if (!carryOverPrevBar) {
      activeSymbol = null;
      activeParsed = null;
      originBarIdx = -1;
      originSlotIdx = -1;
    }
    const slots = extractBarSlots(safeMap[barIdx], ts.beats);
    const barEntries = [];
    for (let slotIdx = 0; slotIdx < ts.beats; slotIdx += 1) {
      const explicitSymbol = slots[slotIdx];
      if (explicitSymbol) {
        activeSymbol = explicitSymbol;
        activeParsed = parseChordSymbol(explicitSymbol, parseOptions);
        originBarIdx = barIdx;
        originSlotIdx = slotIdx;
      }
      barEntries.push({
        barIdx,
        slotIdx,
        originBarIdx,
        originSlotIdx,
        explicitSymbol,
        symbol: activeSymbol,
        parsed: activeParsed
      });
    }
    timeline.push(barEntries);
  }
  return timeline;
};

export function getActiveChordAtTick(measureChords, tick, timeSignature = '4/4', options = {}) {
  const safeTick = Math.max(0, Math.floor(Number(tick) || 0));
  const opts = options && typeof options === 'object' ? options : {};
  const carryOverPrevBar = opts.carryOver !== false && opts.carryOverPrevBar !== false;
  const ts = getTimeSignature(timeSignature);
  const slotTicks = ts.ticksPerBar / ts.beats;
  const barIdx = Math.floor(safeTick / ts.ticksPerBar);
  const tickInBar = safeTick % ts.ticksPerBar;
  const slotIdx = Math.min(ts.beats - 1, Math.floor(tickInBar / slotTicks));
  const timeline = buildActiveSlotTimeline(measureChords, barIdx + 1, ts, carryOverPrevBar, opts);
  const entry = timeline[barIdx] && timeline[barIdx][slotIdx] ? timeline[barIdx][slotIdx] : null;
  if (!entry || !entry.symbol) {
    return {
      barIdx,
      slotIdx,
      originBarIdx: -1,
      originSlotIdx: -1,
      symbol: null,
      parsed: null
    };
  }
  return {
    barIdx: entry.barIdx,
    slotIdx: entry.slotIdx,
    originBarIdx: entry.originBarIdx,
    originSlotIdx: entry.originSlotIdx,
    symbol: entry.symbol,
    parsed: entry.parsed
  };
}

export function checkMeasureChords(notes, measureChords, timeSignature = '4/4', options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ts = getTimeSignature(timeSignature);
  const carryOverPrevBar = opts.carryOver !== false && opts.carryOverPrevBar !== false;
  const minDurationTicks = Number.isFinite(Number(opts.minDurationTicks)) && Number(opts.minDurationTicks) > 0
    ? Number(opts.minDurationTicks)
    : 0;
  const safeNotes = Array.isArray(notes) ? notes : [];
  const safeChords = measureChords && typeof measureChords === 'object' ? measureChords : {};

  let totalTicks = 0;
  const noteSpans = safeNotes.map((note, noteIdx) => {
    const ticks = noteToTicks(note);
    const startTick = totalTicks;
    const endTick = startTick + ticks;
    totalTicks = endTick;
    return { note, noteIdx, ticks, startTick, endTick };
  });

  const maxChordBar = Object.keys(safeChords).reduce((maxBar, key) => {
    const idx = Number(key);
    return Number.isInteger(idx) && idx > maxBar ? idx : maxBar;
  }, -1);
  const noteBars = totalTicks > 0 ? Math.ceil(totalTicks / ts.ticksPerBar) : 0;
  const totalBars = Math.max(noteBars, maxChordBar + 1);
  const slotTicks = ts.ticksPerBar / ts.beats;

  const clashNoteSet = new Set();
  const clashBarSet = new Set();
  const clashSlotKeys = new Set();
  const clashByNote = {};
  const slotClashMap = new Map();
  const clashes = [];

  if (safeNotes.length === 0 || totalBars === 0) {
    return {
      hasClashes: false,
      clashCount: 0,
      clashNoteIndices: [],
      clashNoteSet,
      clashBarIndices: [],
      clashBarSet,
      clashSlotKeys,
      clashByNote,
      clashSlots: [],
      clashes
    };
  }

  const timeline = buildActiveSlotTimeline(safeChords, totalBars, ts, carryOverPrevBar, opts);

  const registerSlotClash = (slotKey, barIdx, slotIdx, chordSymbol, noteIdx) => {
    let record = slotClashMap.get(slotKey);
    if (!record) {
      record = {
        barIdx,
        slotIdx,
        key: slotKey,
        chord: chordSymbol,
        noteIndices: []
      };
      slotClashMap.set(slotKey, record);
    }
    if (!record.noteIndices.includes(noteIdx)) {
      record.noteIndices.push(noteIdx);
    }
  };

  noteSpans.forEach(({ note, noteIdx, ticks, startTick, endTick }) => {
    if (!note || note.isRest) return;
    if (minDurationTicks > 0 && ticks < minDurationTicks) return;

    const firstBar = Math.floor(startTick / ts.ticksPerBar);
    const lastBar = Math.floor(Math.max(startTick, endTick - 1) / ts.ticksPerBar);

    for (let barIdx = firstBar; barIdx <= lastBar; barIdx += 1) {
      const barEntries = timeline[barIdx];
      if (!barEntries) continue;
      const barStartTick = barIdx * ts.ticksPerBar;

      for (let slotIdx = 0; slotIdx < ts.beats; slotIdx += 1) {
        const slotStartTick = barStartTick + slotIdx * slotTicks;
        const slotEndTick = barStartTick + (slotIdx + 1) * slotTicks;
        if (slotEndTick <= startTick || slotStartTick >= endTick) continue;

        const entry = barEntries[slotIdx];
        if (!entry || !entry.parsed) continue;

        const result = checkNoteAgainstChord(note, entry.parsed, opts);
        if (!result.isClash) continue;

        const slotKey = `${barIdx}:${slotIdx}`;
        const originKey = `${entry.originBarIdx}:${entry.originSlotIdx}`;
        const clashDetail = {
          noteIdx,
          midi: note.midi,
          barIdx,
          slotIdx,
          originBarIdx: entry.originBarIdx,
          originSlotIdx: entry.originSlotIdx,
          slotKey,
          originKey,
          chord: entry.symbol,
          reason: result.reason,
          interval: result.interval,
          notePc: result.notePc
        };

        clashNoteSet.add(noteIdx);
        clashBarSet.add(barIdx);
        clashSlotKeys.add(slotKey);
        registerSlotClash(slotKey, barIdx, slotIdx, entry.symbol, noteIdx);

        if (entry.originBarIdx >= 0 && entry.originSlotIdx >= 0) {
          clashBarSet.add(entry.originBarIdx);
          clashSlotKeys.add(originKey);
          registerSlotClash(originKey, entry.originBarIdx, entry.originSlotIdx, entry.symbol, noteIdx);
        }

        if (!clashByNote[noteIdx]) {
          clashByNote[noteIdx] = [];
        }
        clashByNote[noteIdx].push(clashDetail);
        clashes.push(clashDetail);
      }
    }
  });

  const clashNoteIndices = Array.from(clashNoteSet).sort((a, b) => a - b);
  const clashBarIndices = Array.from(clashBarSet).sort((a, b) => a - b);
  const clashSlots = Array.from(slotClashMap.values()).sort((a, b) => (
    a.barIdx !== b.barIdx ? a.barIdx - b.barIdx : a.slotIdx - b.slotIdx
  ));

  return {
    hasClashes: clashNoteIndices.length > 0,
    clashCount: clashNoteIndices.length,
    clashNoteIndices,
    clashNoteSet,
    clashBarIndices,
    clashBarSet,
    clashSlotKeys,
    clashByNote,
    clashSlots,
    clashes
  };
}

export const checkScoreChords = checkMeasureChords;

export default checkMeasureChords;
