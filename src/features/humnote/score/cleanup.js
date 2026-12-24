import {
  DEFAULT_TIME_SIGNATURE,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  createNoteEvent,
  createRestEvent,
  decomposeTicksToStandardDurations,
  getTotalTicks,
  noteToTicks,
  ticksToGlyphSpec,
  updateNoteEvent
} from './noteModel.js';
import {
  findTripletGroups,
  getTicksPerBar
} from './measureUtils.js';

export const DEFAULT_MIN_NOTE_TICKS = Math.max(1, Math.round(TICKS_PER_QUARTER * 0.25));
export const DEFAULT_MIN_REST_TICKS = Math.max(1, Math.round(TICKS_PER_QUARTER * 0.25));
export const CLEANUP_STRATEGIES = Object.freeze(['merge', 'rest', 'remove']);

const safeNoteList = (notes) => (Array.isArray(notes) ? notes : []);

const cloneList = (notes) => safeNoteList(notes).map((note, index) => (
  note && typeof note === 'object' ? createNoteEvent(note, { index }) : createRestEvent(1, { index })
));

const resolveThresholdTicks = (value, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return fallback;
  return Math.round(numeric);
};

const resolveStrategy = (value, fallback = 'merge') => (
  CLEANUP_STRATEGIES.includes(value) ? value : fallback
);

const resolveTicksPerBar = (timeSignature) => {
  const value = getTicksPerBar(timeSignature || DEFAULT_TIME_SIGNATURE);
  return Number.isFinite(value) && value > 0 ? value : TICKS_PER_QUARTER * 4;
};

const isSameBar = (tickA, tickB, ticksPerBar) => (
  Math.floor(Math.max(0, tickA) / ticksPerBar) === Math.floor(Math.max(0, tickB) / ticksPerBar)
);

const resolveThresholdFromOptions = (options, tickKey, beatKey, fallback) => {
  if (options && options[tickKey] !== undefined) {
    return resolveThresholdTicks(options[tickKey], fallback);
  }
  if (options && options.thresholdTicks !== undefined) {
    return resolveThresholdTicks(options.thresholdTicks, fallback);
  }
  if (options && options[beatKey] !== undefined) {
    const beats = Number(options[beatKey]);
    if (Number.isFinite(beats) && beats >= 0) {
      return Math.round(beats * TICKS_PER_QUARTER);
    }
  }
  if (options && options.thresholdBeats !== undefined) {
    const beats = Number(options.thresholdBeats);
    if (Number.isFinite(beats) && beats >= 0) {
      return Math.round(beats * TICKS_PER_QUARTER);
    }
  }
  return fallback;
};

const buildProtectedTripletSet = (notes, protectTriplets) => {
  const protectedSet = new Set();
  if (!protectTriplets || !Array.isArray(notes) || notes.length === 0) {
    return protectedSet;
  }
  const groups = findTripletGroups(notes);
  groups.forEach((group) => {
    if (!group || !group.isComplete || !Array.isArray(group.indices)) return;
    group.indices.forEach((idx) => protectedSet.add(idx));
  });
  return protectedSet;
};

const resolvePartTicks = (totalTicks, isTriplet, splitCompound, minDecomposeTicks) => {
  const safeTicks = Math.max(1, Math.round(Number(totalTicks) || 1));
  if (!splitCompound) return [safeTicks];
  const parts = decomposeTicksToStandardDurations(safeTicks, Boolean(isTriplet));
  if (parts.length <= 1) return [safeTicks];
  if (minDecomposeTicks > 0 && parts.some((part) => part < minDecomposeTicks)) {
    return [safeTicks];
  }
  return parts;
};

const buildEventsFromTicks = (template, totalTicks, options = {}) => {
  const isRest = Boolean(options.isRest ?? (template && template.isRest));
  const isTriplet = Boolean(options.triplet ?? (template && template.triplet));
  const splitCompound = options.splitCompoundDurations !== false;
  const minDecomposeTicks = resolveThresholdTicks(options.minDecomposeTicks, 3);
  const repeatStart = Boolean(options.repeatStart);
  const repeatEnd = Boolean(options.repeatEnd);
  const tieToNext = isRest ? false : Boolean(options.tieToNext);
  const parts = resolvePartTicks(totalTicks, isTriplet, splitCompound, minDecomposeTicks);
  const keepId = options.keepId !== false && Boolean(template && template.id);

  return parts.map((partTicks, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === parts.length - 1;
    const spec = ticksToGlyphSpec(partTicks, isTriplet);
    if (isRest) {
      return createRestEvent(spec.baseBeats, {
        id: isFirst && keepId ? template.id : undefined,
        dotted: spec.dotted,
        triplet: spec.triplet,
        ticks: partTicks,
        repeatStart: isFirst ? repeatStart : false,
        repeatEnd: isLast ? repeatEnd : false,
        regenerateId: !isFirst || !keepId,
        index: idx
      });
    }
    return createNoteEvent({
      id: isFirst && keepId ? template.id : undefined,
      midi: template.midi,
      isRest: false,
      baseBeats: spec.baseBeats,
      dotted: spec.dotted,
      triplet: spec.triplet,
      ticks: partTicks,
      preferFlat: Boolean(template.preferFlat),
      tieToNext: isLast ? tieToNext : true,
      repeatStart: isFirst ? repeatStart : false,
      repeatEnd: isLast ? repeatEnd : false
    }, {
      regenerateId: !isFirst || !keepId,
      index: idx
    });
  });
};

const applyRepeatFlagsToNote = (note, addStart, addEnd) => {
  if (!addStart && !addEnd) return note;
  const nextStart = Boolean(note.repeatStart || addStart);
  const nextEnd = Boolean(note.repeatEnd || addEnd);
  if (nextStart === Boolean(note.repeatStart) && nextEnd === Boolean(note.repeatEnd)) {
    return note;
  }
  return updateNoteEvent(note, {
    repeatStart: nextStart,
    repeatEnd: nextEnd
  });
};

const createEmptyForwardState = () => ({
  ticks: 0,
  repeatStart: false,
  repeatEnd: false
});

const flushForwardAsRests = (result, forward, splitCompound, minDecomposeTicks) => {
  if (forward.ticks <= 0) return;
  const rests = buildEventsFromTicks(null, forward.ticks, {
    isRest: true,
    triplet: false,
    splitCompoundDurations: splitCompound,
    minDecomposeTicks,
    repeatStart: forward.repeatStart,
    repeatEnd: forward.repeatEnd,
    keepId: false
  });
  rests.forEach((rest) => result.push(rest));
  forward.ticks = 0;
  forward.repeatStart = false;
  forward.repeatEnd = false;
};

const buildResultObject = (notes, beforeNotes, stats = {}) => {
  const beforeTicks = getTotalTicks(beforeNotes);
  const afterTicks = getTotalTicks(notes);
  return {
    notes,
    beforeCount: beforeNotes.length,
    afterCount: notes.length,
    beforeTicks,
    afterTicks,
    removedCount: Math.max(0, Number(stats.removedCount) || 0),
    mergedCount: Math.max(0, Number(stats.mergedCount) || 0),
    convertedToRestCount: Math.max(0, Number(stats.convertedToRestCount) || 0),
    restMergedCount: Math.max(0, Number(stats.restMergedCount) || 0),
    tiedMergedCount: Math.max(0, Number(stats.tiedMergedCount) || 0),
    trimmedRestCount: Math.max(0, Number(stats.trimmedRestCount) || 0),
    orphanTiesCleared: Math.max(0, Number(stats.orphanTiesCleared) || 0),
    changed: Boolean(stats.changed)
  };
};

export function isShortNote(note, thresholdTicks = DEFAULT_MIN_NOTE_TICKS, inclusive = false) {
  if (!note || typeof note !== 'object' || note.isRest) return false;
  const limit = resolveThresholdTicks(thresholdTicks, DEFAULT_MIN_NOTE_TICKS);
  if (limit <= 0) return false;
  const ticks = noteToTicks(note);
  return inclusive ? ticks <= limit : ticks < limit;
}

export function isShortRest(note, thresholdTicks = DEFAULT_MIN_REST_TICKS, inclusive = false) {
  if (!note || typeof note !== 'object' || !note.isRest) return false;
  const limit = resolveThresholdTicks(thresholdTicks, DEFAULT_MIN_REST_TICKS);
  if (limit <= 0) return false;
  const ticks = noteToTicks(note);
  return inclusive ? ticks <= limit : ticks < limit;
}

export function removeOrphanTies(notes) {
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length === 0) {
    return buildResultObject([], beforeNotes);
  }
  let cleared = 0;
  const result = beforeNotes.map((note, idx) => {
    if (!note.tieToNext) return note;
    const next = idx + 1 < beforeNotes.length ? beforeNotes[idx + 1] : null;
    const validTie = Boolean(
      !note.isRest &&
      next &&
      !next.isRest &&
      next.midi === note.midi
    );
    if (validTie) return note;
    cleared += 1;
    return updateNoteEvent(note, { tieToNext: false });
  });
  return buildResultObject(result, beforeNotes, {
    orphanTiesCleared: cleared,
    changed: cleared > 0
  });
}

export function mergeConsecutiveRests(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length <= 1) {
    return buildResultObject(beforeNotes, beforeNotes);
  }

  const respectBarlines = opts.respectBarlines !== false;
  const ticksPerBar = resolveTicksPerBar(opts.timeSignature);
  const splitCompound = opts.splitCompoundDurations !== false;
  const minDecomposeTicks = resolveThresholdTicks(opts.minDecomposeTicks, 3);
  const protectTriplets = opts.protectTriplets !== false;
  const protectedSet = buildProtectedTripletSet(beforeNotes, protectTriplets);

  const result = [];
  let restMergedCount = 0;
  let cursor = 0;
  let i = 0;

  while (i < beforeNotes.length) {
    const cur = beforeNotes[i];
    const curTicks = noteToTicks(cur);

    if (!cur.isRest || protectedSet.has(i)) {
      result.push(cur);
      cursor += curTicks;
      i += 1;
      continue;
    }

    const run = [cur];
    let runTicks = curTicks;
    let runCursor = cursor + curTicks;
    let j = i + 1;

    while (j < beforeNotes.length) {
      const next = beforeNotes[j];
      const nextTicks = noteToTicks(next);
      if (!next.isRest || protectedSet.has(j)) break;
      if (respectBarlines && runCursor % ticksPerBar === 0) break;
      run.push(next);
      runTicks += nextTicks;
      runCursor += nextTicks;
      j += 1;
    }

    if (run.length === 1) {
      result.push(cur);
      cursor = runCursor;
      i = j;
      continue;
    }

    const allTriplet = run.every((item) => Boolean(item.triplet));
    const merged = buildEventsFromTicks(run[0], runTicks, {
      isRest: true,
      triplet: allTriplet,
      splitCompoundDurations: splitCompound,
      minDecomposeTicks,
      repeatStart: run.some((item) => Boolean(item.repeatStart)),
      repeatEnd: run.some((item) => Boolean(item.repeatEnd)),
      keepId: true
    });

    if (merged.length < run.length) {
      merged.forEach((item) => result.push(item));
      restMergedCount += run.length - merged.length;
    } else {
      run.forEach((item) => result.push(item));
    }

    cursor = runCursor;
    i = j;
  }

  return buildResultObject(result, beforeNotes, {
    restMergedCount,
    changed: restMergedCount > 0
  });
}

export function mergeTiedSamePitch(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length <= 1) {
    return buildResultObject(beforeNotes, beforeNotes);
  }

  const respectBarlines = opts.respectBarlines !== false;
  const ticksPerBar = resolveTicksPerBar(opts.timeSignature);
  const splitCompound = opts.splitCompoundDurations !== false;
  const minDecomposeTicks = resolveThresholdTicks(opts.minDecomposeTicks, 3);
  const protectTriplets = opts.protectTriplets !== false;
  const protectedSet = buildProtectedTripletSet(beforeNotes, protectTriplets);

  const result = [];
  let tiedMergedCount = 0;
  let cursor = 0;
  let i = 0;

  while (i < beforeNotes.length) {
    const cur = beforeNotes[i];
    const curTicks = noteToTicks(cur);

    if (cur.isRest || !cur.tieToNext || protectedSet.has(i)) {
      result.push(cur);
      cursor += curTicks;
      i += 1;
      continue;
    }

    const run = [cur];
    let runTicks = curTicks;
    let runCursor = cursor + curTicks;
    let j = i + 1;

    while (j < beforeNotes.length) {
      const prev = run[run.length - 1];
      const next = beforeNotes[j];
      const nextTicks = noteToTicks(next);
      if (
        !prev.tieToNext ||
        next.isRest ||
        next.midi !== cur.midi ||
        protectedSet.has(j)
      ) {
        break;
      }
      if (respectBarlines && runCursor % ticksPerBar === 0) break;
      run.push(next);
      runTicks += nextTicks;
      runCursor += nextTicks;
      j += 1;
    }

    if (run.length === 1) {
      result.push(cur);
      cursor = runCursor;
      i = j;
      continue;
    }

    const last = run[run.length - 1];
    const allTriplet = run.every((item) => Boolean(item.triplet));
    const merged = buildEventsFromTicks(run[0], runTicks, {
      isRest: false,
      triplet: allTriplet,
      splitCompoundDurations: splitCompound,
      minDecomposeTicks,
      tieToNext: Boolean(last.tieToNext),
      repeatStart: run.some((item) => Boolean(item.repeatStart)),
      repeatEnd: run.some((item) => Boolean(item.repeatEnd)),
      keepId: true
    });

    if (merged.length < run.length) {
      merged.forEach((item) => result.push(item));
      tiedMergedCount += run.length - merged.length;
    } else {
      run.forEach((item) => result.push(item));
    }

    cursor = runCursor;
    i = j;
  }

  return buildResultObject(result, beforeNotes, {
    tiedMergedCount,
    changed: tiedMergedCount > 0
  });
}

export function trimEdgeRests(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length === 0) {
    return buildResultObject([], beforeNotes);
  }

  const trimLeading = opts.trimLeading !== false;
  const trimTrailing = opts.trimTrailing !== false;
  const preserveRepeatBars = opts.preserveRepeatBars !== false;

  let start = 0;
  let end = beforeNotes.length;
  let carriedStart = false;
  let carriedEnd = false;

  if (trimLeading) {
    while (start < end && beforeNotes[start].isRest) {
      if (preserveRepeatBars && (beforeNotes[start].repeatStart || beforeNotes[start].repeatEnd)) {
        break;
      }
      carriedStart = carriedStart || Boolean(beforeNotes[start].repeatStart);
      start += 1;
    }
  }

  if (trimTrailing) {
    while (end > start && beforeNotes[end - 1].isRest) {
      if (preserveRepeatBars && (beforeNotes[end - 1].repeatStart || beforeNotes[end - 1].repeatEnd)) {
        break;
      }
      carriedEnd = carriedEnd || Boolean(beforeNotes[end - 1].repeatEnd);
      end -= 1;
    }
  }

  const trimmedCount = start + (beforeNotes.length - end);
  if (trimmedCount === 0) {
    return buildResultObject(beforeNotes, beforeNotes);
  }

  const sliced = beforeNotes.slice(start, end);
  if (sliced.length > 0 && carriedStart) {
    sliced[0] = applyRepeatFlagsToNote(sliced[0], true, false);
  }
  if (sliced.length > 0 && carriedEnd) {
    sliced[sliced.length - 1] = applyRepeatFlagsToNote(sliced[sliced.length - 1], false, true);
  }

  return buildResultObject(sliced, beforeNotes, {
    trimmedRestCount: trimmedCount,
    changed: true
  });
}

const canForwardAbsorbShortNote = (notes, startIdx, startTick, pendingTicks, thresholdTicks, inclusive, respectBarlines, ticksPerBar, maxMergeTicks, protectedSet) => {
  let scanTick = startTick;
  let accumulated = pendingTicks;
  for (let j = startIdx; j < notes.length; j += 1) {
    const candidate = notes[j];
    const candTicks = noteToTicks(candidate);
    if (respectBarlines && !isSameBar(startTick, scanTick, ticksPerBar)) {
      return false;
    }
    if (candidate.isRest) {
      return false;
    }
    const candIsShort = !protectedSet.has(j) && isShortNote(candidate, thresholdTicks, inclusive);
    if (candIsShort) {
      accumulated += candTicks;
      if (accumulated > maxMergeTicks) return false;
      scanTick += candTicks;
      continue;
    }
    return accumulated + candTicks <= maxMergeTicks;
  }
  return false;
};

export function cleanupShortNotes(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length === 0) {
    return buildResultObject([], beforeNotes);
  }

  const minNoteTicks = resolveThresholdFromOptions(opts, 'minNoteTicks', 'minNoteBeats', DEFAULT_MIN_NOTE_TICKS);
  if (minNoteTicks <= 0) {
    return buildResultObject(beforeNotes, beforeNotes);
  }

  const inclusive = Boolean(opts.inclusive);
  const strategy = resolveStrategy(opts.strategy, 'merge');
  const respectBarlines = opts.respectBarlines !== false;
  const ticksPerBar = resolveTicksPerBar(opts.timeSignature);
  const maxMergeTicks = resolveThresholdTicks(opts.maxMergeTicks, ticksPerBar);
  const splitCompound = opts.splitCompoundDurations !== false;
  const minDecomposeTicks = inclusive ? minNoteTicks + 1 : minNoteTicks;
  const protectTriplets = opts.protectTriplets !== false;
  const protectedSet = buildProtectedTripletSet(beforeNotes, protectTriplets);
  const mergeRestsAfter = opts.mergeRests !== false;

  const result = [];
  const pendingForward = createEmptyForwardState();
  let removedCount = 0;
  let mergedCount = 0;
  let convertedToRestCount = 0;
  let cursor = 0;

  for (let i = 0; i < beforeNotes.length; i += 1) {
    const cur = beforeNotes[i];
    const curTicks = noteToTicks(cur);
    const curIsTiny = !cur.isRest && !protectedSet.has(i) && isShortNote(cur, minNoteTicks, inclusive);

    if (!curIsTiny) {
      if (pendingForward.ticks > 0) {
        if (!cur.isRest && (!respectBarlines || isSameBar(cursor - pendingForward.ticks, cursor, ticksPerBar))) {
          const combinedTicks = curTicks + pendingForward.ticks;
          const expanded = buildEventsFromTicks(cur, combinedTicks, {
            isRest: false,
            triplet: Boolean(cur.triplet),
            splitCompoundDurations: splitCompound,
            minDecomposeTicks,
            tieToNext: Boolean(cur.tieToNext),
            repeatStart: Boolean(pendingForward.repeatStart || cur.repeatStart),
            repeatEnd: Boolean(pendingForward.repeatEnd || cur.repeatEnd),
            keepId: true
          });
          expanded.forEach((item) => result.push(item));
          pendingForward.ticks = 0;
          pendingForward.repeatStart = false;
          pendingForward.repeatEnd = false;
          cursor += curTicks;
          continue;
        }
        if (strategy === 'merge') {
          flushForwardAsRests(result, pendingForward, splitCompound, minDecomposeTicks);
        } else {
          if (pendingForward.repeatStart || pendingForward.repeatEnd) {
            result.push(applyRepeatFlagsToNote(cur, pendingForward.repeatStart, pendingForward.repeatEnd));
            pendingForward.ticks = 0;
            pendingForward.repeatStart = false;
            pendingForward.repeatEnd = false;
            cursor += curTicks;
            continue;
          }
          pendingForward.ticks = 0;
        }
      }
      result.push(cur);
      cursor += curTicks;
      continue;
    }

    if (strategy === 'remove') {
      removedCount += 1;
      const hasNext = i + 1 < beforeNotes.length;
      if (cur.repeatStart) {
        if (hasNext) {
          pendingForward.repeatStart = true;
        } else if (result.length > 0) {
          result[result.length - 1] = applyRepeatFlagsToNote(result[result.length - 1], true, false);
        }
      }
      if (cur.repeatEnd) {
        if (result.length > 0) {
          result[result.length - 1] = applyRepeatFlagsToNote(result[result.length - 1], false, true);
        } else if (hasNext) {
          pendingForward.repeatEnd = true;
        }
      }
      cursor += curTicks;
      continue;
    }

    if (strategy === 'rest') {
      const rest = buildEventsFromTicks(cur, curTicks, {
        isRest: true,
        triplet: Boolean(cur.triplet),
        splitCompoundDurations: false,
        repeatStart: Boolean(cur.repeatStart),
        repeatEnd: Boolean(cur.repeatEnd),
        keepId: true
      })[0];
      result.push(rest);
      convertedToRestCount += 1;
      cursor += curTicks;
      continue;
    }

    const prev = result.length > 0 ? result[result.length - 1] : null;
    const prevTicks = prev ? noteToTicks(prev) : 0;
    const prevStart = cursor - pendingForward.ticks - prevTicks;
    const canBackward = Boolean(
      pendingForward.ticks === 0 &&
      prev &&
      !prev.isRest &&
      (!respectBarlines || isSameBar(prevStart, cursor, ticksPerBar)) &&
      prevTicks + curTicks <= maxMergeTicks
    );

    if (canBackward) {
      result.pop();
      const combinedTicks = prevTicks + curTicks;
      const tieOut = Boolean(prev.tieToNext || (prev.midi === cur.midi && cur.tieToNext));
      const expanded = buildEventsFromTicks(prev, combinedTicks, {
        isRest: false,
        triplet: Boolean(prev.triplet && cur.triplet),
        splitCompoundDurations: splitCompound,
        minDecomposeTicks,
        tieToNext: tieOut,
        repeatStart: Boolean(prev.repeatStart || cur.repeatStart),
        repeatEnd: Boolean(prev.repeatEnd || cur.repeatEnd),
        keepId: true
      });
      expanded.forEach((item) => result.push(item));
      mergedCount += 1;
      cursor += curTicks;
      continue;
    }

    const canForward = canForwardAbsorbShortNote(
      beforeNotes,
      i + 1,
      cursor,
      pendingForward.ticks + curTicks,
      minNoteTicks,
      inclusive,
      respectBarlines,
      ticksPerBar,
      maxMergeTicks,
      protectedSet
    );

    if (canForward) {
      pendingForward.ticks += curTicks;
      pendingForward.repeatStart = pendingForward.repeatStart || Boolean(cur.repeatStart);
      pendingForward.repeatEnd = pendingForward.repeatEnd || Boolean(cur.repeatEnd);
      mergedCount += 1;
      cursor += curTicks;
      continue;
    }

    if (pendingForward.ticks > 0) {
      flushForwardAsRests(result, pendingForward, splitCompound, minDecomposeTicks);
    }

    const fallbackRest = buildEventsFromTicks(cur, curTicks, {
      isRest: true,
      triplet: Boolean(cur.triplet),
      splitCompoundDurations: false,
      repeatStart: Boolean(cur.repeatStart),
      repeatEnd: Boolean(cur.repeatEnd),
      keepId: true
    })[0];
    result.push(fallbackRest);
    convertedToRestCount += 1;
    cursor += curTicks;
  }

  if (pendingForward.ticks > 0) {
    if (strategy === 'merge') {
      flushForwardAsRests(result, pendingForward, splitCompound, minDecomposeTicks);
    } else if (result.length > 0 && (pendingForward.repeatStart || pendingForward.repeatEnd)) {
      result[result.length - 1] = applyRepeatFlagsToNote(
        result[result.length - 1],
        pendingForward.repeatStart,
        pendingForward.repeatEnd
      );
    }
  }

  let finalNotes = result;
  let restMergedCount = 0;
  let orphanTiesCleared = 0;

  const hadEdits = removedCount > 0 || mergedCount > 0 || convertedToRestCount > 0;
  if (hadEdits && mergeRestsAfter) {
    const restPass = mergeConsecutiveRests(finalNotes, {
      respectBarlines,
      timeSignature: opts.timeSignature,
      splitCompoundDurations: splitCompound,
      minDecomposeTicks: Math.max(3, minDecomposeTicks),
      protectTriplets
    });
    finalNotes = restPass.notes;
    restMergedCount = restPass.restMergedCount;
  }

  if (hadEdits && opts.cleanOrphanTies !== false) {
    const tiePass = removeOrphanTies(finalNotes);
    finalNotes = tiePass.notes;
    orphanTiesCleared = tiePass.orphanTiesCleared;
  }

  return buildResultObject(finalNotes, beforeNotes, {
    removedCount,
    mergedCount,
    convertedToRestCount,
    restMergedCount,
    orphanTiesCleared,
    changed: hadEdits || restMergedCount > 0 || orphanTiesCleared > 0
  });
}

export function cleanupShortRests(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length === 0) {
    return buildResultObject([], beforeNotes);
  }

  const minRestTicks = resolveThresholdFromOptions(opts, 'minRestTicks', 'minRestBeats', DEFAULT_MIN_REST_TICKS);
  if (minRestTicks <= 0) {
    return buildResultObject(beforeNotes, beforeNotes);
  }

  const inclusive = Boolean(opts.inclusive);
  const strategy = opts.strategy === 'remove' ? 'remove' : 'merge';
  const absorbIntoNotes = opts.absorbIntoNotes !== false;
  const respectBarlines = opts.respectBarlines !== false;
  const ticksPerBar = resolveTicksPerBar(opts.timeSignature);
  const maxMergeTicks = resolveThresholdTicks(opts.maxMergeTicks, ticksPerBar);
  const splitCompound = opts.splitCompoundDurations !== false;
  const minDecomposeTicks = inclusive ? minRestTicks + 1 : minRestTicks;
  const protectTriplets = opts.protectTriplets !== false;
  const protectedSet = buildProtectedTripletSet(beforeNotes, protectTriplets);

  const result = [];
  const pendingForward = createEmptyForwardState();
  let removedCount = 0;
  let mergedCount = 0;
  let cursor = 0;

  for (let i = 0; i < beforeNotes.length; i += 1) {
    const cur = beforeNotes[i];
    const curTicks = noteToTicks(cur);
    const curIsTinyRest = cur.isRest && !protectedSet.has(i) && isShortRest(cur, minRestTicks, inclusive);

    if (!curIsTinyRest) {
      if (pendingForward.ticks > 0) {
        const canAttach = (
          strategy === 'merge' &&
          (!cur.isRest ? absorbIntoNotes : true) &&
          (!respectBarlines || isSameBar(cursor - pendingForward.ticks, cursor, ticksPerBar)) &&
          curTicks + pendingForward.ticks <= maxMergeTicks
        );
        if (canAttach) {
          const expanded = buildEventsFromTicks(cur, curTicks + pendingForward.ticks, {
            isRest: Boolean(cur.isRest),
            triplet: Boolean(cur.triplet),
            splitCompoundDurations: splitCompound,
            minDecomposeTicks,
            tieToNext: Boolean(cur.tieToNext),
            repeatStart: Boolean(pendingForward.repeatStart || cur.repeatStart),
            repeatEnd: Boolean(pendingForward.repeatEnd || cur.repeatEnd),
            keepId: true
          });
          expanded.forEach((item) => result.push(item));
          pendingForward.ticks = 0;
          pendingForward.repeatStart = false;
          pendingForward.repeatEnd = false;
          cursor += curTicks;
          continue;
        }
        if (strategy === 'merge') {
          flushForwardAsRests(result, pendingForward, splitCompound, minDecomposeTicks);
        } else {
          result.push(applyRepeatFlagsToNote(cur, pendingForward.repeatStart, pendingForward.repeatEnd));
          pendingForward.ticks = 0;
          pendingForward.repeatStart = false;
          pendingForward.repeatEnd = false;
          cursor += curTicks;
          continue;
        }
      }
      result.push(cur);
      cursor += curTicks;
      continue;
    }

    if (strategy === 'remove') {
      removedCount += 1;
      const hasNext = i + 1 < beforeNotes.length;
      if (cur.repeatStart) {
        if (hasNext) {
          pendingForward.repeatStart = true;
        } else if (result.length > 0) {
          result[result.length - 1] = applyRepeatFlagsToNote(result[result.length - 1], true, false);
        }
      }
      if (cur.repeatEnd) {
        if (result.length > 0) {
          result[result.length - 1] = applyRepeatFlagsToNote(result[result.length - 1], false, true);
        } else if (hasNext) {
          pendingForward.repeatEnd = true;
        }
      }
      cursor += curTicks;
      continue;
    }

    const prev = result.length > 0 ? result[result.length - 1] : null;
    const prevTicks = prev ? noteToTicks(prev) : 0;
    const prevStart = cursor - pendingForward.ticks - prevTicks;
    const prevSameBar = !respectBarlines || isSameBar(prevStart, cursor, ticksPerBar);
    const canBackwardRest = Boolean(
      pendingForward.ticks === 0 &&
      prev &&
      prev.isRest &&
      prevSameBar &&
      prevTicks + curTicks <= maxMergeTicks
    );
    const next = i + 1 < beforeNotes.length ? beforeNotes[i + 1] : null;
    const nextSameBar = Boolean(next && (!respectBarlines || isSameBar(cursor, cursor + curTicks, ticksPerBar)));
    const canForwardRest = Boolean(
      next &&
      next.isRest &&
      nextSameBar &&
      noteToTicks(next) + pendingForward.ticks + curTicks <= maxMergeTicks
    );
    const canBackwardNote = Boolean(
      pendingForward.ticks === 0 &&
      absorbIntoNotes &&
      prev &&
      !prev.isRest &&
      prevSameBar &&
      prevTicks + curTicks <= maxMergeTicks
    );
    const canForwardNote = Boolean(
      absorbIntoNotes &&
      next &&
      !next.isRest &&
      nextSameBar &&
      noteToTicks(next) + pendingForward.ticks + curTicks <= maxMergeTicks
    );

    if (canBackwardRest || (!canForwardRest && canBackwardNote)) {
      result.pop();
      const expanded = buildEventsFromTicks(prev, prevTicks + curTicks, {
        isRest: Boolean(prev.isRest),
        triplet: Boolean(prev.triplet && cur.triplet),
        splitCompoundDurations: splitCompound,
        minDecomposeTicks,
        tieToNext: prev.isRest ? false : Boolean(prev.tieToNext),
        repeatStart: Boolean(prev.repeatStart || cur.repeatStart),
        repeatEnd: Boolean(prev.repeatEnd || cur.repeatEnd),
        keepId: true
      });
      expanded.forEach((item) => result.push(item));
      mergedCount += 1;
      cursor += curTicks;
      continue;
    }

    if (canForwardRest || canForwardNote) {
      pendingForward.ticks += curTicks;
      pendingForward.repeatStart = pendingForward.repeatStart || Boolean(cur.repeatStart);
      pendingForward.repeatEnd = pendingForward.repeatEnd || Boolean(cur.repeatEnd);
      mergedCount += 1;
      cursor += curTicks;
      continue;
    }

    result.push(cur);
    cursor += curTicks;
  }

  if (pendingForward.ticks > 0) {
    if (strategy === 'merge') {
      flushForwardAsRests(result, pendingForward, splitCompound, minDecomposeTicks);
    } else if (result.length > 0 && (pendingForward.repeatStart || pendingForward.repeatEnd)) {
      result[result.length - 1] = applyRepeatFlagsToNote(
        result[result.length - 1],
        pendingForward.repeatStart,
        pendingForward.repeatEnd
      );
    }
  }

  const changed = removedCount > 0 || mergedCount > 0;
  return buildResultObject(result, beforeNotes, {
    removedCount,
    mergedCount,
    changed
  });
}

export function cleanupScore(notes, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const beforeNotes = cloneList(notes);
  if (beforeNotes.length === 0) {
    return buildResultObject([], beforeNotes);
  }

  let current = beforeNotes;
  let removedCount = 0;
  let mergedCount = 0;
  let convertedToRestCount = 0;
  let restMergedCount = 0;
  let tiedMergedCount = 0;
  let trimmedRestCount = 0;
  let orphanTiesCleared = 0;

  if (opts.mergeTiedNotes) {
    const tieMerge = mergeTiedSamePitch(current, opts);
    current = tieMerge.notes;
    tiedMergedCount += tieMerge.tiedMergedCount;
  }

  if (opts.trimLeadingRests || opts.trimTrailingRests) {
    const trim = trimEdgeRests(current, {
      trimLeading: Boolean(opts.trimLeadingRests),
      trimTrailing: Boolean(opts.trimTrailingRests),
      preserveRepeatBars: opts.preserveRepeatBars !== false
    });
    current = trim.notes;
    trimmedRestCount += trim.trimmedRestCount;
  }

  if (opts.cleanShortNotes !== false) {
    const notePass = cleanupShortNotes(current, {
      ...opts,
      mergeRests: false,
      cleanOrphanTies: false
    });
    current = notePass.notes;
    removedCount += notePass.removedCount;
    mergedCount += notePass.mergedCount;
    convertedToRestCount += notePass.convertedToRestCount;
  }

  if (opts.cleanShortRests) {
    const restCleanupPass = cleanupShortRests(current, opts);
    current = restCleanupPass.notes;
    removedCount += restCleanupPass.removedCount;
    mergedCount += restCleanupPass.mergedCount;
  }

  if (opts.mergeRests !== false) {
    const restPass = mergeConsecutiveRests(current, opts);
    current = restPass.notes;
    restMergedCount += restPass.restMergedCount;
  }

  if (opts.cleanOrphanTies !== false) {
    const orphanPass = removeOrphanTies(current);
    current = orphanPass.notes;
    orphanTiesCleared += orphanPass.orphanTiesCleared;
  }

  const changed = (
    removedCount > 0 ||
    mergedCount > 0 ||
    convertedToRestCount > 0 ||
    restMergedCount > 0 ||
    tiedMergedCount > 0 ||
    trimmedRestCount > 0 ||
    orphanTiesCleared > 0
  );

  return buildResultObject(current, beforeNotes, {
    removedCount,
    mergedCount,
    convertedToRestCount,
    restMergedCount,
    tiedMergedCount,
    trimmedRestCount,
    orphanTiesCleared,
    changed
  });
}

export default cleanupScore;
