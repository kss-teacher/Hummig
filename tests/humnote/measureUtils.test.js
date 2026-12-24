import { describe, expect, it, vi } from 'vitest';
import {
  MIDI_MAX,
  MIDI_MIN,
  TICKS_PER_QUARTER
} from '../../src/shared/core/constants.js';
import { KEY_SIGNATURES } from '../../src/shared/core/musicTheory.js';
import {
  applySafeTranspose,
  buildMeasures,
  canShiftOctave,
  canTransposeNotes,
  clearMeasureChords,
  findNoteIndexAtTick,
  findTripletGroups,
  getBarAndSlotAtTick,
  getBarChordSummary,
  getBarCount,
  getBarIndexAtTick,
  getChordSlot,
  getFirstNoteIndexInBar,
  getMeasureChordSlots,
  getNoteBarIndex,
  getNoteBarInfo,
  getNoteStartTick,
  getRemainingTicksInBar,
  getSlotCount,
  getSlotIndexAtTick,
  getSlotTicks,
  getSyncChordEditorBarIdx,
  getTickInBar,
  getTicksPerBar,
  getTransposableRange,
  getTripletCompletionTicks,
  getTripletGroupSpanTicks,
  hasAnyChords,
  isCompleteTripletGroup,
  isMeasureBalanced,
  isTripletNote,
  normalizeChordSlots,
  normalizeMeasureChords,
  resizeMeasureChordsForTimeSig,
  setChordSlot,
  shiftMeasureChords,
  shiftScoreOctave,
  splitNotesIntoMeasures,
  toggleNoteTriplet,
  toggleNotesTriplet,
  transposeMeasureChords,
  transposeNotes,
  transposeScoreData
} from '../../src/features/humnote/score/measureUtils.js';

describe('meter metrics & chord slot utilities', () => {
  it('computes slot counts, ticks per bar, and slot ticks across simple and compound meters', () => {
    expect(TICKS_PER_QUARTER).toBe(24);

    expect(getSlotCount('4/4')).toBe(4);
    expect(getTicksPerBar('4/4')).toBe(96);
    expect(getSlotTicks('4/4')).toBe(24);

    expect(getSlotCount('3/4')).toBe(3);
    expect(getTicksPerBar('3/4')).toBe(72);
    expect(getSlotTicks('3/4')).toBe(24);

    expect(getSlotCount('6/8')).toBe(6);
    expect(getTicksPerBar('6/8')).toBe(72);
    expect(getSlotTicks('6/8')).toBe(12);

    expect(getSlotCount('9/8')).toBe(9);
    expect(getTicksPerBar('9/8')).toBe(108);
    expect(getSlotTicks('9/8')).toBe(12);

    expect(getSlotCount('12/8')).toBe(12);
    expect(getTicksPerBar('12/8')).toBe(144);
    expect(getSlotTicks('12/8')).toBe(12);
  });

  it('normalizes, resizes, sets, summarizes, and clears measure chord slots', () => {
    expect(normalizeChordSlots([' C ', '', 'G 7', '   ', 'EXTRA'], '4/4')).toEqual(['C', null, 'G7', null]);
    expect(normalizeChordSlots({ slots: ['Am', 'Dm'] }, 3)).toEqual(['Am', 'Dm', null]);
    expect(normalizeChordSlots(['ABCDEFGHIJKLMNOP'], 2)).toEqual(['ABCDEFGHIJKL', null]);

    const normalized = normalizeMeasureChords({
      0: ['C', null, 'G7', null],
      1: [null, null, null, null],
      '-1': ['F'],
      invalid: ['Dm']
    }, '4/4');
    expect(normalized).toEqual({
      0: { slots: ['C', null, 'G7', null] }
    });
    expect(hasAnyChords(normalized, '4/4')).toBe(true);
    expect(hasAnyChords({}, '4/4')).toBe(false);

    const resized = resizeMeasureChordsForTimeSig(normalized, '3/4');
    expect(resized).toEqual({
      0: { slots: ['C', null, 'G7'] }
    });

    const added = setChordSlot({}, 1, 2, 'Dm7', '4/4');
    expect(getChordSlot(added, 1, 2, '4/4')).toBe('Dm7');
    expect(getChordSlot(added, 1, 9, '4/4')).toBeNull();
    expect(getMeasureChordSlots(added, 1, '4/4')).toEqual([null, null, 'Dm7', null]);

    const summary = getBarChordSummary(added, 1, '4/4');
    expect(summary.hasChords).toBe(true);
    expect(summary.filledCount).toBe(1);
    expect(summary.primaryChord).toBe('Dm7');

    const clearedByNull = setChordSlot(added, 1, 2, null, '4/4');
    expect(clearedByNull).toEqual({});
    expect(clearMeasureChords(added, 1, '4/4')).toEqual({});
  });

  it('shifts and transposes measure chord maps cleanly', () => {
    const chords = {
      0: { slots: ['C', null, null, null] },
      2: { slots: ['F', null, null, null] },
      3: { slots: ['G7', null, null, null] }
    };

    expect(shiftMeasureChords(chords, 2, 1, '4/4')).toEqual({
      0: { slots: ['C', null, null, null] },
      3: { slots: ['F', null, null, null] },
      4: { slots: ['G7', null, null, null] }
    });
    expect(shiftMeasureChords(chords, 2, -1, '4/4')).toEqual({
      0: { slots: ['C', null, null, null] },
      1: { slots: ['F', null, null, null] },
      2: { slots: ['G7', null, null, null] }
    });

    const sharpTransposed = transposeMeasureChords(
      { 0: { slots: ['C', null, 'Am7/G', null] } },
      2,
      { timeSignature: '4/4', preferFlat: false }
    );
    expect(sharpTransposed).toEqual({
      0: { slots: ['D', null, 'Bm7/A', null] }
    });

    const flatTransposed = transposeMeasureChords(
      { 0: { slots: ['C', null, 'G7', null] } },
      1,
      { timeSignature: '4/4', preferFlat: true }
    );
    expect(flatTransposed).toEqual({
      0: { slots: ['D♭', null, 'A♭7', null] }
    });
  });
});

describe('tick, bar, and editor bar sync helpers', () => {
  it('maps ticks to bars and slots across meters', () => {
    expect(getBarIndexAtTick(96, '4/4')).toBe(1);
    expect(getTickInBar(120, '4/4')).toBe(24);
    expect(getSlotIndexAtTick(48, '4/4')).toBe(2);

    expect(getBarAndSlotAtTick(108, '6/8')).toEqual({
      barIdx: 1,
      slotIdx: 3,
      tickInBar: 36,
      barStartTick: 72,
      slotStartTick: 108,
      slotTicks: 12,
      ticksPerBar: 72
    });
  });

  it('locates notes, remaining bar ticks, balance, and chord editor sync bar', () => {
    const notes = [
      { midi: 60, isRest: false, baseBeats: 2 },
      { midi: 64, isRest: false, baseBeats: 4 },
      { midi: 67, isRest: false, baseBeats: 2 }
    ];

    expect(getNoteStartTick(notes, 0)).toBe(0);
    expect(getNoteStartTick(notes, 1)).toBe(48);
    expect(getNoteStartTick(notes, 2)).toBe(144);

    const spanInfo = getNoteBarInfo(notes, 1, '4/4');
    expect(spanInfo.startTick).toBe(48);
    expect(spanInfo.endTick).toBe(144);
    expect(spanInfo.barIdx).toBe(0);
    expect(spanInfo.slotIdx).toBe(2);
    expect(spanInfo.endBarIdx).toBe(1);
    expect(spanInfo.spansBarline).toBe(true);

    expect(getNoteBarIndex(notes, 2, '4/4')).toBe(1);
    expect(getFirstNoteIndexInBar(notes, 0, '4/4')).toBe(0);
    expect(getFirstNoteIndexInBar(notes, 1, '4/4')).toBe(1);
    expect(getFirstNoteIndexInBar(notes, 3, '4/4')).toBe(-1);
    expect(findNoteIndexAtTick(notes, 50, '4/4')).toBe(1);
    expect(findNoteIndexAtTick(notes, 200, '4/4')).toBe(-1);

    expect(getSyncChordEditorBarIdx(notes, 2, '4/4', 0)).toBe(1);
    expect(getSyncChordEditorBarIdx(notes, -1, '4/4', 0)).toBe(1);
    expect(getSyncChordEditorBarIdx([], -1, '4/4', 2)).toBe(2);

    expect(getBarCount(notes, { 3: { slots: ['C'] } }, '4/4', 2)).toBe(4);
    expect(getRemainingTicksInBar([], undefined, '4/4')).toBe(96);
    expect(getRemainingTicksInBar([{ midi: 60, isRest: false, baseBeats: 2 }], undefined, '4/4')).toBe(48);
    expect(getRemainingTicksInBar([{ midi: 60, isRest: false, baseBeats: 4 }], undefined, '4/4')).toBe(96);
    expect(getRemainingTicksInBar(notes, 1, '4/4')).toBe(48);

    expect(isMeasureBalanced(96, '4/4')).toBe(true);
    expect(isMeasureBalanced(72, '4/4')).toBe(false);
    expect(isMeasureBalanced([{ ticks: 48 }, { ticks: 48 }], '4/4')).toBe(true);
  });
});

describe('buildMeasures & splitNotesIntoMeasures', () => {
  it('splits notes across barlines with tie metadata and optional padding rests', () => {
    const notes = [
      { midi: 60, isRest: false, baseBeats: 2, repeatStart: true },
      { midi: 64, isRest: false, baseBeats: 4, repeatEnd: true }
    ];

    const built = buildMeasures(notes, '4/4', {
      padRests: true,
      measureChords: { 0: { slots: ['C', null, 'G', null] } }
    });

    expect(built.barCount).toBe(2);
    expect(built.totalTicks).toBe(144);
    expect(built.bars[0].isComplete).toBe(true);
    expect(built.bars[0].hasRepeatStart).toBe(true);
    expect(built.bars[0].chords).toEqual(['C', null, 'G', null]);
    expect(built.bars[0].slices).toHaveLength(2);
    expect(built.bars[0].slices[1].isFirstSlice).toBe(true);
    expect(built.bars[0].slices[1].isLastSlice).toBe(false);
    expect(built.bars[0].slices[1].splitTieStart).toBe(true);
    expect(built.bars[0].slices[1].tieStart).toBe(true);

    expect(built.bars[1].isComplete).toBe(false);
    expect(built.bars[1].remainingTicks).toBe(48);
    expect(built.bars[1].hasRepeatEnd).toBe(true);
    expect(built.bars[1].slices[0].isFirstSlice).toBe(false);
    expect(built.bars[1].slices[0].isLastSlice).toBe(true);
    expect(built.bars[1].slices[0].splitTieStop).toBe(true);
    expect(built.bars[1].slices[0].tieStop).toBe(true);
    expect(built.bars[1].slices[1].isPaddingRest).toBe(true);
    expect(built.bars[1].slices[1].ticks).toBe(48);
    expect(built.bars[1].slices[1].tickInBar).toBe(48);

    const barsOnly = splitNotesIntoMeasures(notes, '4/4', { minBars: 3 });
    expect(barsOnly).toHaveLength(3);
  });

  it('links explicit ties only between consecutive pitched notes of identical MIDI', () => {
    const notes = [
      { midi: 60, isRest: false, baseBeats: 1, tieToNext: true },
      { midi: 60, isRest: false, baseBeats: 1, tieToNext: true },
      { midi: 62, isRest: false, baseBeats: 1 },
      { midi: 62, isRest: true, baseBeats: 1, tieToNext: true }
    ];

    const bars = splitNotesIntoMeasures(notes, '4/4');
    const slices = bars[0].slices;

    expect(slices[0].explicitTieStart).toBe(true);
    expect(slices[0].tieStart).toBe(true);
    expect(slices[1].explicitTieStop).toBe(true);
    expect(slices[1].tieStop).toBe(true);
    expect(slices[1].explicitTieStart).toBe(false);
    expect(slices[2].explicitTieStop).toBe(false);
    expect(slices[3].explicitTieStart).toBe(false);
  });
});

describe('triplet grouping and toggling', () => {
  it('identifies equal, mixed, consecutive, and incomplete triplet groups', () => {
    expect(isTripletNote({ triplet: true })).toBe(true);
    expect(isTripletNote({ triplet: false })).toBe(false);
    expect(getTripletGroupSpanTicks(1)).toBe(48);
    expect(getTripletGroupSpanTicks(0.5)).toBe(24);
    expect(getTripletGroupSpanTicks(0.25)).toBe(12);

    const equalTriplet = [
      { midi: 60, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 62, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 64, isRest: false, baseBeats: 1, triplet: true, ticks: 16 }
    ];
    const eqGroups = findTripletGroups(equalTriplet);
    expect(eqGroups).toHaveLength(1);
    expect(eqGroups[0].count).toBe(3);
    expect(eqGroups[0].totalTicks).toBe(48);
    expect(eqGroups[0].isMixed).toBe(false);
    expect(isCompleteTripletGroup(eqGroups[0])).toBe(true);
    expect(getTripletCompletionTicks(equalTriplet, 0, 1)).toBe(0);

    const twoTriplets = [
      ...Array.from({ length: 6 }, () => ({ midi: 60, isRest: false, baseBeats: 0.5, triplet: true, ticks: 8 }))
    ];
    const twoGroups = findTripletGroups(twoTriplets);
    expect(twoGroups).toHaveLength(2);
    expect(twoGroups[0].indices).toEqual([0, 1, 2]);
    expect(twoGroups[1].indices).toEqual([3, 4, 5]);

    const mixedThenEqual = [
      { midi: 60, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 62, isRest: false, baseBeats: 0.5, triplet: true, ticks: 8 },
      { midi: 64, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 65, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 67, isRest: false, baseBeats: 1, triplet: true, ticks: 16 }
    ];
    const mixedGroups = findTripletGroups(mixedThenEqual);
    expect(mixedGroups).toHaveLength(2);
    expect(mixedGroups[0].indices).toEqual([0, 1]);
    expect(mixedGroups[0].isMixed).toBe(true);
    expect(mixedGroups[0].isComplete).toBe(true);
    expect(mixedGroups[1].indices).toEqual([2, 3, 4]);
    expect(mixedGroups[1].isMixed).toBe(false);
    expect(mixedGroups[1].isComplete).toBe(true);

    const strictMixed = findTripletGroups(mixedThenEqual, { allowMixedDurations: false });
    expect(strictMixed[0].isComplete).toBe(false);

    const protectCleanTriple = [
      { midi: 60, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 62, isRest: false, baseBeats: 0.5, triplet: true, ticks: 8 },
      { midi: 64, isRest: false, baseBeats: 0.5, triplet: true, ticks: 8 },
      { midi: 65, isRest: false, baseBeats: 0.5, triplet: true, ticks: 8 }
    ];
    const protectedGroups = findTripletGroups(protectCleanTriple);
    expect(protectedGroups).toHaveLength(2);
    expect(protectedGroups[0].indices).toEqual([0]);
    expect(protectedGroups[0].isComplete).toBe(false);
    expect(protectedGroups[1].indices).toEqual([1, 2, 3]);
    expect(protectedGroups[1].isComplete).toBe(true);

    const incomplete = [
      { midi: 60, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
      { midi: 62, isRest: false, baseBeats: 1, triplet: true, ticks: 16 }
    ];
    expect(getTripletCompletionTicks(incomplete, 0, 1)).toBe(16);
  });

  it('toggles triplet timing on single notes and selected index lists', () => {
    const quarter = { id: 'n1', midi: 60, isRest: false, baseBeats: 1, dotted: false, triplet: false, ticks: 24 };
    const on = toggleNoteTriplet(quarter);
    expect(on.triplet).toBe(true);
    expect(on.ticks).toBe(16);

    const off = toggleNoteTriplet(on);
    expect(off.triplet).toBe(false);
    expect(off.ticks).toBe(24);

    expect(toggleNoteTriplet(on, true).triplet).toBe(true);

    const list = [quarter, { ...quarter, id: 'n2' }, { ...quarter, id: 'n3' }];
    const updated = toggleNotesTriplet(list, [0, 2, 99], true);
    expect(updated[0].triplet).toBe(true);
    expect(updated[1].triplet).toBe(false);
    expect(updated[2].triplet).toBe(true);
  });
});

describe('safe transposition & octave shifting', () => {
  it('validates MIDI bounds and computes safe transposable ranges ignoring rests', () => {
    const notes = [
      { midi: MIDI_MIN, isRest: false, baseBeats: 1 },
      { midi: 60, isRest: true, baseBeats: 1 },
      { midi: 72, isRest: false, baseBeats: 1 }
    ];

    expect(canTransposeNotes(notes, -1)).toBe(false);
    expect(canTransposeNotes(notes, 0)).toBe(true);
    expect(canTransposeNotes(notes, 12)).toBe(true);
    expect(canTransposeNotes(notes, 13)).toBe(false);
    expect(canTransposeNotes([{ midi: 10, isRest: true }], -20)).toBe(true);

    expect(getTransposableRange([])).toEqual({
      hasNotes: false,
      lowestMidi: null,
      highestMidi: null,
      minDelta: MIDI_MIN - MIDI_MAX,
      maxDelta: MIDI_MAX - MIDI_MIN
    });
    expect(getTransposableRange([
      { midi: 60, isRest: false },
      { midi: 72, isRest: false }
    ])).toEqual({
      hasNotes: true,
      lowestMidi: 60,
      highestMidi: 72,
      minDelta: -12,
      maxDelta: 12
    });
  });

  it('prevents clamping damage and preserves exact intervals on round-trip transpose', () => {
    const original = [
      { midi: MIDI_MIN, isRest: false, baseBeats: 1, preferFlat: false },
      { midi: 60, isRest: false, baseBeats: 1, preferFlat: false },
      { midi: 67, isRest: false, baseBeats: 1, preferFlat: false }
    ];

    const blocked = transposeNotes(original, -1);
    expect(blocked.ok).toBe(false);
    expect(blocked.changed).toBe(false);
    expect(blocked.reason).toBe('range_limit');
    expect(blocked.blockedNoteIndices).toEqual([0]);
    expect(blocked.notes[0].midi).toBe(MIDI_MIN);
    expect(blocked.notes[1].midi).toBe(60);

    expect(transposeNotes(original, Number.NaN).reason).toBe('invalid_delta');
    expect(transposeNotes(original, 0)).toMatchObject({ ok: true, changed: false });

    const up = transposeNotes(original, 5, { preferFlat: true });
    expect(up.ok).toBe(true);
    expect(up.changed).toBe(true);
    expect(up.notes.map((n) => n.midi)).toEqual([53, 65, 72]);
    expect(up.notes.every((n) => n.preferFlat === true)).toBe(true);

    const back = transposeNotes(up.notes, -5, { preferFlat: false });
    expect(back.ok).toBe(true);
    expect(back.notes.map((n) => n.midi)).toEqual([MIDI_MIN, 60, 67]);
  });

  it('normalizes transposeSemitones modulo 12 and keeps state intact when blocked', () => {
    const score = {
      transposeSemitones: 11,
      preferFlat: false,
      timeSignature: '4/4',
      scoreNotes: [
        { midi: 60, isRest: false, baseBeats: 1, preferFlat: false },
        { midi: 64, isRest: false, baseBeats: 1, preferFlat: false }
      ],
      measureChords: {
        0: { slots: ['B', null, 'F♯7', null] }
      }
    };

    const wrapped = transposeScoreData(score, 2);
    expect(wrapped.ok).toBe(true);
    expect(wrapped.changed).toBe(true);
    expect(wrapped.transposeSemitones).toBe(1);
    expect(wrapped.preferFlat).toBe(true);
    expect(wrapped.keySignature.name).toBe('D♭');
    expect(wrapped.notes.map((n) => n.midi)).toEqual([62, 66]);
    expect(wrapped.measureChords).toEqual({
      0: { slots: ['D♭', null, 'A♭7', null] }
    });

    const octaveKeep = transposeScoreData(score, 12);
    expect(octaveKeep.ok).toBe(true);
    expect(octaveKeep.transposeSemitones).toBe(11);
    expect(octaveKeep.preferFlat).toBe(false);
    expect(octaveKeep.measureChords).toEqual(score.measureChords);

    const customChordFn = vi.fn((symbol) => `${symbol}*`);
    const mutState = {
      transposeSemitones: 0,
      preferFlat: false,
      timeSignature: '4/4',
      scoreNotes: [
        { midi: 55, isRest: false, baseBeats: 1, preferFlat: false },
        { midi: 67, isRest: false, baseBeats: 1, preferFlat: false }
      ],
      measureChords: {
        0: { slots: ['C', null, 'G', null] }
      }
    };

    expect(applySafeTranspose(null, 2)).toEqual({ ok: false, changed: false, reason: 'invalid_state' });

    const failRes = applySafeTranspose(mutState, -10, customChordFn, KEY_SIGNATURES);
    expect(failRes.ok).toBe(false);
    expect(failRes.reason).toBe('range_limit');
    expect(mutState.transposeSemitones).toBe(0);
    expect(mutState.scoreNotes[0].midi).toBe(55);
    expect(customChordFn).not.toHaveBeenCalled();

    const okRes = applySafeTranspose(mutState, 13, customChordFn, KEY_SIGNATURES);
    expect(okRes.ok).toBe(true);
    expect(okRes.changed).toBe(true);
    expect(mutState.transposeSemitones).toBe(1);
    expect(mutState.preferFlat).toBe(true);
    expect(mutState.scoreNotes.map((n) => n.midi)).toEqual([68, 80]);
    expect(mutState.measureChords).toEqual({
      0: { slots: ['C*', null, 'G*', null] }
    });
    expect(customChordFn).toHaveBeenCalledTimes(2);
  });

  it('checks and applies safe octave shifts on note arrays and score objects', () => {
    const notes = [
      { midi: 60, isRest: false, baseBeats: 1 },
      { midi: 72, isRest: false, baseBeats: 1 }
    ];

    expect(canShiftOctave(notes, 1)).toBe(true);
    expect(canShiftOctave(notes, 2)).toBe(false);
    expect(canShiftOctave(notes, -1)).toBe(true);
    expect(canShiftOctave(notes, -2)).toBe(false);

    const arrShift = shiftScoreOctave(notes, 1);
    expect(arrShift.ok).toBe(true);
    expect(arrShift.notes.map((n) => n.midi)).toEqual([72, 84]);

    const scoreShift = shiftScoreOctave({
      transposeSemitones: 2,
      preferFlat: false,
      timeSignature: '4/4',
      notes,
      measureChords: { 0: { slots: ['D', null, null, null] } }
    }, -1);
    expect(scoreShift.ok).toBe(true);
    expect(scoreShift.transposeSemitones).toBe(2);
    expect(scoreShift.notes.map((n) => n.midi)).toEqual([48, 60]);
    expect(scoreShift.measureChords).toEqual({
      0: { slots: ['D', null, null, null] }
    });

    const blockedShift = shiftScoreOctave(notes, 2);
    expect(blockedShift.ok).toBe(false);
    expect(blockedShift.reason).toBe('range_limit');
  });
});
