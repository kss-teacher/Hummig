import { MAX_CHORD_LENGTH } from '../../../shared/core/constants.js';
import {
  MAJOR_SCALE_INTERVALS,
  NOTE_NAMES_ASCII_FLAT,
  NOTE_NAMES_ASCII_SHARP,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  getKeySignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';

export const CHORD_PICKER_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'triad', label: 'Triads' }),
  Object.freeze({ id: 'seventh', label: '7th' }),
  Object.freeze({ id: 'suspended', label: 'Sus / Power' }),
  Object.freeze({ id: 'extended', label: '6th / 9th' })
]);

const createQuality = (spec) => {
  const intervals = Object.freeze(spec.intervals.slice());
  const pitchClassOffsets = Object.freeze(
    Array.from(new Set(intervals.map((iv) => ((iv % 12) + 12) % 12)))
  );
  const xmlDegrees = Object.freeze(
    Array.isArray(spec.xmlDegrees)
      ? spec.xmlDegrees.map((deg) => Object.freeze({ ...deg }))
      : []
  );
  return Object.freeze({
    id: spec.id,
    suffix: spec.suffix,
    display: spec.display ?? (spec.suffix || 'Maj'),
    label: spec.label ?? (spec.suffix || 'Maj'),
    category: spec.category,
    isBasic: Boolean(spec.isBasic),
    xmlKind: spec.xmlKind,
    xmlDegrees,
    intervals,
    pitchClassOffsets,
    pattern: spec.pattern
  });
};

export const CHORD_QUALITIES = Object.freeze([
  createQuality({
    id: 'maj',
    suffix: '',
    display: 'Maj',
    label: 'Major',
    category: 'triad',
    isBasic: true,
    xmlKind: 'major',
    intervals: [0, 4, 7],
    pattern: /^(?:maj|Maj|MAJ)?$/
  }),
  createQuality({
    id: 'm',
    suffix: 'm',
    display: 'm',
    label: 'Minor',
    category: 'triad',
    isBasic: true,
    xmlKind: 'minor',
    intervals: [0, 3, 7],
    pattern: /^(?:m|min|Min|MIN|-)(?![aA][jJ])$/
  }),
  createQuality({
    id: '7',
    suffix: '7',
    display: '7',
    label: 'Dominant 7',
    category: 'seventh',
    isBasic: true,
    xmlKind: 'dominant',
    intervals: [0, 4, 7, 10],
    pattern: /^(?:dom7|7)$/
  }),
  createQuality({
    id: 'maj7',
    suffix: 'M7',
    display: 'M7',
    label: 'Major 7',
    category: 'seventh',
    isBasic: true,
    xmlKind: 'major-seventh',
    intervals: [0, 4, 7, 11],
    pattern: /^(?:maj7|Maj7|MAJ7|M7|Δ7|Δ)$/
  }),
  createQuality({
    id: 'm7',
    suffix: 'm7',
    display: 'm7',
    label: 'Minor 7',
    category: 'seventh',
    isBasic: true,
    xmlKind: 'minor-seventh',
    intervals: [0, 3, 7, 10],
    pattern: /^(?:m7|min7|Min7|MIN7|-7)$/
  }),
  createQuality({
    id: 'sus4',
    suffix: 'sus4',
    display: 'sus4',
    label: 'Suspended 4',
    category: 'suspended',
    isBasic: true,
    xmlKind: 'suspended-fourth',
    intervals: [0, 5, 7],
    pattern: /^(?:sus4|sus)$/i
  }),
  createQuality({
    id: 'dim',
    suffix: 'dim',
    display: 'dim',
    label: 'Diminished',
    category: 'triad',
    isBasic: true,
    xmlKind: 'diminished',
    intervals: [0, 3, 6],
    pattern: /^(?:dim|°|o)$/i
  }),
  createQuality({
    id: 'sus2',
    suffix: 'sus2',
    display: 'sus2',
    label: 'Suspended 2',
    category: 'suspended',
    isBasic: false,
    xmlKind: 'suspended-second',
    intervals: [0, 2, 7],
    pattern: /^sus2$/i
  }),
  createQuality({
    id: 'aug',
    suffix: 'aug',
    display: 'aug',
    label: 'Augmented',
    category: 'triad',
    isBasic: false,
    xmlKind: 'augmented',
    intervals: [0, 4, 8],
    pattern: /^(?:aug|\+)$/i
  }),
  createQuality({
    id: '5',
    suffix: '5',
    display: '5',
    label: 'Power 5',
    category: 'suspended',
    isBasic: false,
    xmlKind: 'power',
    intervals: [0, 7],
    pattern: /^5$/
  }),
  createQuality({
    id: 'dim7',
    suffix: 'dim7',
    display: 'dim7',
    label: 'Diminished 7',
    category: 'seventh',
    isBasic: false,
    xmlKind: 'diminished-seventh',
    intervals: [0, 3, 6, 9],
    pattern: /^(?:dim7|°7|o7)$/i
  }),
  createQuality({
    id: 'm7b5',
    suffix: 'm7b5',
    display: 'm7♭5',
    label: 'Half-Dim 7',
    category: 'seventh',
    isBasic: false,
    xmlKind: 'half-diminished',
    intervals: [0, 3, 6, 10],
    pattern: /^(?:m7b5|min7b5|m7\(b5\)|-7b5|ø7|ø)$/i
  }),
  createQuality({
    id: 'mMaj7',
    suffix: 'mM7',
    display: 'mM7',
    label: 'Minor Major 7',
    category: 'seventh',
    isBasic: false,
    xmlKind: 'major-minor',
    intervals: [0, 3, 7, 11],
    pattern: /^(?:mM7|mmaj7|mMaj7|minmaj7|m\(maj7\)|m\(M7\)|-Δ7)$/
  }),
  createQuality({
    id: 'aug7',
    suffix: 'aug7',
    display: 'aug7',
    label: 'Augmented 7',
    category: 'seventh',
    isBasic: false,
    xmlKind: 'augmented-seventh',
    intervals: [0, 4, 8, 10],
    pattern: /^(?:aug7|\+7|7#5|7\(#5\))$/i
  }),
  createQuality({
    id: '7sus4',
    suffix: '7sus4',
    display: '7sus4',
    label: 'Dom 7 Sus4',
    category: 'suspended',
    isBasic: false,
    xmlKind: 'suspended-fourth',
    xmlDegrees: [{ value: 7, alter: -1, type: 'add' }],
    intervals: [0, 5, 7, 10],
    pattern: /^(?:7sus4|7sus|sus47)$/i
  }),
  createQuality({
    id: '6',
    suffix: '6',
    display: '6',
    label: 'Major 6',
    category: 'extended',
    isBasic: false,
    xmlKind: 'major-sixth',
    intervals: [0, 4, 7, 9],
    pattern: /^(?:maj6|M6|6)$/
  }),
  createQuality({
    id: 'm6',
    suffix: 'm6',
    display: 'm6',
    label: 'Minor 6',
    category: 'extended',
    isBasic: false,
    xmlKind: 'minor-sixth',
    intervals: [0, 3, 7, 9],
    pattern: /^(?:m6|min6|Min6|MIN6|-6)$/
  }),
  createQuality({
    id: 'add9',
    suffix: 'add9',
    display: 'add9',
    label: 'Add 9',
    category: 'extended',
    isBasic: false,
    xmlKind: 'major',
    xmlDegrees: [{ value: 9, alter: 0, type: 'add' }],
    intervals: [0, 4, 7, 14],
    pattern: /^(?:add9|\(add9\)|add2)$/i
  }),
  createQuality({
    id: '9',
    suffix: '9',
    display: '9',
    label: 'Dominant 9',
    category: 'extended',
    isBasic: false,
    xmlKind: 'dominant-ninth',
    intervals: [0, 4, 7, 10, 14],
    pattern: /^(?:dom9|9)$/i
  }),
  createQuality({
    id: 'maj9',
    suffix: 'M9',
    display: 'M9',
    label: 'Major 9',
    category: 'extended',
    isBasic: false,
    xmlKind: 'major-ninth',
    intervals: [0, 4, 7, 11, 14],
    pattern: /^(?:maj9|Maj9|MAJ9|M9|Δ9)$/
  }),
  createQuality({
    id: 'm9',
    suffix: 'm9',
    display: 'm9',
    label: 'Minor 9',
    category: 'extended',
    isBasic: false,
    xmlKind: 'minor-ninth',
    intervals: [0, 3, 7, 10, 14],
    pattern: /^(?:m9|min9|Min9|MIN9|-9)$/
  })
]);

export const DEFAULT_CHORD_QUALITY = CHORD_QUALITIES[0];

export const CHORD_QUALITY_MAP = Object.freeze(
  Object.fromEntries(CHORD_QUALITIES.map((q) => [q.id, q]))
);

export const CHORD_PICKER_BASIC_QUALITIES = Object.freeze(
  CHORD_QUALITIES.filter((q) => q.isBasic)
);

export const CHORD_PICKER_EXTENDED_QUALITIES = Object.freeze(
  CHORD_QUALITIES.filter((q) => !q.isBasic)
);

const QUALITY_MATCH_ORDER = Object.freeze([
  'maj9',
  'm9',
  'mMaj7',
  '7sus4',
  'm7b5',
  'dim7',
  'aug7',
  'dim',
  'aug',
  'maj7',
  'm7',
  'm6',
  'add9',
  'sus4',
  'sus2',
  '6',
  '9',
  '7',
  '5',
  'm',
  'maj'
].map((id) => CHORD_QUALITY_MAP[id]).filter(Boolean));

const PREFIX_QUALITY_MATCHERS = Object.freeze([
  Object.freeze({ re: /^(?:maj9|Maj9|MAJ9|M9|Δ9)/, id: 'maj9' }),
  Object.freeze({ re: /^(?:m9|min9|Min9|MIN9|-9)/, id: 'm9' }),
  Object.freeze({ re: /^(?:mM7|mmaj7|mMaj7|minmaj7|m\(maj7\)|m\(M7\)|-Δ7)/, id: 'mMaj7' }),
  Object.freeze({ re: /^(?:7sus4|7sus|sus47)/i, id: '7sus4' }),
  Object.freeze({ re: /^(?:m7b5|min7b5|m7\(b5\)|-7b5|ø7|ø)/i, id: 'm7b5' }),
  Object.freeze({ re: /^(?:dim7|°7|o7)/i, id: 'dim7' }),
  Object.freeze({ re: /^(?:aug7|\+7|7#5|7\(#5\))/i, id: 'aug7' }),
  Object.freeze({ re: /^(?:dim|°|o)/i, id: 'dim' }),
  Object.freeze({ re: /^(?:aug|\+)/i, id: 'aug' }),
  Object.freeze({ re: /^(?:maj7|Maj7|MAJ7|M7|Δ7|Δ)/, id: 'maj7' }),
  Object.freeze({ re: /^(?:m7|min7|Min7|MIN7|-7)/, id: 'm7' }),
  Object.freeze({ re: /^(?:m6|min6|Min6|MIN6|-6)/, id: 'm6' }),
  Object.freeze({ re: /^(?:add9|\(add9\)|add2)/i, id: 'add9' }),
  Object.freeze({ re: /^(?:sus4|sus)/i, id: 'sus4' }),
  Object.freeze({ re: /^sus2/i, id: 'sus2' }),
  Object.freeze({ re: /^(?:maj6|M6|6)/, id: '6' }),
  Object.freeze({ re: /^(?:dom9|9)/i, id: '9' }),
  Object.freeze({ re: /^(?:dom7|7)/i, id: '7' }),
  Object.freeze({ re: /^5/, id: '5' }),
  Object.freeze({ re: /^(?:m|min|Min|MIN|-)(?![aA][jJ])/, id: 'm' }),
  Object.freeze({ re: /^/, id: 'maj' })
]);

export const CHORD_QUALITY_MATCHERS = Object.freeze(
  PREFIX_QUALITY_MATCHERS.map((entry) => {
    const quality = CHORD_QUALITY_MAP[entry.id];
    return Object.freeze({
      id: quality.id,
      regex: entry.re,
      intervals: quality.intervals,
      xmlKind: quality.xmlKind,
      quality
    });
  })
);

export const DIATONIC_CHORD_TEMPLATES = Object.freeze([
  Object.freeze({ degree: 1, roman: 'I', roman7: 'IM7', semitone: 0, triad: 'maj', seventh: 'maj7', function: 'tonic' }),
  Object.freeze({ degree: 2, roman: 'ii', roman7: 'ii7', semitone: 2, triad: 'm', seventh: 'm7', function: 'subdominant' }),
  Object.freeze({ degree: 3, roman: 'iii', roman7: 'iii7', semitone: 4, triad: 'm', seventh: 'm7', function: 'tonic' }),
  Object.freeze({ degree: 4, roman: 'IV', roman7: 'IVM7', semitone: 5, triad: 'maj', seventh: 'maj7', function: 'subdominant' }),
  Object.freeze({ degree: 5, roman: 'V', roman7: 'V7', semitone: 7, triad: 'maj', seventh: '7', function: 'dominant' }),
  Object.freeze({ degree: 6, roman: 'vi', roman7: 'vi7', semitone: 9, triad: 'm', seventh: 'm7', function: 'tonic' }),
  Object.freeze({ degree: 7, roman: 'vii°', roman7: 'viiø7', semitone: 11, triad: 'dim', seventh: 'm7b5', function: 'dominant' })
]);

export const normalizeChordText = (rawText) => String(rawText ?? '')
  .trim()
  .replace(/♯/g, '#')
  .replace(/♭/g, 'b')
  .replace(/\s+/g, '');

export function normalizeChordSymbolText(symbol, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const maxLen = Number.isInteger(Number(opts.maxLength)) && Number(opts.maxLength) > 0
    ? Number(opts.maxLength)
    : MAX_CHORD_LENGTH;
  const cleaned = String(symbol ?? '').trim().replace(/\s+/g, '');
  if (!cleaned) return '';
  return opts.ascii
    ? cleaned.replace(/♯/g, '#').replace(/♭/g, 'b').slice(0, maxLen)
    : cleaned.slice(0, maxLen);
}

const resolveRootLabel = (pc, preferFlat = false, ascii = false) => {
  const safePc = normalizePitchClass(pc);
  if (ascii) {
    return (preferFlat ? NOTE_NAMES_ASCII_FLAT : NOTE_NAMES_ASCII_SHARP)[safePc];
  }
  return (preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[safePc];
};

const resolvePreferFlat = (keySemitones, explicitPreferFlat) => {
  if (typeof explicitPreferFlat === 'boolean') return explicitPreferFlat;
  return getKeySignature(keySemitones).type === 'flat';
};

export function getChordQuality(qualityIdOrSuffix) {
  if (qualityIdOrSuffix === null || qualityIdOrSuffix === undefined) {
    return DEFAULT_CHORD_QUALITY;
  }
  const raw = normalizeChordText(qualityIdOrSuffix);
  if (!raw) return DEFAULT_CHORD_QUALITY;
  if (Object.prototype.hasOwnProperty.call(CHORD_QUALITY_MAP, raw)) {
    return CHORD_QUALITY_MAP[raw];
  }
  const exact = QUALITY_MATCH_ORDER.find((q) => q.pattern.test(raw));
  return exact || null;
}

export function matchChordQuality(rawQuality) {
  const clean = normalizeChordText(rawQuality);
  if (!clean) return DEFAULT_CHORD_QUALITY;
  const exact = QUALITY_MATCH_ORDER.find((q) => q.pattern.test(clean));
  if (exact) return exact;
  const prefix = PREFIX_QUALITY_MATCHERS.find((entry) => entry.re.test(clean));
  return prefix ? CHORD_QUALITY_MAP[prefix.id] : DEFAULT_CHORD_QUALITY;
}

export function qualityToXmlKind(rawQuality) {
  return matchChordQuality(rawQuality).xmlKind;
}

export function getQualityIntervals(rawQuality) {
  return matchChordQuality(rawQuality).intervals.slice();
}

export function getQualityDegrees(rawQuality) {
  return matchChordQuality(rawQuality).xmlDegrees.map((deg) => ({ ...deg }));
}

export function getChordRootOptions(preferFlat = false) {
  const flat = Boolean(preferFlat);
  const displayNames = flat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const asciiNames = flat ? NOTE_NAMES_ASCII_FLAT : NOTE_NAMES_ASCII_SHARP;
  return displayNames.map((label, pc) => ({
    pc,
    label,
    ascii: asciiNames[pc],
    preferFlat: flat
  }));
}

export function getChordPickerRoots(keySemitones = 0, explicitPreferFlat = undefined) {
  const rootKeyPc = normalizePitchClass(keySemitones);
  const preferFlat = resolvePreferFlat(rootKeyPc, explicitPreferFlat);
  const degreeByPc = new Map(
    MAJOR_SCALE_INTERVALS.map((interval, idx) => [
      normalizePitchClass(rootKeyPc + interval),
      idx + 1
    ])
  );
  return getChordRootOptions(preferFlat).map((item) => {
    const degree = degreeByPc.get(item.pc) || null;
    return {
      ...item,
      isDiatonic: degree !== null,
      degree
    };
  });
}

export function getChordPickerQualities(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const includeExtended = opts.includeExtended !== false;
  const category = typeof opts.category === 'string' && opts.category.trim()
    ? opts.category.trim()
    : null;

  return CHORD_QUALITIES
    .filter((q) => (includeExtended || q.isBasic) && (!category || q.category === category))
    .map((q) => ({
      id: q.id,
      suffix: q.suffix,
      display: q.display,
      label: q.label,
      category: q.category,
      isBasic: q.isBasic,
      xmlKind: q.xmlKind,
      intervals: q.intervals.slice()
    }));
}

export function getChordPickerBassOptions(preferFlat = false, rootPc = null) {
  const normalizedRoot = rootPc === null || rootPc === undefined ? null : normalizePitchClass(rootPc);
  const options = getChordRootOptions(preferFlat).map((item) => ({
    pc: item.pc,
    label: `/${item.label}`,
    noteLabel: item.label,
    ascii: `/${item.ascii}`,
    isRoot: normalizedRoot !== null && item.pc === normalizedRoot
  }));
  return [{ pc: null, label: 'None', noteLabel: '', ascii: '', isRoot: false }, ...options];
}

export function formatChordSymbol(rootPc, qualityIdOrSuffix = 'maj', bassPc = null, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const preferFlat = Boolean(opts.preferFlat);
  const ascii = Boolean(opts.ascii);
  const useDisplaySuffix = Boolean(opts.useDisplaySuffix && !ascii);
  const allowSameBass = Boolean(opts.allowSameBass);
  const safeRootPc = normalizePitchClass(rootPc);
  const quality = getChordQuality(qualityIdOrSuffix) || matchChordQuality(qualityIdOrSuffix);
  const rootText = resolveRootLabel(safeRootPc, preferFlat, ascii);
  const suffixText = quality.id === 'maj'
    ? ''
    : (useDisplaySuffix ? quality.display : quality.suffix);

  let bassText = '';
  if (bassPc !== null && bassPc !== undefined && bassPc !== '') {
    const safeBassPc = normalizePitchClass(bassPc);
    if (allowSameBass || safeBassPc !== safeRootPc) {
      bassText = `/${resolveRootLabel(safeBassPc, preferFlat, ascii)}`;
    }
  }

  return `${rootText}${suffixText}${bassText}`;
}

export function getDiatonicChordsForKey(keySemitones = 0, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const rootKeyPc = normalizePitchClass(keySemitones);
  const preferFlat = resolvePreferFlat(rootKeyPc, opts.preferFlat);
  const ascii = Boolean(opts.ascii);
  const includeSeventh = opts.includeSeventh !== false;
  const includeSus = Boolean(opts.includeSus);

  const items = [];
  DIATONIC_CHORD_TEMPLATES.forEach((tpl) => {
    const pc = normalizePitchClass(rootKeyPc + tpl.semitone);
    const triadSymbol = formatChordSymbol(pc, tpl.triad, null, { preferFlat, ascii });
    items.push({
      degree: tpl.degree,
      roman: tpl.roman,
      pc,
      qualityId: tpl.triad,
      symbol: triadSymbol,
      function: tpl.function,
      isSeventh: false
    });
    if (includeSeventh) {
      const seventhSymbol = formatChordSymbol(pc, tpl.seventh, null, { preferFlat, ascii });
      items.push({
        degree: tpl.degree,
        roman: tpl.roman7,
        pc,
        qualityId: tpl.seventh,
        symbol: seventhSymbol,
        function: tpl.function,
        isSeventh: true
      });
    }
  });

  if (includeSus) {
    [0, 5, 7].forEach((offset) => {
      const pc = normalizePitchClass(rootKeyPc + offset);
      items.push({
        degree: offset === 0 ? 1 : (offset === 5 ? 4 : 5),
        roman: offset === 0 ? 'Isus4' : (offset === 5 ? 'IVsus4' : 'Vsus4'),
        pc,
        qualityId: 'sus4',
        symbol: formatChordSymbol(pc, 'sus4', null, { preferFlat, ascii }),
        function: offset === 7 ? 'dominant' : (offset === 5 ? 'subdominant' : 'tonic'),
        isSeventh: false
      });
    });
  }

  return items;
}

export function getChordCatalogForPicker(keySemitones = 0, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const rootKeyPc = normalizePitchClass(keySemitones);
  const preferFlat = resolvePreferFlat(rootKeyPc, opts.preferFlat);
  const roots = getChordPickerRoots(rootKeyPc, preferFlat);
  const basicQualities = getChordPickerQualities({ includeExtended: false });
  const extendedQualities = CHORD_PICKER_EXTENDED_QUALITIES.map((q) => ({
    id: q.id,
    suffix: q.suffix,
    display: q.display,
    label: q.label,
    category: q.category,
    isBasic: q.isBasic,
    xmlKind: q.xmlKind,
    intervals: q.intervals.slice()
  }));
  const diatonicChords = getDiatonicChordsForKey(rootKeyPc, {
    preferFlat,
    includeSeventh: opts.includeSeventh !== false,
    includeSus: Boolean(opts.includeSus)
  });

  return {
    keySemitones: rootKeyPc,
    preferFlat,
    categories: CHORD_PICKER_CATEGORIES,
    roots,
    basicQualities,
    extendedQualities,
    diatonicChords,
    bassOptions: getChordPickerBassOptions(preferFlat)
  };
}

export default CHORD_QUALITIES;
