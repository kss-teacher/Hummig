const DEFAULT_WAKE_LOCK_REASON = 'default';
const FALLBACK_SAMPLE_RATE = 44100;

const resolveAudioContextCtor = (win) => {
  if (!win) return null;
  return win.AudioContext || win.webkitAudioContext || null;
};

export function createAudioContextManager(options = {}) {
  const win = options.window !== undefined
    ? options.window
    : (typeof window !== 'undefined' ? window : null);
  const doc = options.document !== undefined
    ? options.document
    : (typeof document !== 'undefined' ? document : null);
  const nav = options.navigator !== undefined
    ? options.navigator
    : (typeof navigator !== 'undefined' ? navigator : null);

  let audioCtx = null;
  let wakeLockSentinel = null;
  let wakeLockPending = null;
  let visibilityBound = false;
  const wakeLockReasons = new Set();

  const normalizeReason = (reason) => {
    if (reason === undefined || reason === null || reason === '') {
      return DEFAULT_WAKE_LOCK_REASON;
    }
    return String(reason);
  };

  const handleWakeLockRelease = (event) => {
    if (!wakeLockSentinel || !event || !event.target || event.target === wakeLockSentinel) {
      wakeLockSentinel = null;
    }
  };

  const acquireWakeLockSentinel = async () => {
    if (wakeLockReasons.size === 0) return null;
    if (wakeLockSentinel) return wakeLockSentinel;
    if (wakeLockPending) return wakeLockPending;
    if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return null;
    }
    if (doc && doc.visibilityState === 'hidden') {
      return null;
    }

    wakeLockPending = (async () => {
      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (!sentinel) return null;
        if (wakeLockReasons.size === 0) {
          if (typeof sentinel.release === 'function') {
            await sentinel.release().catch(() => {});
          }
          return null;
        }
        wakeLockSentinel = sentinel;
        if (typeof sentinel.addEventListener === 'function') {
          sentinel.addEventListener('release', handleWakeLockRelease);
        }
        return wakeLockSentinel;
      } catch {
        return null;
      } finally {
        wakeLockPending = null;
      }
    })();

    return wakeLockPending;
  };

  const handleVisibilityChange = () => {
    if (doc && doc.visibilityState === 'visible' && wakeLockReasons.size > 0 && !wakeLockSentinel) {
      acquireWakeLockSentinel();
    }
  };

  const bindVisibilityListener = () => {
    if (visibilityBound || !doc || typeof doc.addEventListener !== 'function') return;
    doc.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = true;
  };

  const unbindVisibilityListener = () => {
    if (!visibilityBound || !doc || typeof doc.removeEventListener !== 'function') return;
    doc.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  };

  const getAudioContext = () => audioCtx;

  const ensureAudioContext = () => {
    if (!audioCtx || audioCtx.state === 'closed') {
      const AudioContextCtor = resolveAudioContextCtor(win);
      if (!AudioContextCtor) return null;
      try {
        audioCtx = new AudioContextCtor();
      } catch {
        return null;
      }
    }
    if ((audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') && typeof audioCtx.resume === 'function') {
      try {
        const result = audioCtx.resume();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {}
    }
    return audioCtx;
  };

  const resumeAudioContext = async () => {
    const ctx = ensureAudioContext();
    if (!ctx) return null;
    if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && typeof ctx.resume === 'function') {
      try {
        await ctx.resume();
      } catch {}
    }
    return ctx;
  };

  const suspendAudioContext = async () => {
    if (!audioCtx || audioCtx.state !== 'running' || typeof audioCtx.suspend !== 'function') {
      return false;
    }
    try {
      await audioCtx.suspend();
      return true;
    } catch {
      return false;
    }
  };

  const closeAudioContext = async () => {
    if (!audioCtx) return false;
    const target = audioCtx;
    audioCtx = null;
    if (target.state === 'closed' || typeof target.close !== 'function') {
      return false;
    }
    try {
      await target.close();
      return true;
    } catch {
      return false;
    }
  };

  const getAudioCurrentTime = () => (audioCtx && Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0);

  const getAudioSampleRate = () => (audioCtx && Number.isFinite(audioCtx.sampleRate) ? audioCtx.sampleRate : FALLBACK_SAMPLE_RATE);

  const isAudioContextRunning = () => Boolean(audioCtx && audioCtx.state === 'running');

  const requestWakeLock = async (reason = DEFAULT_WAKE_LOCK_REASON) => {
    const key = normalizeReason(reason);
    wakeLockReasons.add(key);
    bindVisibilityListener();
    return acquireWakeLockSentinel();
  };

  const releaseSentinel = async () => {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    if (!sentinel) return false;
    if (typeof sentinel.removeEventListener === 'function') {
      sentinel.removeEventListener('release', handleWakeLockRelease);
    }
    if (typeof sentinel.release === 'function') {
      try {
        await sentinel.release();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  const releaseWakeLock = async (reason = DEFAULT_WAKE_LOCK_REASON) => {
    wakeLockReasons.delete(normalizeReason(reason));
    if (wakeLockReasons.size > 0) return false;
    unbindVisibilityListener();
    return releaseSentinel();
  };

  const releaseAllWakeLocks = async () => {
    wakeLockReasons.clear();
    unbindVisibilityListener();
    return releaseSentinel();
  };

  const hasWakeLock = () => Boolean(wakeLockSentinel);

  const getWakeLockReasons = () => Array.from(wakeLockReasons);

  const dispose = async () => {
    await releaseAllWakeLocks();
    await closeAudioContext();
  };

  return Object.freeze({
    getAudioContext,
    ensureAudioContext,
    resumeAudioContext,
    suspendAudioContext,
    closeAudioContext,
    getAudioCurrentTime,
    getAudioSampleRate,
    isAudioContextRunning,
    requestWakeLock,
    releaseWakeLock,
    releaseAllWakeLocks,
    hasWakeLock,
    getWakeLockReasons,
    dispose
  });
}

export const audioContextManager = createAudioContextManager();

export const {
  getAudioContext,
  ensureAudioContext,
  resumeAudioContext,
  suspendAudioContext,
  closeAudioContext,
  getAudioCurrentTime,
  getAudioSampleRate,
  isAudioContextRunning,
  requestWakeLock,
  releaseWakeLock,
  releaseAllWakeLocks,
  hasWakeLock,
  getWakeLockReasons,
  dispose
} = audioContextManager;

export default audioContextManager;
