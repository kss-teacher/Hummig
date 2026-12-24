import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE,
  MAX_UNDO_STEPS
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  VALID_SCALE_MODES,
  cloneMeasureChords,
  cloneNotes,
  humnoteStore,
  normalizeTitle
} from './store.js';

const DEFAULT_COALESCE_WINDOW_MS = 800;
const MIN_MAX_STEPS = 1;
const MAX_MAX_STEPS = 200;

const hasOwn = (obj, key) => (
  obj !== null &&
  typeof obj === 'object' &&
  Object.prototype.hasOwnProperty.call(obj, key)
);

const clampInt = (value, min, max, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.round(numeric)));
};

const defaultNow = () => (
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch (error) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[HumNoteHistory] Error in subscriber:', error);
    }
  }
};

const normalizeNullableString = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
};

const normalizeIndex = (value, fallback = -1, min = -1) => {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < min) return fallback;
  return numeric;
};

export function cloneSnapshot(rawSnapshot, fallbackTimeSignature = DEFAULT_TIME_SIGNATURE) {
  if (!rawSnapshot || typeof rawSnapshot !== 'object') return null;
  const ts = getTimeSignature(rawSnapshot.timeSignature || fallbackTimeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(rawSnapshot.transposeSemitones || 0);
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof rawSnapshot.preferFlat === 'boolean'
    ? rawSnapshot.preferFlat
    : ks.type === 'flat';
  const notes = cloneNotes(rawSnapshot.notes ?? rawSnapshot.scoreNotes);
  const rawSel = normalizeIndex(rawSnapshot.selectedNoteIdx, -1, -1);
  const selectedNoteIdx = rawSel >= 0 && notes.length > 0 ? Math.min(rawSel, notes.length - 1) : -1;
  const scaleMode = VALID_SCALE_MODES.includes(rawSnapshot.scaleMode)
    ? rawSnapshot.scaleMode
    : DEFAULT_SCALE_MODE;

  return {
    title: normalizeTitle(rawSnapshot.title ?? rawSnapshot.scoreTitle, ''),
    composer: typeof rawSnapshot.composer === 'string' ? rawSnapshot.composer.trim() : '',
    bpm: clampInt(rawSnapshot.bpm, BPM_MIN, BPM_MAX, DEFAULT_BPM),
    timeSignature: ts.id,
    transposeSemitones,
    preferFlat,
    scaleMode,
    notes,
    measureChords: cloneMeasureChords(rawSnapshot.measureChords, ts.beats),
    selectedNoteIdx,
    chordEditorBarIdx: normalizeIndex(rawSnapshot.chordEditorBarIdx, 0, 0),
    chordEditorSlotIdx: clampInt(rawSnapshot.chordEditorSlotIdx, 0, Math.max(0, ts.beats - 1), 0),
    demoId: normalizeNullableString(rawSnapshot.demoId),
    isDemo: Boolean(rawSnapshot.isDemo)
  };
}

export function serializeSnapshotContent(rawSnapshot) {
  const snap = cloneSnapshot(rawSnapshot);
  if (!snap) return '';
  const noteRows = snap.notes.map((note) => [
    note.isRest ? 1 : 0,
    note.midi,
    note.baseBeats,
    note.dotted ? 1 : 0,
    note.triplet ? 1 : 0,
    note.ticks,
    note.preferFlat ? 1 : 0,
    note.tieToNext ? 1 : 0,
    note.repeatStart ? 1 : 0,
    note.repeatEnd ? 1 : 0
  ]);
  const chordRows = Object.keys(snap.measureChords)
    .map(Number)
    .filter((barIdx) => Number.isInteger(barIdx) && barIdx >= 0)
    .sort((a, b) => a - b)
    .map((barIdx) => {
      const entry = snap.measureChords[barIdx];
      return [barIdx, entry && Array.isArray(entry.slots) ? entry.slots : []];
    });
  return JSON.stringify([
    snap.title,
    snap.composer,
    snap.bpm,
    snap.timeSignature,
    snap.transposeSemitones,
    snap.preferFlat ? 1 : 0,
    snap.scaleMode,
    snap.demoId,
    snap.isDemo ? 1 : 0,
    noteRows,
    chordRows
  ]);
}

export function areSnapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return serializeSnapshotContent(a) === serializeSnapshotContent(b);
}

const createEntry = (snapshot, meta = {}, nowMs = 0) => ({
  snapshot,
  signature: serializeSnapshotContent(snapshot),
  label: typeof meta.label === 'string' ? meta.label : '',
  coalesceKey: typeof meta.coalesceKey === 'string' && meta.coalesceKey ? meta.coalesceKey : null,
  timestamp: Number.isFinite(Number(nowMs)) ? Number(nowMs) : 0
});

const trimStack = (stack, limit) => {
  while (stack.length > limit) {
    stack.shift();
  }
};

export function createHistoryManager(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const hasCustomSnapshotFns = typeof opts.getSnapshot === 'function' || typeof opts.applySnapshot === 'function';
  const targetStore = opts.store !== undefined
    ? opts.store
    : (hasCustomSnapshotFns ? null : humnoteStore);
  const nowFn = typeof opts.now === 'function' ? opts.now : defaultNow;
  const defaultCoalesceWindowMs = Number.isFinite(Number(opts.coalesceWindowMs)) && Number(opts.coalesceWindowMs) >= 0
    ? Number(opts.coalesceWindowMs)
    : DEFAULT_COALESCE_WINDOW_MS;

  const readSnapshot = typeof opts.getSnapshot === 'function'
    ? opts.getSnapshot
    : () => (targetStore && typeof targetStore.getScoreSnapshot === 'function'
      ? targetStore.getScoreSnapshot()
      : null);

  const writeSnapshot = typeof opts.applySnapshot === 'function'
    ? opts.applySnapshot
    : (snapshot, applyOptions) => {
      if (!targetStore || typeof targetStore.applyScoreSnapshot !== 'function') {
        return false;
      }
      targetStore.applyScoreSnapshot(snapshot, applyOptions);
      if (applyOptions && applyOptions.markDirty === false && typeof targetStore.setDirty === 'function') {
        const current = typeof targetStore.getState === 'function' ? targetStore.getState() : null;
        if (current && current.isDirty) {
          targetStore.setDirty(false, {
            silent: Boolean(applyOptions.silent),
            emitEvents: applyOptions.emitEvents !== false
          });
        }
      }
      return true;
    };

  const writeMeta = typeof opts.setHistoryMeta === 'function'
    ? opts.setHistoryMeta
    : (meta, metaOptions) => {
      if (!targetStore || typeof targetStore.setHistoryMeta !== 'function') return;
      targetStore.setHistoryMeta(meta, metaOptions);
    };

  const runBatch = (fn) => {
    if (targetStore && typeof targetStore.batch === 'function') {
      return targetStore.batch(fn);
    }
    return fn();
  };

  let maxSteps = clampInt(opts.maxSteps, MIN_MAX_STEPS, MAX_MAX_STEPS, MAX_UNDO_STEPS);
  let undoStack = [];
  let redoStack = [];
  let cleanSignature = null;
  let isRestoring = false;
  let pendingTransaction = null;
  const subscribers = new Set();

  if (typeof opts.onChange === 'function') {
    subscribers.add(opts.onChange);
  }

  const getCounts = () => ({
    undoCount: undoStack.length,
    redoCount: redoStack.length
  });

  const getState = () => ({
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoCount: undoStack.length,
    redoCount: redoStack.length,
    maxSteps,
    isRestoring,
    hasPendingTransaction: Boolean(pendingTransaction)
  });

  const syncMeta = (metaOptions = {}) => {
    writeMeta({
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoCount: undoStack.length,
      redoCount: redoStack.length
    }, metaOptions);
  };

  const notify = (action, metaOptions = {}) => {
    syncMeta(metaOptions);
    if (subscribers.size === 0) return;
    const snapshot = getState();
    Array.from(subscribers).forEach((handler) => {
      if (!subscribers.has(handler)) return;
      safeInvoke(handler, snapshot, action);
    });
  };

  const captureCurrentSnapshot = (explicitSnapshot = undefined) => {
    const raw = explicitSnapshot !== undefined ? explicitSnapshot : readSnapshot();
    return cloneSnapshot(raw);
  };

  const resolveDirtyFlag = (restoredSignature, explicitMarkDirty) => {
    if (typeof explicitMarkDirty === 'boolean') return explicitMarkDirty;
    if (cleanSignature !== null) return restoredSignature !== cleanSignature;
    return true;
  };

  const push = (rawSnapshot = undefined, pushOptions = {}) => {
    if (isRestoring) return false;
    const cfg = pushOptions && typeof pushOptions === 'object' ? pushOptions : {};
    const snapshot = captureCurrentSnapshot(rawSnapshot);
    if (!snapshot) return false;

    const nowMs = nowFn();
    const entry = createEntry(snapshot, cfg, nowMs);
    const top = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    const coalesceWindowMs = Number.isFinite(Number(cfg.coalesceWindowMs)) && Number(cfg.coalesceWindowMs) >= 0
      ? Number(cfg.coalesceWindowMs)
      : defaultCoalesceWindowMs;

    if (
      top &&
      entry.coalesceKey &&
      top.coalesceKey === entry.coalesceKey &&
      nowMs >= top.timestamp &&
      nowMs - top.timestamp <= coalesceWindowMs
    ) {
      top.timestamp = nowMs;
      if (redoStack.length > 0) {
        redoStack = [];
        notify('push_coalesce');
      }
      return true;
    }

    if (cfg.skipDuplicates !== false && top && top.signature === entry.signature) {
      if (cfg.clearRedo === true && redoStack.length > 0) {
        redoStack = [];
        notify('clear_redo');
      }
      return false;
    }

    undoStack.push(entry);
    trimStack(undoStack, maxSteps);
    redoStack = [];
    notify('push');
    return true;
  };

  const performTransfer = (direction, transferOptions = {}) => {
    const cfg = transferOptions && typeof transferOptions === 'object' ? transferOptions : {};
    const isUndo = direction === 'undo';
    const sourceStack = isUndo ? undoStack : redoStack;
    const targetStack = isUndo ? redoStack : undoStack;

    if (isRestoring || sourceStack.length === 0) return null;

    pendingTransaction = null;
    const currentSnapshot = captureCurrentSnapshot();
    const targetEntry = sourceStack.pop();
    const currentEntry = currentSnapshot
      ? createEntry(currentSnapshot, { label: targetEntry.label }, nowFn())
      : null;

    if (currentEntry) {
      targetStack.push(currentEntry);
      trimStack(targetStack, maxSteps);
    }

    const restored = cloneSnapshot(targetEntry.snapshot);
    const nextDirty = resolveDirtyFlag(targetEntry.signature, cfg.markDirty);

    isRestoring = true;
    try {
      runBatch(() => {
        writeSnapshot(restored, {
          silent: Boolean(cfg.silent),
          emitEvents: cfg.emitEvents !== false,
          markDirty: nextDirty
        });
        syncMeta({ silent: Boolean(cfg.silent) });
      });
    } catch (error) {
      if (currentEntry) {
        targetStack.pop();
      }
      sourceStack.push(targetEntry);
      syncMeta({ silent: true });
      throw error;
    } finally {
      isRestoring = false;
    }

    if (subscribers.size > 0) {
      const stateSnapshot = getState();
      Array.from(subscribers).forEach((handler) => {
        if (!subscribers.has(handler)) return;
        safeInvoke(handler, stateSnapshot, direction);
      });
    }

    return restored;
  };

  const undo = (undoOptions = {}) => performTransfer('undo', undoOptions);

  const redo = (redoOptions = {}) => performTransfer('redo', redoOptions);

  const beginTransaction = (label = '', rawSnapshot = undefined) => {
    if (isRestoring) return false;
    const snapshot = captureCurrentSnapshot(rawSnapshot);
    if (!snapshot) return false;
    pendingTransaction = createEntry(snapshot, { label }, nowFn());
    return true;
  };

  const commitTransaction = (commitOptions = {}) => {
    const tx = pendingTransaction;
    pendingTransaction = null;
    if (!tx || isRestoring) return false;

    const cfg = commitOptions && typeof commitOptions === 'object' ? commitOptions : {};
    const currentSnapshot = captureCurrentSnapshot(cfg.currentSnapshot);
    if (currentSnapshot && serializeSnapshotContent(currentSnapshot) === tx.signature && cfg.force !== true) {
      return false;
    }

    const top = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    if (cfg.skipDuplicates !== false && top && top.signature === tx.signature) {
      if (redoStack.length > 0) {
        redoStack = [];
        notify('commit');
      }
      return false;
    }

    undoStack.push(tx);
    trimStack(undoStack, maxSteps);
    redoStack = [];
    notify('commit');
    return true;
  };

  const cancelTransaction = () => {
    const hadPending = Boolean(pendingTransaction);
    pendingTransaction = null;
    return hadPending;
  };

  const markSaved = (rawSnapshot = undefined) => {
    const snapshot = captureCurrentSnapshot(rawSnapshot);
    cleanSignature = snapshot ? serializeSnapshotContent(snapshot) : null;
    return cleanSignature;
  };

  const clear = (clearOptions = {}) => {
    const cfg = clearOptions && typeof clearOptions === 'object' ? clearOptions : {};
    undoStack = [];
    redoStack = [];
    pendingTransaction = null;
    if (cfg.captureBaseline === true) {
      markSaved(cfg.baselineSnapshot);
    } else if (!cfg.preserveBaseline) {
      cleanSignature = null;
    }
    notify('clear', { silent: Boolean(cfg.silent) });
  };

  const peekUndo = () => (
    undoStack.length > 0 ? cloneSnapshot(undoStack[undoStack.length - 1].snapshot) : null
  );

  const peekRedo = () => (
    redoStack.length > 0 ? cloneSnapshot(redoStack[redoStack.length - 1].snapshot) : null
  );

  const setMaxSteps = (nextMaxSteps) => {
    const clamped = clampInt(nextMaxSteps, MIN_MAX_STEPS, MAX_MAX_STEPS, maxSteps);
    const changed = clamped !== maxSteps;
    maxSteps = clamped;
    const prevUndoLen = undoStack.length;
    const prevRedoLen = redoStack.length;
    trimStack(undoStack, maxSteps);
    trimStack(redoStack, maxSteps);
    if (changed || undoStack.length !== prevUndoLen || redoStack.length !== prevRedoLen) {
      notify('resize');
    }
    return maxSteps;
  };

  const canUndo = () => undoStack.length > 0;
  const canRedo = () => redoStack.length > 0;

  const subscribe = (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    subscribers.add(handler);
    return () => {
      subscribers.delete(handler);
    };
  };

  const dispose = () => {
    undoStack = [];
    redoStack = [];
    pendingTransaction = null;
    cleanSignature = null;
    subscribers.clear();
  };

  return Object.freeze({
    push,
    pushSnapshot: push,
    record: push,
    undo,
    redo,
    beginTransaction,
    commitTransaction,
    cancelTransaction,
    markSaved,
    clear,
    canUndo,
    canRedo,
    getCounts,
    getState,
    peekUndo,
    peekRedo,
    setMaxSteps,
    syncMeta,
    subscribe,
    dispose
  });
}

export const historyManager = createHistoryManager();

export const {
  push,
  pushSnapshot,
  record,
  undo,
  redo,
  beginTransaction,
  commitTransaction,
  cancelTransaction,
  markSaved,
  clear,
  canUndo,
  canRedo,
  getCounts,
  getState,
  peekUndo,
  peekRedo,
  setMaxSteps,
  syncMeta,
  subscribe,
  dispose
} = historyManager;

export default historyManager;
