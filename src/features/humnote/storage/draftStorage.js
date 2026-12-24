import {
  APP_NAME,
  APP_VERSION,
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_EMPTY_BARS,
  DEFAULT_NOISE_GATE_DB,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE,
  DRAFT_SAVE_DEBOUNCE_MS,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB,
  STORAGE_KEYS
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { debounce } from '../../../shared/ui/domHelpers.js';
import {
  VALID_SCALE_MODES,
  cloneMeasureChords,
  cloneNotes,
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';

export const DRAFT_SCHEMA = 'humnote-draft';
export const DRAFT_FORMAT_VERSION = 1;
export const DRAFT_STORAGE_KEY = STORAGE_KEYS.ACTIVE_DRAFT;
export const DEFAULT_MAX_DRAFT_BYTES = 4 * 1024 * 1024;

const MAX_COMPOSER_LENGTH = 80;
const MAX_ID_LENGTH = 80;
const SUPPORTED_SCHEMAS = new Set([DRAFT_SCHEMA, 'humscore-draft']);
const SUPPORTED_APP_NAMES = new Set([
  'humnote',
  'humscore',
  'humnote studio',
  'humnote-studio'
]);

export const DRAFT_PERSISTED_KEYS = Object.freeze([
  'activeScoreId',
  'scoreTitle',
  'composer',
  'demoId',
  'isDemo',
  'bpm',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'scaleMode',
  'emptyBars',
  'scoreNotes',
  'measureChords',
  'isDirty',
  'lastSavedAt',
  'showSolfege',
  'showChords',
  'chordCheckEnabled',
  'accompanimentEnabled',
  'noiseGateDb',
  'useCountIn',
  'useFixedMetronome',
  'autoRestEnabled',
  'autoDetectKey',
  'autoSuggestChords'
]);

const WATCHED_STORE_KEYS = Object.freeze(DRAFT_PERSISTED_KEYS.concat('isDraggingNote'));
const WATCHED_KEY_SET = new Set(WATCHED_STORE_KEYS);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const clampInt = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
};

const toPositive = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const toNonNegative = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
};

const normalizeNullableId = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, MAX_ID_LENGTH);
  return trimmed || null;
};

const normalizeTimestamp = (value, fallback) => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
      return Math.round(numeric);
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return fallback;
};

const normalizeNullableTimestamp = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const normalized = normalizeTimestamp(value, 0);
  return normalized > 0 ? normalized : null;
};

const getUtf8ByteLength = (text) => {
  const str = String(text ?? '');
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(str).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
};

const resolveDefaultStorage = () => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {}
  return null;
};

const resolveWindow = (override) => (
  override !== undefined
    ? override
    : (typeof window !== 'undefined' ? window : null)
);

const resolveDocument = (override) => (
  override !== undefined
    ? override
    : (typeof document !== 'undefined' ? document : null)
);

const isQuotaExceededError = (error) => {
  if (!error || typeof error !== 'object') return false;
  if (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }
  return error.code === 22 || error.code === 1014;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const countMeasureChords = (measureChords) => {
  if (!isPlainObject(measureChords)) return 0;
  let total = 0;
  Object.keys(measureChords).forEach((key) => {
    const entry = measureChords[key];
    if (entry && Array.isArray(entry.slots)) {
      entry.slots.forEach((slot) => {
        if (slot) total += 1;
      });
    }
  });
  return total;
};

const resolveRawTimeSig = (raw) => {
  if (typeof raw.timeSignature === 'string' && raw.timeSignature.trim()) {
    return raw.timeSignature.trim();
  }
  if (typeof raw.ts === 'string' && raw.ts.trim()) {
    return raw.ts.trim();
  }
  if (isPlainObject(raw.ts) && typeof raw.ts.id === 'string' && raw.ts.id.trim()) {
    return raw.ts.id.trim();
  }
  return DEFAULT_TIME_SIGNATURE;
};

const normalizeRawChordsInput = (rawChords, slotCount) => {
  if (Array.isArray(rawChords)) {
    const converted = {};
    rawChords.forEach((item, barIdx) => {
      if (typeof item === 'string' && item.trim()) {
        converted[barIdx] = [item.trim()];
      } else if (Array.isArray(item) || (isPlainObject(item) && Array.isArray(item.slots))) {
        converted[barIdx] = item;
      }
    });
    return cloneMeasureChords(converted, slotCount);
  }
  if (isPlainObject(rawChords)) {
    return cloneMeasureChords(rawChords, slotCount);
  }
  return {};
};

const normalizeDraftPrefs = (raw) => {
  const src = isPlainObject(raw.prefs) ? raw.prefs : raw;
  return {
    showSolfege: Boolean(src.showSolfege),
    showChords: src.showChords !== undefined ? Boolean(src.showChords) : true,
    chordCheckEnabled: src.chordCheckEnabled !== undefined ? Boolean(src.chordCheckEnabled) : true,
    accompanimentEnabled: src.accompanimentEnabled !== undefined ? Boolean(src.accompanimentEnabled) : true,
    noiseGateDb: clampInt(src.noiseGateDb, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, DEFAULT_NOISE_GATE_DB),
    useCountIn: src.useCountIn !== undefined ? Boolean(src.useCountIn) : true,
    useFixedMetronome: Boolean(src.useFixedMetronome),
    autoRestEnabled: src.autoRestEnabled !== undefined ? Boolean(src.autoRestEnabled) : true,
    autoDetectKey: src.autoDetectKey !== undefined ? Boolean(src.autoDetectKey) : true,
    autoSuggestChords: src.autoSuggestChords !== undefined ? Boolean(src.autoSuggestChords) : true
  };
};

export function hasDraftContent(draft) {
  if (!isPlainObject(draft)) return false;
  const notes = Array.isArray(draft.notes)
    ? draft.notes
    : (Array.isArray(draft.scoreNotes) ? draft.scoreNotes : []);
  if (notes.length > 0) return true;
  if (countMeasureChords(draft.measureChords) > 0) return true;
  const title = normalizeTitle(draft.title ?? draft.scoreTitle, '');
  if (title) return true;
  const composer = typeof draft.composer === 'string' ? draft.composer.trim() : '';
  if (composer) return true;
  const activeScoreId = normalizeNullableId(draft.activeScoreId ?? draft.id);
  if (activeScoreId) return true;
  return false;
}

export function normalizeDraftRecord(raw, options = {}) {
  if (!isPlainObject(raw)) return null;
  const opts = isPlainObject(options) ? options : {};
  const source = isPlainObject(raw.draft) ? raw.draft : raw;

  const rawSchema = typeof source.schema === 'string' ? source.schema.trim().toLowerCase() : '';
  if (rawSchema && !SUPPORTED_SCHEMAS.has(rawSchema)) {
    return null;
  }
  const rawApp = typeof source.app === 'string' ? source.app.trim().toLowerCase() : '';
  if (rawApp && !SUPPORTED_APP_NAMES.has(rawApp) && !rawSchema) {
    return null;
  }

  const nowMs = normalizeTimestamp(opts.now, Date.now());
  const ts = getTimeSignature(resolveRawTimeSig(source));
  const rawNotes = Array.isArray(source.notes)
    ? source.notes
    : (Array.isArray(source.scoreNotes) ? source.scoreNotes : []);
  const notes = cloneNotes(rawNotes, 'draft');
  const rawChords = source.measureChords !== undefined ? source.measureChords : source.chords;
  const measureChords = normalizeRawChordsInput(rawChords, ts.beats);
  const transposeSemitones = normalizePitchClass(
    source.transposeSemitones ?? source.keySemitones ?? 0
  );
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof source.preferFlat === 'boolean'
    ? source.preferFlat
    : ks.type === 'flat';
  const scaleMode = VALID_SCALE_MODES.includes(source.scaleMode)
    ? source.scaleMode
    : DEFAULT_SCALE_MODE;

  const record = {
    app: APP_NAME,
    schema: DRAFT_SCHEMA,
    formatVersion: DRAFT_FORMAT_VERSION,
    version: APP_VERSION,
    savedAt: normalizeTimestamp(source.savedAt, nowMs),
    activeScoreId: normalizeNullableId(source.activeScoreId ?? source.id),
    title: normalizeTitle(source.title ?? source.scoreTitle, ''),
    composer: typeof source.composer === 'string'
      ? source.composer.trim().slice(0, MAX_COMPOSER_LENGTH)
      : '',
    demoId: normalizeNullableId(source.demoId),
    isDemo: Boolean(source.isDemo),
    bpm: clampInt(source.bpm, BPM_MIN, BPM_MAX, DEFAULT_BPM),
    timeSignature: ts.id,
    transposeSemitones,
    preferFlat,
    scaleMode,
    emptyBars: clampInt(source.emptyBars, 1, 64, DEFAULT_EMPTY_BARS),
    notes,
    measureChords,
    isDirty: Boolean(source.isDirty),
    lastSavedAt: normalizeNullableTimestamp(source.lastSavedAt ?? source.updatedAt),
    prefs: normalizeDraftPrefs(source)
  };

  if (opts.requireContent === true && !hasDraftContent(record) && !record.isDirty) {
    return null;
  }

  return record;
}

export function serializeDraftSignature(rawDraft) {
  const draft = normalizeDraftRecord(rawDraft);
  if (!draft) return '';
  const noteRows = draft.notes.map((note) => [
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
  const chordRows = Object.keys(draft.measureChords)
    .map(Number)
    .filter((barIdx) => Number.isInteger(barIdx) && barIdx >= 0)
    .sort((a, b) => a - b)
    .map((barIdx) => {
      const entry = draft.measureChords[barIdx];
      return [barIdx, entry && Array.isArray(entry.slots) ? entry.slots : []];
    });
  const p = draft.prefs;
  return JSON.stringify([
    draft.activeScoreId,
    draft.title,
    draft.composer,
    draft.demoId,
    draft.isDemo ? 1 : 0,
    draft.bpm,
    draft.timeSignature,
    draft.transposeSemitones,
    draft.preferFlat ? 1 : 0,
    draft.scaleMode,
    draft.emptyBars,
    draft.isDirty ? 1 : 0,
    draft.lastSavedAt,
    noteRows,
    chordRows,
    p.showSolfege ? 1 : 0,
    p.showChords ? 1 : 0,
    p.chordCheckEnabled ? 1 : 0,
    p.accompanimentEnabled ? 1 : 0,
    p.noiseGateDb,
    p.useCountIn ? 1 : 0,
    p.useFixedMetronome ? 1 : 0,
    p.autoRestEnabled ? 1 : 0,
    p.autoDetectKey ? 1 : 0,
    p.autoSuggestChords ? 1 : 0
  ]);
}

export function buildDraftFromState(state, nowMs = undefined) {
  if (!isPlainObject(state)) return null;
  return normalizeDraftRecord(state, { now: nowMs });
}

export function createDraftStorage(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const storage = opts.storage !== undefined ? opts.storage : resolveDefaultStorage();
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const win = resolveWindow(opts.window);
  const doc = resolveDocument(opts.document);
  const storageKey = typeof opts.storageKey === 'string' && opts.storageKey.trim()
    ? opts.storageKey.trim()
    : DRAFT_STORAGE_KEY;
  const debounceMs = Math.round(toNonNegative(opts.debounceMs, DRAFT_SAVE_DEBOUNCE_MS));
  const maxBytes = Math.round(toPositive(opts.maxBytes, DEFAULT_MAX_DRAFT_BYTES));
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();

  let enabled = opts.enabled !== false;
  let suppressDepth = 0;
  let deferredAfterDrag = false;
  let hasPendingSave = false;
  let pendingHasExplicitPayload = false;
  let pendingPayload = null;
  let pendingOptions = null;

  let hasSyncedSignature = false;
  let lastSavedSignature = '';
  let lastSavedAt = null;
  let lastSavedBytes = 0;
  let lastError = null;

  let unsubStore = null;
  let lifecycleBound = false;
  let disposed = false;

  let onSaveHandler = typeof opts.onSave === 'function' ? opts.onSave : null;
  let onClearHandler = typeof opts.onClear === 'function' ? opts.onClear : null;
  let onErrorHandler = typeof opts.onError === 'function' ? opts.onError : null;

  const canReadStorage = () => Boolean(storage && typeof storage.getItem === 'function');
  const canWriteStorage = () => Boolean(storage && typeof storage.setItem === 'function');
  const canRemoveStorage = () => Boolean(storage && typeof storage.removeItem === 'function');

  const clearPendingState = () => {
    hasPendingSave = false;
    pendingHasExplicitPayload = false;
    pendingPayload = null;
    pendingOptions = null;
  };

  const resetCache = () => {
    hasSyncedSignature = false;
    lastSavedSignature = '';
    lastSavedAt = null;
    lastSavedBytes = 0;
  };

  const emitError = (reason, error) => {
    lastError = { reason, error, timestamp: nowFn() };
    safeInvoke(onErrorHandler, lastError);
  };

  const writeNormalizedDraft = (draft, writeOptions = {}) => {
    if (!canWriteStorage()) {
      return { ok: false, reason: 'storage_unavailable' };
    }
    if (!draft) {
      return { ok: false, reason: 'invalid_draft' };
    }

    const force = Boolean(writeOptions.force);
    const signature = serializeDraftSignature(draft);
    if (!force && hasSyncedSignature && signature === lastSavedSignature) {
      return {
        ok: true,
        skipped: true,
        reason: 'unchanged',
        savedAt: lastSavedAt,
        size: lastSavedBytes,
        key: storageKey,
        draft
      };
    }

    let json = '';
    try {
      json = JSON.stringify(draft);
    } catch (error) {
      emitError('serialize_failed', error);
      return { ok: false, reason: 'serialize_failed', error };
    }

    const size = getUtf8ByteLength(json);
    if (size > maxBytes) {
      const result = { ok: false, reason: 'draft_too_large', size, maxBytes };
      emitError(result.reason, new Error('Draft exceeds maximum allowed size.'));
      return result;
    }

    try {
      storage.setItem(storageKey, json);
    } catch (error) {
      const reason = isQuotaExceededError(error) ? 'quota_exceeded' : 'write_failed';
      emitError(reason, error);
      return { ok: false, reason, error, size };
    }

    hasSyncedSignature = true;
    lastSavedSignature = signature;
    lastSavedAt = draft.savedAt;
    lastSavedBytes = size;
    lastError = null;

    const result = {
      ok: true,
      skipped: false,
      savedAt: draft.savedAt,
      size,
      key: storageKey,
      draft
    };
    if (!writeOptions.silent) {
      safeInvoke(onSaveHandler, result);
    }
    return result;
  };

  const clear = (clearOptions = {}) => {
    const cfg = isPlainObject(clearOptions) ? clearOptions : {};
    debouncedSave.cancel();
    clearPendingState();
    deferredAfterDrag = false;
    resetCache();

    if (!canRemoveStorage()) {
      return { ok: false, reason: 'storage_unavailable' };
    }
    try {
      storage.removeItem(storageKey);
    } catch (error) {
      emitError('clear_failed', error);
      return { ok: false, reason: 'clear_failed', error };
    }

    lastError = null;
    const result = { ok: true, key: storageKey };
    if (!cfg.silent) {
      safeInvoke(onClearHandler, result);
    }
    return result;
  };

  const saveNow = (rawInput = undefined, saveOptions = {}) => {
    if (disposed) {
      return { ok: false, reason: 'disposed' };
    }
    const cfg = isPlainObject(saveOptions) ? saveOptions : {};
    debouncedSave.cancel();
    clearPendingState();
    deferredAfterDrag = false;

    const hasExplicitInput = rawInput !== undefined;
    const source = hasExplicitInput
      ? rawInput
      : (store && typeof store.getState === 'function' ? store.getState() : null);
    const draft = normalizeDraftRecord(source, { now: nowFn() });

    if (!draft) {
      return { ok: false, reason: 'invalid_draft' };
    }

    const fromAutoSave = Boolean(cfg.fromAutoSave);
    if (!cfg.keepEmpty && !hasDraftContent(draft) && !draft.isDirty) {
      if (fromAutoSave) {
        if (hasSyncedSignature) {
          const cleared = clear({ silent: Boolean(cfg.silent) });
          return { ...cleared, cleared: Boolean(cleared.ok), skipped: true, reason: 'empty' };
        }
        return { ok: true, cleared: false, skipped: true, reason: 'empty' };
      }
      if (cfg.clearIfEmpty === true) {
        const cleared = clear({ silent: Boolean(cfg.silent) });
        return { ...cleared, cleared: Boolean(cleared.ok), skipped: true, reason: 'empty' };
      }
    }

    return writeNormalizedDraft(draft, {
      force: Boolean(cfg.force),
      silent: Boolean(cfg.silent)
    });
  };

  const runPendingSave = () => {
    if (disposed || !hasPendingSave) return null;
    const hasExplicit = pendingHasExplicitPayload;
    const payload = pendingPayload;
    const savedOpts = pendingOptions || {};
    clearPendingState();
    return saveNow(hasExplicit ? payload : undefined, savedOpts);
  };

  const debouncedSave = debounce(runPendingSave, debounceMs);

  const scheduleSave = (rawInput = undefined, scheduleOptions = {}) => {
    if (disposed) return false;
    const cfg = isPlainObject(scheduleOptions) ? scheduleOptions : {};
    if (!enabled && cfg.force !== true) return false;
    if (suppressDepth > 0 && cfg.force !== true) return false;

    pendingHasExplicitPayload = rawInput !== undefined;
    pendingPayload = pendingHasExplicitPayload ? rawInput : null;
    pendingOptions = cfg;
    hasPendingSave = true;

    if (debounceMs === 0) {
      debouncedSave.flush();
      return true;
    }

    debouncedSave();
    return true;
  };

  const flush = () => {
    if (disposed) return null;
    if (deferredAfterDrag) {
      deferredAfterDrag = false;
      if (store && typeof store.getState === 'function') {
        return saveNow(undefined, { fromAutoSave: true });
      }
    }
    if (!hasPendingSave) return null;
    return debouncedSave.flush();
  };

  const cancel = () => {
    debouncedSave.cancel();
    clearPendingState();
    deferredAfterDrag = false;
  };

  const load = (loadOptions = {}) => {
    if (!canReadStorage()) return null;
    const cfg = isPlainObject(loadOptions) ? loadOptions : {};
    let rawText = null;
    try {
      rawText = storage.getItem(storageKey);
    } catch (error) {
      emitError('read_failed', error);
      return null;
    }
    if (typeof rawText !== 'string' || !rawText.trim()) {
      if (cfg.updateCache !== false) {
        resetCache();
      }
      return null;
    }

    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      emitError('invalid_json', error);
      if (cfg.clearOnInvalid === true) {
        clear({ silent: true });
      }
      return null;
    }

    const draft = normalizeDraftRecord(parsed, {
      now: nowFn(),
      requireContent: Boolean(cfg.requireContent)
    });
    if (!draft) {
      if (cfg.clearOnInvalid === true) {
        clear({ silent: true });
      }
      return null;
    }

    if (cfg.updateCache !== false) {
      hasSyncedSignature = true;
      lastSavedSignature = serializeDraftSignature(draft);
      lastSavedAt = draft.savedAt;
      lastSavedBytes = getUtf8ByteLength(rawText);
    }

    return draft;
  };

  const hasDraft = (checkOptions = {}) => {
    const optsCheck = isPlainObject(checkOptions) ? checkOptions : {};
    return load({
      requireContent: optsCheck.requireContent !== false,
      updateCache: false
    }) !== null;
  };

  const getMeta = (metaOptions = {}) => {
    const optsMeta = isPlainObject(metaOptions) ? metaOptions : {};
    const draft = load({
      requireContent: Boolean(optsMeta.requireContent),
      updateCache: false
    });
    if (!draft) {
      return {
        exists: false,
        savedAt: null,
        activeScoreId: null,
        title: '',
        composer: '',
        bpm: DEFAULT_BPM,
        timeSignature: DEFAULT_TIME_SIGNATURE,
        noteCount: 0,
        chordCount: 0,
        isDirty: false,
        isDemo: false,
        demoId: null,
        size: 0,
        version: APP_VERSION
      };
    }

    let rawSize = lastSavedBytes;
    if (canReadStorage()) {
      try {
        const text = storage.getItem(storageKey);
        if (typeof text === 'string') {
          rawSize = getUtf8ByteLength(text);
        }
      } catch {}
    }

    return {
      exists: true,
      savedAt: draft.savedAt,
      activeScoreId: draft.activeScoreId,
      title: draft.title,
      composer: draft.composer,
      bpm: draft.bpm,
      timeSignature: draft.timeSignature,
      noteCount: draft.notes.filter((note) => note && !note.isRest).length,
      chordCount: countMeasureChords(draft.measureChords),
      isDirty: draft.isDirty,
      isDemo: draft.isDemo,
      demoId: draft.demoId,
      size: rawSize,
      version: draft.version
    };
  };

  const runWithoutAutoSave = (fn) => {
    if (typeof fn !== 'function') return undefined;
    suppressDepth += 1;
    try {
      return fn();
    } finally {
      suppressDepth = Math.max(0, suppressDepth - 1);
    }
  };

  const restoreToStore = (restoreOptions = {}) => {
    const cfg = isPlainObject(restoreOptions) ? restoreOptions : {};
    const targetStore = cfg.store !== undefined ? cfg.store : store;
    const draft = cfg.draft
      ? normalizeDraftRecord(cfg.draft, { now: nowFn() })
      : load({
        requireContent: cfg.requireContent !== false,
        clearOnInvalid: Boolean(cfg.clearOnInvalid)
      });

    if (!draft) {
      return { ok: false, restored: false, reason: 'no_draft' };
    }
    if (!targetStore || typeof targetStore.loadScoreData !== 'function') {
      return { ok: false, restored: false, reason: 'store_unavailable', draft };
    }

    const silent = Boolean(cfg.silent);
    const emitEvents = cfg.emitEvents !== false;
    const applyPatch = () => {
      targetStore.loadScoreData(draft, {
        activeScoreId: draft.activeScoreId,
        markDirty: Boolean(draft.isDirty),
        lastSavedAt: draft.lastSavedAt,
        silent,
        emitEvents
      });

      if (typeof targetStore.setState === 'function') {
        const extraPatch = {};
        if (cfg.restoreEmptyBars !== false) {
          extraPatch.emptyBars = draft.emptyBars;
        }
        if (cfg.restorePrefs !== false && isPlainObject(draft.prefs)) {
          Object.assign(extraPatch, draft.prefs);
        }
        if (Object.keys(extraPatch).length > 0) {
          targetStore.setState(extraPatch, {
            markDirty: false,
            silent,
            emitEvents
          });
        }
      }
    };

    runWithoutAutoSave(() => {
      if (typeof targetStore.batch === 'function') {
        targetStore.batch(applyPatch);
      } else {
        applyPatch();
      }
    });

    hasSyncedSignature = true;
    lastSavedSignature = serializeDraftSignature(draft);
    lastSavedAt = draft.savedAt;
    cancel();

    return { ok: true, restored: true, draft };
  };

  const handleStoreChange = (snapshot, changedKeys) => {
    if (disposed || !enabled || suppressDepth > 0) return;
    if (!Array.isArray(changedKeys) || changedKeys.length === 0) return;
    if (!changedKeys.some((key) => WATCHED_KEY_SET.has(key))) return;

    const onlyDragChanged = changedKeys.length === 1 && changedKeys[0] === 'isDraggingNote';
    if (snapshot && snapshot.isDraggingNote) {
      if (!onlyDragChanged) {
        deferredAfterDrag = true;
      }
      return;
    }

    if (onlyDragChanged) {
      if (!deferredAfterDrag) return;
      deferredAfterDrag = false;
      scheduleSave(undefined, { fromAutoSave: true });
      return;
    }

    deferredAfterDrag = false;
    scheduleSave(undefined, { fromAutoSave: true });
  };

  const disconnectStore = () => {
    if (typeof unsubStore === 'function') {
      safeInvoke(unsubStore);
    }
    unsubStore = null;
  };

  const connectStore = (targetStore = store) => {
    disconnectStore();
    if (!targetStore) return () => {};
    if (typeof targetStore.subscribeKeys === 'function') {
      unsubStore = targetStore.subscribeKeys(WATCHED_STORE_KEYS, handleStoreChange);
      return disconnectStore;
    }
    if (typeof targetStore.subscribe === 'function') {
      unsubStore = targetStore.subscribe(handleStoreChange);
      return disconnectStore;
    }
    return () => {};
  };

  const handlePageHide = () => {
    flush();
  };

  const handleBeforeUnload = () => {
    flush();
  };

  const handleVisibilityChange = () => {
    if (doc && doc.visibilityState === 'hidden') {
      flush();
    }
  };

  const unbindLifecycle = () => {
    if (!lifecycleBound) return;
    lifecycleBound = false;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('pagehide', handlePageHide);
      win.removeEventListener('beforeunload', handleBeforeUnload);
    }
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };

  const bindLifecycle = () => {
    if (lifecycleBound) return;
    lifecycleBound = true;
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('pagehide', handlePageHide);
      win.addEventListener('beforeunload', handleBeforeUnload);
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', handleVisibilityChange);
    }
  };

  const attach = (attachOptions = {}) => {
    if (disposed) return false;
    const cfg = isPlainObject(attachOptions) ? attachOptions : {};
    if (cfg.enabled !== undefined) {
      enabled = Boolean(cfg.enabled);
    }
    connectStore(cfg.store !== undefined ? cfg.store : store);
    if (cfg.bindLifecycle !== false) {
      bindLifecycle();
    }
    return true;
  };

  const detach = (detachOptions = {}) => {
    const cfg = isPlainObject(detachOptions) ? detachOptions : {};
    if (cfg.flush === true) {
      flush();
    } else {
      cancel();
    }
    disconnectStore();
    unbindLifecycle();
  };

  const setEnabled = (nextEnabled) => {
    enabled = Boolean(nextEnabled);
    if (!enabled) {
      cancel();
    }
    return enabled;
  };

  const setCallbacks = (callbacks = {}) => {
    if (!isPlainObject(callbacks)) return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onSave')) {
      onSaveHandler = typeof callbacks.onSave === 'function' ? callbacks.onSave : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onClear')) {
      onClearHandler = typeof callbacks.onClear === 'function' ? callbacks.onClear : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onError')) {
      onErrorHandler = typeof callbacks.onError === 'function' ? callbacks.onError : null;
    }
  };

  const getState = () => ({
    storageKey,
    debounceMs,
    enabled,
    attached: Boolean(unsubStore || lifecycleBound),
    hasPendingSave,
    deferredAfterDrag,
    lastSavedAt,
    lastSavedBytes,
    lastError,
    available: canReadStorage() && canWriteStorage()
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancel();
    disconnectStore();
    unbindLifecycle();
    onSaveHandler = null;
    onClearHandler = null;
    onErrorHandler = null;
  };

  return Object.freeze({
    storageKey,
    save: scheduleSave,
    scheduleSave,
    saveNow,
    flush,
    cancel,
    load,
    hasDraft,
    getMeta,
    clear,
    restoreToStore,
    runWithoutAutoSave,
    connectStore,
    disconnectStore,
    attach,
    detach,
    setEnabled,
    setCallbacks,
    getState,
    dispose
  });
}

export const draftStorage = createDraftStorage();

export const {
  save: saveDraft,
  scheduleSave: scheduleDraftSave,
  saveNow: saveDraftNow,
  flush: flushDraftSave,
  cancel: cancelDraftSave,
  load: loadDraft,
  hasDraft,
  getMeta: getDraftMeta,
  clear: clearDraft,
  restoreToStore: restoreDraftToStore,
  runWithoutAutoSave,
  connectStore: connectDraftStore,
  disconnectStore: disconnectDraftStore,
  attach: attachDraftStorage,
  detach: detachDraftStorage,
  setEnabled: setDraftAutoSaveEnabled
} = draftStorage;

export default draftStorage;
