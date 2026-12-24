import { TARGET_ANALYSIS_SR } from '../../../shared/core/constants.js';
import {
  ensureAudioContext as defaultEnsureAudioContext,
  releaseWakeLock as defaultReleaseWakeLock,
  requestWakeLock as defaultRequestWakeLock,
  resumeAudioContext as defaultResumeAudioContext
} from '../../../shared/audio/audioContext.js';
import { humnoteStore as defaultStore } from '../state/store.js';

const WAKE_LOCK_REASON = 'raw-hum';
const DEFAULT_VOLUME = 1;
const MIN_VOLUME = 0;
const MAX_VOLUME = 2;
const DEFAULT_PLAYBACK_RATE = 1;
const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 4;
const DEFAULT_PROGRESS_INTERVAL_MS = 50;
const WAV_HEADER_BYTES = 44;

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const clampVolume = (value, fallback = DEFAULT_VOLUME) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return clampNumber(numeric, MIN_VOLUME, MAX_VOLUME);
};

const clampPlaybackRate = (value, fallback = DEFAULT_PLAYBACK_RATE) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return clampNumber(numeric, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const safeDisconnect = (node) => {
  if (!node || typeof node.disconnect !== 'function') return;
  try {
    node.disconnect();
  } catch {}
};

const isAudioBufferLike = (value) => Boolean(
  value &&
  typeof value === 'object' &&
  typeof value.getChannelData === 'function' &&
  Number.isInteger(value.numberOfChannels) &&
  value.numberOfChannels > 0 &&
  Number.isFinite(Number(value.sampleRate)) &&
  Number(value.sampleRate) > 0 &&
  Number.isFinite(Number(value.length)) &&
  Number(value.length) >= 0
);

const isBlobLike = (value) => Boolean(
  value &&
  typeof value === 'object' &&
  typeof value.arrayBuffer === 'function' &&
  typeof value.size === 'number'
);

const isArrayBufferLike = (value) => (
  value instanceof ArrayBuffer ||
  (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value))
);

const isMultiChannelArray = (value) => Boolean(
  Array.isArray(value) &&
  value.length > 0 &&
  (ArrayBuffer.isView(value[0]) || Array.isArray(value[0]))
);

const toMonoPcmCopy = (input) => {
  if (!input) return new Float32Array(0);

  if (isAudioBufferLike(input)) {
    const len = input.length;
    if (len <= 0) return new Float32Array(0);
    const chCount = input.numberOfChannels;
    if (chCount === 1) {
      return new Float32Array(input.getChannelData(0));
    }
    const channels = [];
    for (let c = 0; c < chCount; c += 1) {
      channels.push(input.getChannelData(c));
    }
    const out = new Float32Array(len);
    const inv = 1 / chCount;
    for (let i = 0; i < len; i += 1) {
      let sum = 0;
      for (let c = 0; c < chCount; c += 1) {
        const sample = channels[c][i];
        sum += Number.isFinite(sample) ? sample : 0;
      }
      out[i] = sum * inv;
    }
    return out;
  }

  if (isMultiChannelArray(input)) {
    const chCount = input.length;
    const len = input[0].length || 0;
    if (len <= 0) return new Float32Array(0);
    if (chCount === 1) {
      const src = input[0];
      const out = new Float32Array(len);
      for (let i = 0; i < len; i += 1) {
        const sample = Number(src[i]);
        out[i] = Number.isFinite(sample) ? sample : 0;
      }
      return out;
    }
    const out = new Float32Array(len);
    const inv = 1 / chCount;
    for (let i = 0; i < len; i += 1) {
      let sum = 0;
      for (let c = 0; c < chCount; c += 1) {
        const ch = input[c];
        const sample = ch && i < ch.length ? Number(ch[i]) : 0;
        sum += Number.isFinite(sample) ? sample : 0;
      }
      out[i] = sum * inv;
    }
    return out;
  }

  if (input instanceof Float32Array) {
    return new Float32Array(input);
  }

  if (input instanceof ArrayBuffer) {
    const usableBytes = input.byteLength - (input.byteLength % 4);
    if (usableBytes <= 0) return new Float32Array(0);
    return new Float32Array(new Float32Array(input, 0, usableBytes / 4));
  }

  if (ArrayBuffer.isView(input) || Array.isArray(input)) {
    const len = input.length || 0;
    if (len <= 0) return new Float32Array(0);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      const sample = Number(input[i]);
      out[i] = Number.isFinite(sample) ? sample : 0;
    }
    return out;
  }

  return new Float32Array(0);
};

const writeAscii = (view, offset, text) => {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
};

export function encodePcmToWavBuffer(pcm, sampleRate = TARGET_ANALYSIS_SR) {
  const mono = pcm instanceof Float32Array ? pcm : toMonoPcmCopy(pcm);
  const sr = Math.max(8000, Math.round(toPositiveNumber(sampleRate, TARGET_ANALYSIS_SR)));
  const numChannels = 1;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sr * blockAlign;
  const dataSize = mono.length * bytesPerSample;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < mono.length; i += 1) {
    const raw = mono[i];
    const clamped = Number.isFinite(raw) ? clampNumber(raw, -1, 1) : 0;
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

export function encodePcmToWavBlob(pcm, sampleRate = TARGET_ANALYSIS_SR) {
  if (typeof Blob === 'undefined') return null;
  const wavBuffer = encodePcmToWavBuffer(pcm, sampleRate);
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

export function createAudioBufferFromPcm(audioCtx, pcm, sampleRate = TARGET_ANALYSIS_SR) {
  if (!audioCtx || typeof audioCtx.createBuffer !== 'function') return null;
  const mono = pcm instanceof Float32Array ? pcm : toMonoPcmCopy(pcm);
  if (mono.length <= 0) return null;
  const fallbackSr = Number.isFinite(audioCtx.sampleRate) && audioCtx.sampleRate > 0
    ? audioCtx.sampleRate
    : TARGET_ANALYSIS_SR;
  const rawSr = Math.round(toPositiveNumber(sampleRate, fallbackSr));
  const safeSr = clampNumber(rawSr, 8000, 96000);
  const buffer = audioCtx.createBuffer(1, mono.length, safeSr);
  if (typeof buffer.copyToChannel === 'function') {
    buffer.copyToChannel(mono, 0, 0);
  } else {
    buffer.getChannelData(0).set(mono);
  }
  return buffer;
}

const decodeAudioDataSafe = (ctx, arrayBuffer) => new Promise((resolve, reject) => {
  if (!ctx || typeof ctx.decodeAudioData !== 'function') {
    reject(new Error('decodeAudioData is not available.'));
    return;
  }
  try {
    const copy = arrayBuffer.slice(0);
    let settled = false;
    const done = (buffer) => {
      if (settled) return;
      settled = true;
      resolve(buffer);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const result = ctx.decodeAudioData(copy, done, fail);
    if (result && typeof result.then === 'function') {
      result.then(done, fail);
    }
  } catch (error) {
    reject(error);
  }
});

const resolveUrlApi = (overrideUrl) => {
  if (overrideUrl) return overrideUrl;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL;
  }
  return null;
};

const resolveAudioCtor = (overrideCtor) => {
  if (typeof overrideCtor === 'function') return overrideCtor;
  if (typeof Audio === 'function') return Audio;
  if (typeof window !== 'undefined' && typeof window.Audio === 'function') {
    return window.Audio;
  }
  return null;
};

export function createRawHumPlayer(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const resumeCtx = typeof opts.resumeAudioContext === 'function'
    ? opts.resumeAudioContext
    : defaultResumeAudioContext;
  const acquireWakeLock = typeof opts.requestWakeLock === 'function'
    ? opts.requestWakeLock
    : defaultRequestWakeLock;
  const freeWakeLock = typeof opts.releaseWakeLock === 'function'
    ? opts.releaseWakeLock
    : defaultReleaseWakeLock;
  const urlApi = resolveUrlApi(opts.URL);
  const AudioCtor = resolveAudioCtor(opts.Audio);
  const progressIntervalMs = Math.max(
    16,
    Math.round(toPositiveNumber(opts.progressIntervalMs, DEFAULT_PROGRESS_INTERVAL_MS))
  );

  let audioBuffer = null;
  let pcmData = null;
  let pcmSampleRate = TARGET_ANALYSIS_SR;
  let sourceBlob = null;
  let rawArrayBuffer = null;
  let externalUrl = null;
  let managedObjectUrl = null;
  let mimeType = '';
  let knownDurationSec = 0;

  let volume = clampVolume(opts.volume ?? opts.gain, DEFAULT_VOLUME);
  let playbackRate = clampPlaybackRate(opts.playbackRate, DEFAULT_PLAYBACK_RATE);

  let playing = false;
  let isDecoding = false;
  let isPaused = false;
  let sessionSeq = 0;
  let sourceSeq = 0;

  let activeMode = null;
  let activeCtx = null;
  let activeSourceNode = null;
  let activeGainNode = null;
  let activeAudioEl = null;
  let activeAudioListeners = [];
  let startCtxTime = 0;
  let startOffsetSec = 0;
  let pausedOffsetSec = 0;
  let progressTimerId = null;
  let playEndedHandler = null;
  let playProgressHandler = null;

  let onStateChangeHandler = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  let onProgressHandler = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  let onEndedHandler = typeof opts.onEnded === 'function' ? opts.onEnded : null;
  let onErrorHandler = typeof opts.onError === 'function' ? opts.onError : null;

  const hasSource = () => Boolean(
    audioBuffer ||
    (pcmData && pcmData.length > 0) ||
    sourceBlob ||
    rawArrayBuffer ||
    externalUrl
  );

  const getDuration = () => {
    if (audioBuffer && Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
      return audioBuffer.duration;
    }
    if (pcmData && pcmData.length > 0 && pcmSampleRate > 0) {
      return pcmData.length / pcmSampleRate;
    }
    if (activeAudioEl && Number.isFinite(activeAudioEl.duration) && activeAudioEl.duration > 0) {
      return activeAudioEl.duration;
    }
    return knownDurationSec > 0 ? knownDurationSec : 0;
  };

  const getCurrentTime = () => {
    const duration = getDuration();
    if (playing && activeMode === 'webaudio' && activeCtx && Number.isFinite(activeCtx.currentTime)) {
      const elapsed = Math.max(0, activeCtx.currentTime - startCtxTime) * playbackRate;
      const pos = startOffsetSec + elapsed;
      return duration > 0 ? Math.min(duration, pos) : pos;
    }
    if (playing && activeMode === 'element' && activeAudioEl && Number.isFinite(activeAudioEl.currentTime)) {
      const pos = Math.max(0, activeAudioEl.currentTime);
      return duration > 0 ? Math.min(duration, pos) : pos;
    }
    return duration > 0 ? Math.min(duration, pausedOffsetSec) : pausedOffsetSec;
  };

  const getSourceType = () => {
    if (audioBuffer) return 'audioBuffer';
    if (pcmData && pcmData.length > 0) return 'pcm';
    if (sourceBlob) return 'blob';
    if (rawArrayBuffer) return 'arrayBuffer';
    if (externalUrl) return 'url';
    return null;
  };

  const getState = () => {
    const durationSec = getDuration();
    const currentTime = getCurrentTime();
    return {
      hasSource: hasSource(),
      sourceType: getSourceType(),
      isPlaying: playing,
      isPaused: !playing && isPaused && pausedOffsetSec > 0,
      isDecoding,
      mode: activeMode,
      durationSec,
      currentTime,
      progress: durationSec > 0 ? clampNumber(currentTime / durationSec, 0, 1) : 0,
      sampleRate: audioBuffer ? audioBuffer.sampleRate : pcmSampleRate,
      mimeType,
      volume,
      playbackRate
    };
  };

  const syncStore = () => {
    if (!store || typeof store.setState !== 'function') return;
    try {
      store.setState({
        hasRawHum: hasSource(),
        isRawHumPlaying: playing
      }, { markDirty: false });
    } catch {}
  };

  const emitState = (reason = 'update') => {
    syncStore();
    safeInvoke(onStateChangeHandler, { ...getState(), reason });
  };

  const emitProgress = () => {
    const durationSec = getDuration();
    const currentTime = getCurrentTime();
    const payload = {
      currentTime,
      durationSec,
      progress: durationSec > 0 ? clampNumber(currentTime / durationSec, 0, 1) : 0,
      isPlaying: playing
    };
    safeInvoke(playProgressHandler, payload);
    safeInvoke(onProgressHandler, payload);
  };

  const clearProgressTimer = () => {
    if (progressTimerId !== null) {
      clearInterval(progressTimerId);
      progressTimerId = null;
    }
  };

  const startProgressTimer = () => {
    clearProgressTimer();
    emitProgress();
    progressTimerId = setInterval(() => {
      if (!playing) {
        clearProgressTimer();
        return;
      }
      emitProgress();
    }, progressIntervalMs);
  };

  const revokeManagedUrl = () => {
    if (!managedObjectUrl) return;
    const url = managedObjectUrl;
    managedObjectUrl = null;
    if (urlApi && typeof urlApi.revokeObjectURL === 'function') {
      try {
        urlApi.revokeObjectURL(url);
      } catch {}
    }
  };

  const cleanupAudioElement = () => {
    if (!activeAudioEl) return;
    const el = activeAudioEl;
    activeAudioEl = null;
    activeAudioListeners.forEach(({ event, handler }) => {
      if (typeof el.removeEventListener === 'function') {
        el.removeEventListener(event, handler);
      }
    });
    activeAudioListeners = [];
    try {
      el.pause();
    } catch {}
    try {
      el.src = '';
    } catch {}
  };

  const cleanupWebAudio = () => {
    const src = activeSourceNode;
    const gain = activeGainNode;
    activeSourceNode = null;
    activeGainNode = null;
    activeCtx = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {}
      safeDisconnect(src);
    }
    safeDisconnect(gain);
  };

  const teardownPlayback = () => {
    clearProgressTimer();
    cleanupWebAudio();
    cleanupAudioElement();
    activeMode = null;
    playEndedHandler = null;
    playProgressHandler = null;
  };

  const finishPlayback = (reason, completed = false) => {
    const endedCb = playEndedHandler;
    teardownPlayback();
    playing = false;
    isPaused = false;
    startOffsetSec = 0;
    pausedOffsetSec = 0;
    freeWakeLock(WAKE_LOCK_REASON);
    emitProgress();
    emitState(reason);
    if (completed) {
      const info = { reason, durationSec: getDuration(), completed: true };
      safeInvoke(endedCb, info);
      safeInvoke(onEndedHandler, info);
    }
  };

  const stop = (reason = 'stop') => {
    const hadActivity = playing || isDecoding || isPaused || pausedOffsetSec > 0 || Boolean(activeSourceNode) || Boolean(activeAudioEl);
    sessionSeq += 1;
    isDecoding = false;
    if (!hadActivity) return false;
    finishPlayback(reason, false);
    return true;
  };

  const pause = () => {
    if (!playing) return false;
    const currentPos = getCurrentTime();
    sessionSeq += 1;
    teardownPlayback();
    playing = false;
    isDecoding = false;
    isPaused = true;
    pausedOffsetSec = currentPos;
    startOffsetSec = currentPos;
    freeWakeLock(WAKE_LOCK_REASON);
    emitProgress();
    emitState('pause');
    return true;
  };

  const clearSourceData = () => {
    revokeManagedUrl();
    audioBuffer = null;
    pcmData = null;
    pcmSampleRate = TARGET_ANALYSIS_SR;
    sourceBlob = null;
    rawArrayBuffer = null;
    externalUrl = null;
    mimeType = '';
    knownDurationSec = 0;
    pausedOffsetSec = 0;
    startOffsetSec = 0;
    isPaused = false;
  };

  const setSource = (source, meta = {}) => {
    const info = meta && typeof meta === 'object' ? meta : {};
    sourceSeq += 1;
    stop('source_change');
    clearSourceData();

    if (!source) {
      emitState('source_cleared');
      return false;
    }

    if (typeof info.durationSec === 'number' && Number.isFinite(info.durationSec) && info.durationSec > 0) {
      knownDurationSec = info.durationSec;
    }
    if (typeof info.mimeType === 'string' && info.mimeType.trim()) {
      mimeType = info.mimeType.trim();
    }

    if (isAudioBufferLike(source)) {
      audioBuffer = source;
      pcmSampleRate = source.sampleRate;
      knownDurationSec = source.duration;
      emitState('source_set');
      return true;
    }

    if (isBlobLike(source)) {
      sourceBlob = source;
      if (!mimeType && typeof source.type === 'string') {
        mimeType = source.type;
      }
      emitState('source_set');
      return true;
    }

    if (isMultiChannelArray(source) || ArrayBuffer.isView(source) || Array.isArray(source)) {
      const mono = toMonoPcmCopy(source);
      if (mono.length <= 0) {
        emitState('source_cleared');
        return false;
      }
      pcmData = mono;
      pcmSampleRate = Math.round(toPositiveNumber(info.sampleRate, TARGET_ANALYSIS_SR));
      knownDurationSec = pcmData.length / pcmSampleRate;
      mimeType = mimeType || 'audio/wav';
      emitState('source_set');
      return true;
    }

    if (source instanceof ArrayBuffer) {
      if (info.rawPcm) {
        const mono = toMonoPcmCopy(source);
        if (mono.length <= 0) {
          emitState('source_cleared');
          return false;
        }
        pcmData = mono;
        pcmSampleRate = Math.round(toPositiveNumber(info.sampleRate, TARGET_ANALYSIS_SR));
        knownDurationSec = pcmData.length / pcmSampleRate;
        mimeType = mimeType || 'audio/wav';
      } else {
        rawArrayBuffer = source.slice(0);
      }
      emitState('source_set');
      return true;
    }

    if (typeof source === 'string' && source.trim()) {
      externalUrl = source.trim();
      emitState('source_set');
      return true;
    }

    if (typeof source === 'object') {
      const nextSr = Math.round(toPositiveNumber(source.sampleRate ?? info.sampleRate, TARGET_ANALYSIS_SR));
      if (typeof source.durationSec === 'number' && Number.isFinite(source.durationSec) && source.durationSec > 0) {
        knownDurationSec = source.durationSec;
      }
      if (!mimeType && typeof source.mimeType === 'string' && source.mimeType.trim()) {
        mimeType = source.mimeType.trim();
      }
      if (isAudioBufferLike(source.audioBuffer)) {
        audioBuffer = source.audioBuffer;
        pcmSampleRate = audioBuffer.sampleRate;
        knownDurationSec = audioBuffer.duration;
      }
      const pcmCandidate = source.pcm ?? source.samples;
      if (pcmCandidate) {
        const mono = toMonoPcmCopy(pcmCandidate);
        if (mono.length > 0) {
          pcmData = mono;
          pcmSampleRate = nextSr;
          if (!audioBuffer) {
            knownDurationSec = mono.length / pcmSampleRate;
          }
          if (!mimeType) mimeType = 'audio/wav';
        }
      }
      if (isBlobLike(source.blob)) {
        sourceBlob = source.blob;
        if (!mimeType && typeof source.blob.type === 'string') {
          mimeType = source.blob.type;
        }
      }
      if (isArrayBufferLike(source.arrayBuffer)) {
        rawArrayBuffer = source.arrayBuffer instanceof ArrayBuffer
          ? source.arrayBuffer.slice(0)
          : source.arrayBuffer.buffer.slice(
            source.arrayBuffer.byteOffset,
            source.arrayBuffer.byteOffset + source.arrayBuffer.byteLength
          );
      }
      if (typeof source.url === 'string' && source.url.trim()) {
        externalUrl = source.url.trim();
      }
      emitState(hasSource() ? 'source_set' : 'source_cleared');
      return hasSource();
    }

    emitState('source_cleared');
    return false;
  };

  const setPcm = (pcm, sampleRate = TARGET_ANALYSIS_SR, meta = {}) => (
    setSource(pcm, { ...meta, sampleRate })
  );

  const setAudioBuffer = (buffer, meta = {}) => setSource(buffer, meta);

  const setBlob = (blob, meta = {}) => setSource(blob, meta);

  const resolvePlayableUrl = () => {
    if (externalUrl) return externalUrl;
    if (managedObjectUrl) return managedObjectUrl;
    if (!urlApi || typeof urlApi.createObjectURL !== 'function') return null;
    if (sourceBlob) {
      managedObjectUrl = urlApi.createObjectURL(sourceBlob);
      return managedObjectUrl;
    }
    if (rawArrayBuffer && typeof Blob !== 'undefined') {
      const blob = new Blob([rawArrayBuffer], { type: mimeType || 'audio/wav' });
      managedObjectUrl = urlApi.createObjectURL(blob);
      return managedObjectUrl;
    }
    return null;
  };

  const ensureDecodedBuffer = async (ctx, activeSourceSeq) => {
    if (audioBuffer) return audioBuffer;

    if (pcmData && pcmData.length > 0) {
      const created = createAudioBufferFromPcm(ctx, pcmData, pcmSampleRate);
      if (activeSourceSeq !== sourceSeq) return null;
      if (created) {
        audioBuffer = created;
        knownDurationSec = created.duration;
        return created;
      }
    }

    if (rawArrayBuffer) {
      const decoded = await decodeAudioDataSafe(ctx, rawArrayBuffer);
      if (activeSourceSeq !== sourceSeq) return null;
      audioBuffer = decoded;
      pcmSampleRate = decoded.sampleRate;
      knownDurationSec = decoded.duration;
      return decoded;
    }

    if (sourceBlob) {
      const bytes = await sourceBlob.arrayBuffer();
      if (activeSourceSeq !== sourceSeq) return null;
      const decoded = await decodeAudioDataSafe(ctx, bytes);
      if (activeSourceSeq !== sourceSeq) return null;
      audioBuffer = decoded;
      pcmSampleRate = decoded.sampleRate;
      knownDurationSec = decoded.duration;
      return decoded;
    }

    return null;
  };

  const startWebAudioPlayback = (ctx, buffer, offsetSec, startTime, activeSessionId) => {
    const duration = buffer.duration;
    const clampedOffset = duration > 0 ? clampNumber(offsetSec, 0, Math.max(0, duration - 0.005)) : 0;
    const sourceNode = ctx.createBufferSource();
    const gainNode = ctx.createGain();
    sourceNode.buffer = buffer;
    sourceNode.playbackRate.value = playbackRate;
    gainNode.gain.value = volume;

    sourceNode.connect(gainNode);
    gainNode.connect(ctx.destination);

    activeMode = 'webaudio';
    activeCtx = ctx;
    activeSourceNode = sourceNode;
    activeGainNode = gainNode;

    const when = Number.isFinite(Number(startTime))
      ? Math.max(ctx.currentTime, Number(startTime))
      : ctx.currentTime;
    startCtxTime = when;
    startOffsetSec = clampedOffset;
    pausedOffsetSec = clampedOffset;
    playing = true;
    isPaused = false;

    sourceNode.onended = () => {
      if (activeSessionId !== sessionSeq) return;
      finishPlayback('ended', true);
    };

    sourceNode.start(when, clampedOffset);
    acquireWakeLock(WAKE_LOCK_REASON);
    startProgressTimer();
    emitState('play');

    return {
      ok: true,
      mode: 'webaudio',
      durationSec: duration,
      currentTime: clampedOffset
    };
  };

  const startElementFallback = async (offsetSec, activeSessionId) => {
    if (!AudioCtor) {
      return { ok: false, reason: 'audio_element_unavailable' };
    }
    const url = resolvePlayableUrl();
    if (!url) {
      return { ok: false, reason: 'no_playable_url' };
    }

    const audioEl = new AudioCtor(url);
    audioEl.preload = 'auto';
    audioEl.volume = clampNumber(volume, 0, 1);
    audioEl.playbackRate = playbackRate;
    activeMode = 'element';
    activeAudioEl = audioEl;

    const applySeek = () => {
      if (offsetSec <= 0) return;
      try {
        const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0
          ? audioEl.duration
          : Infinity;
        audioEl.currentTime = Math.min(offsetSec, Math.max(0, dur - 0.01));
      } catch {}
    };

    const bind = (event, handler) => {
      if (typeof audioEl.addEventListener === 'function') {
        audioEl.addEventListener(event, handler);
        activeAudioListeners.push({ event, handler });
      }
    };

    bind('loadedmetadata', () => {
      if (activeSessionId !== sessionSeq) return;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        knownDurationSec = audioEl.duration;
      }
      applySeek();
    });

    bind('ended', () => {
      if (activeSessionId !== sessionSeq) return;
      finishPlayback('ended', true);
    });

    bind('error', () => {
      if (activeSessionId !== sessionSeq) return;
      const err = audioEl.error || new Error('Audio element playback failed.');
      finishPlayback('error', false);
      safeInvoke(onErrorHandler, err);
    });

    if (audioEl.readyState >= 1) {
      applySeek();
    }

    try {
      const playResult = audioEl.play();
      if (playResult && typeof playResult.then === 'function') {
        await playResult;
      }
    } catch (error) {
      if (activeSessionId === sessionSeq) {
        teardownPlayback();
        playing = false;
        isPaused = false;
        freeWakeLock(WAKE_LOCK_REASON);
        emitState('error');
        safeInvoke(onErrorHandler, error);
      }
      return { ok: false, reason: 'play_failed', error };
    }

    if (activeSessionId !== sessionSeq) {
      cleanupAudioElement();
      return { ok: false, reason: 'cancelled' };
    }

    startOffsetSec = offsetSec;
    pausedOffsetSec = offsetSec;
    playing = true;
    isPaused = false;
    acquireWakeLock(WAKE_LOCK_REASON);
    startProgressTimer();
    emitState('play');

    return {
      ok: true,
      mode: 'element',
      durationSec: getDuration(),
      currentTime: offsetSec
    };
  };

  const play = async (playOptions = {}) => {
    const cfg = playOptions && typeof playOptions === 'object' ? playOptions : {};
    if (!hasSource()) {
      return { ok: false, reason: 'no_source' };
    }

    const explicitOffset = cfg.offsetSec ?? cfg.startOffset;
    const requestedOffset = explicitOffset !== undefined
      ? toNonNegativeNumber(explicitOffset, 0)
      : (isPaused ? pausedOffsetSec : 0);

    if (Object.prototype.hasOwnProperty.call(cfg, 'volume')) {
      volume = clampVolume(cfg.volume, volume);
    } else if (Object.prototype.hasOwnProperty.call(cfg, 'gain')) {
      volume = clampVolume(cfg.gain, volume);
    }
    if (Object.prototype.hasOwnProperty.call(cfg, 'playbackRate')) {
      playbackRate = clampPlaybackRate(cfg.playbackRate, playbackRate);
    }

    sessionSeq += 1;
    const activeSessionId = sessionSeq;
    const activeSourceSeq = sourceSeq;
    teardownPlayback();
    playing = false;

    playEndedHandler = typeof cfg.onEnded === 'function' ? cfg.onEnded : null;
    playProgressHandler = typeof cfg.onProgress === 'function' ? cfg.onProgress : null;

    const ctx = ensureCtx();
    if (ctx) {
      try {
        await resumeCtx();
      } catch {}
    }

    if (activeSessionId !== sessionSeq || activeSourceSeq !== sourceSeq) {
      return { ok: false, reason: 'cancelled' };
    }

    if (ctx && !externalUrl) {
      isDecoding = !audioBuffer && (Boolean(sourceBlob) || Boolean(rawArrayBuffer));
      if (isDecoding) {
        emitState('decoding');
      }
      try {
        const buffer = await ensureDecodedBuffer(ctx, activeSourceSeq);
        isDecoding = false;
        if (activeSessionId !== sessionSeq || activeSourceSeq !== sourceSeq) {
          return { ok: false, reason: 'cancelled' };
        }
        if (buffer) {
          return startWebAudioPlayback(ctx, buffer, requestedOffset, cfg.startTime, activeSessionId);
        }
      } catch (decodeError) {
        isDecoding = false;
        if (activeSessionId !== sessionSeq || activeSourceSeq !== sourceSeq) {
          return { ok: false, reason: 'cancelled' };
        }
        if (!sourceBlob && !rawArrayBuffer) {
          emitState('error');
          safeInvoke(onErrorHandler, decodeError);
          return { ok: false, reason: 'decode_failed', error: decodeError };
        }
      }
    }

    return startElementFallback(requestedOffset, activeSessionId);
  };

  const toggle = async (playOptions = {}) => {
    const cfg = playOptions && typeof playOptions === 'object' ? playOptions : {};
    if (playing || isDecoding) {
      if (cfg.pauseOnToggle) {
        pause();
      } else {
        stop('user_stop');
      }
      return { ok: true, isPlaying: false };
    }
    const result = await play(cfg);
    return { ...result, isPlaying: Boolean(result && result.ok) };
  };

  const seek = async (timeSec) => {
    const duration = getDuration();
    const clamped = duration > 0
      ? clampNumber(toNonNegativeNumber(timeSec, 0), 0, duration)
      : toNonNegativeNumber(timeSec, 0);

    if (playing) {
      const savedEnded = playEndedHandler;
      const savedProgress = playProgressHandler;
      return play({
        offsetSec: clamped,
        onEnded: savedEnded,
        onProgress: savedProgress
      });
    }

    pausedOffsetSec = clamped;
    startOffsetSec = clamped;
    if (hasSource() && clamped > 0) {
      isPaused = true;
    }
    emitProgress();
    emitState('seek');
    return { ok: true, currentTime: clamped, durationSec: duration };
  };

  const setVolume = (nextVolume) => {
    volume = clampVolume(nextVolume, volume);
    if (activeGainNode && activeGainNode.gain) {
      try {
        if (activeCtx && typeof activeGainNode.gain.setTargetAtTime === 'function') {
          activeGainNode.gain.setTargetAtTime(volume, activeCtx.currentTime, 0.015);
        } else {
          activeGainNode.gain.value = volume;
        }
      } catch {}
    }
    if (activeAudioEl) {
      try {
        activeAudioEl.volume = clampNumber(volume, 0, 1);
      } catch {}
    }
    emitState('volume_change');
    return volume;
  };

  const setPlaybackRate = (nextRate) => {
    const clamped = clampPlaybackRate(nextRate, playbackRate);
    if (playing && activeMode === 'webaudio' && activeCtx && Number.isFinite(activeCtx.currentTime)) {
      const currentPos = getCurrentTime();
      startOffsetSec = currentPos;
      startCtxTime = activeCtx.currentTime;
    }
    playbackRate = clamped;
    if (activeSourceNode && activeSourceNode.playbackRate) {
      try {
        activeSourceNode.playbackRate.value = playbackRate;
      } catch {}
    }
    if (activeAudioEl) {
      try {
        activeAudioEl.playbackRate = playbackRate;
      } catch {}
    }
    emitState('rate_change');
    return playbackRate;
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStateChange')) {
      onStateChangeHandler = typeof callbacks.onStateChange === 'function' ? callbacks.onStateChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onProgress')) {
      onProgressHandler = typeof callbacks.onProgress === 'function' ? callbacks.onProgress : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onEnded')) {
      onEndedHandler = typeof callbacks.onEnded === 'function' ? callbacks.onEnded : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onError')) {
      onErrorHandler = typeof callbacks.onError === 'function' ? callbacks.onError : null;
    }
  };

  const getPcm = () => {
    if (pcmData && pcmData.length > 0) {
      return {
        pcm: new Float32Array(pcmData),
        sampleRate: pcmSampleRate
      };
    }
    if (audioBuffer) {
      return {
        pcm: toMonoPcmCopy(audioBuffer),
        sampleRate: audioBuffer.sampleRate
      };
    }
    return null;
  };

  const getBlob = () => {
    if (sourceBlob) return sourceBlob;
    if (rawArrayBuffer && typeof Blob !== 'undefined') {
      return new Blob([rawArrayBuffer], { type: mimeType || 'audio/wav' });
    }
    if (pcmData && pcmData.length > 0) {
      return encodePcmToWavBlob(pcmData, pcmSampleRate);
    }
    if (audioBuffer) {
      return encodePcmToWavBlob(toMonoPcmCopy(audioBuffer), audioBuffer.sampleRate);
    }
    return null;
  };

  const getAudioBuffer = () => audioBuffer;

  const getSourceInfo = () => ({
    hasSource: hasSource(),
    sourceType: getSourceType(),
    durationSec: getDuration(),
    sampleRate: audioBuffer ? audioBuffer.sampleRate : pcmSampleRate,
    mimeType,
    hasPcm: Boolean(pcmData && pcmData.length > 0),
    hasBlob: Boolean(sourceBlob),
    hasAudioBuffer: Boolean(audioBuffer)
  });

  const clear = () => {
    sourceSeq += 1;
    stop('clear');
    clearSourceData();
    emitState('cleared');
  };

  const dispose = () => {
    clear();
    onStateChangeHandler = null;
    onProgressHandler = null;
    onEndedHandler = null;
    onErrorHandler = null;
  };

  return Object.freeze({
    setSource,
    setPcm,
    setAudioBuffer,
    setBlob,
    play,
    pause,
    stop,
    toggle,
    seek,
    setVolume,
    setPlaybackRate,
    setCallbacks,
    hasSource,
    isPlaying: () => playing,
    getDuration,
    getCurrentTime,
    getSourceInfo,
    getPcm,
    getBlob,
    getAudioBuffer,
    getState,
    clear,
    dispose
  });
}

export const rawHumPlayer = createRawHumPlayer();

export const {
  setSource,
  setPcm,
  setAudioBuffer,
  setBlob,
  play,
  pause,
  stop,
  toggle,
  seek,
  setVolume,
  setPlaybackRate,
  setCallbacks,
  hasSource,
  isPlaying,
  getDuration,
  getCurrentTime,
  getSourceInfo,
  getPcm,
  getBlob,
  getAudioBuffer,
  getState,
  clear,
  dispose
} = rawHumPlayer;

export default rawHumPlayer;
