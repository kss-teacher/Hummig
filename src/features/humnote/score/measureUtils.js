import { getTimeSignature, normalizePitchClass } from '../../../shared/core/musicTheory.js';
import {
  DEFAULT_DURATION_ID,
  createNote,
  createRest,
  durationIdFromTicks,
  noteToTicks,
  normalizeDurationId
} from './noteModel.js';
import { transposeChordSymbol } from './chordChecker.js';

const REST_DURATION_ORDER = Object.freeze([
  'w',
  'h',
  'q',
  '8',
  '16',
  '32'
]);

const DURATION_TICKS_MAP = Object.freeze({
  '32': 30,
  '16': 60,
  '8': 120,
  'q': 240,
  'h': 480,
  'w': 960
});

const safeInt = (val, fallback = 0) => {
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num) : fallback;
};

const safeNonNegInt = (val, fallback = 0) => Math.max(0, safeInt(val, fallback));

const cloneNoteItem = (note, overrides = {}) => {
  if (!note || typeof note !== 'object') {
    return createRest(DEFAULT_DURATION_ID, overrides);
  }
  if (note.isRest) {
    return createRest(note.duration || DEFAULT_DURATION_ID, {
      id: note.id,
      voice: note.voice,
      dots: note.dots,
      tuplet: note.tuplet,
      ...overrides
    });
  }
  return createNote(note.midi, note.duration || DEFAULT_DURATION_ID, {
    id: note.id,
    pitch: note.pitch,
    accidental: note.accidental,
    voice: note.voice,
    velocity: note.velocity,
    dots: note.dots,
    tuplet: note.tuplet,
    tieStart: Boolean(note.tieStart),
    tieEnd: Boolean(note.tieEnd),
    lyric: note.lyric || '',
    ...overrides
  });
};

const cloneBarSlots = (rawSlots, slotCount) => {
  const out = new Array(slotCount).fill(null);
  if (Array.isArray(rawSlots)) {
    for (let i = 0; i < slotCount; i += 1) {
      const val = rawSlots[i];
      out[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
    }
  } else if (rawSlots && typeof rawSlots === 'object' && Array.isArray(rawSlots.slots)) {
    for (let i = 0; i < slotCount; i += 1) {
      const val = rawSlots.slots[i];
      out[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
    }
  }
  return out;
};

export function decomposeTicksToDurations(ticks, options = {}) {
  const targetTicks = Math.max(0, Math.round(Number(ticks) || 0));
  if (targetTicks <= 0) return [];

  const opts = options && typeof options === 'object' ? options : {};
  const allowDots = opts.allowDots !== false;
  const order = Array.isArray(opts.order) && opts.order.length > 0
    ? opts.order
    : REST_DURATION_ORDER;

  const candidates = [];
  for (const durId of order) {
    const normId = normalizeDurationId(durId, null);
    if (!normId || !DURATION_TICKS_MAP[normId]) continue;
    const baseTicks = DURATION_TICKS_MAP[normId];
    candidates.push({ duration: normId, dots: 0, ticks: baseTicks });
    if (allowDots) {
      const dottedTicks = Math.round(baseTicks * 1.5);
      if (dottedTicks > baseTicks) {
        candidates.push({ duration: normId, dots: 1, ticks: dottedTicks });
      }
      const doubleDottedTicks = Math.round(baseTicks * 1.75);
      if (doubleDottedTicks > dottedTicks) {
        candidates.push({ duration: normId, dots: 2, ticks: doubleDottedTicks });
      }
    }
  }

  candidates.sort((a, b) => b.ticks - a.ticks);

  const result = [];
  let remaining = targetTicks;
  let guard = 0;

  while (remaining > 0 && guard < 128) {
    guard += 1;
    const picked = candidates.find((c) => c.ticks <= remaining);
    if (picked) {
      result.push({ duration: picked.duration, dots: picked.dots, ticks: picked.ticks });
      remaining -= picked.ticks;
    } else {
      const fallbackDur = durationIdFromTicks(remaining);
      const fallbackTicks = Math.min(remaining, Math.max(1, noteToTicks({ duration: fallbackDur })));
      result.push({ duration: fallbackDur, dots: 0, ticks: fallbackTicks });
      remaining -= fallbackTicks;
    }
  }

  return result;
}

export function buildRestsForTicks(ticks, options = {}) {
  const parts = decomposeTicksToDurations(ticks, options);
  const opts = options && typeof options === 'object' ? options : {};
  return parts.map((part) => createRest(part.duration, {
    dots: part.dots,
    voice: opts.voice
  }));
}

export function splitNoteAtTick(note, splitTick, noteStartTick, options = {}) {
  if (!note || typeof note !== 'object') return [];
  const start = safeNonNegInt(noteStartTick, 0);
  const totalTicks = Math.max(0, safeInt(noteToTicks(note), 0));
  const end = start + totalTicks;
  const cut = safeInt(splitTick, start);

  if (totalTicks <= 0 || cut <= start || cut >= end) {
    return [cloneNoteItem(note)];
  }

  const firstTicks = cut - start;
  const secondTicks = end - cut;
  const opts = options && typeof options === 'object' ? options : {};
  const preserveTie = opts.preserveTie !== false;

  if (note.isRest) {
    const firstRests = buildRestsForTicks(firstTicks, { voice: note.voice });
    const secondRests = buildRestsForTicks(secondTicks, { voice: note.voice });
    return [...firstRests, ...secondRests];
  }

  const firstParts = decomposeTicksToDurations(firstTicks, { allowDots: opts.allowDots !== false });
  const secondParts = decomposeTicksToDurations(secondTicks, { allowDots: opts.allowDots !== false });

  const pieces = [];
  firstParts.forEach((part, idx) => {
    const isLastFirst = idx === firstParts.length - 1;
    pieces.push(cloneNoteItem(note, {
      id: undefined,
      duration: part.duration,
      dots: part.dots,
      tieStart: idx > 0 ? true : (preserveTie && Boolean(note.tieStart)),
      tieEnd: isLastFirst ? (preserveTie ? true : Boolean(note.tieEnd)) : true,
      lyric: idx === 0 ? (note.lyric || '') : ''
    }));
  });

  secondParts.forEach((part, idx) => {
    const isFirstSecond = idx === 0;
    const isLastSecond = idx === secondParts.length - 1;
    pieces.push(cloneNoteItem(note, {
      id: undefined,
      duration: part.duration,
      dots: part.dots,
      tieStart: isFirstSecond ? (preserveTie ? true : Boolean(note.tieStart)) : true,
      tieEnd: isLastSecond ? (preserveTie && Boolean(note.tieEnd)) : true,
      lyric: ''
    }));
  });

  return pieces;
}

export function splitNotesAcrossBarBoundaries(notes, timeSignature = '4/4', options = {}) {
  const list = Array.isArray(notes) ? notes : [];
  if (list.length === 0) return [];

  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const result = [];
  let cursorTick = 0;

  for (const rawNote of list) {
    if (!rawNote || typeof rawNote !== 'object') continue;
    const ticks = Math.max(0, safeInt(noteToTicks(rawNote), 0));
    if (ticks <= 0) {
      result.push(cloneNoteItem(rawNote));
      continue;
    }

    const noteStart = cursorTick;
    const noteEnd = noteStart + ticks;
    const firstBar = Math.floor(noteStart / ticksPerBar);
    const lastBar = Math.floor(Math.max(noteStart, noteEnd - 1) / ticksPerBar);

    if (firstBar === lastBar) {
      result.push(cloneNoteItem(rawNote));
      cursorTick = noteEnd;
      continue;
    }

    let currentPieces = [cloneNoteItem(rawNote)];
    let currentPieceStart = noteStart;

    for (let barIdx = firstBar; barIdx < lastBar; barIdx += 1) {
      const boundaryTick = (barIdx + 1) * ticksPerBar;
      const nextPieces = [];

      for (const piece of currentPieces) {
        const pieceTicks = Math.max(0, safeInt(noteToTicks(piece), 0));
        const pieceEnd = currentPieceStart + pieceTicks;
        if (boundaryTick > currentPieceStart && boundaryTick < pieceEnd) {
          const split = splitNoteAtTick(piece, boundaryTick, currentPieceStart, options);
          nextPieces.push(...split);
        } else {
          nextPieces.push(piece);
        }
        currentPieceStart += pieceTicks;
      }

      currentPieces = nextPieces;
      currentPieceStart = noteStart;
    }

    result.push(...currentPieces);
    cursorTick = noteEnd;
  }

  return result;
}

export function sliceNotesByBarRange(notes, startBar, endBar, timeSignature = '4/4', options = {}) {
  const list = Array.isArray(notes) ? notes : [];
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const opts = options && typeof options === 'object' ? options : {};
  const padIncomplete = opts.padIncomplete !== false;

  const safeStartBar = Math.max(0, safeInt(startBar, 0));
  const requestedEndBar = endBar === undefined || endBar === null
    ? Math.max(safeStartBar, getTotalBarsFromNotes(list, timeSignature) - 1)
    : Math.max(safeStartBar, safeInt(endBar, safeStartBar));

  const rangeStartTick = safeStartBar * ticksPerBar;
  const rangeEndTick = (requestedEndBar + 1) * ticksPerBar;
  const expectedRangeTicks = Math.max(0, rangeEndTick - rangeStartTick);

  const splitAll = splitNotesAcrossBarBoundaries(list, timeSignature, {
    preserveTie: opts.preserveTie !== false,
    allowDots: opts.allowDots !== false
  });

  const sliced = [];
  let cursorTick = 0;

  for (const item of splitAll) {
    const itemTicks = Math.max(0, safeInt(noteToTicks(item), 0));
    const itemStart = cursorTick;
    const itemEnd = itemStart + itemTicks;
    cursorTick = itemEnd;

    if (itemTicks <= 0) continue;
    if (itemEnd <= rangeStartTick || itemStart >= rangeEndTick) continue;

    const overlapStart = Math.max(itemStart, rangeStartTick);
    const overlapEnd = Math.min(itemEnd, rangeEndTick);
    const overlapTicks = overlapEnd - overlapStart;

    if (overlapTicks <= 0) continue;

    if (overlapTicks === itemTicks) {
      sliced.push(cloneNoteItem(item, {
        tieEnd: opts.trimBoundaryTies && overlapEnd === rangeEndTick ? false : item.tieEnd,
        tieStart: opts.trimBoundaryTies && overlapStart === rangeStartTick ? false : item.tieStart
      }));
    } else if (item.isRest) {
      sliced.push(...buildRestsForTicks(overlapTicks, { voice: item.voice }));
    } else {
      const parts = decomposeTicksToDurations(overlapTicks, { allowDots: opts.allowDots !== false });
      parts.forEach((part, idx) => {
        sliced.push(cloneNoteItem(item, {
          id: undefined,
          duration: part.duration,
          dots: part.dots,
          tieStart: idx === 0
            ? (opts.trimBoundaryTies && overlapStart === rangeStartTick ? false : Boolean(item.tieStart))
            : true,
          tieEnd: idx === parts.length - 1
            ? (opts.trimBoundaryTies && overlapEnd === rangeEndTick ? false : Boolean(item.tieEnd))
            : true,
          lyric: idx === 0 ? (item.lyric || '') : ''
        }));
      });
    }
  }

  if (padIncomplete) {
    const currentTicks = sliced.reduce((sum, n) => sum + Math.max(0, safeInt(noteToTicks(n), 0)), 0);
    if (currentTicks < expectedRangeTicks) {
      sliced.push(...buildRestsForTicks(expectedRangeTicks - currentTicks));
    }
  }

  return sliced;
}

export function getTotalBarsFromNotes(notes, timeSignature = '4/4') {
  const list = Array.isArray(notes) ? notes : [];
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const totalTicks = list.reduce((sum, n) => sum + Math.max(0, safeInt(noteToTicks(n), 0)), 0);
  if (totalTicks <= 0) return 0;
  return Math.max(1, Math.ceil(totalTicks / ticksPerBar));
}

export function getBarIndexAtTick(tick, timeSignature = '4/4') {
  const safeTick = safeNonNegInt(tick, 0);
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  return Math.floor(safeTick / ticksPerBar);
}

export function getBarTickRange(barIndex, timeSignature = '4/4') {
  const idx = Math.max(0, safeInt(barIndex, 0));
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const startTick = idx * ticksPerBar;
  return {
    barIndex: idx,
    startTick,
    endTick: startTick + ticksPerBar,
    ticksPerBar
  };
}

export function getBeatSlotAtTick(tick, timeSignature = '4/4') {
  const safeTick = safeNonNegInt(tick, 0);
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const beats = Math.max(1, safeInt(ts.beats, 4));
  const slotTicks = Math.max(1, Math.floor(ticksPerBar / beats));
  const barIndex = Math.floor(safeTick / ticksPerBar);
  const tickInBar = safeTick % ticksPerBar;
  const slotIndex = Math.min(beats - 1, Math.floor(tickInBar / slotTicks));
  const slotStartTick = barIndex * ticksPerBar + slotIndex * slotTicks;

  return {
    barIndex,
    slotIndex,
    tickInBar,
    slotTicks,
    slotStartTick,
    slotEndTick: slotStartTick + slotTicks
  };
}

export function groupNotesByMeasure(notes, timeSignature = '4/4', options = {}) {
  const list = Array.isArray(notes) ? notes : [];
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const opts = options && typeof options === 'object' ? options : {};
  const splitAcrossBars = opts.splitAcrossBars !== false;

  if (list.length === 0) return [];

  const workingNotes = splitAcrossBars
    ? splitNotesAcrossBarBoundaries(list, timeSignature, opts)
    : list.map((n) => cloneNoteItem(n));

  const measures = [];
  let currentBar = 0;
  let currentNotes = [];
  let currentTicks = 0;
  let cursorTick = 0;

  const finalizeBar = (barIdx, barNotes, usedTicks) => {
    const remainingTicks = Math.max(0, ticksPerBar - usedTicks);
    const finalizedNotes = [...barNotes];
    if (opts.padBars && remainingTicks > 0) {
      finalizedNotes.push(...buildRestsForTicks(remainingTicks));
    }
    return {
      barIndex: barIdx,
      barNumber: barIdx + 1,
      startTick: barIdx * ticksPerBar,
      endTick: (barIdx + 1) * ticksPerBar,
      ticksPerBar,
      usedTicks,
      remainingTicks,
      notes: finalizedNotes
    };
  };

  for (const item of workingNotes) {
    const itemTicks = Math.max(0, safeInt(noteToTicks(item), 0));
    const itemBar = Math.floor(cursorTick / ticksPerBar);

    while (currentBar < itemBar) {
      measures.push(finalizeBar(currentBar, currentNotes, currentTicks));
      currentBar += 1;
      currentNotes = [];
      currentTicks = 0;
    }

    currentNotes.push(item);
    currentTicks += itemTicks;
    cursorTick += itemTicks;

    if (currentTicks >= ticksPerBar) {
      measures.push(finalizeBar(currentBar, currentNotes, currentTicks));
      currentBar += 1;
      currentNotes = [];
      currentTicks = 0;
    }
  }

  if (currentNotes.length > 0 || measures.length === 0) {
    measures.push(finalizeBar(currentBar, currentNotes, currentTicks));
  }

  return measures;
}

export function flattenMeasuresToNotes(measures) {
  if (!Array.isArray(measures)) return [];
  const out = [];
  for (const measure of measures) {
    if (!measure) continue;
    const barNotes = Array.isArray(measure) ? measure : measure.notes;
    if (!Array.isArray(barNotes)) continue;
    for (const note of barNotes) {
      if (note && typeof note === 'object') {
        out.push(cloneNoteItem(note));
      }
    }
  }
  return out;
}

export function sliceMeasureChordsByBarRange(measureChords, startBar, endBar, timeSignature = '4/4', options = {}) {
  const safeMap = measureChords && typeof measureChords === 'object' ? measureChords : {};
  const ts = getTimeSignature(timeSignature);
  const slotCount = Math.max(1, safeInt(ts.beats, 4));
  const opts = options && typeof options === 'object' ? options : {};
  const transposeSemitones = safeInt(opts.transposeSemitones, 0);
  const preferFlat = opts.preferFlat;

  const keys = Object.keys(safeMap)
    .map((k) => Number(k))
    .filter((idx) => Number.isInteger(idx) && idx >= 0);
  const maxBar = keys.length > 0 ? Math.max(...keys) : 0;

  const safeStartBar = Math.max(0, safeInt(startBar, 0));
  const safeEndBar = endBar === undefined || endBar === null
    ? Math.max(safeStartBar, maxBar)
    : Math.max(safeStartBar, safeInt(endBar, safeStartBar));

  let carriedChord = null;
  if (opts.carryOverIncoming !== false && safeStartBar > 0) {
    for (let b = 0; b < safeStartBar; b += 1) {
      const slots = cloneBarSlots(safeMap[b], slotCount);
      for (let s = 0; s < slotCount; s += 1) {
        if (slots[s]) {
          carriedChord = slots[s];
        }
      }
    }
  }

  const nextChords = {};
  let hasAny = false;

  for (let barIdx = safeStartBar; barIdx <= safeEndBar; barIdx += 1) {
    const outBarIdx = barIdx - safeStartBar;
    const rawSlots = cloneBarSlots(safeMap[barIdx], slotCount);
    const outSlots = new Array(slotCount).fill(null);

    for (let slotIdx = 0; slotIdx < slotCount; slotIdx += 1) {
      let sym = rawSlots[slotIdx];
      if (!sym && barIdx === safeStartBar && slotIdx === 0 && carriedChord && opts.seedFirstSlotWithCarry) {
        sym = carriedChord;
      }
      if (sym) {
        outSlots[slotIdx] = transposeSemitones !== 0
          ? transposeChordSymbol(sym, transposeSemitones, preferFlat)
          : sym;
        hasAny = true;
      }
    }

    if (outSlots.some(Boolean)) {
      nextChords[outBarIdx] = outSlots;
    }
  }

  return hasAny ? nextChords : {};
}

export function shiftMeasureChords(measureChords, barOffset, timeSignature = '4/4', options = {}) {
  const safeMap = measureChords && typeof measureChords === 'object' ? measureChords : {};
  const ts = getTimeSignature(timeSignature);
  const slotCount = Math.max(1, safeInt(ts.beats, 4));
  const offset = safeInt(barOffset, 0);
  const opts = options && typeof options === 'object' ? options : {};
  const transposeSemitones = safeInt(opts.transposeSemitones, 0);
  const preferFlat = opts.preferFlat;

  const shifted = {};
  for (const [key, rawValue] of Object.entries(safeMap)) {
    const barIdx = Number(key);
    if (!Number.isInteger(barIdx)) continue;
    const nextBarIdx = barIdx + offset;
    if (nextBarIdx < 0) continue;

    const slots = cloneBarSlots(rawValue, slotCount).map((sym) => {
      if (!sym) return null;
      return transposeSemitones !== 0
        ? transposeChordSymbol(sym, transposeSemitones, preferFlat)
        : sym;
    });

    if (slots.some(Boolean)) {
      shifted[nextBarIdx] = slots;
    }
  }

  return shifted;
}

export function mergeMeasureChords(baseChords, incomingChords, startBar = 0, timeSignature = '4/4', options = {}) {
  const ts = getTimeSignature(timeSignature);
  const slotCount = Math.max(1, safeInt(ts.beats, 4));
  const opts = options && typeof options === 'object' ? options : {};
  const overwrite = opts.overwrite !== false;

  const merged = shiftMeasureChords(baseChords, 0, timeSignature);
  const shiftedIncoming = shiftMeasureChords(incomingChords, startBar, timeSignature, opts);

  for (const [key, incomingSlots] of Object.entries(shiftedIncoming)) {
    const barIdx = Number(key);
    if (!Number.isInteger(barIdx) || barIdx < 0) continue;
    const existingSlots = cloneBarSlots(merged[barIdx], slotCount);
    const nextSlots = new Array(slotCount).fill(null);

    for (let i = 0; i < slotCount; i += 1) {
      if (overwrite) {
        nextSlots[i] = incomingSlots[i] || existingSlots[i] || null;
      } else {
        nextSlots[i] = existingSlots[i] || incomingSlots[i] || null;
      }
    }

    if (nextSlots.some(Boolean)) {
      merged[barIdx] = nextSlots;
    } else {
      delete merged[barIdx];
    }
  }

  return merged;
}

export function transposeMeasureChords(measureChords, semitones = 0, timeSignature = '4/4', preferFlat = undefined) {
  const delta = safeInt(semitones, 0);
  if (delta === 0 && typeof preferFlat !== 'boolean') {
    return shiftMeasureChords(measureChords, 0, timeSignature);
  }
  return shiftMeasureChords(measureChords, 0, timeSignature, {
    transposeSemitones: delta,
    preferFlat
  });
}

export function mapLyricsToNotes(notes, lyrics, options = {}) {
  const noteList = Array.isArray(notes) ? notes : [];
  if (noteList.length === 0) return [];

  const opts = options && typeof options === 'object' ? options : {};
  const skipRests = opts.skipRests !== false;
  const clearMissing = Boolean(opts.clearMissing);

  const tokens = Array.isArray(lyrics)
    ? lyrics.map((item) => (item === null || item === undefined ? '' : String(item).trim()))
    : (typeof lyrics === 'string'
      ? lyrics.trim().split(/\s+/).filter(Boolean)
      : []);

  let lyricIdx = 0;
  return noteList.map((note) => {
    if (!note || typeof note !== 'object') return cloneNoteItem(note);
    if (skipRests && note.isRest) {
      return cloneNoteItem(note, { lyric: '' });
    }
    if (lyricIdx < tokens.length) {
      const token = tokens[lyricIdx];
      lyricIdx += 1;
      return cloneNoteItem(note, { lyric: token });
    }
    return cloneNoteItem(note, { lyric: clearMissing ? '' : (note.lyric || '') });
  });
}

export function extractLyricsFromNotes(notes, options = {}) {
  const noteList = Array.isArray(notes) ? notes : [];
  const opts = options && typeof options === 'object' ? options : {};
  const includeEmpty = Boolean(opts.includeEmpty);
  const skipRests = opts.skipRests !== false;

  const out = [];
  for (const note of noteList) {
    if (!note || typeof note !== 'object') continue;
    if (skipRests && note.isRest) continue;
    const text = typeof note.lyric === 'string' ? note.lyric.trim() : '';
    if (text || includeEmpty) {
      out.push(text);
    }
  }
  return out;
}

export function buildMeasureSummary(notes, measureChords = {}, timeSignature = '4/4', options = {}) {
  const noteList = Array.isArray(notes) ? notes : [];
  const ts = getTimeSignature(timeSignature);
  const ticksPerBar = Math.max(1, safeInt(ts.ticksPerBar, 960));
  const opts = options && typeof options === 'object' ? options : {};

  const bars = groupNotesByMeasure(noteList, timeSignature, {
    splitAcrossBars: opts.splitAcrossBars !== false,
    padBars: false
  });

  const safeChords = measureChords && typeof measureChords === 'object' ? measureChords : {};
  const chordBarIndices = Object.keys(safeChords)
    .map((k) => Number(k))
    .filter((idx) => Number.isInteger(idx) && idx >= 0 && cloneBarSlots(safeChords[idx], ts.beats).some(Boolean));
  const maxChordBar = chordBarIndices.length > 0 ? Math.max(...chordBarIndices) : -1;
  const totalBars = Math.max(bars.length, maxChordBar + 1);

  const summaryBars = [];
  for (let barIdx = 0; barIdx < totalBars; barIdx += 1) {
    const barInfo = bars[barIdx] || {
      barIndex: barIdx,
      barNumber: barIdx + 1,
      startTick: barIdx * ticksPerBar,
      endTick: (barIdx + 1) * ticksPerBar,
      ticksPerBar,
      usedTicks: 0,
      remainingTicks: ticksPerBar,
      notes: []
    };

    const pitchClasses = new Set();
    let noteCount = 0;
    let restCount = 0;

    for (const n of barInfo.notes) {
      if (!n || typeof n !== 'object') continue;
      if (n.isRest) {
        restCount += 1;
      } else {
        noteCount += 1;
        if (Number.isFinite(Number(n.midi))) {
          pitchClasses.add(normalizePitchClass(Number(n.midi)));
        }
      }
    }

    const slots = cloneBarSlots(safeChords[barIdx], ts.beats);
    summaryBars.push({
      barIndex: barIdx,
      barNumber: barIdx + 1,
      startTick: barInfo.startTick,
      endTick: barInfo.endTick,
      ticksPerBar,
      usedTicks: barInfo.usedTicks,
      remainingTicks: barInfo.remainingTicks,
      isComplete: barInfo.usedTicks === ticksPerBar,
      isOverflow: barInfo.usedTicks > ticksPerBar,
      noteCount,
      restCount,
      pitchClasses: Array.from(pitchClasses).sort((a, b) => a - b),
      chords: slots
    });
  }

  return {
    timeSignature: `${ts.beats}/${ts.beatType}`,
    ticksPerBar,
    totalBars,
    totalNotes: noteList.filter((n) => n && typeof n === 'object' && !n.isRest).length,
    totalRests: noteList.filter((n) => n && typeof n === 'object' && n.isRest).length,
    bars: summaryBars
  };
}
