import {
  DEFAULT_EMPTY_BARS,
  DEFAULT_TIME_SIGNATURE,
  MAX_CHORD_LENGTH,
  MIDI_MAX,
  MIDI_MIN
} from '../../../shared/core/constants.js';
import {
  KEY_SIGNATURES,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { transposeChordSymbol } from './chordChecker.js';
import {
  decomposeTicksToStandardDurations,
  durationSpecToTicks,
  getTotalTicks,
  noteToTicks,
  ticksToGlyphSpec,
  updateNoteEvent
} from './noteModel.js';

const BINARY_TRIPLET_GROUP_SPANS = new Set([6, 12, 24, 48, 96, 192]);

const resolveSlotCount = (timeSignatureOrCount = DEFAULT_TIME_SIGNATURE) => {
  if (typeof timeSignatureOrCount === 'number' && Number.isFinite(timeSignatureOrCount) && timeSignatureOrCount > 0) {
    return Math.max(1, Math.round(timeSignatureOrCount));
  }
  return getTimeSignature(timeSignatureOrCount).beats;
};

const normalizeChordSymbol = (value) => {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/\s+/g, '');
  return cleaned ? cleaned.slice(0, MAX_CHORD_LENGTH) : null;
};

const resolveMidiBounds = (options = {}) => {
  const minCandidate = Number(options && options.minMidi);
  const maxCandidate = Number(options && options.maxMidi);
  const minMidi = Number.isFinite(minCandidate) ? Math.round(minCandidate) : MIDI_MIN;
  const maxMidi = Number.isFinite(maxCandidate) ? Math.round(maxCandidate) : MIDI_MAX;
  return minMidi <= maxMidi ? { minMidi, maxMidi } : { minMidi: MIDI_MIN, maxMidi: MIDI_MAX };
};

const resolveDelta = (delta) => {
  const numeric = Number(delta);
  if (!Number.isFinite(numeric)) return NaN;
  return Math.round(numeric);
};

const resolveKeySignatureFromMap = (keySigs, semitones) => {
  const idx = normalizePitchClass(semitones);
  if (keySigs && typeof keySigs === 'object') {
    const entry = keySigs[idx] || keySigs[0];
    if (entry && typeof entry === 'object') {
      return entry;
    }
  }
  return getKeySignature(idx);
};

const cloneBarSlots = (entry, slotCount) => normalizeChordSlots(entry, slotCount);

const createPaddingRestSlice = (barIdx, tickInBar, partTicks, ts) => {
  const spec = ticksToGlyphSpec(partTicks, false);
  const startTick = barIdx * ts.ticksPerBar + tickInBar;
  const syntheticNote = {
    id: '',
    midi: 60,
    isRest: true,
    baseBeats: spec.baseBeats,
    dotted: spec.dotted,
    triplet: false,
    beats: spec.beats,
    duration: spec.beats,
    ticks: partTicks,
    preferFlat: false,
    tieToNext: false,
    repeatStart: false,
    repeatEnd: false
  };
  return {
    note: syntheticNote,
    noteIdx: -1,
    barIdx,
    sliceIdx: 0,
    isFirstSlice: true,
    isLastSlice: true,
    isPaddingRest: true,
    isRest: true,
    triplet: false,
    ticks: partTicks,
    startTick,
    endTick: startTick + partTicks,
    tickInBar,
    spec,
    tieStart: false,
    tieStop: false,
    splitTieStart: false,
    splitTieStop: false,
    explicitTieStart: false,
    explicitTieStop: false
  };
};

export function getSlotCount(timeSignature = DEFAULT_TIME_SIGNATURE) {
  return getTimeSignature(timeSignature).beats;
}

export function getTicksPerBar(timeSignature = DEFAULT_TIME_SIGNATURE) {
  return getTimeSignature(timeSignature).ticksPerBar;
}

export function getSlotTicks(timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  return ts.ticksPerBar / ts.beats;
}

export function normalizeChordSlots(entry, timeSignatureOrCount = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignatureOrCount);
  const slots = new Array(slotCount).fill(null);
  const rawSlots = Array.isArray(entry)
    ? entry
    : (entry && Array.isArray(entry.slots) ? entry.slots : null);
  if (!rawSlots) return slots;
  for (let i = 0; i < slotCount; i += 1) {
    slots[i] = normalizeChordSymbol(rawSlots[i]);
  }
  return slots;
}

export function normalizeMeasureChords(measureChords, timeSignatureOrCount = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignatureOrCount);
  const result = {};
  if (!measureChords || typeof measureChords !== 'object') {
    return result;
  }
  Object.keys(measureChords).forEach((rawKey) => {
    const barIdx = Number(rawKey);
    if (!Number.isInteger(barIdx) || barIdx < 0) return;
    const slots = normalizeChordSlots(measureChords[rawKey], slotCount);
    if (slots.some((item) => item !== null)) {
      result[barIdx] = { slots };
    }
  });
  return result;
}

export function resizeMeasureChordsForTimeSig(measureChords, nextTimeSignature = DEFAULT_TIME_SIGNATURE) {
  return normalizeMeasureChords(measureChords, nextTimeSignature);
}

export function getMeasureChordSlots(measureChords, barIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignature);
  const safeBar = Number(barIdx);
  if (!Number.isInteger(safeBar) || safeBar < 0 || !measureChords || typeof measureChords !== 'object') {
    return new Array(slotCount).fill(null);
  }
  return normalizeChordSlots(measureChords[safeBar], slotCount);
}

export function getChordSlot(measureChords, barIdx, slotIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignature);
  const safeSlot = Number(slotIdx);
  if (!Number.isInteger(safeSlot) || safeSlot < 0 || safeSlot >= slotCount) {
    return null;
  }
  const slots = getMeasureChordSlots(measureChords, barIdx, slotCount);
  return slots[safeSlot] || null;
}

export function setChordSlot(measureChords, barIdx, slotIdx, symbol, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignature);
  const nextMap = normalizeMeasureChords(measureChords, slotCount);
  const safeBar = Number(barIdx);
  const safeSlot = Number(slotIdx);
  if (!Number.isInteger(safeBar) || safeBar < 0 || !Number.isInteger(safeSlot) || safeSlot < 0 || safeSlot >= slotCount) {
    return nextMap;
  }
  const slots = nextMap[safeBar] ? nextMap[safeBar].slots.slice() : new Array(slotCount).fill(null);
  slots[safeSlot] = normalizeChordSymbol(symbol);
  if (slots.some((item) => item !== null)) {
    nextMap[safeBar] = { slots };
  } else {
    delete nextMap[safeBar];
  }
  return nextMap;
}

export function clearMeasureChords(measureChords, barIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const nextMap = normalizeMeasureChords(measureChords, timeSignature);
  const safeBar = Number(barIdx);
  if (Number.isInteger(safeBar) && safeBar >= 0) {
    delete nextMap[safeBar];
  }
  return nextMap;
}

export function hasAnyChords(measureChords, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const normalized = normalizeMeasureChords(measureChords, timeSignature);
  return Object.keys(normalized).length > 0;
}

export function getBarChordSummary(measureChords, barIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const slots = getMeasureChordSlots(measureChords, barIdx, timeSignature);
  const filled = slots.filter((item) => item !== null);
  return {
    barIdx: Math.max(0, Math.floor(Number(barIdx) || 0)),
    slots,
    hasChords: filled.length > 0,
    filledCount: filled.length,
    primaryChord: filled.length > 0 ? filled[0] : null
  };
}

export function shiftMeasureChords(measureChords, fromBarIdx = 0, barDelta = 0, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const slotCount = resolveSlotCount(timeSignature);
  const normalized = normalizeMeasureChords(measureChords, slotCount);
  const shift = Math.round(Number(barDelta) || 0);
  if (shift === 0) return normalized;
  const startBar = Math.max(0, Math.floor(Number(fromBarIdx) || 0));
  const result = {};
  const keys = Object.keys(normalized).map(Number).sort((a, b) => a - b);

  keys.forEach((barIdx) => {
    if (barIdx < startBar) {
      result[barIdx] = { slots: normalized[barIdx].slots.slice() };
    }
  });
  keys.forEach((barIdx) => {
    if (barIdx >= startBar) {
      const nextBar = barIdx + shift;
      if (nextBar >= 0) {
        result[nextBar] = { slots: normalized[barIdx].slots.slice() };
      }
    }
  });
  return result;
}

export function transposeMeasureChords(measureChords, semitones = 0, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const slotCount = resolveSlotCount(opts.timeSignature ?? DEFAULT_TIME_SIGNATURE);
  const delta = resolveDelta(semitones);
  const normalized = normalizeMeasureChords(measureChords, slotCount);
  if (!Number.isFinite(delta) || (delta === 0 && typeof opts.preferFlat !== 'boolean' && !opts.ascii && !opts.canonicalize)) {
    return normalized;
  }
  const chordFn = typeof opts.transposeChordFn === 'function' ? opts.transposeChordFn : transposeChordSymbol;
  const transposeArg = (opts.ascii || opts.canonicalize)
    ? {
      preferFlat: opts.preferFlat,
      ascii: Boolean(opts.ascii),
      canonicalize: Boolean(opts.canonicalize)
    }
    : opts.preferFlat;
  const result = {};

  Object.keys(normalized).forEach((rawKey) => {
    const barIdx = Number(rawKey);
    const slots = normalized[barIdx].slots.map((symbol) => {
      if (!symbol) return null;
      const nextSymbol = chordFn(symbol, delta, transposeArg);
      return normalizeChordSymbol(nextSymbol);
    });
    if (slots.some((item) => item !== null)) {
      result[barIdx] = { slots };
    }
  });
  return result;
}

export function getBarCount(notes, measureChords = null, timeSignature = DEFAULT_TIME_SIGNATURE, minBars = 0) {
  const ts = getTimeSignature(timeSignature);
  const totalTicks = getTotalTicks(notes);
  const noteBars = totalTicks > 0 ? Math.ceil(totalTicks / ts.ticksPerBar) : 0;
  let chordBars = 0;
  if (measureChords && typeof measureChords === 'object') {
    const normalized = normalizeMeasureChords(measureChords, ts.beats);
    const barIndices = Object.keys(normalized).map(Number);
    if (barIndices.length > 0) {
      chordBars = Math.max(...barIndices) + 1;
    }
  }
  const floorBars = Math.max(0, Math.floor(Number(minBars) || 0));
  return Math.max(noteBars, chordBars, floorBars);
}

export function getBarIndexAtTick(tick, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  const safeTick = Math.max(0, Math.floor(Number(tick) || 0));
  return Math.floor(safeTick / ts.ticksPerBar);
}

export function getTickInBar(tick, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  const safeTick = Math.max(0, Math.floor(Number(tick) || 0));
  return safeTick % ts.ticksPerBar;
}

export function getSlotIndexAtTick(tick, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  const slotTicks = ts.ticksPerBar / ts.beats;
  const tickInBar = getTickInBar(tick, ts.id);
  return Math.min(ts.beats - 1, Math.floor(tickInBar / slotTicks));
}

export function getBarAndSlotAtTick(tick, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  const safeTick = Math.max(0, Math.floor(Number(tick) || 0));
  const slotTicks = ts.ticksPerBar / ts.beats;
  const barIdx = Math.floor(safeTick / ts.ticksPerBar);
  const tickInBar = safeTick % ts.ticksPerBar;
  const slotIdx = Math.min(ts.beats - 1, Math.floor(tickInBar / slotTicks));
  const barStartTick = barIdx * ts.ticksPerBar;
  return {
    barIdx,
    slotIdx,
    tickInBar,
    barStartTick,
    slotStartTick: barStartTick + slotIdx * slotTicks,
    slotTicks,
    ticksPerBar: ts.ticksPerBar
  };
}

export function getNoteStartTick(notes, noteIdx) {
  if (!Array.isArray(notes) || notes.length === 0) return 0;
  const target = Math.floor(Number(noteIdx));
  if (!Number.isInteger(target) || target <= 0) return 0;
  const limit = Math.min(target, notes.length);
  let sum = 0;
  for (let i = 0; i < limit; i += 1) {
    sum += noteToTicks(notes[i]);
  }
  return sum;
}

export function getNoteBarInfo(notes, noteIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  if (!Array.isArray(notes) || notes.length === 0) return null;
  const idx = Number(noteIdx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= notes.length) return null;
  const ts = getTimeSignature(timeSignature);
  const startTick = getNoteStartTick(notes, idx);
  const ticks = noteToTicks(notes[idx]);
  const endTick = startTick + ticks;
  const pos = getBarAndSlotAtTick(startTick, ts.id);
  const endBarIdx = Math.floor(Math.max(startTick, endTick - 1) / ts.ticksPerBar);
  return {
    noteIdx: idx,
    startTick,
    endTick,
    ticks,
    barIdx: pos.barIdx,
    slotIdx: pos.slotIdx,
    tickInBar: pos.tickInBar,
    endBarIdx,
    spansBarline: endBarIdx > pos.barIdx,
    ticksPerBar: ts.ticksPerBar
  };
}

export function getNoteBarIndex(notes, noteIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const info = getNoteBarInfo(notes, noteIdx, timeSignature);
  return info ? info.barIdx : 0;
}

export function getFirstNoteIndexInBar(notes, barIdx, timeSignature = DEFAULT_TIME_SIGNATURE) {
  if (!Array.isArray(notes) || notes.length === 0) return -1;
  const targetBar = Math.floor(Number(barIdx));
  if (!Number.isInteger(targetBar) || targetBar < 0) return -1;
  const ts = getTimeSignature(timeSignature);
  const barStart = targetBar * ts.ticksPerBar;
  const barEnd = barStart + ts.ticksPerBar;
  let cursor = 0;
  for (let i = 0; i < notes.length; i += 1) {
    const ticks = noteToTicks(notes[i]);
    const end = cursor + ticks;
    if (end > barStart && cursor < barEnd) {
      return i;
    }
    cursor = end;
  }
  return -1;
}

export function findNoteIndexAtTick(notes, tick, timeSignature = DEFAULT_TIME_SIGNATURE) {
  void timeSignature;
  if (!Array.isArray(notes) || notes.length === 0) return -1;
  const safeTick = Math.max(0, Math.floor(Number(tick) || 0));
  let cursor = 0;
  for (let i = 0; i < notes.length; i += 1) {
    const ticks = noteToTicks(notes[i]);
    const end = cursor + ticks;
    if (safeTick >= cursor && safeTick < end) {
      return i;
    }
    cursor = end;
  }
  return -1;
}

export function getSyncChordEditorBarIdx(notes, selectedNoteIdx, timeSignature = DEFAULT_TIME_SIGNATURE, fallbackBarIdx = 0) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  if (Number.isInteger(selectedNoteIdx) && selectedNoteIdx >= 0 && selectedNoteIdx < safeNotes.length) {
    return getNoteBarIndex(safeNotes, selectedNoteIdx, timeSignature);
  }
  if (safeNotes.length > 0) {
    const barCount = getBarCount(safeNotes, null, timeSignature, 1);
    return Math.max(0, barCount - 1);
  }
  const fallback = Number(fallbackBarIdx);
  return Number.isInteger(fallback) && fallback >= 0 ? fallback : 0;
}

export function getRemainingTicksInBar(notes, noteIdx = undefined, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  const safeNotes = Array.isArray(notes) ? notes : [];
  const cursorTick = noteIdx === undefined || noteIdx === null
    ? getTotalTicks(safeNotes)
    : getNoteStartTick(safeNotes, noteIdx);
  if (cursorTick === 0) return ts.ticksPerBar;
  const used = cursorTick % ts.ticksPerBar;
  return used === 0 ? ts.ticksPerBar : ts.ticksPerBar - used;
}

export function isMeasureBalanced(slicesOrUsedTicks, timeSignature = DEFAULT_TIME_SIGNATURE) {
  const ts = getTimeSignature(timeSignature);
  if (Array.isArray(slicesOrUsedTicks)) {
    const total = slicesOrUsedTicks.reduce((sum, item) => (
      sum + (Number.isFinite(Number(item && item.ticks)) ? Math.round(Number(item.ticks)) : noteToTicks(item))
    ), 0);
    return total === ts.ticksPerBar;
  }
  return Math.round(Number(slicesOrUsedTicks) || 0) === ts.ticksPerBar;
}

export function buildMeasures(notes, timeSignature = DEFAULT_TIME_SIGNATURE, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const ts = getTimeSignature(timeSignature);
  const slotTicks = ts.ticksPerBar / ts.beats;
  const safeNotes = Array.isArray(notes) ? notes : [];
  const respectTieToNext = opts.respectTieToNext !== false;
  const padRests = Boolean(opts.padRests);
  const includeChordBars = opts.includeChordBars !== false;
  const normalizedChords = opts.measureChords
    ? normalizeMeasureChords(opts.measureChords, ts.beats)
    : {};
  const minBars = Number.isFinite(Number(opts.minBars))
    ? Math.max(0, Math.floor(Number(opts.minBars)))
    : 0;

  const barsRaw = [];
  const ensureBar = (barIdx) => {
    while (barsRaw.length <= barIdx) {
      barsRaw.push([]);
    }
  };

  let curBar = 0;
  let curTick = 0;
  let totalTicks = 0;
  let incomingExplicitTie = false;
  let incomingTieMidi = -1;

  safeNotes.forEach((note, noteIdx) => {
    const noteObj = note && typeof note === 'object' ? note : { isRest: true, baseBeats: 1, ticks: 24 };
    const isRest = Boolean(noteObj.isRest);
    const isTriplet = Boolean(noteObj.triplet);
    const nextNote = noteIdx + 1 < safeNotes.length ? safeNotes[noteIdx + 1] : null;
    const hasExplicitTieOut = Boolean(
      respectTieToNext &&
      !isRest &&
      noteObj.tieToNext &&
      nextNote &&
      !nextNote.isRest &&
      nextNote.midi === noteObj.midi
    );
    const hasExplicitTieIn = Boolean(
      respectTieToNext &&
      !isRest &&
      incomingExplicitTie &&
      noteObj.midi === incomingTieMidi
    );

    let remaining = noteToTicks(noteObj);
    let continued = false;
    let sliceIdx = 0;

    while (remaining > 0) {
      ensureBar(curBar);
      const take = Math.min(remaining, ts.ticksPerBar - curTick);
      const parts = decomposeTicksToStandardDurations(take, isTriplet);
      parts.forEach((partTicks, pIdx) => {
        const moreAfter = pIdx < parts.length - 1 || remaining - take > 0;
        const isFirstSlice = !continued && pIdx === 0;
        const isLastSlice = !moreAfter;
        const splitTieStart = !isRest && moreAfter;
        const splitTieStop = !isRest && (continued || pIdx > 0);
        const explicitTieStart = isLastSlice && hasExplicitTieOut;
        const explicitTieStop = isFirstSlice && hasExplicitTieIn;
        const startTick = curBar * ts.ticksPerBar + curTick;
        barsRaw[curBar].push({
          note: noteObj,
          noteIdx,
          barIdx: curBar,
          sliceIdx,
          isFirstSlice,
          isLastSlice,
          isPaddingRest: false,
          isRest,
          triplet: isTriplet,
          ticks: partTicks,
          startTick,
          endTick: startTick + partTicks,
          tickInBar: curTick,
          spec: ticksToGlyphSpec(partTicks, isTriplet),
          tieStart: splitTieStart || explicitTieStart,
          tieStop: splitTieStop || explicitTieStop,
          splitTieStart,
          splitTieStop,
          explicitTieStart,
          explicitTieStop
        });
        curTick += partTicks;
        totalTicks += partTicks;
        sliceIdx += 1;
      });
      remaining -= take;
      continued = true;
      if (curTick >= ts.ticksPerBar) {
        curBar += 1;
        curTick = 0;
      }
    }

    incomingExplicitTie = hasExplicitTieOut;
    incomingTieMidi = hasExplicitTieOut ? noteObj.midi : -1;
  });

  const chordBarIndices = includeChordBars ? Object.keys(normalizedChords).map(Number) : [];
  const chordBarCount = chordBarIndices.length > 0 ? Math.max(...chordBarIndices) + 1 : 0;
  const barCount = Math.max(barsRaw.length, chordBarCount, minBars);
  if (barCount > 0) {
    ensureBar(barCount - 1);
  }

  const bars = [];
  for (let barIdx = 0; barIdx < barCount; barIdx += 1) {
    const baseSlices = barsRaw[barIdx] || [];
    const usedTicks = baseSlices.reduce((sum, sl) => sum + sl.ticks, 0);
    const remainingTicks = Math.max(0, ts.ticksPerBar - usedTicks);
    const slices = baseSlices.slice();
    if (padRests && remainingTicks > 0) {
      let padTick = usedTicks;
      decomposeTicksToStandardDurations(remainingTicks, false).forEach((partTicks) => {
        slices.push(createPaddingRestSlice(barIdx, padTick, partTicks, ts));
        padTick += partTicks;
      });
    }
    const barStartTick = barIdx * ts.ticksPerBar;
    const slots = normalizedChords[barIdx]
      ? cloneBarSlots(normalizedChords[barIdx], ts.beats)
      : new Array(ts.beats).fill(null);

    bars.push({
      barIdx,
      startTick: barStartTick,
      endTick: barStartTick + ts.ticksPerBar,
      usedTicks,
      remainingTicks,
      isComplete: usedTicks === ts.ticksPerBar,
      hasRepeatStart: baseSlices.some((sl) => sl.isFirstSlice && Boolean(sl.note.repeatStart)),
      hasRepeatEnd: baseSlices.some((sl) => sl.isLastSlice && Boolean(sl.note.repeatEnd)),
      chords: slots,
      slices
    });
  }

  return {
    ts,
    ticksPerBar: ts.ticksPerBar,
    slotTicks,
    barCount,
    totalTicks,
    bars
  };
}

export function splitNotesIntoMeasures(notes, timeSignature = DEFAULT_TIME_SIGNATURE, options = {}) {
  return buildMeasures(notes, timeSignature, options).bars;
}

export function isTripletNote(note) {
  return Boolean(note && typeof note === 'object' && note.triplet);
}

export function getTripletGroupSpanTicks(baseBeats = 1) {
  return durationSpecToTicks(baseBeats, false, true) * 3;
}

export function isCompleteTripletGroup(group) {
  if (!group || typeof group !== 'object') return false;
  return Boolean(group.isComplete);
}

const normalizeTripletItem = (item, index) => {
  if (!item || typeof item !== 'object') return null;
  const sourceNote = item.note && typeof item.note === 'object' ? item.note : item;
  const isTriplet = Boolean(item.triplet !== undefined ? item.triplet : sourceNote.triplet);
  if (!isTriplet) return null;
  const ticks = Number.isFinite(Number(item.ticks)) && Number(item.ticks) > 0
    ? Math.round(Number(item.ticks))
    : noteToTicks(sourceNote);
  const baseBeats = Number.isFinite(Number(item.spec && item.spec.baseBeats))
    ? Number(item.spec.baseBeats)
    : Number(sourceNote.baseBeats ?? ticksToGlyphSpec(ticks, true).baseBeats);
  return {
    index,
    item,
    ticks,
    baseBeats,
    isRest: Boolean(item.isRest !== undefined ? item.isRest : sourceNote.isRest)
  };
};

const startsCleanEqualTriple = (run, offset) => {
  if (offset + 2 >= run.length) return false;
  const targetTicks = run[offset].ticks;
  return run[offset + 1].ticks === targetTicks && run[offset + 2].ticks === targetTicks;
};

const buildTripletGroup = (slice, isComplete, isMixed, totalTicks) => {
  const first = slice[0];
  const last = slice[slice.length - 1];
  return {
    startIndex: first.index,
    endIndex: last.index,
    indices: slice.map((entry) => entry.index),
    items: slice.map((entry) => entry.item),
    count: slice.length,
    totalTicks,
    baseBeats: first.baseBeats,
    isComplete: Boolean(isComplete),
    isMixed: Boolean(isMixed),
    allRests: slice.every((entry) => entry.isRest)
  };
};

export function findTripletGroups(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const opts = options && typeof options === 'object' ? options : {};
  const allowMixedDurations = opts.allowMixedDurations !== false;
  const groups = [];
  let i = 0;

  while (i < items.length) {
    const first = normalizeTripletItem(items[i], i);
    if (!first) {
      i += 1;
      continue;
    }

    const run = [first];
    i += 1;
    while (i < items.length) {
      const next = normalizeTripletItem(items[i], i);
      if (!next) break;
      run.push(next);
      i += 1;
    }

    let pos = 0;
    while (pos < run.length) {
      const cur = run[pos];
      const remaining = run.length - pos;
      const groupSpanTicks = getTripletGroupSpanTicks(cur.baseBeats);

      if (remaining >= 3 && cur.ticks === run[pos + 1].ticks && cur.ticks === run[pos + 2].ticks) {
        const slice = run.slice(pos, pos + 3);
        const totalTicks = slice.reduce((sum, entry) => sum + entry.ticks, 0);
        groups.push(buildTripletGroup(slice, true, false, totalTicks));
        pos += 3;
        continue;
      }

      if (allowMixedDurations && remaining >= 2) {
        let matchedMixedLen = 0;
        let sumTicks = cur.ticks;
        const maxLen = Math.min(3, remaining);
        for (let len = 2; len <= maxLen; len += 1) {
          sumTicks += run[pos + len - 1].ticks;
          if (
            BINARY_TRIPLET_GROUP_SPANS.has(sumTicks) &&
            !startsCleanEqualTriple(run, pos + len - 1) &&
            !(len === 2 && startsCleanEqualTriple(run, pos + 1))
          ) {
            matchedMixedLen = len;
            break;
          }
        }
        if (matchedMixedLen > 0) {
          const slice = run.slice(pos, pos + matchedMixedLen);
          const isMixed = slice.some((entry) => entry.ticks !== cur.ticks);
          const totalTicks = slice.reduce((sum, entry) => sum + entry.ticks, 0);
          groups.push(buildTripletGroup(slice, true, isMixed, totalTicks));
          pos += matchedMixedLen;
          continue;
        }
      }

      let end = pos + 1;
      while (end < run.length && end - pos < 3 && run[end].ticks === cur.ticks) {
        end += 1;
      }
      const slice = run.slice(pos, end);
      const totalTicks = slice.reduce((sum, entry) => sum + entry.ticks, 0);
      groups.push(buildTripletGroup(slice, slice.length === 3 || totalTicks === groupSpanTicks, false, totalTicks));
      pos = end;
    }
  }

  return groups;
}

export function getTripletCompletionTicks(notes, startIdx = 0, baseBeats = 1) {
  const safeNotes = Array.isArray(notes) ? notes : [];
  const start = Math.max(0, Math.floor(Number(startIdx) || 0));
  const groups = findTripletGroups(safeNotes);
  const target = groups.find((group) => start >= group.startIndex && start <= group.endIndex);
  if (!target) return 0;
  if (target.isComplete) return 0;
  const spanTicks = getTripletGroupSpanTicks(target.baseBeats || baseBeats);
  return Math.max(0, spanTicks - target.totalTicks);
}

export function toggleNoteTriplet(note, forceValue = undefined) {
  const nextTriplet = typeof forceValue === 'boolean'
    ? forceValue
    : !isTripletNote(note);
  return updateNoteEvent(note, { triplet: nextTriplet });
}

export function toggleNotesTriplet(notes, indices, forceValue = undefined) {
  if (!Array.isArray(notes)) return [];
  const indexSet = new Set(
    Array.isArray(indices) ? indices.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < notes.length) : []
  );
  if (indexSet.size === 0) return notes.slice();
  return notes.map((note, idx) => (indexSet.has(idx) ? toggleNoteTriplet(note, forceValue) : note));
}

export function canTransposeNotes(notes, delta, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const safeDelta = resolveDelta(delta);
  if (!Number.isFinite(safeDelta)) return false;
  if (!Array.isArray(notes) || notes.length === 0) return true;
  const low = Number.isFinite(Number(minMidi)) ? Number(minMidi) : MIDI_MIN;
  const high = Number.isFinite(Number(maxMidi)) ? Number(maxMidi) : MIDI_MAX;
  return notes.every((note) => {
    if (!note || note.isRest) return true;
    const midi = Number(note.midi);
    if (!Number.isFinite(midi)) return false;
    const nextMidi = midi + safeDelta;
    return nextMidi >= low && nextMidi <= high;
  });
}

export function getTransposableRange(notes, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const low = Number.isFinite(Number(minMidi)) ? Math.round(Number(minMidi)) : MIDI_MIN;
  const high = Number.isFinite(Number(maxMidi)) ? Math.round(Number(maxMidi)) : MIDI_MAX;
  const safeNotes = Array.isArray(notes) ? notes : [];
  let lowestMidi = Infinity;
  let highestMidi = -Infinity;
  let count = 0;

  safeNotes.forEach((note) => {
    if (!note || note.isRest) return;
    const midi = Number(note.midi);
    if (!Number.isFinite(midi)) return;
    if (midi < lowestMidi) lowestMidi = midi;
    if (midi > highestMidi) highestMidi = midi;
    count += 1;
  });

  if (count === 0) {
    return {
      hasNotes: false,
      lowestMidi: null,
      highestMidi: null,
      minDelta: low - high,
      maxDelta: high - low
    };
  }

  return {
    hasNotes: true,
    lowestMidi,
    highestMidi,
    minDelta: low - lowestMidi,
    maxDelta: high - highestMidi
  };
}

const findBlockedNoteIndices = (notes, safeDelta, minMidi, maxMidi) => {
  const blocked = [];
  if (!Array.isArray(notes)) return blocked;
  notes.forEach((note, idx) => {
    if (!note || note.isRest) return;
    const midi = Number(note.midi);
    if (!Number.isFinite(midi) || midi + safeDelta < minMidi || midi + safeDelta > maxMidi) {
      blocked.push(idx);
    }
  });
  return blocked;
};

export function transposeNotes(notes, delta, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const safeNotes = Array.isArray(notes) ? notes : [];
  const safeDelta = resolveDelta(delta);
  const { minMidi, maxMidi } = resolveMidiBounds(opts);
  const range = getTransposableRange(safeNotes, minMidi, maxMidi);

  if (!Number.isFinite(safeDelta)) {
    return {
      ok: false,
      changed: false,
      reason: 'invalid_delta',
      delta: 0,
      notes: safeNotes.slice(),
      minDelta: range.minDelta,
      maxDelta: range.maxDelta,
      blockedNoteIndices: []
    };
  }

  if (safeDelta === 0) {
    return {
      ok: true,
      changed: false,
      delta: 0,
      notes: safeNotes.slice(),
      minDelta: range.minDelta,
      maxDelta: range.maxDelta,
      blockedNoteIndices: []
    };
  }

  if (!canTransposeNotes(safeNotes, safeDelta, minMidi, maxMidi)) {
    return {
      ok: false,
      changed: false,
      reason: 'range_limit',
      delta: safeDelta,
      notes: safeNotes.slice(),
      minDelta: range.minDelta,
      maxDelta: range.maxDelta,
      blockedNoteIndices: findBlockedNoteIndices(safeNotes, safeDelta, minMidi, maxMidi)
    };
  }

  const hasPreferFlat = typeof opts.preferFlat === 'boolean';
  const nextNotes = safeNotes.map((note) => {
    if (!note || typeof note !== 'object') return note;
    if (note.isRest) return { ...note };
    const next = {
      ...note,
      midi: Number(note.midi) + safeDelta
    };
    if (hasPreferFlat) {
      next.preferFlat = opts.preferFlat;
    }
    return next;
  });

  return {
    ok: true,
    changed: true,
    delta: safeDelta,
    notes: nextNotes,
    minDelta: range.minDelta,
    maxDelta: range.maxDelta,
    blockedNoteIndices: []
  };
}

export function transposeScoreData(scoreData, delta, options = {}) {
  const src = scoreData && typeof scoreData === 'object' ? scoreData : {};
  const opts = options && typeof options === 'object' ? options : {};
  const safeNotes = Array.isArray(src.scoreNotes)
    ? src.scoreNotes
    : (Array.isArray(src.notes) ? src.notes : []);
  const keySigs = opts.keySigs || KEY_SIGNATURES;
  const currentSemitones = normalizePitchClass(src.transposeSemitones || 0);
  const currentKs = resolveKeySignatureFromMap(keySigs, currentSemitones);
  const currentPreferFlat = typeof src.preferFlat === 'boolean'
    ? src.preferFlat
    : currentKs.type === 'flat';
  const safeDelta = resolveDelta(delta);

  if (!Number.isFinite(safeDelta)) {
    return {
      ok: false,
      changed: false,
      reason: 'invalid_delta',
      delta: 0,
      transposeSemitones: currentSemitones,
      keySignature: currentKs,
      preferFlat: currentPreferFlat,
      notes: safeNotes.slice(),
      measureChords: normalizeMeasureChords(src.measureChords, src.timeSignature || DEFAULT_TIME_SIGNATURE)
    };
  }

  if (safeDelta === 0) {
    return {
      ok: true,
      changed: false,
      delta: 0,
      transposeSemitones: currentSemitones,
      keySignature: currentKs,
      preferFlat: currentPreferFlat,
      notes: safeNotes.slice(),
      measureChords: normalizeMeasureChords(src.measureChords, src.timeSignature || DEFAULT_TIME_SIGNATURE)
    };
  }

  const nextSemitones = normalizePitchClass(currentSemitones + safeDelta);
  const nextKs = resolveKeySignatureFromMap(keySigs, nextSemitones);
  const isOctaveMultiple = safeDelta % 12 === 0;
  const nextPreferFlat = isOctaveMultiple && !opts.forceTransposeChords
    ? currentPreferFlat
    : nextKs.type === 'flat';

  const noteResult = transposeNotes(safeNotes, safeDelta, {
    ...opts,
    preferFlat: isOctaveMultiple && !opts.forceTransposeChords ? undefined : nextPreferFlat
  });

  if (!noteResult.ok) {
    return {
      ...noteResult,
      transposeSemitones: currentSemitones,
      keySignature: currentKs,
      preferFlat: currentPreferFlat,
      measureChords: normalizeMeasureChords(src.measureChords, src.timeSignature || DEFAULT_TIME_SIGNATURE)
    };
  }

  const nextChords = (isOctaveMultiple && !opts.forceTransposeChords)
    ? normalizeMeasureChords(src.measureChords, src.timeSignature || DEFAULT_TIME_SIGNATURE)
    : transposeMeasureChords(src.measureChords, safeDelta, {
      timeSignature: src.timeSignature || DEFAULT_TIME_SIGNATURE,
      preferFlat: nextPreferFlat,
      transposeChordFn: opts.transposeChordFn
    });

  return {
    ok: true,
    changed: true,
    delta: safeDelta,
    transposeSemitones: nextSemitones,
    keySignature: nextKs,
    preferFlat: nextPreferFlat,
    notes: noteResult.notes,
    measureChords: nextChords,
    minDelta: noteResult.minDelta,
    maxDelta: noteResult.maxDelta,
    blockedNoteIndices: []
  };
}

export function applySafeTranspose(state, delta, transposeChordFn = transposeChordSymbol, keySigs = KEY_SIGNATURES, options = {}) {
  if (!state || typeof state !== 'object') {
    return { ok: false, changed: false, reason: 'invalid_state' };
  }
  const result = transposeScoreData(state, delta, {
    ...(options && typeof options === 'object' ? options : {}),
    transposeChordFn: typeof transposeChordFn === 'function' ? transposeChordFn : transposeChordSymbol,
    keySigs: keySigs || KEY_SIGNATURES
  });
  if (!result.ok || !result.changed) {
    return {
      ok: result.ok,
      changed: result.changed,
      reason: result.reason,
      delta: result.delta,
      minDelta: result.minDelta,
      maxDelta: result.maxDelta,
      blockedNoteIndices: result.blockedNoteIndices
    };
  }

  state.transposeSemitones = result.transposeSemitones;
  state.preferFlat = result.preferFlat;
  state.scoreNotes = result.notes;
  state.measureChords = result.measureChords;

  return {
    ok: true,
    changed: true,
    delta: result.delta,
    transposeSemitones: result.transposeSemitones,
    keySignature: result.keySignature,
    preferFlat: result.preferFlat
  };
}

export function canShiftOctave(notes, octaves = 1, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) {
  const safeOct = Math.round(Number(octaves) || 0);
  return canTransposeNotes(notes, safeOct * 12, minMidi, maxMidi);
}

export function shiftScoreOctave(notesOrScore, octaves = 1, options = {}) {
  const safeOct = Math.round(Number(octaves) || 0);
  const delta = safeOct * 12;
  if (Array.isArray(notesOrScore)) {
    return transposeNotes(notesOrScore, delta, options);
  }
  return transposeScoreData(notesOrScore, delta, {
    ...(options && typeof options === 'object' ? options : {}),
    forceTransposeChords: false
  });
}

export default buildMeasures;
