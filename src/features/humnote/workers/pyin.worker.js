import {
  DEFAULT_A4_FREQ,
  DEFAULT_BPM,
  DEFAULT_NOISE_GATE_DB,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE,
  MAX_RECORDING_SECONDS,
  MIDI_MAX,
  MIDI_MIN,
  TARGET_ANALYSIS_SR,
  VOCAL_MAX_FREQ,
  VOCAL_MIN_FREQ
} from '../../../shared/core/constants.js';
import {
  clampMidi,
  getBeatDurationMs,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass,
  snapMidiToScale
} from '../../../shared/core/musicTheory.js';
import {
  computeFrameEnergies,
  estimateAdaptiveGateDb,
  prepareVocalPcm16k
} from '../dsp/preprocess.js';
import {
  estimateGlobalCentOffsetDetails,
  extractPYINCandidates,
  reweightCandidatesByRegister
} from '../dsp/pyinCandidates.js';
import {
  decodeContinuousPitchHMM,
  smoothPitchContour10ms
} from '../dsp/pitchHmm.js';
import {
  estimateTempoFromIOIDetails,
  segmentPitchStatesWithOnsets
} from '../dsp/segmentation.js';
import {
  detectKeyKrumhansl,
  suggestChordsHMM
} from '../dsp/harmony.js';
import {
  createNoteEvent,
  createRestEvent,
  quantizeBeatsToDurationSpec
} from '../score/noteModel.js';
import { cleanupScore } from '../score/cleanup.js';

const CANDIDATE_GATE_MARGIN_DB = 5;
const CANDIDATE_CHUNK_FRAMES = 120;
const OCTAVE_SHIFT_CANDIDATES = Object.freeze([-24, -12, 0, 12, 24]);

let activeJobId = null;
let jobSeq = 0;
const cancelledJobs = new Set();

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toFiniteNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const normalizePcmInput = (rawPcm) => {
  if (!rawPcm) return new Float32Array(0);
  if (rawPcm instanceof Float32Array) return rawPcm;
  if (rawPcm instanceof ArrayBuffer) {
    const usableBytes = rawPcm.byteLength - (rawPcm.byteLength % 4);
    return usableBytes > 0 ? new Float32Array(rawPcm, 0, usableBytes / 4) : new Float32Array(0);
  }
  if (ArrayBuffer.isView(rawPcm) || Array.isArray(rawPcm)) {
    return rawPcm;
  }
  return new Float32Array(0);
};

const computeMedian = (values) => {
  if (!Array.isArray(values) || values.length === 0) return 60;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) * 0.5;
};

const computeOctaveShift = (segments, minMidi = MIDI_MIN, maxMidi = MIDI_MAX) => {
  const midis = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg || seg.isRest) continue;
    const midi = Number.isFinite(Number(seg.midi)) ? Math.round(Number(seg.midi)) : Math.round(Number(seg.midiFloat));
    if (Number.isFinite(midi) && midi > 0) {
      midis.push(midi);
    }
  }
  if (midis.length === 0) return 0;

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < midis.length; i += 1) {
    if (midis[i] < minVal) minVal = midis[i];
    if (midis[i] > maxVal) maxVal = midis[i];
  }
  if (minVal >= minMidi && maxVal <= maxMidi) return 0;

  const median = computeMedian(midis);
  let bestShift = 0;
  let bestInRange = -1;
  let bestCenterDist = Infinity;

  for (let i = 0; i < OCTAVE_SHIFT_CANDIDATES.length; i += 1) {
    const shift = OCTAVE_SHIFT_CANDIDATES[i];
    let inRange = 0;
    for (let j = 0; j < midis.length; j += 1) {
      const candidate = midis[j] + shift;
      if (candidate >= minMidi && candidate <= maxMidi) {
        inRange += 1;
      }
    }
    const centerDist = Math.abs(median + shift - 60);
    if (
      inRange > bestInRange ||
      (inRange === bestInRange && centerDist < bestCenterDist) ||
      (inRange === bestInRange && centerDist === bestCenterDist && Math.abs(shift) < Math.abs(bestShift))
    ) {
      bestShift = shift;
      bestInRange = inRange;
      bestCenterDist = centerDist;
    }
  }

  return bestShift;
};

const buildFallbackKeyInfo = (keySemitones, preferFlatOverride) => {
  const normalized = normalizePitchClass(keySemitones);
  const ks = getKeySignature(normalized);
  const preferFlat = typeof preferFlatOverride === 'boolean'
    ? preferFlatOverride
    : ks.type === 'flat';
  return {
    keySemitones: normalized,
    relativeMajorKey: normalized,
    rootPc: normalized,
    mode: 'major',
    name: ks.name,
    label: ks.name,
    majorKeyName: ks.name,
    preferFlat,
    fifths: ks.fifths,
    keySignature: ks,
    correlation: 0,
    confidence: 1,
    usedFallback: true
  };
};

const quantizeSegmentsToNotes = (segments, bpm, options = {}) => {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { notes: [], octaveShift: 0 };
  }

  const safeBpm = toPositiveNumber(bpm, DEFAULT_BPM);
  const quarterMs = 60000 / safeBpm;
  const allowDotted = options.allowDotted !== false;
  const allowTriplets = options.allowTriplets !== false;
  const minBaseBeats = toPositiveNumber(options.minBaseBeats, 0.25);
  const maxBaseBeats = Math.max(minBaseBeats, toPositiveNumber(options.maxBaseBeats, 4));
  const targetKeySemitones = normalizePitchClass(options.keySemitones || 0);
  const preferFlat = Boolean(options.preferFlat);
  const scaleMode = options.scaleMode === 'diatonic' ? 'diatonic' : DEFAULT_SCALE_MODE;
  const octaveShift = computeOctaveShift(segments, MIDI_MIN, MIDI_MAX);

  const notes = [];
  let noteIndex = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg || typeof seg !== 'object') continue;
    const durMs = Number.isFinite(Number(seg.durationMs)) && Number(seg.durationMs) > 0
      ? Number(seg.durationMs)
      : (Number.isFinite(Number(seg.startMs)) && Number.isFinite(Number(seg.endMs))
        ? Math.max(0, Number(seg.endMs) - Number(seg.startMs))
        : 0);
    if (durMs <= 0) continue;

    let remainingBeats = durMs / quarterMs;

    if (seg.isRest) {
      if (remainingBeats < minBaseBeats * 0.5) continue;
      while (remainingBeats > maxBaseBeats + 0.25) {
        notes.push(createRestEvent(maxBaseBeats, { idPrefix: 'rec', index: noteIndex }));
        noteIndex += 1;
        remainingBeats -= maxBaseBeats;
      }
      if (remainingBeats > 0) {
        const spec = quantizeBeatsToDurationSpec(remainingBeats, {
          allowDotted,
          allowTriplets,
          minBaseBeats,
          maxBaseBeats
        });
        notes.push(createRestEvent(spec.baseBeats, {
          dotted: spec.dotted,
          triplet: spec.triplet,
          ticks: spec.ticks,
          idPrefix: 'rec',
          index: noteIndex
        }));
        noteIndex += 1;
      }
      continue;
    }

    const rawMidi = Number.isFinite(Number(seg.midi))
      ? Math.round(Number(seg.midi))
      : Math.round(Number(seg.midiFloat));
    if (!Number.isFinite(rawMidi) || rawMidi <= 0) continue;

    const shiftedMidi = clampMidi(rawMidi + octaveShift, MIDI_MIN, MIDI_MAX);
    const finalMidi = scaleMode === 'diatonic'
      ? clampMidi(snapMidiToScale(shiftedMidi, targetKeySemitones, scaleMode), MIDI_MIN, MIDI_MAX)
      : shiftedMidi;

    while (remainingBeats > maxBaseBeats + 0.25) {
      notes.push(createNoteEvent({
        midi: finalMidi,
        isRest: false,
        baseBeats: maxBaseBeats,
        dotted: false,
        triplet: false,
        preferFlat,
        tieToNext: true
      }, { idPrefix: 'rec', index: noteIndex }));
      noteIndex += 1;
      remainingBeats -= maxBaseBeats;
    }

    const spec = quantizeBeatsToDurationSpec(remainingBeats, {
      allowDotted,
      allowTriplets,
      minBaseBeats,
      maxBaseBeats
    });
    notes.push(createNoteEvent({
      midi: finalMidi,
      isRest: false,
      baseBeats: spec.baseBeats,
      dotted: spec.dotted,
      triplet: spec.triplet,
      ticks: spec.ticks,
      preferFlat,
      tieToNext: false
    }, { idPrefix: 'rec', index: noteIndex }));
    noteIndex += 1;
  }

  return { notes, octaveShift };
};

const yieldToEventLoop = () => new Promise((resolve) => {
  setTimeout(resolve, 0);
});

const buildEmptyResult = (jobId, ctx) => ({
  type: 'done',
  jobId,
  notes: [],
  segments: [],
  measureChords: {},
  chordSequence: [],
  key: ctx.keyInfo,
  keySemitones: ctx.keyInfo.relativeMajorKey,
  keyName: ctx.keyInfo.name,
  keyMode: ctx.keyInfo.mode,
  keyShift: 0,
  keyShiftLabel: '',
  preferFlat: ctx.keyInfo.preferFlat,
  cents: 0,
  centOffset: 0,
  estimatedBpm: ctx.fallbackBpm,
  bpm: ctx.fallbackBpm,
  tempoConfidence: 0,
  keyConfidence: 0,
  harmonyConfidence: 0,
  gateDb: ctx.gateDb,
  octaveShift: 0,
  truncated: Boolean(ctx.truncated),
  durationSec: Number(ctx.durationSec) || 0,
  originalDurationSec: Number(ctx.originalDurationSec) || 0,
  sampleRate: ctx.sampleRate,
  frameCount: ctx.frameCount || 0,
  registerCenterMidi: null,
  octaveAdjustedFrames: 0,
  meta: {
    count: 0,
    cents: 0,
    keyShift: 0,
    keyShiftLabel: '',
    keyName: ctx.keyInfo.name,
    keyMode: ctx.keyInfo.mode,
    bpm: ctx.fallbackBpm,
    truncated: Boolean(ctx.truncated)
  }
});

export async function runTranscriptionPipeline(payload = {}, callbacks = {}) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const jobId = data.jobId ?? `job_${Date.now()}_${++jobSeq}`;
  const isCancelled = typeof callbacks.isCancelled === 'function' ? callbacks.isCancelled : () => false;
  let lastPct = -1;
  let lastStage = '';

  const reportProgress = (pct, stage) => {
    const safePct = clampNumber(Math.round(Number(pct) || 0), 0, 100);
    if (safePct === lastPct && stage === lastStage) return;
    lastPct = safePct;
    lastStage = stage;
    if (typeof callbacks.onProgress === 'function') {
      callbacks.onProgress({ type: 'progress', jobId, pct: safePct, stage });
    }
  };

  const pcmInput = normalizePcmInput(data.pcm ?? data.samples ?? data.audioBuffer);
  const sampleRate = toPositiveNumber(data.sampleRate, TARGET_ANALYSIS_SR);
  const fallbackBpm = Math.round(clampNumber(toPositiveNumber(data.metroBpm ?? data.bpm, DEFAULT_BPM), 30, 260));
  const useFixedMetronome = Boolean(data.useFixedMetronome);
  const autoRestEnabled = data.autoRestEnabled !== false;
  const autoDetectKey = data.autoDetectKey !== false;
  const autoSuggestChords = data.autoSuggestChords !== false;
  const a4Freq = toPositiveNumber(data.a4Freq, DEFAULT_A4_FREQ);
  const ts = getTimeSignature(data.timeSignature || DEFAULT_TIME_SIGNATURE);
  const inputKeySemitones = normalizePitchClass(data.keySemitones ?? data.transposeSemitones ?? 0);
  const manualGateDb = toFiniteNumber(data.noiseGateDb, DEFAULT_NOISE_GATE_DB);
  const useAdaptiveGate = data.useAdaptiveGate !== false;
  const scaleMode = data.scaleMode === 'diatonic' ? 'diatonic' : DEFAULT_SCALE_MODE;
  const minFreq = toPositiveNumber(data.minFreq, VOCAL_MIN_FREQ);
  const maxFreq = Math.max(minFreq + 1, toPositiveNumber(data.maxFreq, VOCAL_MAX_FREQ));
  const maxSeconds = toPositiveNumber(data.maxSeconds, MAX_RECORDING_SECONDS);
  const baseKeyInfo = buildFallbackKeyInfo(
    inputKeySemitones,
    typeof data.preferFlat === 'boolean' ? data.preferFlat : undefined
  );

  reportProgress(0, 'preprocess');

  const prep = prepareVocalPcm16k(pcmInput, sampleRate, {
    targetSampleRate: toPositiveNumber(data.targetSampleRate, TARGET_ANALYSIS_SR),
    maxSeconds,
    lpfFreq: data.lpfFreq,
    hpfFreq: data.hpfFreq,
    normalize: data.normalize !== false
  });

  if (isCancelled()) return { cancelled: true, jobId };

  const energies = computeFrameEnergies(prep.pcm, prep.sr, {
    minFreq,
    maxFreq,
    winSec: data.winSec,
    hopSec: data.hopSec
  });

  const gateDb = useAdaptiveGate
    ? estimateAdaptiveGateDb(energies.frameDb, { fallbackDb: manualGateDb })
    : manualGateDb;

  if (energies.totalFrames <= 0 || prep.pcm.length === 0) {
    reportProgress(100, 'done');
    return buildEmptyResult(jobId, {
      keyInfo: baseKeyInfo,
      fallbackBpm,
      gateDb,
      truncated: prep.truncated,
      durationSec: prep.durationSec,
      originalDurationSec: prep.originalDurationSec,
      sampleRate: prep.sr,
      frameCount: 0
    });
  }

  reportProgress(5, 'candidates');

  const rawFrames = new Array(energies.totalFrames);
  const cmndfBuffer = new Float32Array(energies.maxTau + 1);
  const candidateThresholdDb = gateDb - CANDIDATE_GATE_MARGIN_DB;
  const chunkFrames = Math.max(30, Math.round(Number(data.chunkFrames) || CANDIDATE_CHUNK_FRAMES));

  for (let f = 0; f < energies.totalFrames; f += 1) {
    const db = energies.frameDb[f];
    const cands = db >= candidateThresholdDb
      ? extractPYINCandidates(
        prep.pcm,
        f * energies.hop,
        energies.winSize,
        energies.minTau,
        energies.maxTau,
        prep.sr,
        {
          a4Freq,
          minFreq,
          maxFreq,
          cmndfBuffer
        }
      )
      : [];

    rawFrames[f] = {
      tMs: ((f * energies.hop) / prep.sr) * 1000,
      rms: energies.frameRms[f],
      db,
      cands
    };

    if (f > 0 && f % chunkFrames === 0) {
      reportProgress(5 + (f / energies.totalFrames) * 60, 'candidates');
      await yieldToEventLoop();
      if (isCancelled()) return { cancelled: true, jobId };
    }
  }

  reportProgress(66, 'register_calibration');

  const registerInfo = reweightCandidatesByRegister(rawFrames, gateDb);
  const centInfo = estimateGlobalCentOffsetDetails(rawFrames, gateDb);
  const centOffset = centInfo.offsetSemitones;
  const cents = centInfo.cents;

  if (isCancelled()) return { cancelled: true, jobId };

  reportProgress(72, 'hmm');

  const hmmFrames = decodeContinuousPitchHMM(rawFrames, gateDb, centOffset, { a4Freq });
  const smoothedFrames = smoothPitchContour10ms(hmmFrames, { a4Freq });

  if (isCancelled()) return { cancelled: true, jobId };

  reportProgress(84, 'segmentation');

  const initialBeatMs = getBeatDurationMs(fallbackBpm, ts);
  const segments = segmentPitchStatesWithOnsets(smoothedFrames, initialBeatMs, autoRestEnabled, {
    a4Freq
  });

  if (segments.length === 0) {
    reportProgress(100, 'done');
    return {
      ...buildEmptyResult(jobId, {
        keyInfo: baseKeyInfo,
        fallbackBpm,
        gateDb,
        truncated: prep.truncated,
        durationSec: prep.durationSec,
        originalDurationSec: prep.originalDurationSec,
        sampleRate: prep.sr,
        frameCount: energies.totalFrames
      }),
      cents,
      centOffset,
      registerCenterMidi: registerInfo.centerMidi,
      octaveAdjustedFrames: registerInfo.octaveAdjustedCount
    };
  }

  const tempoInfo = estimateTempoFromIOIDetails(segments, fallbackBpm, useFixedMetronome);
  const estimatedBpm = tempoInfo.bpm;

  if (isCancelled()) return { cancelled: true, jobId };

  reportProgress(90, 'harmony');

  const keyInfo = autoDetectKey
    ? detectKeyKrumhansl(segments, {
      fallbackKey: inputKeySemitones,
      fallbackMode: 'major',
      minNotes: 2
    })
    : baseKeyInfo;

  const targetKeySemitones = keyInfo.relativeMajorKey;
  const targetPreferFlat = autoDetectKey && !keyInfo.usedFallback && !data.forcePreferFlat
    ? Boolean(keyInfo.preferFlat)
    : (typeof data.preferFlat === 'boolean' ? data.preferFlat : Boolean(keyInfo.preferFlat));
  const keyShift = normalizePitchClass(targetKeySemitones - inputKeySemitones);

  reportProgress(96, 'quantize');

  const quantized = quantizeSegmentsToNotes(segments, estimatedBpm, {
    allowDotted: data.allowDotted,
    allowTriplets: data.allowTriplets,
    minBaseBeats: data.minBaseBeats,
    maxBaseBeats: data.maxBaseBeats,
    keySemitones: targetKeySemitones,
    preferFlat: targetPreferFlat,
    scaleMode
  });

  const cleaned = cleanupScore(quantized.notes, {
    timeSignature: ts.id,
    cleanShortNotes: false,
    cleanShortRests: false,
    mergeRests: true,
    cleanOrphanTies: true,
    trimLeadingRests: true,
    trimTrailingRests: true
  });

  const finalNotes = cleaned.notes;
  const harmonyResult = autoSuggestChords && finalNotes.length > 0
    ? suggestChordsHMM(finalNotes, {
      timeSignature: ts.id,
      bpm: estimatedBpm,
      keyInfo,
      preferFlat: targetPreferFlat,
      repeatChordEachBar: true
    })
    : {
      measureChords: {},
      chordSequence: [],
      confidence: 0
    };

  if (isCancelled()) return { cancelled: true, jobId };

  reportProgress(100, 'done');

  return {
    type: 'done',
    jobId,
    notes: finalNotes,
    segments,
    measureChords: harmonyResult.measureChords,
    chordSequence: harmonyResult.chordSequence,
    key: keyInfo,
    keySemitones: targetKeySemitones,
    keyName: keyInfo.name,
    keyMode: keyInfo.mode,
    keyShift,
    keyShiftLabel: '',
    preferFlat: targetPreferFlat,
    cents,
    centOffset,
    centCoherence: centInfo.coherence,
    estimatedBpm,
    bpm: estimatedBpm,
    tempoConfidence: tempoInfo.confidence,
    keyConfidence: keyInfo.confidence,
    harmonyConfidence: harmonyResult.confidence,
    gateDb,
    octaveShift: quantized.octaveShift,
    truncated: prep.truncated,
    durationSec: prep.durationSec,
    originalDurationSec: prep.originalDurationSec,
    sampleRate: prep.sr,
    frameCount: energies.totalFrames,
    registerCenterMidi: registerInfo.centerMidi,
    octaveAdjustedFrames: registerInfo.octaveAdjustedCount,
    meta: {
      count: finalNotes.filter((note) => !note.isRest).length,
      cents,
      keyShift,
      keyShiftLabel: '',
      keyName: keyInfo.name,
      keyMode: keyInfo.mode,
      bpm: estimatedBpm,
      truncated: prep.truncated
    }
  };
}

const postToMain = (message) => {
  if (typeof self !== 'undefined' && self && typeof self.postMessage === 'function') {
    self.postMessage(message);
  }
};

const handleWorkerMessage = async (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;

  const messageType = typeof data.type === 'string'
    ? data.type
    : (data.pcm !== undefined || data.samples !== undefined || data.audioBuffer !== undefined
      ? 'transcribe'
      : '');

  if (messageType === 'cancel') {
    const targetJobId = data.jobId ?? activeJobId;
    if (targetJobId !== null && targetJobId !== undefined) {
      cancelledJobs.add(targetJobId);
      if (activeJobId === targetJobId) {
        activeJobId = null;
      }
      postToMain({ type: 'cancelled', jobId: targetJobId });
    }
    return;
  }

  if (messageType !== 'transcribe' && messageType !== 'analyze') {
    return;
  }

  const jobId = data.jobId ?? `job_${Date.now()}_${++jobSeq}`;
  if (activeJobId !== null && activeJobId !== jobId) {
    cancelledJobs.add(activeJobId);
  }
  activeJobId = jobId;
  cancelledJobs.delete(jobId);

  const isCancelled = () => cancelledJobs.has(jobId) || activeJobId !== jobId;

  try {
    const result = await runTranscriptionPipeline({ ...data, jobId }, {
      isCancelled,
      onProgress: (progressMsg) => {
        if (!isCancelled()) {
          postToMain(progressMsg);
        }
      }
    });

    if (result && result.cancelled) {
      postToMain({ type: 'cancelled', jobId });
      return;
    }

    if (!isCancelled()) {
      postToMain(result);
    }
  } catch (error) {
    if (!isCancelled()) {
      postToMain({
        type: 'error',
        jobId,
        code: error && typeof error.code === 'string' ? error.code : 'transcribe_failed',
        message: error && typeof error.message === 'string' ? error.message : String(error)
      });
    }
  } finally {
    cancelledJobs.delete(jobId);
    if (activeJobId === jobId) {
      activeJobId = null;
    }
  }
};

if (typeof self !== 'undefined' && self && typeof self.postMessage === 'function') {
  self.onmessage = handleWorkerMessage;
}

export default runTranscriptionPipeline;
