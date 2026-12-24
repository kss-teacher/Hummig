import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_A4_FREQ,
  DEFAULT_BPM
} from '../../../shared/core/constants.js';
import { midiToFreq } from '../../../shared/core/musicTheory.js';
import { computeMedianValue } from './pitchHmm.js';

export const DEFAULT_HOP_MS = 10;
export const DEFAULT_STAY_SEMITONES = 0.55;
export const DEFAULT_FAST_JUMP_SEMITONES = 0.9;
export const DEFAULT_CHANGE_CONFIRM_FRAMES = 3;
export const DEFAULT_FAST_CONFIRM_FRAMES = 2;
export const DEFAULT_ONSET_DIP_DB = 5.0;
export const DEFAULT_ONSET_JUMP_DB = 3.5;
export const DEFAULT_ONSET_MIN_GAP_MS = 110;
export const DEFAULT_MIN_NOTE_MS = 75;
export const DEFAULT_MIN_REST_MS = 120;
export const DEFAULT_MIN_IOI_MS = 120;
export const DEFAULT_MAX_IOI_MS = 2600;

export const TEMPO_SUBDIVISIONS = Object.freeze([
  Object.freeze({ ratio: 1, weight: 1.0 }),
  Object.freeze({ ratio: 0.5, weight: 0.9 }),
  Object.freeze({ ratio: 2, weight: 0.85 }),
  Object.freeze({ ratio: 1.5, weight: 0.72 }),
  Object.freeze({ ratio: 3, weight: 0.58 }),
  Object.freeze({ ratio: 4, weight: 0.52 }),
  Object.freeze({ ratio: 0.25, weight: 0.42 }),
  Object.freeze({ ratio: 2 / 3, weight: 0.38 }),
  Object.freeze({ ratio: 0.75, weight: 0.36 }),
  Object.freeze({ ratio: 1 / 3, weight: 0.32 })
]);

const SILENCE_DB = -100;
const MIN_SEARCH_BPM = 50;
const MAX_SEARCH_BPM = 200;
const NATURAL_TEMPO_CENTER_BPM = 108;

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const clampBpm = (value, fallback = DEFAULT_BPM) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(fallback)));
  }
  return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(numeric)));
};

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const toPositiveInt = (value, fallback) => {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const dbToLinear = (db) => {
  const numeric = Number(db);
  if (!Number.isFinite(numeric) || numeric <= SILENCE_DB) return 0;
  return Math.pow(10, numeric / 20);
};

const rmsToDbSafe = (rms) => {
  const numeric = Number(rms);
  if (!Number.isFinite(numeric) || numeric <= 1e-6) return SILENCE_DB;
  return 20 * Math.log10(numeric);
};

const inferHopMs = (frames, overrideHopMs = undefined) => {
  const explicit = Number(overrideHopMs);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  if (!Array.isArray(frames) || frames.length < 2) return DEFAULT_HOP_MS;
  const diffs = [];
  const limit = Math.min(frames.length - 1, 20);
  for (let i = 0; i < limit; i += 1) {
    const t0 = Number(frames[i] && frames[i].tMs);
    const t1 = Number(frames[i + 1] && frames[i + 1].tMs);
    if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) {
      diffs.push(t1 - t0);
    }
  }
  if (diffs.length === 0) return DEFAULT_HOP_MS;
  const med = computeMedianValue(diffs);
  return Number.isFinite(med) && med > 0 ? med : DEFAULT_HOP_MS;
};

const extractFrameMidi = (frame) => {
  if (!frame || typeof frame !== 'object') return null;
  if (frame.voiced === false) return null;
  const candidates = [frame.smoothedMidi, frame.midiFloat, frame.rawMidiFloat, frame.hmmMidi, frame.midi];
  for (let i = 0; i < candidates.length; i += 1) {
    const raw = candidates[i];
    if (raw === null || raw === undefined) continue;
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric;
    }
  }
  return null;
};

const normalizeFrames = (rawFrames, hopMs) => {
  const count = rawFrames.length;
  const frames = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const src = rawFrames[i] && typeof rawFrames[i] === 'object' ? rawFrames[i] : {};
    const midiFloat = extractFrameMidi(src);
    const tMs = Number.isFinite(Number(src.tMs)) ? Number(src.tMs) : i * hopMs;
    const rawDb = Number(src.db);
    const rawRms = Number(src.rms);
    const db = Number.isFinite(rawDb) ? rawDb : (Number.isFinite(rawRms) && rawRms > 0 ? rmsToDbSafe(rawRms) : SILENCE_DB);
    const rms = Number.isFinite(rawRms) && rawRms >= 0 ? rawRms : dbToLinear(db);
    const clarity = Number.isFinite(Number(src.clarity)) ? clampNumber(Number(src.clarity), 0, 1) : 0;
    const prob = Number.isFinite(Number(src.prob)) ? clampNumber(Number(src.prob), 0, 1) : 0;
    frames[i] = {
      index: i,
      tMs,
      voiced: midiFloat !== null,
      midiFloat,
      db,
      rms,
      clarity,
      prob,
      bridged: Boolean(src.bridged)
    };
  }
  return frames;
};

const collectVoicedRuns = (frames) => {
  const runs = [];
  let i = 0;
  const len = frames.length;
  while (i < len) {
    if (!frames[i].voiced) {
      i += 1;
      continue;
    }
    let end = i;
    while (end + 1 < len && frames[end + 1].voiced) {
      end += 1;
    }
    runs.push({ start: i, end });
    i = end + 1;
  }
  return runs;
};

const smoothDbRun = (frames, start, end) => {
  const len = end - start + 1;
  const out = new Float64Array(len);
  for (let k = 0; k < len; k += 1) {
    const prev = frames[start + Math.max(0, k - 1)].db;
    const curr = frames[start + k].db;
    const next = frames[start + Math.min(len - 1, k + 1)].db;
    out[k] = 0.2 * prev + 0.6 * curr + 0.2 * next;
  }
  return out;
};

const pushCandidateOnset = (onsets, candidate, minGapFrames) => {
  if (onsets.length === 0) {
    onsets.push(candidate);
    return;
  }
  const prev = onsets[onsets.length - 1];
  if (candidate.frameIdx - prev.frameIdx < minGapFrames) {
    if (candidate.strength > prev.strength) {
      onsets[onsets.length - 1] = candidate;
    }
    return;
  }
  onsets.push(candidate);
};

export function detectEnergyOnsets(rawFrames, options = {}) {
  if (!Array.isArray(rawFrames) || rawFrames.length < 3) {
    return [];
  }

  const opts = options && typeof options === 'object' ? options : {};
  const hopMs = inferHopMs(rawFrames, opts.hopMs);
  const frames = normalizeFrames(rawFrames, hopMs);
  const onsetDipDb = toPositiveNumber(opts.onsetDipDb, DEFAULT_ONSET_DIP_DB);
  const onsetJumpDb = toPositiveNumber(opts.onsetJumpDb, DEFAULT_ONSET_JUMP_DB);
  const minGapMs = toNonNegativeNumber(opts.onsetMinGapMs, DEFAULT_ONSET_MIN_GAP_MS);
  const minGapFrames = Math.max(1, Math.round(minGapMs / hopMs));
  const lookbackFrames = toPositiveInt(opts.valleyLookbackFrames, Math.max(4, Math.round(80 / hopMs)));
  const lookaheadFrames = toPositiveInt(opts.peakLookaheadFrames, Math.max(3, Math.round(60 / hopMs)));
  const minRunFrames = Math.max(6, Math.round(120 / hopMs));
  const edgeMarginFrames = Math.max(2, Math.round(30 / hopMs));
  const clarityDipMax = clampNumber(opts.clarityDipMax === undefined ? 0.56 : Number(opts.clarityDipMax), 0.1, 0.9);
  const clarityRecoverMin = clampNumber(opts.clarityRecoverMin === undefined ? 0.72 : Number(opts.clarityRecoverMin), 0.3, 1);
  const clarityRecoverDelta = clampNumber(opts.clarityRecoverDelta === undefined ? 0.2 : Number(opts.clarityRecoverDelta), 0.05, 0.6);

  const runs = collectVoicedRuns(frames);
  const onsets = [];

  for (let r = 0; r < runs.length; r += 1) {
    const { start, end } = runs[r];
    const runLen = end - start + 1;
    if (runLen < minRunFrames) continue;

    const smoothedDb = smoothDbRun(frames, start, end);
    const dbValues = Array.from(smoothedDb);
    const runMedianDb = computeMedianValue(dbValues);
    const minPeakDb = Math.max(-60, (Number.isFinite(runMedianDb) ? runMedianDb : -40) - 10);

    for (let k = edgeMarginFrames; k < runLen - edgeMarginFrames; k += 1) {
      const frameIdx = start + k;
      const curDb = smoothedDb[k];
      const isLocalValley = (
        curDb <= smoothedDb[k - 1] &&
        curDb <= smoothedDb[k + 1] &&
        (curDb < smoothedDb[k - 1] || curDb < smoothedDb[k + 1])
      );

      if (isLocalValley) {
        const preStart = Math.max(0, k - lookbackFrames);
        let prePeak = -Infinity;
        for (let j = preStart; j < k; j += 1) {
          if (smoothedDb[j] > prePeak) prePeak = smoothedDb[j];
        }
        const postEnd = Math.min(runLen - 1, k + lookaheadFrames);
        let postPeak = -Infinity;
        for (let j = k + 1; j <= postEnd; j += 1) {
          if (smoothedDb[j] > postPeak) postPeak = smoothedDb[j];
        }
        const dbDrop = prePeak - curDb;
        const dbRise = postPeak - curDb;
        if (postPeak >= minPeakDb && dbDrop >= onsetDipDb * 0.65 && dbRise >= onsetDipDb) {
          const onsetPos = Math.min(end - edgeMarginFrames, frameIdx + 1);
          pushCandidateOnset(onsets, {
            frameIdx: onsetPos,
            tMs: frames[onsetPos].tMs,
            type: 'energy_dip',
            strength: dbRise + dbDrop * 0.5,
            dbDrop,
            dbRise
          }, minGapFrames);
          continue;
        }
      }

      const prevIdx = Math.max(0, k - 2);
      const jumpDb = curDb - smoothedDb[prevIdx];
      if (curDb >= minPeakDb && jumpDb >= onsetJumpDb * 1.75) {
        const prevJump = smoothedDb[Math.max(0, k - 1)] - smoothedDb[Math.max(0, k - 3)];
        if (jumpDb >= prevJump) {
          pushCandidateOnset(onsets, {
            frameIdx,
            tMs: frames[frameIdx].tMs,
            type: 'energy_jump',
            strength: jumpDb,
            dbDrop: 0,
            dbRise: jumpDb
          }, minGapFrames);
          continue;
        }
      }

      const prevClarity = frames[frameIdx - 1].clarity;
      const curClarity = frames[frameIdx].clarity;
      const nextClarity = frames[Math.min(end, frameIdx + 1)].clarity;
      const recoverPeak = Math.max(curClarity, nextClarity);
      if (
        prevClarity <= clarityDipMax &&
        recoverPeak >= clarityRecoverMin &&
        recoverPeak - prevClarity >= clarityRecoverDelta &&
        frames[frameIdx].db >= minPeakDb
      ) {
        const clarityGain = recoverPeak - prevClarity;
        pushCandidateOnset(onsets, {
          frameIdx,
          tMs: frames[frameIdx].tMs,
          type: 'clarity_rebound',
          strength: clarityGain * 10,
          dbDrop: 0,
          dbRise: Math.max(0, smoothedDb[k] - smoothedDb[Math.max(0, k - 1)])
        }, minGapFrames);
      }
    }
  }

  return onsets;
}

const computeSegmentPitchStats = (frames, startFrame, endFrame) => {
  const nonBridged = [];
  const allMidis = [];
  for (let i = startFrame; i <= endFrame; i += 1) {
    const f = frames[i];
    if (!f.voiced) continue;
    allMidis.push(f.midiFloat);
    if (!f.bridged) {
      nonBridged.push(f.midiFloat);
    }
  }
  const source = nonBridged.length >= 1 ? nonBridged : allMidis;
  if (source.length === 0) return null;

  let trimmed = source;
  if (source.length >= 10) {
    trimmed = source.slice(2, source.length - 1);
  } else if (source.length >= 5) {
    trimmed = source.slice(1, source.length - 1);
  }

  const midiFloat = computeMedianValue(trimmed);
  if (!Number.isFinite(midiFloat)) return null;
  return {
    midiFloat,
    midi: Math.round(midiFloat)
  };
};

const buildVoicedSegment = (frames, startFrame, endFrame, hopMs, a4Freq, meta = {}) => {
  const pitch = computeSegmentPitchStats(frames, startFrame, endFrame);
  if (!pitch) return null;

  const frameCount = endFrame - startFrame + 1;
  let rmsSum = 0;
  let peakRms = 0;
  let dbSum = 0;
  let claritySum = 0;
  let probSum = 0;
  let bridgedCount = 0;

  for (let i = startFrame; i <= endFrame; i += 1) {
    const f = frames[i];
    rmsSum += f.rms;
    if (f.rms > peakRms) peakRms = f.rms;
    dbSum += f.db;
    claritySum += f.clarity;
    probSum += f.prob;
    if (f.bridged) bridgedCount += 1;
  }

  const invCount = 1 / frameCount;
  const avgRms = rmsSum * invCount;
  const avgDb = dbSum * invCount;
  const avgClarity = claritySum * invCount;
  const avgProb = probSum * invCount;
  const bridgedRatio = bridgedCount * invCount;
  const confidence = clampNumber(
    (0.55 * avgClarity + 0.45 * Math.sqrt(avgProb)) * (1 - 0.35 * bridgedRatio),
    0,
    1
  );
  const startMs = frames[startFrame].tMs;
  const endMs = frames[endFrame].tMs + hopMs;

  return {
    isRest: false,
    midi: pitch.midi,
    midiFloat: pitch.midiFloat,
    freq: midiToFreq(pitch.midi, a4Freq),
    startMs,
    endMs,
    durationMs: Math.max(hopMs, endMs - startMs),
    startFrame,
    endFrame,
    frameCount,
    onset: Boolean(meta.onset !== undefined ? meta.onset : true),
    onsetSplit: Boolean(meta.onsetSplit),
    avgRms,
    peakRms,
    avgDb,
    avgClarity,
    bridgedRatio,
    confidence
  };
};

const buildRestSegment = (startMs, endMs, startFrame, endFrame) => ({
  isRest: true,
  midi: null,
  midiFloat: null,
  freq: 0,
  startMs,
  endMs,
  durationMs: Math.max(0, endMs - startMs),
  startFrame,
  endFrame,
  frameCount: Math.max(0, endFrame - startFrame + 1),
  onset: false,
  onsetSplit: false,
  avgRms: 0,
  peakRms: 0,
  avgDb: SILENCE_DB,
  avgClarity: 0,
  bridgedRatio: 0,
  confidence: 0
});

const mergeTwoVoicedSegments = (first, second, a4Freq, preserveFirstPitch = false, preserveSecondPitch = false) => {
  const totalFrames = Math.max(1, first.frameCount + second.frameCount);
  const w1 = first.frameCount / totalFrames;
  const w2 = second.frameCount / totalFrames;
  const midi = preserveFirstPitch
    ? first.midi
    : (preserveSecondPitch ? second.midi : first.midi);
  const midiFloat = preserveFirstPitch
    ? first.midiFloat
    : (preserveSecondPitch ? second.midiFloat : first.midiFloat * w1 + second.midiFloat * w2);
  const startMs = Math.min(first.startMs, second.startMs);
  const endMs = Math.max(first.endMs, second.endMs);

  return {
    isRest: false,
    midi,
    midiFloat,
    freq: midiToFreq(midi, a4Freq),
    startMs,
    endMs,
    durationMs: Math.max(0, endMs - startMs),
    startFrame: Math.min(first.startFrame, second.startFrame),
    endFrame: Math.max(first.endFrame, second.endFrame),
    frameCount: first.frameCount + second.frameCount,
    onset: first.onset,
    onsetSplit: first.onsetSplit,
    avgRms: preserveFirstPitch ? first.avgRms : (preserveSecondPitch ? second.avgRms : first.avgRms * w1 + second.avgRms * w2),
    peakRms: Math.max(first.peakRms, second.peakRms),
    avgDb: preserveFirstPitch ? first.avgDb : (preserveSecondPitch ? second.avgDb : first.avgDb * w1 + second.avgDb * w2),
    avgClarity: preserveFirstPitch ? first.avgClarity : (preserveSecondPitch ? second.avgClarity : first.avgClarity * w1 + second.avgClarity * w2),
    bridgedRatio: first.bridgedRatio * w1 + second.bridgedRatio * w2,
    confidence: preserveFirstPitch ? first.confidence : (preserveSecondPitch ? second.confidence : first.confidence * w1 + second.confidence * w2)
  };
};

const splitRunIntoSegments = (frames, runStart, runEnd, onsetSet, cfg) => {
  const {
    hopMs,
    a4Freq,
    stayThreshold,
    fastJumpThreshold,
    changeConfirmFrames,
    fastConfirmFrames,
    minSplitFrames
  } = cfg;

  const segments = [];
  let segStart = runStart;
  let segOnset = true;
  let segOnsetSplit = false;
  let anchorSamples = [frames[runStart].midiFloat];
  let anchorMidi = frames[runStart].midiFloat;
  let devStart = -1;
  let devSamples = [];
  let devAnchor = 0;

  const flush = (endIdx) => {
    if (endIdx < segStart) return;
    const seg = buildVoicedSegment(frames, segStart, endIdx, hopMs, a4Freq, {
      onset: segOnset,
      onsetSplit: segOnsetSplit
    });
    if (seg) {
      segments.push(seg);
    }
  };

  for (let i = runStart + 1; i <= runEnd; i += 1) {
    const m = frames[i].midiFloat;

    if (onsetSet.has(i) && i - segStart >= minSplitFrames && runEnd - i + 1 >= minSplitFrames) {
      const hasCloseDev = devStart >= 0 && devStart > segStart && i - devStart <= 2;
      const splitIdx = hasCloseDev ? devStart : i;
      flush(splitIdx - 1);
      segStart = splitIdx;
      segOnset = true;
      segOnsetSplit = !hasCloseDev;
      anchorSamples = [];
      for (let j = splitIdx; j <= Math.min(runEnd, i); j += 1) {
        anchorSamples.push(frames[j].midiFloat);
      }
      anchorMidi = computeMedianValue(anchorSamples);
      devStart = -1;
      devSamples = [];
      devAnchor = 0;
      continue;
    }

    const diff = Math.abs(m - anchorMidi);
    if (diff <= stayThreshold) {
      devStart = -1;
      devSamples = [];
      devAnchor = 0;
      if (anchorSamples.length < 16 && (!frames[i].bridged || anchorSamples.length < 3)) {
        anchorSamples.push(m);
        anchorMidi = computeMedianValue(anchorSamples);
      }
      continue;
    }

    if (devStart < 0 || Math.abs(m - devAnchor) > stayThreshold) {
      devStart = i;
      devSamples = [m];
      devAnchor = m;
    } else {
      devSamples.push(m);
      devAnchor = computeMedianValue(devSamples);
    }

    const devDist = Math.abs(devAnchor - anchorMidi);
    const needed = devDist >= fastJumpThreshold ? fastConfirmFrames : changeConfirmFrames;
    if (devSamples.length >= needed && devStart > segStart) {
      flush(devStart - 1);
      segStart = devStart;
      segOnset = true;
      segOnsetSplit = false;
      anchorSamples = devSamples.slice(0, 16);
      anchorMidi = devAnchor;
      devStart = -1;
      devSamples = [];
      devAnchor = 0;
    }
  }

  flush(runEnd);
  return segments;
};

const cleanupShortVoicedSegments = (rawSegments, minNoteMs, maxBridgeGapMs, hopMs, a4Freq) => {
  if (rawSegments.length === 0) return [];
  const items = rawSegments.slice();
  const contiguousGapMs = hopMs * 2.5;
  let changed = true;
  let guard = 0;

  while (changed && guard < 12) {
    changed = false;
    guard += 1;
    let i = 0;
    while (i < items.length) {
      const cur = items[i];
      if (cur.durationMs >= minNoteMs) {
        i += 1;
        continue;
      }

      const prev = i > 0 ? items[i - 1] : null;
      const next = i + 1 < items.length ? items[i + 1] : null;
      const gapPrev = prev ? cur.startMs - prev.endMs : Infinity;
      const gapNext = next ? next.startMs - cur.endMs : Infinity;

      const samePrev = prev && prev.midi === cur.midi && !cur.onsetSplit && gapPrev <= maxBridgeGapMs;
      const sameNext = next && next.midi === cur.midi && !next.onsetSplit && gapNext <= maxBridgeGapMs;

      if (samePrev) {
        items[i - 1] = mergeTwoVoicedSegments(prev, cur, a4Freq, true, false);
        items.splice(i, 1);
        changed = true;
        continue;
      }
      if (sameNext) {
        items[i + 1] = mergeTwoVoicedSegments(cur, next, a4Freq, false, true);
        items.splice(i, 1);
        changed = true;
        continue;
      }

      const canPrev = prev && gapPrev <= contiguousGapMs;
      const canNext = next && gapNext <= contiguousGapMs;

      if (canPrev && canNext) {
        const diffPrev = Math.abs(cur.midiFloat - prev.midiFloat);
        const diffNext = Math.abs(cur.midiFloat - next.midiFloat);
        if (diffNext <= diffPrev) {
          items[i + 1] = mergeTwoVoicedSegments(cur, next, a4Freq, false, true);
        } else {
          items[i - 1] = mergeTwoVoicedSegments(prev, cur, a4Freq, true, false);
        }
        items.splice(i, 1);
        changed = true;
        continue;
      }

      if (canPrev) {
        items[i - 1] = mergeTwoVoicedSegments(prev, cur, a4Freq, true, false);
        items.splice(i, 1);
        changed = true;
        continue;
      }

      if (canNext) {
        items[i + 1] = mergeTwoVoicedSegments(cur, next, a4Freq, false, true);
        items.splice(i, 1);
        changed = true;
        continue;
      }

      items.splice(i, 1);
      changed = true;
    }
  }

  return items;
};

const mergeAdjacentSamePitch = (segments, minRestMs, a4Freq) => {
  if (segments.length <= 1) return segments.slice();
  const merged = [segments[0]];
  for (let i = 1; i < segments.length; i += 1) {
    const prev = merged[merged.length - 1];
    const cur = segments[i];
    const gapMs = cur.startMs - prev.endMs;
    if (prev.midi === cur.midi && !cur.onsetSplit && gapMs < minRestMs) {
      merged[merged.length - 1] = mergeTwoVoicedSegments(prev, cur, a4Freq, false, false);
    } else {
      merged.push(cur);
    }
  }
  return merged;
};

export function segmentPitchStatesWithOnsets(
  smoothedFrames,
  beatMs = 600,
  autoRestEnabled = true,
  options = {}
) {
  if (!Array.isArray(smoothedFrames) || smoothedFrames.length === 0) {
    return [];
  }

  const opts = options && typeof options === 'object' ? options : {};
  const safeBeatMs = clampNumber(toPositiveNumber(beatMs, 600), 150, 2500);
  const hopMs = inferHopMs(smoothedFrames, opts.hopMs);
  const frames = normalizeFrames(smoothedFrames, hopMs);
  const a4Freq = toPositiveNumber(opts.a4Freq, DEFAULT_A4_FREQ);
  const stayThreshold = clampNumber(toPositiveNumber(opts.staySemitones, DEFAULT_STAY_SEMITONES), 0.2, 1.2);
  const fastJumpThreshold = Math.max(stayThreshold + 0.1, toPositiveNumber(opts.fastJumpSemitones, DEFAULT_FAST_JUMP_SEMITONES));
  const changeConfirmFrames = toPositiveInt(opts.changeConfirmFrames, DEFAULT_CHANGE_CONFIRM_FRAMES);
  const fastConfirmFrames = toPositiveInt(opts.fastConfirmFrames, DEFAULT_FAST_CONFIRM_FRAMES);
  const minNoteMs = opts.minNoteMs !== undefined
    ? toPositiveNumber(opts.minNoteMs, DEFAULT_MIN_NOTE_MS)
    : clampNumber(safeBeatMs * 0.14, 55, 95);
  const minRestMs = opts.minRestMs !== undefined
    ? toPositiveNumber(opts.minRestMs, DEFAULT_MIN_REST_MS)
    : clampNumber(safeBeatMs * 0.24, 110, 260);
  const minSplitFrames = Math.max(2, Math.round(minNoteMs / hopMs));
  const trimEdgeRests = opts.trimEdgeRests !== false;
  const detectOnsets = opts.detectOnsets !== false;

  const onsetSet = new Set();
  if (detectOnsets) {
    const onsets = detectEnergyOnsets(smoothedFrames, {
      ...opts,
      hopMs
    });
    for (let i = 0; i < onsets.length; i += 1) {
      onsetSet.add(onsets[i].frameIdx);
    }
  }

  const runs = collectVoicedRuns(frames);
  if (runs.length === 0) {
    return [];
  }

  const splitCfg = {
    hopMs,
    a4Freq,
    stayThreshold,
    fastJumpThreshold,
    changeConfirmFrames,
    fastConfirmFrames,
    minSplitFrames
  };

  let voicedSegments = [];
  for (let r = 0; r < runs.length; r += 1) {
    const { start, end } = runs[r];
    const runSegments = splitRunIntoSegments(frames, start, end, onsetSet, splitCfg);
    for (let s = 0; s < runSegments.length; s += 1) {
      voicedSegments.push(runSegments[s]);
    }
  }

  voicedSegments = cleanupShortVoicedSegments(voicedSegments, minNoteMs, minRestMs, hopMs, a4Freq);
  voicedSegments = mergeAdjacentSamePitch(voicedSegments, minRestMs, a4Freq);
  if (voicedSegments.length === 0) {
    return [];
  }

  const output = [];
  const trackStartMs = frames[0].tMs;
  const trackEndMs = frames[frames.length - 1].tMs + hopMs;

  if (autoRestEnabled && !trimEdgeRests) {
    const first = voicedSegments[0];
    if (first.startMs - trackStartMs >= minRestMs) {
      output.push(buildRestSegment(trackStartMs, first.startMs, 0, Math.max(0, first.startFrame - 1)));
    }
  }

  for (let i = 0; i < voicedSegments.length; i += 1) {
    const cur = { ...voicedSegments[i] };
    if (i === 0) {
      cur.onset = true;
      cur.onsetSplit = false;
    }

    if (output.length > 0) {
      const prev = output[output.length - 1];
      if (!prev.isRest) {
        const gapMs = cur.startMs - prev.endMs;
        if (gapMs <= 0) {
          prev.endMs = cur.startMs;
          prev.durationMs = Math.max(0, prev.endMs - prev.startMs);
        } else if (autoRestEnabled && gapMs >= minRestMs) {
          output.push(buildRestSegment(prev.endMs, cur.startMs, prev.endFrame + 1, Math.max(prev.endFrame + 1, cur.startFrame - 1)));
          cur.onset = true;
          cur.onsetSplit = false;
        } else {
          prev.endMs = cur.startMs;
          prev.durationMs = Math.max(0, prev.endMs - prev.startMs);
          prev.endFrame = Math.max(prev.endFrame, cur.startFrame - 1);
        }
      }
    }

    output.push(cur);
  }

  if (autoRestEnabled && !trimEdgeRests) {
    const last = output[output.length - 1];
    if (last && !last.isRest && trackEndMs - last.endMs >= minRestMs) {
      output.push(buildRestSegment(last.endMs, trackEndMs, last.endFrame + 1, frames.length - 1));
    }
  }

  return output;
}

export function extractNoteIOIs(segments, options = {}) {
  if (!Array.isArray(segments) || segments.length < 2) {
    return [];
  }

  const opts = options && typeof options === 'object' ? options : {};
  const minIoiMs = toPositiveNumber(opts.minIoiMs, DEFAULT_MIN_IOI_MS);
  const maxIoiMs = Math.max(minIoiMs, toPositiveNumber(opts.maxIoiMs, DEFAULT_MAX_IOI_MS));

  let cursorMs = 0;
  let prevNoteStartMs = null;
  let prevConfidence = 1;
  const iois = [];

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg || typeof seg !== 'object') continue;
    const durationMs = Number.isFinite(Number(seg.durationMs)) && Number(seg.durationMs) >= 0
      ? Number(seg.durationMs)
      : (Number.isFinite(Number(seg.startMs)) && Number.isFinite(Number(seg.endMs))
        ? Math.max(0, Number(seg.endMs) - Number(seg.startMs))
        : 0);
    const startMs = Number.isFinite(Number(seg.startMs)) ? Number(seg.startMs) : cursorMs;
    cursorMs = Math.max(cursorMs + durationMs, startMs + durationMs);

    if (seg.isRest) continue;

    const conf = Number.isFinite(Number(seg.confidence))
      ? clampNumber(Number(seg.confidence), 0.2, 1)
      : 1;

    if (prevNoteStartMs !== null) {
      const ioiMs = startMs - prevNoteStartMs;
      if (ioiMs >= minIoiMs && ioiMs <= maxIoiMs) {
        iois.push({
          ioiMs,
          weight: (prevConfidence + conf) * 0.5
        });
      }
    }

    prevNoteStartMs = startMs;
    prevConfidence = conf;
  }

  return iois;
}

export function estimateTempoFromIOIDetails(
  segments,
  fallbackBpm = DEFAULT_BPM,
  useFixedMetronome = false,
  options = {}
) {
  const safeFallback = clampBpm(fallbackBpm, DEFAULT_BPM);
  if (useFixedMetronome) {
    return {
      bpm: safeFallback,
      confidence: 1,
      ioiCount: 0,
      beatMs: 60000 / safeFallback,
      medianIoiMs: 0,
      usedFallback: true
    };
  }

  const opts = options && typeof options === 'object' ? options : {};
  const iois = extractNoteIOIs(segments, opts);
  const minIois = toPositiveInt(opts.minIois, 2);

  if (iois.length < minIois) {
    return {
      bpm: safeFallback,
      confidence: 0,
      ioiCount: iois.length,
      beatMs: 60000 / safeFallback,
      medianIoiMs: iois.length > 0 ? iois[0].ioiMs : 0,
      usedFallback: true
    };
  }

  const minBpm = clampBpm(opts.minBpm ?? Math.min(MIN_SEARCH_BPM, safeFallback), MIN_SEARCH_BPM);
  const maxBpm = Math.max(minBpm, clampBpm(opts.maxBpm ?? Math.max(MAX_SEARCH_BPM, safeFallback), MAX_SEARCH_BPM));
  const errorSigma = clampNumber(toPositiveNumber(opts.errorSigma, 0.095), 0.03, 0.25);
  const invTwoSigmaSq = 1 / (2 * errorSigma * errorSigma);
  const minConfidence = clampNumber(opts.minConfidence === undefined ? 0.42 : Number(opts.minConfidence), 0, 1);
  const subdivisions = Array.isArray(opts.subdivisions) && opts.subdivisions.length > 0
    ? opts.subdivisions
    : TEMPO_SUBDIVISIONS;

  let totalWeight = 0;
  const ioiValues = new Array(iois.length);
  for (let i = 0; i < iois.length; i += 1) {
    totalWeight += iois[i].weight;
    ioiValues[i] = iois[i].ioiMs;
  }
  const medianIoiMs = computeMedianValue(ioiValues);

  let bestBpm = safeFallback;
  let bestScore = -1;
  let bestAlignment = 0;

  for (let candidate = minBpm; candidate <= maxBpm; candidate += 1) {
    const beatMs = 60000 / candidate;
    let scoreSum = 0;

    for (let i = 0; i < iois.length; i += 1) {
      const ratio = iois[i].ioiMs / beatMs;
      let bestItemScore = 0;
      for (let s = 0; s < subdivisions.length; s += 1) {
        const sub = subdivisions[s];
        const logErr = Math.log2(ratio / sub.ratio);
        const fit = sub.weight * Math.exp(-(logErr * logErr) * invTwoSigmaSq);
        if (fit > bestItemScore) {
          bestItemScore = fit;
        }
      }
      scoreSum += iois[i].weight * bestItemScore;
    }

    const alignment = totalWeight > 0 ? scoreSum / totalWeight : 0;
    const fallbackLogDist = Math.log2(candidate / safeFallback);
    const fallbackPrior = 0.88 + 0.12 * Math.exp(-(fallbackLogDist * fallbackLogDist) / (2 * 0.45 * 0.45));
    const centerLogDist = Math.log2(candidate / NATURAL_TEMPO_CENTER_BPM);
    const centerPrior = 0.92 + 0.08 * Math.exp(-(centerLogDist * centerLogDist) / (2 * 0.7 * 0.7));
    const finalScore = alignment * fallbackPrior * centerPrior;

    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestBpm = candidate;
      bestAlignment = alignment;
    }
  }

  if (bestAlignment < minConfidence) {
    return {
      bpm: safeFallback,
      confidence: bestAlignment,
      ioiCount: iois.length,
      beatMs: 60000 / safeFallback,
      medianIoiMs,
      usedFallback: true
    };
  }

  const finalBpm = clampBpm(bestBpm, safeFallback);
  return {
    bpm: finalBpm,
    confidence: bestAlignment,
    ioiCount: iois.length,
    beatMs: 60000 / finalBpm,
    medianIoiMs,
    usedFallback: false
  };
}

export function estimateTempoFromIOI(
  segments,
  fallbackBpm = DEFAULT_BPM,
  useFixedMetronome = false,
  options = {}
) {
  return estimateTempoFromIOIDetails(segments, fallbackBpm, useFixedMetronome, options).bpm;
}

export default segmentPitchStatesWithOnsets;
