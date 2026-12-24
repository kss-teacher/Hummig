import {
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import { buildPlaybackTimeline } from '../audio/scorePlayback.js';
import {
  DEFAULT_EXPORT_FILENAME,
  DEFAULT_UNTITLED_TITLE,
  buildExportFilename,
  triggerBlobDownload
} from './imageExport.js';

export const DEFAULT_MIDI_PPQ = 480;
export const DEFAULT_MIDI_MELODY_CHANNEL = 0;
export const DEFAULT_MIDI_CHORD_CHANNEL = 1;
export const DEFAULT_MIDI_MELODY_VELOCITY = 96;
export const DEFAULT_MIDI_CHORD_VELOCITY = 62;
export const DEFAULT_MIDI_MELODY_PROGRAM = 0;
export const DEFAULT_MIDI_CHORD_PROGRAM = 0;
export const MIDI_MIME_TYPE = 'audio/midi';

const MIN_MIDI_PPQ = 24;
const MAX_MIDI_PPQ = 32767;
const MIN_BPM = 30;
const MAX_BPM = 260;
const MICROSECONDS_PER_MINUTE = 60000000;
const HEADER_CHUNK_ID = Object.freeze([0x4d, 0x54, 0x68, 0x64]);
const TRACK_CHUNK_ID = Object.freeze([0x4d, 0x54, 0x72, 0x6b]);
const END_OF_TRACK_BYTES = Object.freeze([0xff, 0x2f, 0x00]);

const ORDER_META = 0;
const ORDER_PROGRAM = 1;
const ORDER_NOTE_OFF = 2;
const ORDER_NOTE_ON = 3;
const ORDER_END = 99;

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

const encodeUtf8 = (text) => {
  const str = String(text ?? '');
  if (typeof TextEncoder === 'function') {
    return Array.from(new TextEncoder().encode(str));
  }
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
};

export function encodeVlq(value) {
  let num = Math.max(0, Math.floor(Number(value) || 0));
  const buffer = [num & 0x7f];
  num = Math.floor(num / 128);
  while (num > 0) {
    buffer.push((num & 0x7f) | 0x80);
    num = Math.floor(num / 128);
  }
  buffer.reverse();
  return buffer;
}

export function encodeUint16BE(value) {
  const num = clampInt(value, 0, 0xffff, 0);
  return [(num >>> 8) & 0xff, num & 0xff];
}

export function encodeUint32BE(value) {
  const num = clampInt(value, 0, 0xffffffff, 0);
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff
  ];
}

export function bpmToTempoMicroseconds(bpm = DEFAULT_BPM) {
  const safeBpm = clampInt(bpm, MIN_BPM, MAX_BPM, DEFAULT_BPM);
  return Math.max(1, Math.round(MICROSECONDS_PER_MINUTE / safeBpm));
}

export function timeSignatureToMetaBytes(timeSig = DEFAULT_TIME_SIGNATURE) {
  const ts = typeof timeSig === 'object' && timeSig !== null && Number.isFinite(Number(timeSig.beats))
    ? timeSig
    : getTimeSignature(timeSig);
  const numerator = clampInt(ts.beats, 1, 255, 4);
  const unit = toPositive(ts.beatUnit, 4);
  const denominatorPow = clampInt(Math.round(Math.log2(unit)), 0, 7, 2);
  let clocksPerClick = 24;
  if (unit === 8) {
    clocksPerClick = numerator % 3 === 0 ? 36 : 12;
  } else if (unit === 2) {
    clocksPerClick = 48;
  }
  return [0xff, 0x58, 0x04, numerator, denominatorPow, clocksPerClick, 8];
}

export function keySignatureToMetaBytes(keySigOrSemitones = 0, mode = 'major') {
  const ks = (
    keySigOrSemitones &&
    typeof keySigOrSemitones === 'object' &&
    Number.isFinite(Number(keySigOrSemitones.fifths))
  )
    ? keySigOrSemitones
    : getKeySignature(normalizePitchClass(keySigOrSemitones));
  const sf = clampInt(ks.fifths, -7, 7, 0);
  const sfByte = sf < 0 ? 256 + sf : sf;
  const modeByte = mode === 'minor' ? 1 : 0;
  return [0xff, 0x59, 0x02, sfByte & 0xff, modeByte];
}

const buildTrackNameMetaBytes = (title) => {
  const encoded = encodeUtf8(title);
  return [0xff, 0x03, ...encodeVlq(encoded.length), ...encoded];
};

const buildTempoMetaBytes = (bpm) => {
  const mpqn = bpmToTempoMicroseconds(bpm);
  return [0xff, 0x51, 0x03, (mpqn >>> 16) & 0xff, (mpqn >>> 8) & 0xff, mpqn & 0xff];
};

const buildProgramChangeBytes = (channel, program) => (
  [0xc0 | clampInt(channel, 0, 15, 0), clampInt(program, 0, 127, 0)]
);

const buildNoteOnBytes = (channel, midi, velocity) => (
  [0x90 | clampInt(channel, 0, 15, 0), clampInt(midi, 0, 127, 60), clampInt(velocity, 1, 127, 96)]
);

const buildNoteOffBytes = (channel, midi) => (
  [0x80 | clampInt(channel, 0, 15, 0), clampInt(midi, 0, 127, 60), 0x00]
);

const resolveScoreData = (scoreInput, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const shouldReadStore = opts.fromStore === true || scoreInput === undefined || scoreInput === null;
  const storeState = shouldReadStore && store && typeof store.getState === 'function'
    ? store.getState()
    : null;
  const src = scoreInput && typeof scoreInput === 'object' ? scoreInput : (storeState || {});

  const notes = Array.isArray(src.notes)
    ? src.notes
    : (Array.isArray(src.scoreNotes) ? src.scoreNotes : []);
  const measureChords = src.measureChords && typeof src.measureChords === 'object'
    ? src.measureChords
    : {};
  const ts = getTimeSignature(opts.timeSignature || src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(
    opts.keySemitones ?? opts.transposeSemitones ?? src.keySemitones ?? src.transposeSemitones ?? 0
  );
  const ks = getKeySignature(transposeSemitones);
  const mode = (opts.mode ?? src.mode ?? src.keyMode) === 'minor' ? 'minor' : 'major';
  const rawTitle = opts.title ?? src.title ?? src.scoreTitle ?? '';
  const title = normalizeTitle(rawTitle, '');
  const bpm = clampInt(opts.bpm ?? src.bpm, MIN_BPM, MAX_BPM, DEFAULT_BPM);
  const includeChords = opts.includeChords !== undefined
    ? Boolean(opts.includeChords)
    : (src.includeChords !== undefined ? Boolean(src.includeChords) : true);
  const repeatEnabled = opts.repeatEnabled !== undefined ? Boolean(opts.repeatEnabled) : true;

  return {
    title,
    notes,
    measureChords,
    ts,
    timeSignature: ts.id,
    transposeSemitones,
    ks,
    mode,
    bpm,
    includeChords,
    repeatEnabled
  };
};

const normalizeNoteSpansWithoutOverlap = (rawItems) => {
  const buckets = new Map();
  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || item.endTick <= item.startTick) continue;
    const key = (item.channel << 8) | item.midi;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push({ ...item });
  }

  const resolved = [];
  buckets.forEach((list) => {
    list.sort((a, b) => (
      a.startTick !== b.startTick
        ? a.startTick - b.startTick
        : (a.endTick !== b.endTick ? a.endTick - b.endTick : a.seq - b.seq)
    ));
    for (let i = 0; i < list.length; i += 1) {
      const cur = list[i];
      if (i + 1 < list.length && cur.endTick > list[i + 1].startTick) {
        cur.endTick = list[i + 1].startTick;
      }
      if (cur.endTick > cur.startTick) {
        resolved.push(cur);
      }
    }
  });

  return resolved;
};

export function buildMidiEvents(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const data = resolveScoreData(scoreInput, opts);
  const ppq = clampInt(opts.ppq, MIN_MIDI_PPQ, MAX_MIDI_PPQ, DEFAULT_MIDI_PPQ);
  const tickScale = ppq / TICKS_PER_QUARTER;
  const melodyChannel = clampInt(opts.melodyChannel, 0, 15, DEFAULT_MIDI_MELODY_CHANNEL);
  const chordChannel = clampInt(opts.chordChannel, 0, 15, DEFAULT_MIDI_CHORD_CHANNEL);
  const melodyVelocity = clampInt(opts.melodyVelocity, 1, 127, DEFAULT_MIDI_MELODY_VELOCITY);
  const chordVelocity = clampInt(opts.chordVelocity, 1, 127, DEFAULT_MIDI_CHORD_VELOCITY);
  const melodyProgram = clampInt(opts.melodyProgram, 0, 127, DEFAULT_MIDI_MELODY_PROGRAM);
  const chordProgram = clampInt(opts.chordProgram, 0, 127, DEFAULT_MIDI_CHORD_PROGRAM);
  const includeProgramChanges = opts.includeProgramChanges !== false;
  const includeTrackName = opts.includeTrackName !== false;
  const melodyGate = clampNumber(toPositive(opts.melodyGate, 1), 0.1, 1);
  const chordGate = clampNumber(toPositive(opts.chordGate, 1), 0.1, 1);
  const fallbackTitle = typeof opts.fallbackTitle === 'string' && opts.fallbackTitle.trim()
    ? opts.fallbackTitle.trim()
    : DEFAULT_UNTITLED_TITLE;
  const trackTitle = data.title || fallbackTitle;

  const timeline = buildPlaybackTimeline(
    {
      notes: data.notes,
      measureChords: data.measureChords,
      timeSignature: data.ts.id
    },
    {
      startNoteIdx: opts.startNoteIdx ?? 0,
      repeatEnabled: data.repeatEnabled,
      includeChords: data.includeChords,
      maxSteps: opts.maxSteps
    }
  );

  const scaledTotalTicks = Math.max(0, Math.round(timeline.totalTicks * tickScale));
  let seq = 0;
  const events = [];

  if (includeTrackName && trackTitle) {
    events.push({
      tick: 0,
      order: ORDER_META,
      seq: seq++,
      bytes: buildTrackNameMetaBytes(trackTitle)
    });
  }

  events.push({
    tick: 0,
    order: ORDER_META,
    seq: seq++,
    bytes: buildTempoMetaBytes(data.bpm)
  });
  events.push({
    tick: 0,
    order: ORDER_META,
    seq: seq++,
    bytes: timeSignatureToMetaBytes(data.ts)
  });
  events.push({
    tick: 0,
    order: ORDER_META,
    seq: seq++,
    bytes: keySignatureToMetaBytes(data.ks, data.mode)
  });

  if (includeProgramChanges) {
    events.push({
      tick: 0,
      order: ORDER_PROGRAM,
      seq: seq++,
      bytes: buildProgramChangeBytes(melodyChannel, melodyProgram)
    });
    if (data.includeChords && chordChannel !== melodyChannel && timeline.chordEvents.length > 0) {
      events.push({
        tick: 0,
        order: ORDER_PROGRAM,
        seq: seq++,
        bytes: buildProgramChangeBytes(chordChannel, chordProgram)
      });
    }
  }

  const rawNoteItems = [];
  let melodyNoteCount = 0;
  let chordNoteCount = 0;

  for (let i = 0; i < timeline.melodyEvents.length; i += 1) {
    const ev = timeline.melodyEvents[i];
    if (!ev || !ev.shouldTriggerTone || ev.isRest || !Number.isFinite(Number(ev.midi)) || ev.midi < 0) {
      continue;
    }
    const startTick = Math.max(0, Math.round(ev.playbackTick * tickScale));
    const rawDur = Math.max(1, Math.round(ev.soundTicks * tickScale * melodyGate));
    rawNoteItems.push({
      channel: melodyChannel,
      midi: clampInt(ev.midi, 0, 127, 60),
      velocity: melodyVelocity,
      startTick,
      endTick: startTick + rawDur,
      seq: seq++
    });
    melodyNoteCount += 1;
  }

  if (data.includeChords) {
    for (let i = 0; i < timeline.chordEvents.length; i += 1) {
      const chEv = timeline.chordEvents[i];
      if (!chEv || !Array.isArray(chEv.midis) || chEv.midis.length === 0) continue;
      const startTick = Math.max(0, Math.round(chEv.playbackTick * tickScale));
      const rawDur = Math.max(1, Math.round(chEv.durationTicks * tickScale * chordGate));
      for (let j = 0; j < chEv.midis.length; j += 1) {
        const midi = Number(chEv.midis[j]);
        if (!Number.isFinite(midi)) continue;
        rawNoteItems.push({
          channel: chordChannel,
          midi: clampInt(midi, 0, 127, 60),
          velocity: chordVelocity,
          startTick,
          endTick: startTick + rawDur,
          seq: seq++
        });
        chordNoteCount += 1;
      }
    }
  }

  const resolvedNotes = normalizeNoteSpansWithoutOverlap(rawNoteItems);
  let maxEndTick = scaledTotalTicks;

  for (let i = 0; i < resolvedNotes.length; i += 1) {
    const item = resolvedNotes[i];
    events.push({
      tick: item.startTick,
      order: ORDER_NOTE_ON,
      seq: seq++,
      bytes: buildNoteOnBytes(item.channel, item.midi, item.velocity)
    });
    events.push({
      tick: item.endTick,
      order: ORDER_NOTE_OFF,
      seq: seq++,
      bytes: buildNoteOffBytes(item.channel, item.midi)
    });
    if (item.endTick > maxEndTick) {
      maxEndTick = item.endTick;
    }
  }

  events.push({
    tick: maxEndTick,
    order: ORDER_END,
    seq: seq++,
    bytes: Array.from(END_OF_TRACK_BYTES)
  });

  events.sort((a, b) => (
    a.tick !== b.tick
      ? a.tick - b.tick
      : (a.order !== b.order ? a.order - b.order : a.seq - b.seq)
  ));

  return {
    ppq,
    bpm: data.bpm,
    ts: data.ts,
    timeSignature: data.ts.id,
    ks: data.ks,
    keyName: data.ks.name,
    mode: data.mode,
    title: trackTitle,
    rawTitle: data.title,
    totalTicks: maxEndTick,
    noteCount: melodyNoteCount,
    chordCount: data.includeChords ? timeline.chordEvents.length : 0,
    chordNoteCount,
    events
  };
}

export function buildMidiBytes(scoreInput = undefined, options = {}) {
  const built = buildMidiEvents(scoreInput, options);
  const trackData = [];
  let prevTick = 0;

  for (let i = 0; i < built.events.length; i += 1) {
    const ev = built.events[i];
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    const vlq = encodeVlq(delta);
    for (let j = 0; j < vlq.length; j += 1) {
      trackData.push(vlq[j]);
    }
    for (let j = 0; j < ev.bytes.length; j += 1) {
      trackData.push(ev.bytes[j]);
    }
  }

  const headerBytes = [
    ...HEADER_CHUNK_ID,
    ...encodeUint32BE(6),
    ...encodeUint16BE(0),
    ...encodeUint16BE(1),
    ...encodeUint16BE(built.ppq)
  ];

  const trackHeaderBytes = [
    ...TRACK_CHUNK_ID,
    ...encodeUint32BE(trackData.length)
  ];

  const out = new Uint8Array(headerBytes.length + trackHeaderBytes.length + trackData.length);
  out.set(headerBytes, 0);
  out.set(trackHeaderBytes, headerBytes.length);
  out.set(trackData, headerBytes.length + trackHeaderBytes.length);
  return out;
}

export function buildMidiArrayBuffer(scoreInput = undefined, options = {}) {
  const bytes = buildMidiBytes(scoreInput, options);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function buildMidiBlob(scoreInput = undefined, options = {}) {
  if (typeof Blob !== 'function') {
    return null;
  }
  const bytes = buildMidiBytes(scoreInput, options);
  return new Blob([bytes], { type: MIDI_MIME_TYPE });
}

export function exportScoreAsMidi(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  try {
    const meta = buildMidiEvents(scoreInput, opts);
    const bytes = buildMidiBytes(scoreInput, opts);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const blob = typeof Blob === 'function'
      ? new Blob([bytes], { type: MIDI_MIME_TYPE })
      : null;
    const filename = opts.filename || buildExportFilename(meta.rawTitle, 'mid', DEFAULT_EXPORT_FILENAME);
    return {
      ok: true,
      bytes,
      buffer,
      blob,
      filename,
      mimeType: MIDI_MIME_TYPE,
      size: bytes.byteLength,
      ppq: meta.ppq,
      bpm: meta.bpm,
      totalTicks: meta.totalTicks,
      noteCount: meta.noteCount,
      chordCount: meta.chordCount,
      meta: {
        title: meta.title,
        rawTitle: meta.rawTitle,
        keyName: meta.keyName,
        mode: meta.mode,
        timeSignature: meta.timeSignature,
        bpm: meta.bpm,
        noteCount: meta.noteCount,
        chordCount: meta.chordCount
      }
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function downloadScoreAsMidi(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const exported = exportScoreAsMidi(scoreInput, opts);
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
    ppq: exported.ppq,
    bpm: exported.bpm,
    totalTicks: exported.totalTicks,
    noteCount: exported.noteCount,
    chordCount: exported.chordCount,
    meta: exported.meta
  };
}

export const midiExport = Object.freeze({
  DEFAULT_MIDI_PPQ,
  DEFAULT_MIDI_MELODY_CHANNEL,
  DEFAULT_MIDI_CHORD_CHANNEL,
  DEFAULT_MIDI_MELODY_VELOCITY,
  DEFAULT_MIDI_CHORD_VELOCITY,
  DEFAULT_MIDI_MELODY_PROGRAM,
  DEFAULT_MIDI_CHORD_PROGRAM,
  MIDI_MIME_TYPE,
  encodeVlq,
  encodeUint16BE,
  encodeUint32BE,
  bpmToTempoMicroseconds,
  timeSignatureToMetaBytes,
  keySignatureToMetaBytes,
  buildMidiEvents,
  buildMidiBytes,
  buildMidiArrayBuffer,
  buildMidiBlob,
  exportScoreAsMidi,
  downloadScoreAsMidi
});

export default midiExport;
