import { describe, expect, it } from 'vitest';
import {
  checkMeasureChords,
  checkNoteAgainstChord,
  checkScoreChords,
  formatParsedChord,
  getActiveChordAtTick,
  getChordPitchClasses,
  isChordNoteClash,
  isValidChordSymbol,
  parseChordSymbol,
  parseChordSymbolToMidis,
  transposeChordSymbol
} from '../../src/features/humnote/score/chordChecker.js';

describe('parseChordSymbol & isValidChordSymbol', () => {
  it('returns null and false for invalid, empty, or unsupported chord symbols', () => {
    expect(parseChordSymbol(null)).toBeNull();
    expect(parseChordSymbol(undefined)).toBeNull();
    expect(parseChordSymbol('')).toBeNull();
    expect(parseChordSymbol('   ')).toBeNull();
    expect(parseChordSymbol(123)).toBeNull();
    expect(parseChordSymbol('H7')).toBeNull();
    expect(parseChordSymbol('Cinvalid')).toBeNull();
    expect(parseChordSymbol('C/H')).toBeNull();

    expect(isValidChordSymbol('C')).toBe(true);
    expect(isValidChordSymbol('Dm7b5')).toBe(true);
    expect(isValidChordSymbol('H7')).toBe(false);
    expect(isValidChordSymbol('Cinvalid')).toBe(false);
    expect(isValidChordSymbol('')).toBe(false);
  });

  it('supports non-strict fallback for unknown suffixes', () => {
    const parsed = parseChordSymbol('Cunknown', { strict: false });
    expect(parsed).not.toBeNull();
    expect(parsed.rootPc).toBe(0);
    expect(parsed.qualityId).toBe('maj');
    expect(parsed.intervals).toEqual([0, 4, 7]);
  });

  it('parses major, minor, dim, aug, sus, 7th, and extended qualities accurately', () => {
    const cases = [
      { symbol: 'C', rootPc: 0, qualityId: 'maj', xmlKind: 'major', intervals: [0, 4, 7], pcs: [0, 4, 7] },
      { symbol: 'CM', rootPc: 0, qualityId: 'maj', xmlKind: 'major', intervals: [0, 4, 7], pcs: [0, 4, 7] },
      { symbol: 'Am', rootPc: 9, qualityId: 'm', xmlKind: 'minor', intervals: [0, 3, 7], pcs: [9, 0, 4] },
      { symbol: 'Bdim', rootPc: 11, qualityId: 'dim', xmlKind: 'diminished', intervals: [0, 3, 6], pcs: [11, 2, 5] },
      { symbol: 'B°', rootPc: 11, qualityId: 'dim', xmlKind: 'diminished', intervals: [0, 3, 6], pcs: [11, 2, 5] },
      { symbol: 'Caug', rootPc: 0, qualityId: 'aug', xmlKind: 'augmented', intervals: [0, 4, 8], pcs: [0, 4, 8] },
      { symbol: 'C+', rootPc: 0, qualityId: 'aug', xmlKind: 'augmented', intervals: [0, 4, 8], pcs: [0, 4, 8] },
      { symbol: 'CM7', rootPc: 0, qualityId: 'maj7', xmlKind: 'major-seventh', intervals: [0, 4, 7, 11], pcs: [0, 4, 7, 11] },
      { symbol: 'Cmaj7', rootPc: 0, qualityId: 'maj7', xmlKind: 'major-seventh', intervals: [0, 4, 7, 11], pcs: [0, 4, 7, 11] },
      { symbol: 'CΔ7', rootPc: 0, qualityId: 'maj7', xmlKind: 'major-seventh', intervals: [0, 4, 7, 11], pcs: [0, 4, 7, 11] },
      { symbol: 'C7', rootPc: 0, qualityId: '7', xmlKind: 'dominant', intervals: [0, 4, 7, 10], pcs: [0, 4, 7, 10] },
      { symbol: 'Cm7', rootPc: 0, qualityId: 'm7', xmlKind: 'minor-seventh', intervals: [0, 3, 7, 10], pcs: [0, 3, 7, 10] },
      { symbol: 'Dm7b5', rootPc: 2, qualityId: 'm7b5', xmlKind: 'half-diminished', intervals: [0, 3, 6, 10], pcs: [2, 5, 8, 0] },
      { symbol: 'Dm7♭5', rootPc: 2, qualityId: 'm7b5', xmlKind: 'half-diminished', intervals: [0, 3, 6, 10], pcs: [2, 5, 8, 0] },
      { symbol: 'Dø7', rootPc: 2, qualityId: 'm7b5', xmlKind: 'half-diminished', intervals: [0, 3, 6, 10], pcs: [2, 5, 8, 0] },
      { symbol: 'Cdim7', rootPc: 0, qualityId: 'dim7', xmlKind: 'diminished-seventh', intervals: [0, 3, 6, 9], pcs: [0, 3, 6, 9] },
      { symbol: 'CmM7', rootPc: 0, qualityId: 'mMaj7', xmlKind: 'major-minor', intervals: [0, 3, 7, 11], pcs: [0, 3, 7, 11] },
      { symbol: 'Csus4', rootPc: 0, qualityId: 'sus4', xmlKind: 'suspended-fourth', intervals: [0, 5, 7], pcs: [0, 5, 7] },
      { symbol: 'Csus2', rootPc: 0, qualityId: 'sus2', xmlKind: 'suspended-second', intervals: [0, 2, 7], pcs: [0, 2, 7] },
      { symbol: 'C7sus4', rootPc: 0, qualityId: '7sus4', xmlKind: 'suspended-fourth', intervals: [0, 5, 7, 10], pcs: [0, 5, 7, 10] },
      { symbol: 'C5', rootPc: 0, qualityId: '5', xmlKind: 'power', intervals: [0, 7], pcs: [0, 7] },
      { symbol: 'Cadd9', rootPc: 0, qualityId: 'add9', xmlKind: 'major', intervals: [0, 4, 7, 14], pcs: [0, 4, 7, 2] },
      { symbol: 'C6', rootPc: 0, qualityId: '6', xmlKind: 'major-sixth', intervals: [0, 4, 7, 9], pcs: [0, 4, 7, 9] },
      { symbol: 'Cm6', rootPc: 0, qualityId: 'm6', xmlKind: 'minor-sixth', intervals: [0, 3, 7, 9], pcs: [0, 3, 7, 9] },
      { symbol: 'C9', rootPc: 0, qualityId: '9', xmlKind: 'dominant-ninth', intervals: [0, 4, 7, 10, 14], pcs: [0, 4, 7, 10, 2] },
      { symbol: 'CM9', rootPc: 0, qualityId: 'maj9', xmlKind: 'major-ninth', intervals: [0, 4, 7, 11, 14], pcs: [0, 4, 7, 11, 2] },
      { symbol: 'Cm9', rootPc: 0, qualityId: 'm9', xmlKind: 'minor-ninth', intervals: [0, 3, 7, 10, 14], pcs: [0, 3, 7, 10, 2] },
      { symbol: 'C6/9', rootPc: 0, qualityId: '6/9', xmlKind: 'major-sixth', intervals: [0, 4, 7, 9, 14], pcs: [0, 4, 7, 9, 2] },
      { symbol: 'C7b9', rootPc: 0, qualityId: '7b9', xmlKind: 'dominant', intervals: [0, 4, 7, 10, 13], pcs: [0, 4, 7, 10, 1] },
      { symbol: 'C7#9', rootPc: 0, qualityId: '7#9', xmlKind: 'dominant', intervals: [0, 4, 7, 10, 15], pcs: [0, 4, 7, 10, 3] },
      { symbol: 'CM7#11', rootPc: 0, qualityId: 'maj7#11', xmlKind: 'major-seventh', intervals: [0, 4, 7, 11, 18], pcs: [0, 4, 7, 11, 6] }
    ];

    cases.forEach(({ symbol, rootPc, qualityId, xmlKind, intervals, pcs }) => {
      const parsed = parseChordSymbol(symbol);
      expect(parsed, symbol).not.toBeNull();
      expect(parsed.rootPc, symbol).toBe(rootPc);
      expect(parsed.qualityId, symbol).toBe(qualityId);
      expect(parsed.xmlKind, symbol).toBe(xmlKind);
      expect(parsed.intervals, symbol).toEqual(intervals);
      expect(parsed.chordPitchClasses, symbol).toEqual(pcs);
    });
  });

  it('parses slash chords with unicode and ascii accidentals', () => {
    const cOverBb = parseChordSymbol('C/B♭');
    expect(cOverBb).not.toBeNull();
    expect(cOverBb.rootStep).toBe('C');
    expect(cOverBb.rootAlter).toBe(0);
    expect(cOverBb.bassStep).toBe('B');
    expect(cOverBb.bassAlter).toBe(-1);
    expect(cOverBb.bassPc).toBe(10);
    expect(cOverBb.chordPitchClasses).toEqual([0, 4, 7]);
    expect(cOverBb.pitchClasses).toEqual([0, 4, 7, 10]);

    const fsMin7OverCs = parseChordSymbol('F♯m7/C♯');
    expect(fsMin7OverCs).not.toBeNull();
    expect(fsMin7OverCs.rootStep).toBe('F');
    expect(fsMin7OverCs.rootAlter).toBe(1);
    expect(fsMin7OverCs.rootPc).toBe(6);
    expect(fsMin7OverCs.qualityId).toBe('m7');
    expect(fsMin7OverCs.bassStep).toBe('C');
    expect(fsMin7OverCs.bassAlter).toBe(1);
    expect(fsMin7OverCs.bassPc).toBe(1);
    expect(fsMin7OverCs.pitchClasses).toEqual([6, 9, 1, 4]);
  });

  it('exposes pitch class subsets with or without slash bass', () => {
    expect(getChordPitchClasses('C/B♭')).toEqual([0, 4, 7, 10]);
    expect(getChordPitchClasses('C/B♭', { includeBass: false })).toEqual([0, 4, 7]);
    expect(getChordPitchClasses('invalid')).toEqual([]);
  });
});

describe('parseChordSymbolToMidis', () => {
  it('converts extended and altered chords to accurate MIDI voicings', () => {
    expect(parseChordSymbolToMidis('Bdim')).toEqual([59, 62, 65]);
    expect(parseChordSymbolToMidis('Caug')).toEqual([48, 52, 56]);
    expect(parseChordSymbolToMidis('Cadd9')).toEqual([48, 52, 55, 62]);
    expect(parseChordSymbolToMidis('Dm7b5')).toEqual([50, 53, 56, 60]);
    expect(parseChordSymbolToMidis('CM7')).toEqual([48, 52, 55, 59]);
    expect(parseChordSymbolToMidis('C7')).toEqual([48, 52, 55, 58]);
    expect(parseChordSymbolToMidis('Csus4')).toEqual([48, 53, 55]);
    expect(parseChordSymbolToMidis('Csus2')).toEqual([48, 50, 55]);
    expect(parseChordSymbolToMidis('invalid')).toEqual([]);
  });

  it('handles slash bass octave and deduplication options', () => {
    expect(parseChordSymbolToMidis('C/E')).toEqual([40, 48, 52, 55]);
    expect(parseChordSymbolToMidis('C/G', { rootOctave: 4, bassOctave: 3 })).toEqual([55, 60, 64, 67]);
    expect(parseChordSymbolToMidis('C/E', { rootOctave: 3, bassOctave: 3, deduplicate: true })).toEqual([48, 52, 55]);
    expect(parseChordSymbolToMidis(parseChordSymbol('Am7'))).toEqual([57, 60, 64, 67]);
  });
});

describe('formatParsedChord & transposeChordSymbol', () => {
  it('formats parsed chords with ascii, canonical, and bass options', () => {
    const parsed = parseChordSymbol('BbMaj7/D');
    expect(formatParsedChord(parsed)).toBe('B♭Maj7/D');
    expect(formatParsedChord(parsed, { ascii: true })).toBe('BbMaj7/D');
    expect(formatParsedChord(parsed, { canonicalize: true })).toBe('B♭M7/D');

    const halfDim = parseChordSymbol('Dm7♭5');
    expect(formatParsedChord(halfDim, { canonicalize: true, useDisplaySuffix: true })).toBe('Dm7♭5');

    const sameBass = parseChordSymbol('C/C');
    expect(formatParsedChord(sameBass, { canonicalize: true })).toBe('C');
    expect(formatParsedChord(sameBass, { canonicalize: true, allowSameBass: true })).toBe('C/C');
    expect(formatParsedChord(null)).toBe('');
  });

  it('transposes chords accurately preserving quality and slash bass', () => {
    expect(transposeChordSymbol('C', 2)).toBe('D');
    expect(transposeChordSymbol('C', 1, true)).toBe('D♭');
    expect(transposeChordSymbol('C', 1, false)).toBe('C♯');
    expect(transposeChordSymbol('Am7/G', 3, true)).toBe('Cm7/B♭');
    expect(transposeChordSymbol('F♯m7/C♯', 1, false)).toBe('Gm7/D');
    expect(transposeChordSymbol('B♭M7', -2, { preferFlat: true })).toBe('A♭M7');
    expect(transposeChordSymbol('E♭m7', 0, { ascii: true })).toBe('Ebm7');
    expect(transposeChordSymbol('Gmaj7', 2, { canonicalize: true, preferFlat: false })).toBe('AM7');
    expect(transposeChordSymbol('N.C.', 2)).toBe('N.C.');
    expect(transposeChordSymbol('   ', 2)).toBe('');
  });
});

describe('checkNoteAgainstChord & isChordNoteClash', () => {
  it('classifies rests, invalid notes, missing chords, chord tones, bass tones, and tensions', () => {
    const restRes = checkNoteAgainstChord({ isRest: true, midi: 60 }, 'C');
    expect(restRes.isRest).toBe(true);
    expect(restRes.isClash).toBe(false);
    expect(restRes.reason).toBe('rest');

    expect(checkNoteAgainstChord(Number.NaN, 'C').reason).toBe('invalid_note');
    expect(checkNoteAgainstChord(60, null).reason).toBe('no_chord');

    const rootRes = checkNoteAgainstChord(60, 'C');
    expect(rootRes.isChordTone).toBe(true);
    expect(rootRes.isClash).toBe(false);
    expect(rootRes.reason).toBe('chord_tone');

    const bassRes = checkNoteAgainstChord(58, 'C/B♭');
    expect(bassRes.isChordTone).toBe(true);
    expect(bassRes.isClash).toBe(false);
    expect(bassRes.reason).toBe('bass_tone');

    const ninthRes = checkNoteAgainstChord(62, 'C');
    expect(ninthRes.isTension).toBe(true);
    expect(ninthRes.isClash).toBe(false);
    expect(ninthRes.reason).toBe('tension');

    expect(checkNoteAgainstChord(65, 'Csus4').reason).toBe('chord_tone');
    expect(checkNoteAgainstChord(65, 'Bdim').reason).toBe('chord_tone');
    expect(checkNoteAgainstChord(68, 'Caug').reason).toBe('chord_tone');
  });

  it('detects third, seventh, sus, fifth, and avoid-note clashes accurately', () => {
    const thirdFlat = checkNoteAgainstChord(63, 'C');
    expect(thirdFlat.isClash).toBe(true);
    expect(thirdFlat.reason).toBe('third_clash');

    const thirdMaj = checkNoteAgainstChord(64, 'Cm');
    expect(thirdMaj.isClash).toBe(true);
    expect(thirdMaj.reason).toBe('third_clash');

    const seventhMajOnDom = checkNoteAgainstChord(71, 'C7');
    expect(seventhMajOnDom.isClash).toBe(true);
    expect(seventhMajOnDom.reason).toBe('seventh_clash');

    const seventhMinOnMaj = checkNoteAgainstChord(70, 'CM7');
    expect(seventhMinOnMaj.isClash).toBe(true);
    expect(seventhMinOnMaj.reason).toBe('seventh_clash');

    const susClash = checkNoteAgainstChord(64, 'Csus4');
    expect(susClash.isClash).toBe(true);
    expect(susClash.reason).toBe('sus_clash');

    const fifthOnAug = checkNoteAgainstChord(67, 'Caug');
    expect(fifthOnAug.isClash).toBe(true);
    expect(fifthOnAug.reason).toBe('fifth_clash');

    const fifthOnDim = checkNoteAgainstChord(66, 'Bdim');
    expect(fifthOnDim.isClash).toBe(true);
    expect(fifthOnDim.reason).toBe('fifth_clash');

    const fifthOnHalfDim = checkNoteAgainstChord(69, 'Dm7b5');
    expect(fifthOnHalfDim.isClash).toBe(true);
    expect(fifthOnHalfDim.reason).toBe('fifth_clash');

    const avoidF = checkNoteAgainstChord(65, 'C');
    expect(avoidF.isClash).toBe(true);
    expect(avoidF.reason).toBe('avoid_note');

    expect(isChordNoteClash({ midi: 63, isRest: false }, parseChordSymbol('C'))).toBe(true);
    expect(isChordNoteClash(64, 'C')).toBe(false);
    expect(isChordNoteClash(62, 'C')).toBe(false);
  });
});

describe('getActiveChordAtTick', () => {
  it('resolves active and carried chords across bars and compound meters', () => {
    const chords = {
      0: { slots: ['C', null, 'G7', null] },
      2: ['F', null, null, null]
    };

    expect(getActiveChordAtTick(chords, -10, '4/4').symbol).toBe('C');
    expect(getActiveChordAtTick(chords, 23, '4/4').symbol).toBe('C');

    const midBar = getActiveChordAtTick(chords, 48, '4/4');
    expect(midBar.symbol).toBe('G7');
    expect(midBar.barIdx).toBe(0);
    expect(midBar.slotIdx).toBe(2);

    const carried = getActiveChordAtTick(chords, 96, '4/4');
    expect(carried.symbol).toBe('G7');
    expect(carried.barIdx).toBe(1);
    expect(carried.originBarIdx).toBe(0);
    expect(carried.originSlotIdx).toBe(2);

    const noCarry = getActiveChordAtTick(chords, 96, '4/4', { carryOverPrevBar: false });
    expect(noCarry.symbol).toBeNull();
    expect(noCarry.originBarIdx).toBe(-1);

    expect(getActiveChordAtTick(chords, 192, '4/4').symbol).toBe('F');

    const sixEight = { 0: { slots: ['Em', null, null, 'G', null, null] } };
    const slot3 = getActiveChordAtTick(sixEight, 36, '6/8');
    expect(slot3.symbol).toBe('G');
    expect(slot3.slotIdx).toBe(3);
  });
});

describe('checkMeasureChords & checkScoreChords', () => {
  it('returns empty clash results for empty or consonant scores', () => {
    expect(checkScoreChords).toBe(checkMeasureChords);

    const emptyRes = checkMeasureChords([], { 0: { slots: ['C'] } }, '4/4');
    expect(emptyRes.hasClashes).toBe(false);
    expect(emptyRes.clashCount).toBe(0);
    expect(emptyRes.clashNoteIndices).toEqual([]);

    const cleanNotes = [
      { midi: 60, isRest: false, baseBeats: 1 },
      { midi: 64, isRest: false, baseBeats: 1 },
      { midi: 67, isRest: false, baseBeats: 1 },
      { midi: 62, isRest: false, baseBeats: 1 }
    ];
    const cleanRes = checkMeasureChords(cleanNotes, { 0: { slots: ['C', null, null, null] } }, '4/4');
    expect(cleanRes.hasClashes).toBe(false);
    expect(cleanRes.clashCount).toBe(0);

    const restOnly = [{ midi: 63, isRest: true, baseBeats: 4 }];
    expect(checkMeasureChords(restOnly, { 0: { slots: ['C'] } }, '4/4').hasClashes).toBe(false);
  });

  it('tracks carried-over clashes across barlines and respects carryOverPrevBar', () => {
    const notes = [
      { midi: 60, isRest: false, baseBeats: 4 },
      { midi: 63, isRest: false, baseBeats: 1 }
    ];
    const chords = { 0: { slots: ['C', null, null, null] } };

    const withCarry = checkMeasureChords(notes, chords, '4/4');
    expect(withCarry.hasClashes).toBe(true);
    expect(withCarry.clashCount).toBe(1);
    expect(withCarry.clashNoteIndices).toEqual([1]);
    expect(withCarry.clashBarIndices).toEqual([0, 1]);
    expect(withCarry.clashSlotKeys.has('0:0')).toBe(true);
    expect(withCarry.clashSlotKeys.has('1:0')).toBe(true);
    expect(withCarry.clashByNote[1][0].reason).toBe('third_clash');
    expect(withCarry.clashByNote[1][0].originBarIdx).toBe(0);
    expect(withCarry.clashByNote[1][0].originSlotIdx).toBe(0);

    const withoutCarry = checkMeasureChords(notes, chords, '4/4', { carryOverPrevBar: false });
    expect(withoutCarry.hasClashes).toBe(false);
    expect(withoutCarry.clashCount).toBe(0);
  });

  it('flags only the clashing beat slots when a sustained note spans chord changes', () => {
    const notes = [{ midi: 65, isRest: false, baseBeats: 4 }];
    const chords = { 0: { slots: ['C', null, 'G7', null] } };

    const res = checkMeasureChords(notes, chords, '4/4');
    expect(res.hasClashes).toBe(true);
    expect(res.clashNoteIndices).toEqual([0]);
    expect(res.clashSlotKeys.has('0:0')).toBe(true);
    expect(res.clashSlotKeys.has('0:1')).toBe(true);
    expect(res.clashSlotKeys.has('0:2')).toBe(false);
    expect(res.clashSlotKeys.has('0:3')).toBe(false);
    expect(res.clashes).toHaveLength(2);
    expect(res.clashes[0].reason).toBe('avoid_note');
  });

  it('filters brief passing tones with minDurationTicks and handles 3/4 measures', () => {
    const passingNotes = [
      { midi: 60, isRest: false, ticks: 24 },
      { midi: 63, isRest: false, ticks: 6 }
    ];
    const chords44 = { 0: { slots: ['C', null, null, null] } };

    expect(checkMeasureChords(passingNotes, chords44, '4/4').hasClashes).toBe(true);
    expect(checkMeasureChords(passingNotes, chords44, '4/4', { minDurationTicks: 12 }).hasClashes).toBe(false);

    const waltzNotes = [
      { midi: 65, isRest: false, baseBeats: 2 },
      { midi: 71, isRest: false, baseBeats: 1 },
      { midi: 62, isRest: false, baseBeats: 3 }
    ];
    const waltzChords = {
      0: { slots: ['F', null, 'C7'] },
      1: { slots: ['B♭', null, null] }
    };
    const waltzRes = checkMeasureChords(waltzNotes, waltzChords, '3/4');
    expect(waltzRes.hasClashes).toBe(true);
    expect(waltzRes.clashNoteIndices).toEqual([1]);
    expect(waltzRes.clashBarIndices).toEqual([0]);
    expect(waltzRes.clashSlotKeys.has('0:2')).toBe(true);
    expect(waltzRes.clashSlotKeys.has('1:0')).toBe(false);
    expect(waltzRes.clashByNote[1][0].reason).toBe('seventh_clash');
  });
});
