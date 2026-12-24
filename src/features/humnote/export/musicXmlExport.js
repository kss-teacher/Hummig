import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  KEY_SIGNATURES,
  getKeySignature,
  getTimeSignature,
  midiToOctave,
  midiToPitchClass,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import { qualityToXmlKind as catalogQualityToXmlKind } from '../data/chordCatalog.js';
import { parseChordSymbol } from '../score/chordChecker.js';
import {
  buildMeasures,
  findTripletGroups,
  normalizeMeasureChords
} from '../score/measureUtils.js';
import {
  baseBeatsToXmlType,
  ticksToGlyphSpec
} from '../score/noteModel.js';
import {
  DEFAULT_EXPORT_FILENAME,
  DEFAULT_UNTITLED_TITLE,
  buildExportFilename,
  triggerBlobDownload
} from './imageExport.js';

export const MUSICXML_VERSION = '3.1';
export const MUSICXML_MIME_TYPE = 'application/vnd.recordare.musicxml+xml';
export const DEFAULT_PART_ID = 'P1';
export const DEFAULT_PART_NAME = 'Melody';

const MIN_BPM = 30;
const MAX_BPM = 260;

const SHARP_STEPS = Object.freeze(['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B']);
const SHARP_ALTS = Object.freeze([0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0]);
const FLAT_STEPS = Object.freeze(['C', 'D', 'D', 'E', 'E', 'F', 'G', 'G', 'A', 'A', 'B', 'B']);
const FLAT_ALTS = Object.freeze([0, -1, 0, -1, 0, 0, -1, 0, -1, 0, -1, 0]);
const STEP_LETTERS = Object.freeze(['C', 'D', 'E', 'F', 'G', 'A', 'B']);
const SHARP_FIFTHS_ORDER = Object.freeze(['F', 'C', 'G', 'D', 'A', 'E', 'B']);
const FLAT_FIFTHS_ORDER = Object.freeze(['B', 'E', 'A', 'D', 'G', 'C', 'F']);

const KEY_SIG_BY_FIFTHS = new Map(
  Object.values(KEY_SIGNATURES).map((entry) => [entry.fifths, entry])
);

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const clampInt = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return clampNumber(Math.round(num), min, max);
};

const toPositive = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const getUtf8ByteLength = (text) => {
  const str = String(text ?? '');
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(str).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
};

const formatXmlDate = (dateValue = undefined) => {
  const date = dateValue instanceof Date ? dateValue : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function midiToXmlPitch(midi, preferFlat = false) {
  const safeMidi = clampInt(midi, 0, 127, 60);
  const pc = midiToPitchClass(safeMidi);
  const octave = midiToOctave(safeMidi);
  const step = (preferFlat ? FLAT_STEPS : SHARP_STEPS)[pc];
  const alter = (preferFlat ? FLAT_ALTS : SHARP_ALTS)[pc];
  return { step, alter, octave };
}

export function qualityToXmlKind(quality) {
  const clean = String(quality ?? '').trim();
  if (!clean) return 'major';
  const parsed = parseChordSymbol(`C${clean}`, { strict: false });
  if (parsed && parsed.xmlKind) {
    return parsed.xmlKind;
  }
  return catalogQualityToXmlKind(clean);
}

const resolveTimeSigObject = (input, opts) => {
  const candidate = (opts.ts && typeof opts.ts === 'object' && Number.isFinite(Number(opts.ts.beats)))
    ? opts.ts
    : ((input.ts && typeof input.ts === 'object' && Number.isFinite(Number(input.ts.beats)))
      ? input.ts
      : null);
  if (candidate) {
    const beats = clampInt(candidate.beats, 1, 64, 4);
    const beatUnit = clampInt(candidate.beatUnit, 1, 32, 4);
    const id = typeof candidate.id === 'string' && candidate.id.trim()
      ? candidate.id.trim()
      : `${beats}/${beatUnit}`;
    const ticksPerBar = Number.isFinite(Number(candidate.ticksPerBar)) && Number(candidate.ticksPerBar) > 0
      ? Math.round(Number(candidate.ticksPerBar))
      : Math.round((TICKS_PER_QUARTER * 4 * beats) / beatUnit);
    return { id, label: candidate.label || id, beats, beatUnit, ticksPerBar };
  }
  return getTimeSignature(opts.timeSignature || input.timeSignature || DEFAULT_TIME_SIGNATURE);
};

const resolveKeySigObject = (input, opts) => {
  const candidate = (opts.ks && typeof opts.ks === 'object' && Number.isFinite(Number(opts.ks.fifths)))
    ? opts.ks
    : ((input.ks && typeof input.ks === 'object' && Number.isFinite(Number(input.ks.fifths)))
      ? input.ks
      : null);
  if (candidate) {
    const fifths = clampInt(candidate.fifths, -7, 7, 0);
    const mapped = KEY_SIG_BY_FIFTHS.get(fifths);
    const type = typeof candidate.type === 'string' && candidate.type
      ? candidate.type
      : (fifths < 0 ? 'flat' : (fifths > 0 ? 'sharp' : 'none'));
    const alteredSteps = Array.isArray(candidate.alteredSteps)
      ? candidate.alteredSteps.slice()
      : (mapped ? mapped.alteredSteps.slice() : []);
    return {
      index: mapped ? mapped.index : 0,
      name: candidate.name || (mapped ? mapped.name : 'C'),
      fifths,
      type,
      count: Math.abs(fifths),
      alteredSteps
    };
  }
  const semitones = normalizePitchClass(
    opts.keySemitones ?? opts.transposeSemitones ?? input.keySemitones ?? input.transposeSemitones ?? 0
  );
  return getKeySignature(semitones);
};

const getKeyAlterForStep = (ks, stepLetter) => {
  const letterIdx = STEP_LETTERS.indexOf(stepLetter);
  if (letterIdx >= 0 && ks && Array.isArray(ks.alteredSteps) && ks.alteredSteps.length > 0) {
    if (ks.alteredSteps.includes(letterIdx)) {
      return ks.type === 'sharp' ? 1 : (ks.type === 'flat' ? -1 : 0);
    }
    return 0;
  }
  const fifths = ks && Number.isFinite(Number(ks.fifths)) ? clampInt(ks.fifths, -7, 7, 0) : 0;
  if (fifths > 0) {
    return SHARP_FIFTHS_ORDER.slice(0, fifths).includes(stepLetter) ? 1 : 0;
  }
  if (fifths < 0) {
    return FLAT_FIFTHS_ORDER.slice(0, Math.abs(fifths)).includes(stepLetter) ? -1 : 0;
  }
  return 0;
};

const alterToXmlAccidental = (alter) => {
  if (alter > 0) return 'sharp';
  if (alter < 0) return 'flat';
  return 'natural';
};

const beatUnitToXmlName = (beatUnit) => {
  if (beatUnit === 2) return 'half';
  if (beatUnit === 8) return 'eighth';
  if (beatUnit === 16) return '16th';
  if (beatUnit === 1) return 'whole';
  return 'quarter';
};

const resolveScoreData = (scoreInput, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const shouldReadStore = opts.fromStore === true || scoreInput === undefined || scoreInput === null;
  const storeState = shouldReadStore && store && typeof store.getState === 'function'
    ? store.getState()
    : null;
  const src = scoreInput && typeof scoreInput === 'object' ? scoreInput : (storeState || {});

  const notes = Array.isArray(opts.notes)
    ? opts.notes
    : (Array.isArray(src.notes)
      ? src.notes
      : (Array.isArray(src.scoreNotes) ? src.scoreNotes : []));
  const ts = resolveTimeSigObject(src, opts);
  const ks = resolveKeySigObject(src, opts);
  const preferFlat = typeof opts.preferFlat === 'boolean'
    ? opts.preferFlat
    : (typeof src.preferFlat === 'boolean' ? src.preferFlat : ks.type === 'flat');
  const mode = (opts.mode ?? src.mode ?? src.keyMode) === 'minor' ? 'minor' : 'major';
  const rawTitle = opts.title ?? src.title ?? src.scoreTitle ?? '';
  const title = normalizeTitle(rawTitle, '');
  const composer = typeof (opts.composer ?? src.composer) === 'string'
    ? String(opts.composer ?? src.composer).trim()
    : '';
  const bpm = clampInt(opts.bpm ?? src.bpm, MIN_BPM, MAX_BPM, DEFAULT_BPM);
  const measureChords = normalizeMeasureChords(
    opts.measureChords !== undefined ? opts.measureChords : src.measureChords,
    ts.beats
  );
  const includeChords = opts.includeChords !== undefined
    ? Boolean(opts.includeChords)
    : (src.includeChords !== undefined ? Boolean(src.includeChords) : true);
  const includeFinalBarline = opts.includeFinalBarline !== false;
  const divisions = Math.max(1, Math.round(toPositive(opts.divisions, TICKS_PER_QUARTER)));
  const partId = typeof opts.partId === 'string' && opts.partId.trim()
    ? opts.partId.trim()
    : DEFAULT_PART_ID;
  const partName = typeof opts.partName === 'string' && opts.partName.trim()
    ? opts.partName.trim()
    : DEFAULT_PART_NAME;
  const strictChords = Boolean(opts.strictChords);
  const useTimeSigBeatUnit = Boolean(opts.useTimeSigBeatUnit);

  return {
    title,
    composer,
    notes,
    measureChords,
    ts,
    ks,
    preferFlat,
    mode,
    bpm,
    includeChords,
    includeFinalBarline,
    divisions,
    partId,
    partName,
    strictChords,
    useTimeSigBeatUnit
  };
};

export function buildHarmonyXml(symbol, offsetTicks = 0, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const parsed = parseChordSymbol(symbol, { strict: Boolean(opts.strict) });
  if (!parsed) return '';

  const rootAltXml = parsed.rootAlter ? `<root-alter>${parsed.rootAlter}</root-alter>` : '';
  const bassXml = parsed.bassStep
    ? `<bass><bass-step>${escapeXml(parsed.bassStep)}</bass-step>${parsed.bassAlter ? `<bass-alter>${parsed.bassAlter}</bass-alter>` : ''}</bass>`
    : '';
  const degreesXml = Array.isArray(parsed.xmlDegrees) && parsed.xmlDegrees.length > 0
    ? parsed.xmlDegrees
      .map((deg) => `<degree><degree-value>${deg.value}</degree-value><degree-alter>${deg.alter}</degree-alter><degree-type>${escapeXml(deg.type)}</degree-type></degree>`)
      .join('')
    : '';
  const safeOffset = Math.max(0, Math.round(Number(offsetTicks) || 0));
  const soundAttr = opts.soundOffset === false ? '' : ' sound="yes"';
  const offsetXml = safeOffset > 0 ? `<offset${soundAttr}>${safeOffset}</offset>` : '';

  return `<harmony><root><root-step>${escapeXml(parsed.rootStep)}</root-step>${rootAltXml}</root><kind>${escapeXml(parsed.xmlKind)}</kind>${bassXml}${degreesXml}${offsetXml}</harmony>`;
}

const buildTupletFlags = (slices) => {
  const starts = new Set();
  const stops = new Set();
  const groups = findTripletGroups(slices, { allowMixedDurations: true });
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    if (!group || group.count < 2) continue;
    starts.add(group.startIndex);
    stops.add(group.endIndex);
  }
  return { starts, stops };
};

const buildNoteXml = (sl, sliceIdx, ctx) => {
  const { ks, defaultPreferFlat, scaleTicks, activeAlters, tupletFlags } = ctx;
  const spec = sl.spec || ticksToGlyphSpec(sl.ticks, Boolean(sl.triplet));
  const xmlType = baseBeatsToXmlType(spec.baseBeats);
  const duration = scaleTicks(sl.ticks);
  const isRest = Boolean(sl.isRest || sl.isPaddingRest);
  const isTriplet = Boolean(sl.triplet || spec.triplet);
  const tieStop = !isRest && Boolean(sl.tieStop);
  const tieStart = !isRest && Boolean(sl.tieStart);
  const tupletStart = isTriplet && tupletFlags.starts.has(sliceIdx);
  const tupletStop = isTriplet && tupletFlags.stops.has(sliceIdx);

  let inner = '';
  if (isRest) {
    inner += '<rest/>';
  } else {
    const notePreferFlat = sl.note && typeof sl.note.preferFlat === 'boolean'
      ? sl.note.preferFlat
      : defaultPreferFlat;
    const pitch = midiToXmlPitch(sl.note ? sl.note.midi : 60, notePreferFlat);
    const alterXml = pitch.alter ? `<alter>${pitch.alter}</alter>` : '';
    inner += `<pitch><step>${pitch.step}</step>${alterXml}<octave>${pitch.octave}</octave></pitch>`;
  }

  inner += `<duration>${duration}</duration>`;
  if (tieStop) inner += '<tie type="stop"/>';
  if (tieStart) inner += '<tie type="start"/>';
  inner += '<voice>1</voice>';
  inner += `<type>${xmlType}</type>`;
  if (spec.dotted) inner += '<dot/>';

  if (!isRest) {
    const notePreferFlat = sl.note && typeof sl.note.preferFlat === 'boolean'
      ? sl.note.preferFlat
      : defaultPreferFlat;
    const pitch = midiToXmlPitch(sl.note ? sl.note.midi : 60, notePreferFlat);
    const key = `${pitch.octave}_${pitch.step}`;
    const prevAlter = activeAlters.has(key)
      ? activeAlters.get(key)
      : getKeyAlterForStep(ks, pitch.step);
    const suppressAccidental = Boolean(sl.splitTieStop && !sl.isFirstSlice);
    if (pitch.alter !== prevAlter && !suppressAccidental) {
      inner += `<accidental>${alterToXmlAccidental(pitch.alter)}</accidental>`;
    }
    activeAlters.set(key, pitch.alter);
  }

  if (isTriplet) {
    inner += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
  }

  let notations = '';
  if (tieStop) notations += '<tied type="stop"/>';
  if (tieStart) notations += '<tied type="start"/>';
  if (tupletStart) notations += '<tuplet type="start" bracket="yes"/>';
  if (tupletStop) notations += '<tuplet type="stop"/>';
  if (notations) {
    inner += `<notations>${notations}</notations>`;
  }

  return `<note>${inner}</note>`;
};

const buildMusicXmlDocument = (scoreInput = undefined, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const data = resolveScoreData(scoreInput, opts);
  const fallbackTitle = typeof opts.fallbackTitle === 'string' && opts.fallbackTitle.trim()
    ? opts.fallbackTitle.trim()
    : DEFAULT_UNTITLED_TITLE;
  const displayTitle = data.title || fallbackTitle;
  const hasNotes = data.notes.length > 0;
  const tickScale = data.divisions / TICKS_PER_QUARTER;
  const scaleTicks = (ticks) => Math.max(1, Math.round(ticks * tickScale));
  const scaleOffset = (ticks) => Math.max(0, Math.round(ticks * tickScale));

  const built = buildMeasures(data.notes, data.ts.id, {
    minBars: 1,
    measureChords: data.measureChords,
    includeChordBars: data.includeChords,
    padRests: true,
    respectTieToNext: true
  });

  const dateText = typeof opts.dateText === 'string' && opts.dateText.trim()
    ? opts.dateText.trim()
    : formatXmlDate(opts.date);
  const creatorXml = data.composer
    ? `<creator type="composer">${escapeXml(data.composer)}</creator>`
    : '';
  const encodingDateXml = dateText ? `<encoding-date>${escapeXml(dateText)}</encoding-date>` : '';
  const beatUnitXml = data.useTimeSigBeatUnit ? beatUnitToXmlName(data.ts.beatUnit) : 'quarter';

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML ${MUSICXML_VERSION} Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">`,
    `<score-partwise version="${MUSICXML_VERSION}">`,
    `  <work><work-title>${escapeXml(displayTitle)}</work-title></work>`,
    `  <identification>${creatorXml}<encoding><software>${escapeXml(`${APP_NAME} Studio v${APP_VERSION}`)}</software>${encodingDateXml}</encoding></identification>`,
    `  <part-list><score-part id="${escapeXml(data.partId)}"><part-name>${escapeXml(data.partName)}</part-name></score-part></part-list>`,
    `  <part id="${escapeXml(data.partId)}">`
  ];

  const slotTicks = data.ts.ticksPerBar / data.ts.beats;
  let noteCount = 0;
  let chordCount = 0;

  for (let b = 0; b < built.bars.length; b += 1) {
    const bar = built.bars[b];
    const isFirstBar = b === 0;
    const isLastBar = b === built.bars.length - 1;
    lines.push(`    <measure number="${bar.barIdx + 1}">`);

    if (isFirstBar) {
      lines.push(
        `      <attributes><divisions>${data.divisions}</divisions><key><fifths>${data.ks.fifths}</fifths><mode>${data.mode}</mode></key><time><beats>${data.ts.beats}</beats><beat-type>${data.ts.beatUnit}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
      );
      lines.push(
        `      <direction placement="above"><direction-type><metronome><beat-unit>${beatUnitXml}</beat-unit><per-minute>${data.bpm}</per-minute></metronome></direction-type><sound tempo="${data.bpm}"/></direction>`
      );
    }

    if (bar.hasRepeatStart) {
      lines.push('      <barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
    }

    const slots = data.includeChords && Array.isArray(bar.chords) ? bar.chords : null;
    const emittedSlots = new Set();
    const activeAlters = new Map();
    const tupletFlags = buildTupletFlags(bar.slices);
    const noteCtx = {
      ks: data.ks,
      defaultPreferFlat: data.preferFlat,
      scaleTicks,
      activeAlters,
      tupletFlags
    };

    for (let sIdx = 0; sIdx < bar.slices.length; sIdx += 1) {
      const sl = bar.slices[sIdx];
      if (slots) {
        for (let slotIdx = 0; slotIdx < data.ts.beats; slotIdx += 1) {
          if (!slots[slotIdx] || emittedSlots.has(slotIdx)) continue;
          const absSlotTick = Math.round(slotIdx * slotTicks);
          if (absSlotTick >= sl.tickInBar && absSlotTick < sl.tickInBar + sl.ticks) {
            emittedSlots.add(slotIdx);
            const harmonyXml = buildHarmonyXml(
              slots[slotIdx],
              scaleOffset(absSlotTick - sl.tickInBar),
              { strict: data.strictChords }
            );
            if (harmonyXml) {
              lines.push(`      ${harmonyXml}`);
              chordCount += 1;
            }
          }
        }
      }

      if (!sl.isRest && !sl.isPaddingRest) {
        noteCount += 1;
      }
      lines.push(`      ${buildNoteXml(sl, sIdx, noteCtx)}`);
    }

    if (slots) {
      for (let slotIdx = 0; slotIdx < data.ts.beats; slotIdx += 1) {
        if (!slots[slotIdx] || emittedSlots.has(slotIdx)) continue;
        emittedSlots.add(slotIdx);
        const harmonyXml = buildHarmonyXml(slots[slotIdx], 0, { strict: data.strictChords });
        if (harmonyXml) {
          lines.push(`      ${harmonyXml}`);
          chordCount += 1;
        }
      }
    }

    if (bar.hasRepeatEnd) {
      lines.push('      <barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>');
    } else if (isLastBar && hasNotes && data.includeFinalBarline) {
      lines.push('      <barline location="right"><bar-style>light-heavy</bar-style></barline>');
    }

    lines.push('    </measure>');
  }

  lines.push('  </part>');
  lines.push('</score-partwise>');

  return {
    xml: lines.join('\n'),
    data,
    displayTitle,
    barCount: built.bars.length,
    noteCount,
    chordCount
  };
};

export function buildMusicXmlString(scoreInput = undefined, options = {}) {
  return buildMusicXmlDocument(scoreInput, options).xml;
}

export function buildMusicXmlBlob(scoreInput = undefined, options = {}) {
  if (typeof Blob !== 'function') {
    return null;
  }
  const xml = buildMusicXmlString(scoreInput, options);
  return new Blob([xml], { type: `${MUSICXML_MIME_TYPE};charset=utf-8` });
}

export function exportScoreAsMusicXml(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  try {
    const built = buildMusicXmlDocument(scoreInput, opts);
    const blob = typeof Blob === 'function'
      ? new Blob([built.xml], { type: `${MUSICXML_MIME_TYPE};charset=utf-8` })
      : null;
    const ext = typeof opts.ext === 'string' && opts.ext.trim()
      ? opts.ext.trim().replace(/^\.+/, '')
      : 'musicxml';
    const filename = opts.filename || buildExportFilename(built.data.title, ext, DEFAULT_EXPORT_FILENAME);
    const size = blob ? blob.size : getUtf8ByteLength(built.xml);
    return {
      ok: true,
      xml: built.xml,
      blob,
      filename,
      mimeType: MUSICXML_MIME_TYPE,
      size,
      version: MUSICXML_VERSION,
      barCount: built.barCount,
      noteCount: built.noteCount,
      chordCount: built.chordCount,
      meta: {
        title: built.displayTitle,
        rawTitle: built.data.title,
        composer: built.data.composer,
        keyName: built.data.ks.name,
        mode: built.data.mode,
        timeSignature: built.data.ts.id,
        bpm: built.data.bpm,
        barCount: built.barCount,
        noteCount: built.noteCount,
        chordCount: built.chordCount
      }
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function downloadScoreAsMusicXml(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const exported = exportScoreAsMusicXml(scoreInput, opts);
  if (!exported.ok) {
    return exported;
  }
  if (!exported.blob) {
    return {
      ok: false,
      reason: 'download_unavailable',
      filename: exported.filename,
      mimeType: exported.mimeType,
      size: exported.size,
      meta: exported.meta
    };
  }
  const dl = triggerBlobDownload(exported.blob, exported.filename, opts);
  if (!dl.ok) {
    return {
      ...dl,
      filename: exported.filename,
      mimeType: exported.mimeType,
      size: exported.size,
      meta: exported.meta
    };
  }
  return {
    ok: true,
    filename: exported.filename,
    mimeType: exported.mimeType,
    size: exported.size,
    version: exported.version,
    barCount: exported.barCount,
    noteCount: exported.noteCount,
    chordCount: exported.chordCount,
    meta: exported.meta
  };
}

export const musicXmlExport = Object.freeze({
  MUSICXML_VERSION,
  MUSICXML_MIME_TYPE,
  DEFAULT_PART_ID,
  DEFAULT_PART_NAME,
  escapeXml,
  midiToXmlPitch,
  qualityToXmlKind,
  buildHarmonyXml,
  buildMusicXmlString,
  buildMusicXmlBlob,
  exportScoreAsMusicXml,
  downloadScoreAsMusicXml
});

export default musicXmlExport;
