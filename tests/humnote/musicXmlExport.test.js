import { describe, expect, it, vi } from 'vitest';
import {
  APP_NAME,
  APP_VERSION,
  TICKS_PER_QUARTER
} from '../../src/shared/core/constants.js';
import musicXmlExport, {
  DEFAULT_PART_ID,
  DEFAULT_PART_NAME,
  MUSICXML_MIME_TYPE,
  MUSICXML_VERSION,
  buildHarmonyXml,
  buildMusicXmlBlob,
  buildMusicXmlString,
  downloadScoreAsMusicXml,
  escapeXml,
  exportScoreAsMusicXml,
  midiToXmlPitch,
  qualityToXmlKind
} from '../../src/features/humnote/export/musicXmlExport.js';

function extractMeasures(xml) {
  const matches = [];
  const re = /<measure number="(\d+)">([\s\S]*?)<\/measure>/g;
  let match = re.exec(xml);
  while (match) {
    matches.push({ number: Number(match[1]), body: match[2] });
    match = re.exec(xml);
  }
  return matches;
}

function sumNoteDurations(measureXml) {
  let total = 0;
  const re = /<note>[\s\S]*?<duration>(\d+)<\/duration>[\s\S]*?<\/note>/g;
  let match = re.exec(measureXml);
  while (match) {
    total += Number(match[1]);
    match = re.exec(measureXml);
  }
  return total;
}

describe('musicXmlExport constants and primitives', () => {
  it('exposes MusicXML 3.1 metadata and frozen default export', () => {
    expect(MUSICXML_VERSION).toBe('3.1');
    expect(MUSICXML_MIME_TYPE).toBe('application/vnd.recordare.musicxml+xml');
    expect(DEFAULT_PART_ID).toBe('P1');
    expect(DEFAULT_PART_NAME).toBe('Melody');
    expect(Object.isFrozen(musicXmlExport)).toBe(true);
    expect(musicXmlExport.buildMusicXmlString).toBe(buildMusicXmlString);
  });

  it('escapes XML special characters safely', () => {
    expect(escapeXml(`A & B <C> "D" 'E'`)).toBe('A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos;');
    expect(escapeXml(null)).toBe('');
    expect(escapeXml(42)).toBe('42');
  });

  it('maps MIDI notes to XML pitch using sharp or flat spelling and clamps bounds', () => {
    expect(midiToXmlPitch(60, false)).toEqual({ step: 'C', alter: 0, octave: 4 });
    expect(midiToXmlPitch(61, false)).toEqual({ step: 'C', alter: 1, octave: 4 });
    expect(midiToXmlPitch(61, true)).toEqual({ step: 'D', alter: -1, octave: 4 });
    expect(midiToXmlPitch(70, false)).toEqual({ step: 'A', alter: 1, octave: 4 });
    expect(midiToXmlPitch(70, true)).toEqual({ step: 'B', alter: -1, octave: 4 });
    expect(midiToXmlPitch(150, false)).toEqual({ step: 'G', alter: 0, octave: 9 });
    expect(midiToXmlPitch(-5, false)).toEqual({ step: 'C', alter: 0, octave: -1 });
    expect(midiToXmlPitch(Number.NaN, false)).toEqual({ step: 'C', alter: 0, octave: 4 });
  });

  it('maps extended chord qualities to exact MusicXML kinds', () => {
    const cases = [
      ['', 'major'],
      ['m', 'minor'],
      ['M7', 'major-seventh'],
      ['maj7', 'major-seventh'],
      ['7', 'dominant'],
      ['m7', 'minor-seventh'],
      ['sus4', 'suspended-fourth'],
      ['sus2', 'suspended-second'],
      ['dim', 'diminished'],
      ['dim7', 'diminished-seventh'],
      ['m7b5', 'half-diminished'],
      ['aug', 'augmented'],
      ['mM7', 'major-minor'],
      ['6', 'major-sixth'],
      ['m6', 'minor-sixth'],
      ['9', 'dominant-ninth'],
      ['M9', 'major-ninth'],
      ['m9', 'minor-ninth'],
      ['5', 'power'],
      ['7sus4', 'suspended-fourth'],
      ['add9', 'major'],
      ['unknown', 'major']
    ];

    cases.forEach(([quality, expectedKind]) => {
      expect(qualityToXmlKind(quality), quality).toBe(expectedKind);
    });
  });
});

describe('buildHarmonyXml', () => {
  it('serializes roots, kinds, slash bass, degrees, and offsets accurately', () => {
    expect(buildHarmonyXml('')).toBe('');
    expect(buildHarmonyXml(null)).toBe('');
    expect(buildHarmonyXml('invalid', 0, { strict: true })).toBe('');

    expect(buildHarmonyXml('CM7')).toBe(
      '<harmony><root><root-step>C</root-step></root><kind>major-seventh</kind></harmony>'
    );

    expect(buildHarmonyXml('C/B♭')).toBe(
      '<harmony><root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>B</bass-step><bass-alter>-1</bass-alter></bass></harmony>'
    );

    expect(buildHarmonyXml('F♯m7/C♯')).toBe(
      '<harmony><root><root-step>F</root-step><root-alter>1</root-alter></root><kind>minor-seventh</kind><bass><bass-step>C</bass-step><bass-alter>1</bass-alter></bass></harmony>'
    );

    expect(buildHarmonyXml('Cadd9')).toBe(
      '<harmony><root><root-step>C</root-step></root><kind>major</kind><degree><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree></harmony>'
    );

    expect(buildHarmonyXml('C7sus4')).toBe(
      '<harmony><root><root-step>C</root-step></root><kind>suspended-fourth</kind><degree><degree-value>7</degree-value><degree-alter>-1</degree-alter><degree-type>add</degree-type></degree></harmony>'
    );

    expect(buildHarmonyXml('Dm7b5', 48)).toBe(
      '<harmony><root><root-step>D</root-step></root><kind>half-diminished</kind><offset sound="yes">48</offset></harmony>'
    );

    expect(buildHarmonyXml('G7', 24, { soundOffset: false })).toBe(
      '<harmony><root><root-step>G</root-step></root><kind>dominant</kind><offset>24</offset></harmony>'
    );

    expect(buildHarmonyXml('G7', -10)).toBe(
      '<harmony><root><root-step>G</root-step></root><kind>dominant</kind></harmony>'
    );
  });
});

describe('buildMusicXmlString', () => {
  it('writes valid XML header, work metadata, attributes, tempo, and pads empty score', () => {
    const xml = buildMusicXmlString({
      title: 'A & B <Demo>',
      composer: `Composer "X"`,
      bpm: 120,
      timeSignature: '4/4',
      notes: []
    }, {
      dateText: '2026-12-24',
      partId: 'P2',
      partName: 'Lead'
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN"');
    expect(xml).toContain('<score-partwise version="3.1">');
    expect(xml).toContain('<work-title>A &amp; B &lt;Demo&gt;</work-title>');
    expect(xml).toContain('<creator type="composer">Composer &quot;X&quot;</creator>');
    expect(xml).toContain(`<software>${APP_NAME} Studio v${APP_VERSION}</software>`);
    expect(xml).toContain('<encoding-date>2026-12-24</encoding-date>');
    expect(xml).toContain('<score-part id="P2"><part-name>Lead</part-name></score-part>');
    expect(xml).toContain(`<divisions>${TICKS_PER_QUARTER}</divisions>`);
    expect(xml).toContain('<fifths>0</fifths><mode>major</mode>');
    expect(xml).toContain('<beats>4</beats><beat-type>4</beat-type>');
    expect(xml).toContain('<beat-unit>quarter</beat-unit><per-minute>120</per-minute>');
    expect(xml).toContain('<sound tempo="120"/>');

    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(1);
    expect(sumNoteDurations(measures[0].body)).toBe(96);
    expect(measures[0].body).toContain('<rest/>');
    expect(measures[0].body).toContain('<type>whole</type>');
    expect(measures[0].body).not.toContain('<barline');
  });

  it('splits notes across barlines with matching tie/tied pairs and suppresses continuation accidentals', () => {
    const xml = buildMusicXmlString({
      title: 'Tie Across Bar',
      timeSignature: '4/4',
      bpm: 100,
      transposeSemitones: 0,
      preferFlat: false,
      notes: [
        { midi: 60, isRest: false, baseBeats: 2 },
        { midi: 66, isRest: false, baseBeats: 4 },
        { midi: 65, isRest: false, baseBeats: 2 }
      ]
    });

    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(2);
    expect(sumNoteDurations(measures[0].body)).toBe(96);
    expect(sumNoteDurations(measures[1].body)).toBe(96);

    expect(measures[0].body).toContain(
      '<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>48</duration><tie type="start"/><voice>1</voice><type>half</type><accidental>sharp</accidental><notations><tied type="start"/></notations></note>'
    );
    expect(measures[1].body).toContain(
      '<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>48</duration><tie type="stop"/><voice>1</voice><type>half</type><notations><tied type="stop"/></notations></note>'
    );
    expect(measures[1].body).toContain(
      '<note><pitch><step>F</step><octave>4</octave></pitch><duration>48</duration><voice>1</voice><type>half</type><accidental>natural</accidental></note>'
    );
  });

  it('emits explicit ties only for consecutive identical pitches and outputs triplet notations', () => {
    const xml = buildMusicXmlString({
      title: 'Explicit Tie & Triplet',
      timeSignature: '4/4',
      bpm: 100,
      notes: [
        { midi: 60, isRest: false, baseBeats: 1, tieToNext: true },
        { midi: 60, isRest: false, baseBeats: 1, tieToNext: true },
        { midi: 62, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
        { midi: 64, isRest: false, baseBeats: 1, triplet: true, ticks: 16 },
        { midi: 65, isRest: false, baseBeats: 1, triplet: true, ticks: 16 }
      ]
    });

    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(1);
    expect(sumNoteDurations(measures[0].body)).toBe(96);

    expect(measures[0].body).toContain(
      '<note><pitch><step>C</step><octave>4</octave></pitch><duration>24</duration><tie type="start"/><voice>1</voice><type>quarter</type><notations><tied type="start"/></notations></note>'
    );
    expect(measures[0].body).toContain(
      '<note><pitch><step>C</step><octave>4</octave></pitch><duration>24</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>'
    );

    const timeModCount = (measures[0].body.match(/<time-modification><actual-notes>3<\/actual-notes><normal-notes>2<\/normal-notes><\/time-modification>/g) || []).length;
    expect(timeModCount).toBe(3);
    expect(measures[0].body).toContain('<tuplet type="start" bracket="yes"/>');
    expect(measures[0].body).toContain('<tuplet type="stop"/>');
  });

  it('emits mid-bar chords with scaled offsets, honors includeChords=false, and handles divisions scaling', () => {
    const score = {
      title: 'Harmony Offsets',
      timeSignature: '4/4',
      bpm: 96,
      notes: [
        { midi: 60, isRest: false, baseBeats: 4 }
      ],
      measureChords: {
        0: { slots: ['CM7', null, 'G7/B', null] }
      }
    };

    const xml = buildMusicXmlString(score, { divisions: 48 });
    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(1);
    expect(xml).toContain('<divisions>48</divisions>');
    expect(measures[0].body).toContain('<duration>192</duration>');
    expect(measures[0].body).toContain('<harmony><root><root-step>C</root-step></root><kind>major-seventh</kind></harmony>');
    expect(measures[0].body).toContain(
      '<harmony><root><root-step>G</root-step></root><kind>dominant</kind><bass><bass-step>B</bass-step></bass><offset sound="yes">96</offset></harmony>'
    );

    const harmonyIdx = measures[0].body.indexOf('<harmony>');
    const noteIdx = measures[0].body.indexOf('<note>');
    expect(harmonyIdx).toBeGreaterThan(-1);
    expect(harmonyIdx).toBeLessThan(noteIdx);

    const noChordXml = buildMusicXmlString(score, { includeChords: false });
    expect(noChordXml).not.toContain('<harmony>');
  });

  it('respects flat keys, minor mode, note-level preferFlat override, and compound beat units', () => {
    const flatXml = buildMusicXmlString({
      title: 'Flat Key Test',
      timeSignature: '6/8',
      bpm: 132,
      transposeSemitones: 5,
      preferFlat: true,
      mode: 'minor',
      notes: [
        { midi: 70, isRest: false, baseBeats: 1, preferFlat: true },
        { midi: 71, isRest: false, baseBeats: 1, preferFlat: false },
        { midi: 61, isRest: false, baseBeats: 1, preferFlat: false }
      ]
    }, {
      useTimeSigBeatUnit: true
    });

    expect(flatXml).toContain('<fifths>-1</fifths><mode>minor</mode>');
    expect(flatXml).toContain('<beats>6</beats><beat-type>8</beat-type>');
    expect(flatXml).toContain('<beat-unit>eighth</beat-unit><per-minute>132</per-minute>');

    const measures = extractMeasures(flatXml);
    expect(measures).toHaveLength(1);
    expect(sumNoteDurations(measures[0].body)).toBe(72);
    expect(measures[0].body).toContain('<note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type></note>');
    expect(measures[0].body).toContain('<note><pitch><step>B</step><octave>4</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><accidental>natural</accidental></note>');
    expect(measures[0].body).toContain('<note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><accidental>sharp</accidental></note>');
  });

  it('supports custom key signature objects without alteredSteps and preserves repeat/final barlines', () => {
    const xml = buildMusicXmlString({
      title: 'Repeats & Padding',
      timeSignature: '4/4',
      bpm: 110,
      notes: [
        { midi: 66, isRest: false, baseBeats: 4, repeatStart: true },
        { midi: 67, isRest: false, baseBeats: 1, repeatEnd: true }
      ]
    }, {
      ks: { fifths: 2, type: 'sharp' }
    });

    expect(xml).toContain('<fifths>2</fifths><mode>major</mode>');
    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(2);
    expect(measures[0].body).toContain('<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>');
    expect(measures[0].body).toContain('<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>96</duration><voice>1</voice><type>whole</type></note>');
    expect(measures[1].body).toContain('<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>');
    expect(sumNoteDurations(measures[1].body)).toBe(96);

    const noFinalXml = buildMusicXmlString({
      title: 'No Final Barline',
      timeSignature: '4/4',
      bpm: 100,
      notes: [{ midi: 60, isRest: false, baseBeats: 4 }]
    }, {
      includeFinalBarline: false
    });
    expect(noFinalXml).not.toContain('<barline location="right">');
  });

  it('emits trailing chords that fall beyond the last note slice', () => {
    const xml = buildMusicXmlString({
      title: 'Chord Only Bar',
      timeSignature: '4/4',
      bpm: 100,
      notes: [{ midi: 60, isRest: false, baseBeats: 4 }],
      measureChords: {
        1: { slots: ['F', null, 'G', null] }
      }
    });

    const measures = extractMeasures(xml);
    expect(measures).toHaveLength(2);
    expect(measures[1].body).toContain('<harmony><root><root-step>F</root-step></root><kind>major</kind></harmony>');
    expect(measures[1].body).toContain('<harmony><root><root-step>G</root-step></root><kind>major</kind><offset sound="yes">48</offset></harmony>');
  });
});

describe('MusicXML Blob, export, and download helpers', () => {
  it('builds a Blob with MusicXML MIME type and UTF-8 XML content', async () => {
    const score = {
      title: 'Blob Test',
      timeSignature: '4/4',
      bpm: 100,
      notes: [{ midi: 60, isRest: false, baseBeats: 2 }],
      measureChords: { 0: { slots: ['C', null, null, null] } }
    };
    const blob = buildMusicXmlBlob(score);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toContain(MUSICXML_MIME_TYPE);
    const text = await blob.text();
    expect(text).toBe(buildMusicXmlString(score));
  });

  it('returns rich export metadata and respects custom extension and filename', () => {
    const exported = exportScoreAsMusicXml({
      title: 'My/Song:Test',
      composer: 'Alice',
      timeSignature: '3/4',
      bpm: 90,
      notes: [
        { midi: 60, isRest: false, baseBeats: 1 },
        { midi: 64, isRest: false, baseBeats: 2 }
      ],
      measureChords: {
        0: { slots: ['C', null, 'G7'] }
      }
    }, { ext: 'xml' });

    expect(exported.ok).toBe(true);
    expect(exported.filename).toBe('MySongTest.xml');
    expect(exported.mimeType).toBe(MUSICXML_MIME_TYPE);
    expect(exported.version).toBe('3.1');
    expect(exported.barCount).toBe(1);
    expect(exported.noteCount).toBe(2);
    expect(exported.chordCount).toBe(2);
    expect(exported.size).toBeGreaterThan(0);
    expect(exported.meta).toEqual({
      title: 'My/Song:Test',
      rawTitle: 'My/Song:Test',
      composer: 'Alice',
      keyName: 'C',
      mode: 'major',
      timeSignature: '3/4',
      bpm: 90,
      barCount: 1,
      noteCount: 2,
      chordCount: 2
    });

    const fallbackExport = exportScoreAsMusicXml({ notes: [] }, { fallbackTitle: 'Empty Sketch' });
    expect(fallbackExport.ok).toBe(true);
    expect(fallbackExport.filename).toBe('humnote-score.musicxml');
    expect(fallbackExport.meta.title).toBe('Empty Sketch');
  });

  it('triggers download via injected document/URL APIs and handles unavailable environments', () => {
    vi.useFakeTimers();
    try {
      const click = vi.fn();
      const remove = vi.fn();
      const appendChild = vi.fn();
      const link = { href: '', download: '', style: {}, click, remove };
      const mockDoc = {
        createElement: vi.fn(() => link),
        body: { appendChild }
      };
      const mockUrl = {
        createObjectURL: vi.fn(() => 'blob:humnote-test'),
        revokeObjectURL: vi.fn()
      };

      const score = {
        title: 'Download Test',
        timeSignature: '4/4',
        bpm: 100,
        notes: [{ midi: 67, isRest: false, baseBeats: 4 }]
      };

      const res = downloadScoreAsMusicXml(score, {
        document: mockDoc,
        URL: mockUrl
      });

      expect(res.ok).toBe(true);
      expect(res.filename).toBe('Download-Test.musicxml');
      expect(res.version).toBe('3.1');
      expect(mockDoc.createElement).toHaveBeenCalledWith('a');
      expect(mockUrl.createObjectURL).toHaveBeenCalledTimes(1);
      expect(link.href).toBe('blob:humnote-test');
      expect(link.download).toBe('Download-Test.musicxml');
      expect(appendChild).toHaveBeenCalledWith(link);
      expect(click).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(1);

      vi.runAllTimers();
      expect(mockUrl.revokeObjectURL).toHaveBeenCalledWith('blob:humnote-test');

      const unavailable = downloadScoreAsMusicXml(score, {
        document: null,
        URL: null
      });
      expect(unavailable.ok).toBe(false);
      expect(unavailable.reason).toBe('download_unavailable');
    } finally {
      vi.useRealTimers();
    }
  });
});
