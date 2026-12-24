import {
  DEFAULT_TIME_SIGNATURE,
  IDB_CONFIG,
  STORAGE_KEYS,
  TARGET_ANALYSIS_SR
} from '../../../shared/core/constants.js';
import { getTimeSignature } from '../../../shared/core/musicTheory.js';
import {
  VALID_LIBRARY_SORTS,
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import { encodePcmToWavBlob } from '../audio/rawHumPlayer.js';
import {
  mergeBackupScores,
  normalizeBackupScoreRecord
} from '../export/jsonBackup.js';

export const LIBRARY_DB_NAME = IDB_CONFIG.NAME;
export const LIBRARY_DB_VERSION = IDB_CONFIG.VERSION;
export const SCORES_STORE_NAME = IDB_CONFIG.SCORES_STORE;
export const AUDIO_STORE_NAME = IDB_CONFIG.AUDIO_STORE;
export const FALLBACK_SCORES_KEY = STORAGE_KEYS.SAVED_SCORES;
export const LEGACY_SCORES_KEY = STORAGE_KEYS.LEGACY_SAVED_SCORES;
export const DEFAULT_MAX_AUDIO_BYTES = 50 * 1024 * 1024;
export const DEFAULT_MAX_SCORES = 1000;

const MAX_ID_LENGTH = 80;
let idSeq = 0;

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const isBlobLike = (value) => Boolean(
  value &&
  typeof value === 'object' &&
  typeof value.arrayBuffer === 'function' &&
  typeof value.size === 'number'
);

const isMultiChannelArray = (value) => Boolean(
  Array.isArray(value) &&
  value.length > 0 &&
  (ArrayBuffer.isView(value[0]) || Array.isArray(value[0]))
);

const isQuotaExceededError = (error) => {
  if (!error || typeof error !== 'object') return false;
  if (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }
  return error.code === 22 || error.code === 1014;
};

const toNonNegativeNumber = (value, fallback = 0) => {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
};

const toPositiveInt = (value, fallback) => {
  const num = Math.floor(Number(value));
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const normalizeTimestamp = (value, fallback) => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num);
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
  const ts = normalizeTimestamp(value, 0);
  return ts > 0 ? ts : null;
};

const normalizeId = (value) => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_ID_LENGTH);
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const resolveIndexedDb = (override) => {
  if (override !== undefined) return override;
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      return window.indexedDB;
    }
    if (typeof indexedDB !== 'undefined' && indexedDB) {
      return indexedDB;
    }
  } catch {}
  return null;
};

const resolveLocalStorage = (override) => {
  if (override !== undefined) return override;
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

const resolveNavigator = (override) => (
  override !== undefined
    ? override
    : (typeof navigator !== 'undefined' ? navigator : null)
);

const emptyAudioMeta = () => ({
  hasAudio: false,
  audioMimeType: '',
  audioDurationSec: 0,
  audioSampleRate: 0,
  audioSize: 0,
  audioUpdatedAt: null
});

const extractAudioMeta = (source) => {
  if (!isPlainObject(source)) return emptyAudioMeta();
  const hasAudio = Boolean(source.hasAudio);
  if (!hasAudio) return emptyAudioMeta();
  return {
    hasAudio: true,
    audioMimeType: typeof source.audioMimeType === 'string' ? source.audioMimeType.trim() : '',
    audioDurationSec: toNonNegativeNumber(source.audioDurationSec, 0),
    audioSampleRate: Math.max(0, Math.round(toNonNegativeNumber(source.audioSampleRate, 0))),
    audioSize: Math.max(0, Math.round(toNonNegativeNumber(source.audioSize, 0))),
    audioUpdatedAt: normalizeNullableTimestamp(source.audioUpdatedAt)
  };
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

const cloneMeasureChordsMap = (measureChords) => {
  const result = {};
  if (!isPlainObject(measureChords)) return result;
  Object.keys(measureChords).forEach((key) => {
    const entry = measureChords[key];
    if (entry && Array.isArray(entry.slots)) {
      result[key] = { slots: entry.slots.slice() };
    }
  });
  return result;
};

const cloneScoreRecord = (record) => {
  if (!isPlainObject(record)) return null;
  return {
    ...record,
    notes: Array.isArray(record.notes) ? record.notes.map((note) => ({ ...note })) : [],
    measureChords: cloneMeasureChordsMap(record.measureChords)
  };
};

const cloneAudioRecord = (record) => {
  if (!isPlainObject(record)) return null;
  let blob = record.blob ?? null;
  if (!blob && record.bytes instanceof ArrayBuffer && typeof Blob === 'function') {
    blob = new Blob([record.bytes], { type: record.mimeType || 'audio/wav' });
  }
  return {
    scoreId: record.scoreId,
    blob,
    bytes: record.bytes instanceof ArrayBuffer ? record.bytes.slice(0) : undefined,
    mimeType: typeof record.mimeType === 'string' ? record.mimeType : '',
    durationSec: toNonNegativeNumber(record.durationSec, 0),
    sampleRate: Math.max(0, Math.round(toNonNegativeNumber(record.sampleRate, 0))),
    size: Math.max(0, Math.round(toNonNegativeNumber(record.size, 0))),
    updatedAt: normalizeTimestamp(record.updatedAt, Date.now())
  };
};

const toMonoFloat32 = (input) => {
  if (!input) return new Float32Array(0);
  if (input instanceof Float32Array) return input;
  if (isMultiChannelArray(input)) {
    const chCount = input.length;
    const len = input[0].length || 0;
    if (len <= 0) return new Float32Array(0);
    if (chCount === 1) return Float32Array.from(input[0]);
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
  if (ArrayBuffer.isView(input) || Array.isArray(input)) {
    const out = new Float32Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const sample = Number(input[i]);
      out[i] = Number.isFinite(sample) ? sample : 0;
    }
    return out;
  }
  return new Float32Array(0);
};

export function generateScoreId(prefix = 'score') {
  idSeq += 1;
  const safePrefix = typeof prefix === 'string' && prefix.trim() ? prefix.trim() : 'score';
  const rand = Math.random().toString(36).slice(2, 6);
  return `${safePrefix}_${Date.now()}_${idSeq}_${rand}`.slice(0, MAX_ID_LENGTH);
}

export function normalizeScoreRecord(raw, options = {}) {
  if (!isPlainObject(raw)) return null;
  const opts = isPlainObject(options) ? options : {};
  const nowMs = normalizeTimestamp(opts.now, Date.now());
  const normalized = normalizeBackupScoreRecord(raw, {
    index: Number.isInteger(opts.index) ? opts.index : 0,
    now: nowMs,
    idPrefix: typeof opts.idPrefix === 'string' && opts.idPrefix.trim() ? opts.idPrefix.trim() : 'score',
    requireScoreShape: Boolean(opts.requireScoreShape),
    allowEmptyNotes: opts.allowEmptyNotes !== false,
    fallbackTitle: typeof opts.fallbackTitle === 'string' ? opts.fallbackTitle : ''
  });
  if (!normalized) return null;

  const audioMeta = opts.preserveAudioMeta !== undefined
    ? extractAudioMeta(opts.preserveAudioMeta)
    : extractAudioMeta(raw);

  return {
    ...normalized,
    ...audioMeta
  };
}

export function toScoreSummary(rawRecord) {
  const record = isPlainObject(rawRecord) ? rawRecord : null;
  if (!record) return null;
  const notes = Array.isArray(record.notes) ? record.notes : [];
  const ts = getTimeSignature(record.timeSignature || DEFAULT_TIME_SIGNATURE);
  const noteCount = notes.filter((note) => note && !note.isRest).length;
  const chordCount = countMeasureChords(record.measureChords);
  return {
    id: record.id,
    title: record.title || '',
    composer: record.composer || '',
    bpm: record.bpm,
    timeSignature: ts.id,
    transposeSemitones: record.transposeSemitones,
    preferFlat: Boolean(record.preferFlat),
    scaleMode: record.scaleMode,
    demoId: record.demoId || null,
    isDemo: Boolean(record.isDemo),
    noteCount,
    chordCount,
    hasAudio: Boolean(record.hasAudio),
    audioMimeType: record.audioMimeType || '',
    audioDurationSec: toNonNegativeNumber(record.audioDurationSec, 0),
    audioSampleRate: Math.max(0, Math.round(toNonNegativeNumber(record.audioSampleRate, 0))),
    audioSize: Math.max(0, Math.round(toNonNegativeNumber(record.audioSize, 0))),
    audioUpdatedAt: normalizeNullableTimestamp(record.audioUpdatedAt),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

export function sortScores(scores, sortBy = 'updated_desc') {
  if (!Array.isArray(scores)) return [];
  const mode = VALID_LIBRARY_SORTS.includes(sortBy) ? sortBy : 'updated_desc';
  const list = scores.slice();

  list.sort((a, b) => {
    const titleA = String((a && a.title) || '');
    const titleB = String((b && b.title) || '');
    const updatedA = Number((a && a.updatedAt) || 0);
    const updatedB = Number((b && b.updatedAt) || 0);

    if (mode === 'updated_asc') {
      return updatedA !== updatedB ? updatedA - updatedB : titleA.localeCompare(titleB);
    }
    if (mode === 'title_asc') {
      const cmp = titleA.localeCompare(titleB);
      return cmp !== 0 ? cmp : updatedB - updatedA;
    }
    if (mode === 'title_desc') {
      const cmp = titleB.localeCompare(titleA);
      return cmp !== 0 ? cmp : updatedB - updatedA;
    }
    return updatedB !== updatedA ? updatedB - updatedA : titleA.localeCompare(titleB);
  });

  return list;
}

export function filterScores(scores, searchQuery = '') {
  if (!Array.isArray(scores)) return [];
  const q = String(searchQuery ?? '').trim().toLowerCase();
  if (!q) return scores.slice();
  return scores.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const title = String(item.title || '').toLowerCase();
    const composer = String(item.composer || '').toLowerCase();
    const timeSig = String(item.timeSignature || '').toLowerCase();
    return title.includes(q) || composer.includes(q) || timeSig.includes(q);
  });
}

export function queryScores(scores, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const filtered = filterScores(scores, opts.searchQuery ?? opts.query ?? '');
  return sortScores(filtered, opts.sortBy);
}

export function createAudioRecord(scoreId, audioInput, options = {}) {
  const safeScoreId = normalizeId(scoreId);
  if (!safeScoreId) return null;
  if (!audioInput) return null;

  const opts = isPlainObject(options) ? options : {};
  const nowMs = normalizeTimestamp(opts.now, Date.now());
  const defaultSr = Math.max(8000, Math.round(toNonNegativeNumber(opts.sampleRate, TARGET_ANALYSIS_SR) || TARGET_ANALYSIS_SR));
  let blob = null;
  let bytes = null;
  let mimeType = typeof opts.mimeType === 'string' ? opts.mimeType.trim() : '';
  let sampleRate = Math.max(0, Math.round(toNonNegativeNumber(opts.sampleRate, 0)));
  let durationSec = toNonNegativeNumber(opts.durationSec, 0);

  if (isBlobLike(audioInput)) {
    blob = audioInput;
    if (!mimeType && typeof audioInput.type === 'string') {
      mimeType = audioInput.type.trim();
    }
  } else if (audioInput instanceof Float32Array || isMultiChannelArray(audioInput)) {
    const pcm = toMonoFloat32(audioInput);
    if (pcm.length <= 0) return null;
    sampleRate = sampleRate > 0 ? sampleRate : defaultSr;
    if (durationSec <= 0) {
      durationSec = pcm.length / sampleRate;
    }
    mimeType = mimeType || 'audio/wav';
    blob = encodePcmToWavBlob(pcm, sampleRate);
    if (!blob) {
      bytes = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
    }
  } else if (audioInput instanceof ArrayBuffer) {
    if (audioInput.byteLength <= 0) return null;
    mimeType = mimeType || 'audio/wav';
    if (typeof Blob === 'function') {
      blob = new Blob([audioInput.slice(0)], { type: mimeType });
    } else {
      bytes = audioInput.slice(0);
    }
  } else if (isPlainObject(audioInput)) {
    const infoSr = Math.max(0, Math.round(toNonNegativeNumber(audioInput.sampleRate, sampleRate)));
    if (infoSr > 0) sampleRate = infoSr;
    if (durationSec <= 0) {
      durationSec = toNonNegativeNumber(audioInput.durationSec, 0);
    }
    if (!mimeType && typeof audioInput.mimeType === 'string') {
      mimeType = audioInput.mimeType.trim();
    }

    if (isBlobLike(audioInput.blob)) {
      blob = audioInput.blob;
      if (!mimeType && typeof audioInput.blob.type === 'string') {
        mimeType = audioInput.blob.type.trim();
      }
    } else if (audioInput.pcm || audioInput.samples) {
      const pcm = toMonoFloat32(audioInput.pcm || audioInput.samples);
      if (pcm.length <= 0) return null;
      sampleRate = sampleRate > 0 ? sampleRate : defaultSr;
      if (durationSec <= 0) {
        durationSec = pcm.length / sampleRate;
      }
      mimeType = mimeType || 'audio/wav';
      blob = encodePcmToWavBlob(pcm, sampleRate);
      if (!blob) {
        bytes = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
      }
    } else if (audioInput.bytes instanceof ArrayBuffer) {
      mimeType = mimeType || 'audio/wav';
      if (typeof Blob === 'function') {
        blob = new Blob([audioInput.bytes.slice(0)], { type: mimeType });
      } else {
        bytes = audioInput.bytes.slice(0);
      }
    }
  }

  if (!blob && !bytes) return null;
  const size = blob
    ? Math.max(0, Math.round(Number(blob.size) || 0))
    : (bytes ? bytes.byteLength : 0);

  const record = {
    scoreId: safeScoreId,
    blob,
    mimeType: mimeType || 'audio/wav',
    durationSec,
    sampleRate,
    size,
    updatedAt: nowMs
  };

  if (bytes) {
    record.bytes = bytes;
  }

  return record;
}

const readAllFromStore = (objectStore) => new Promise((resolve, reject) => {
  if (typeof objectStore.getAll === 'function') {
    let req = null;
    try {
      req = objectStore.getAll();
    } catch (error) {
      reject(error);
      return;
    }
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error || new Error('IndexedDB getAll failed.'));
    return;
  }

  const results = [];
  let cursorReq = null;
  try {
    cursorReq = objectStore.openCursor();
  } catch (error) {
    reject(error);
    return;
  }
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      results.push(cursor.value);
      cursor.continue();
    } else {
      resolve(results);
    }
  };
  cursorReq.onerror = () => reject(cursorReq.error || new Error('IndexedDB cursor failed.'));
});

const readAllKeysFromStore = (objectStore) => new Promise((resolve, reject) => {
  if (typeof objectStore.getAllKeys === 'function') {
    let req = null;
    try {
      req = objectStore.getAllKeys();
    } catch (error) {
      reject(error);
      return;
    }
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => reject(req.error || new Error('IndexedDB getAllKeys failed.'));
    return;
  }

  const keys = [];
  let cursorReq = null;
  try {
    cursorReq = typeof objectStore.openKeyCursor === 'function'
      ? objectStore.openKeyCursor()
      : objectStore.openCursor();
  } catch (error) {
    reject(error);
    return;
  }
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      keys.push(cursor.primaryKey ?? cursor.key);
      cursor.continue();
    } else {
      resolve(keys);
    }
  };
  cursorReq.onerror = () => reject(cursorReq.error || new Error('IndexedDB key cursor failed.'));
});

const requestToPromise = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
});

const runTransaction = (db, storeNames, mode, executor) => new Promise((resolve, reject) => {
  let tx = null;
  let result = undefined;
  let hasError = false;
  let txError = null;

  try {
    tx = db.transaction(storeNames, mode);
  } catch (error) {
    reject(error);
    return;
  }

  tx.oncomplete = () => {
    if (hasError) {
      reject(txError || new Error('IndexedDB transaction failed.'));
    } else {
      resolve(result);
    }
  };

  tx.onerror = () => {
    hasError = true;
    txError = tx.error || txError || new Error('IndexedDB transaction error.');
    reject(txError);
  };

  tx.onabort = () => {
    hasError = true;
    txError = tx.error || txError || new Error('IndexedDB transaction aborted.');
    reject(txError);
  };

  try {
    const maybeResult = executor(tx);
    if (maybeResult && typeof maybeResult.then === 'function') {
      maybeResult.then(
        (val) => {
          result = val;
        },
        (err) => {
          hasError = true;
          txError = err;
          try {
            tx.abort();
          } catch {}
        }
      );
    } else {
      result = maybeResult;
    }
  } catch (err) {
    hasError = true;
    txError = err;
    try {
      tx.abort();
    } catch {}
  }
});

const parseLegacyArray = (rawText) => {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return parsed;
  if (isPlainObject(parsed)) {
    if (Array.isArray(parsed.scores)) return parsed.scores;
    if (Array.isArray(parsed.savedScores)) return parsed.savedScores;
    if (Array.isArray(parsed.library)) return parsed.library;
  }
  return [];
};

export function createLibraryDb(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const idbFactory = resolveIndexedDb(opts.indexedDB);
  const localStorageRef = resolveLocalStorage(opts.localStorage);
  const nav = resolveNavigator(opts.navigator);
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const dbName = typeof opts.dbName === 'string' && opts.dbName.trim()
    ? opts.dbName.trim()
    : LIBRARY_DB_NAME;
  const dbVersion = toPositiveInt(opts.dbVersion, LIBRARY_DB_VERSION);
  const scoresStoreName = typeof opts.scoresStoreName === 'string' && opts.scoresStoreName.trim()
    ? opts.scoresStoreName.trim()
    : SCORES_STORE_NAME;
  const audioStoreName = typeof opts.audioStoreName === 'string' && opts.audioStoreName.trim()
    ? opts.audioStoreName.trim()
    : AUDIO_STORE_NAME;
  const fallbackKey = typeof opts.fallbackStorageKey === 'string' && opts.fallbackStorageKey.trim()
    ? opts.fallbackStorageKey.trim()
    : FALLBACK_SCORES_KEY;
  const legacyKey = typeof opts.legacyStorageKey === 'string' && opts.legacyStorageKey.trim()
    ? opts.legacyStorageKey.trim()
    : LEGACY_SCORES_KEY;
  const maxAudioBytes = toPositiveInt(opts.maxAudioBytes, DEFAULT_MAX_AUDIO_BYTES);
  const maxScores = toPositiveInt(opts.maxScores, DEFAULT_MAX_SCORES);
  const autoMigrate = opts.autoMigrate !== false;
  const autoSyncStore = opts.autoSyncStore !== false;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();

  let dbInstance = null;
  let openPromise = null;
  let usingFallback = false;
  let migratedOnce = false;
  let disposed = false;
  let lastError = null;
  let onErrorHandler = typeof opts.onError === 'function' ? opts.onError : null;

  const fallbackScores = new Map();
  const fallbackAudio = new Map();
  let fallbackLoaded = false;

  const emitError = (reason, error) => {
    lastError = { reason, error, timestamp: nowFn() };
    safeInvoke(onErrorHandler, lastError);
  };

  const ensureFallbackLoaded = () => {
    if (fallbackLoaded) return;
    fallbackLoaded = true;
    if (!localStorageRef || typeof localStorageRef.getItem !== 'function') return;

    const loadKey = (key) => {
      try {
        const raw = localStorageRef.getItem(key);
        const items = parseLegacyArray(raw);
        items.forEach((item, idx) => {
          const normalized = normalizeScoreRecord(item, { index: idx, now: nowFn() });
          if (normalized && !fallbackScores.has(normalized.id)) {
            fallbackScores.set(normalized.id, normalized);
          }
        });
      } catch {}
    };

    loadKey(fallbackKey);
    if (legacyKey && legacyKey !== fallbackKey) {
      loadKey(legacyKey);
    }
  };

  const persistFallbackScores = () => {
    if (!localStorageRef || typeof localStorageRef.setItem !== 'function') {
      return { ok: true, persisted: false };
    }
    try {
      const list = sortScores(Array.from(fallbackScores.values()), 'updated_desc');
      localStorageRef.setItem(fallbackKey, JSON.stringify(list));
      return { ok: true, persisted: true };
    } catch (error) {
      const reason = isQuotaExceededError(error) ? 'quota_exceeded' : 'write_failed';
      emitError(reason, error);
      return { ok: false, reason, error };
    }
  };

  const syncSavedScoresToStore = (scoresList, shouldSync) => {
    const enabled = shouldSync !== undefined ? Boolean(shouldSync) : autoSyncStore;
    if (!enabled || !store) return;
    const sorted = sortScores(scoresList, 'updated_desc');
    try {
      if (typeof store.setSavedScores === 'function') {
        store.setSavedScores(sorted);
      } else if (typeof store.setState === 'function') {
        store.setState({ savedScores: sorted }, { markDirty: false });
      }
    } catch {}
  };

  const createSchema = (db) => {
    if (!db.objectStoreNames.contains(scoresStoreName)) {
      const scoresStore = db.createObjectStore(scoresStoreName, { keyPath: 'id' });
      scoresStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      scoresStore.createIndex('createdAt', 'createdAt', { unique: false });
      scoresStore.createIndex('title', 'title', { unique: false });
    }
    if (!db.objectStoreNames.contains(audioStoreName)) {
      const audioStore = db.createObjectStore(audioStoreName, { keyPath: 'scoreId' });
      audioStore.createIndex('updatedAt', 'updatedAt', { unique: false });
    }
  };

  const close = () => {
    if (dbInstance) {
      try {
        dbInstance.close();
      } catch {}
      dbInstance = null;
    }
    openPromise = null;
  };

  const open = async () => {
    if (disposed) {
      return { ok: false, reason: 'disposed', fallback: usingFallback };
    }
    if (dbInstance) {
      return { ok: true, db: dbInstance, fallback: false };
    }
    if (usingFallback) {
      ensureFallbackLoaded();
      return { ok: true, db: null, fallback: true };
    }
    if (openPromise) {
      return openPromise;
    }
    if (!idbFactory || typeof idbFactory.open !== 'function') {
      usingFallback = true;
      ensureFallbackLoaded();
      return { ok: true, db: null, fallback: true };
    }

    openPromise = new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      let req = null;
      try {
        req = idbFactory.open(dbName, dbVersion);
      } catch (error) {
        usingFallback = true;
        openPromise = null;
        ensureFallbackLoaded();
        emitError('idb_open_failed', error);
        done({ ok: true, db: null, fallback: true, error });
        return;
      }

      req.onupgradeneeded = () => {
        try {
          createSchema(req.result);
        } catch (error) {
          emitError('idb_upgrade_failed', error);
        }
      };

      req.onblocked = () => {
        emitError('idb_blocked', new Error('IndexedDB upgrade is blocked by another tab.'));
      };

      req.onerror = () => {
        const error = req.error || new Error('IndexedDB open failed.');
        usingFallback = true;
        openPromise = null;
        ensureFallbackLoaded();
        emitError('idb_open_failed', error);
        done({ ok: true, db: null, fallback: true, error });
      };

      req.onsuccess = () => {
        const db = req.result;
        if (disposed) {
          try {
            db.close();
          } catch {}
          openPromise = null;
          done({ ok: false, reason: 'disposed', fallback: false });
          return;
        }
        db.onversionchange = () => {
          close();
        };
        db.onclose = () => {
          if (dbInstance === db) {
            dbInstance = null;
            openPromise = null;
          }
        };
        dbInstance = db;
        openPromise = null;
        done({ ok: true, db, fallback: false });
      };
    });

    return openPromise;
  };

  const migrateLegacyStorage = async (migrateOptions = {}) => {
    const cfg = isPlainObject(migrateOptions) ? migrateOptions : {};
    const conn = await open();
    if (!conn.ok || conn.fallback || !conn.db) {
      return { ok: true, migratedCount: 0, skippedCount: 0, keysRemoved: [] };
    }
    if (!localStorageRef || typeof localStorageRef.getItem !== 'function') {
      return { ok: true, migratedCount: 0, skippedCount: 0, keysRemoved: [] };
    }

    const keysToCheck = [fallbackKey];
    if (legacyKey && legacyKey !== fallbackKey) {
      keysToCheck.push(legacyKey);
    }

    const pendingRecords = [];
    const foundKeys = [];
    const seenIds = new Set();

    keysToCheck.forEach((key) => {
      try {
        const raw = localStorageRef.getItem(key);
        if (typeof raw !== 'string' || !raw.trim()) return;
        foundKeys.push(key);
        const items = parseLegacyArray(raw);
        items.forEach((item, idx) => {
          const normalized = normalizeScoreRecord(item, { index: idx, now: nowFn() });
          if (normalized && !seenIds.has(normalized.id)) {
            seenIds.add(normalized.id);
            pendingRecords.push(normalized);
          }
        });
      } catch {}
    });

    if (pendingRecords.length === 0 && foundKeys.length === 0) {
      migratedOnce = true;
      return { ok: true, migratedCount: 0, skippedCount: 0, keysRemoved: [] };
    }

    let migratedCount = 0;
    let skippedCount = 0;

    try {
      await runTransaction(conn.db, [scoresStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const existingKeys = new Set(await readAllKeysFromStore(scoresStore));
        for (let i = 0; i < pendingRecords.length; i += 1) {
          const record = pendingRecords[i];
          if (existingKeys.has(record.id) && cfg.overwrite !== true) {
            skippedCount += 1;
            continue;
          }
          scoresStore.put(record);
          migratedCount += 1;
        }
      });
    } catch (error) {
      emitError('migration_failed', error);
      return { ok: false, reason: 'migration_failed', error, migratedCount: 0, skippedCount: 0, keysRemoved: [] };
    }

    const keysRemoved = [];
    if (cfg.removeLegacyKeys !== false && typeof localStorageRef.removeItem === 'function') {
      foundKeys.forEach((key) => {
        try {
          localStorageRef.removeItem(key);
          keysRemoved.push(key);
        } catch {}
      });
    }

    migratedOnce = true;
    return { ok: true, migratedCount, skippedCount, keysRemoved };
  };

  const ensureReady = async () => {
    const conn = await open();
    if (conn.ok && !conn.fallback && conn.db && autoMigrate && !migratedOnce) {
      await migrateLegacyStorage();
    }
    return conn;
  };

  const readAllScoresInternal = async (conn) => {
    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      return Array.from(fallbackScores.values()).map(cloneScoreRecord).filter(Boolean);
    }
    const records = await runTransaction(conn.db, [scoresStoreName], 'readonly', (tx) => (
      readAllFromStore(tx.objectStore(scoresStoreName))
    ));
    return (Array.isArray(records) ? records : [])
      .map((item, idx) => normalizeScoreRecord(item, { index: idx, now: nowFn() }))
      .filter(Boolean);
  };

  const listScores = async (listOptions = {}) => {
    const optsList = isPlainObject(listOptions) ? listOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return [];

    let allRecords = [];
    try {
      allRecords = await readAllScoresInternal(conn);
    } catch (error) {
      emitError('list_failed', error);
      return [];
    }

    if (optsList.syncStore === true) {
      syncSavedScoresToStore(allRecords, true);
    }

    const queried = queryScores(allRecords, {
      searchQuery: optsList.searchQuery ?? optsList.query ?? '',
      sortBy: optsList.sortBy
    });

    if (optsList.includeSummary === true) {
      return queried.map(toScoreSummary).filter(Boolean);
    }
    return queried;
  };

  const syncToStore = async (syncOptions = {}) => {
    const optsSync = isPlainObject(syncOptions) ? syncOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return [];
    try {
      const records = await readAllScoresInternal(conn);
      const sorted = sortScores(records, optsSync.sortBy || 'updated_desc');
      syncSavedScoresToStore(sorted, true);
      return sorted;
    } catch (error) {
      emitError('sync_failed', error);
      return [];
    }
  };

  const getScore = async (id) => {
    const safeId = normalizeId(id);
    if (!safeId) return null;
    const conn = await ensureReady();
    if (!conn.ok) return null;

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      const found = fallbackScores.get(safeId);
      return found ? cloneScoreRecord(found) : null;
    }

    try {
      const raw = await runTransaction(conn.db, [scoresStoreName], 'readonly', (tx) => (
        requestToPromise(tx.objectStore(scoresStoreName).get(safeId))
      ));
      return raw ? normalizeScoreRecord(raw, { now: nowFn() }) : null;
    } catch (error) {
      emitError('read_failed', error);
      return null;
    }
  };

  const applyAudioMetaToRecord = (record, audioRecord) => {
    if (!audioRecord) {
      return { ...record, ...emptyAudioMeta() };
    }
    return {
      ...record,
      hasAudio: true,
      audioMimeType: audioRecord.mimeType || 'audio/wav',
      audioDurationSec: toNonNegativeNumber(audioRecord.durationSec, 0),
      audioSampleRate: Math.max(0, Math.round(toNonNegativeNumber(audioRecord.sampleRate, 0))),
      audioSize: Math.max(0, Math.round(toNonNegativeNumber(audioRecord.size, 0))),
      audioUpdatedAt: audioRecord.updatedAt
    };
  };

  const saveScore = async (rawScore, saveOptions = {}) => {
    if (!isPlainObject(rawScore)) {
      return { ok: false, reason: 'invalid_score' };
    }
    const cfg = isPlainObject(saveOptions) ? saveOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) {
      return { ok: false, reason: 'db_unavailable' };
    }

    const nowMs = normalizeTimestamp(cfg.now, nowFn());
    const hasAudioOption = Object.prototype.hasOwnProperty.call(cfg, 'audio');
    const requestedId = normalizeId(cfg.id ?? rawScore.id) || generateScoreId('score');

    let nextAudioRecord = null;
    if (hasAudioOption && cfg.audio !== null && cfg.audio !== undefined) {
      nextAudioRecord = createAudioRecord(requestedId, cfg.audio, {
        now: nowMs,
        sampleRate: cfg.audioSampleRate,
        mimeType: cfg.audioMimeType,
        durationSec: cfg.audioDurationSec
      });
      if (!nextAudioRecord) {
        return { ok: false, reason: 'invalid_audio' };
      }
      if (nextAudioRecord.size > maxAudioBytes) {
        return { ok: false, reason: 'audio_too_large', size: nextAudioRecord.size, maxBytes: maxAudioBytes };
      }
    }

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      const existing = fallbackScores.get(requestedId) || null;
      if (!existing && fallbackScores.size >= maxScores) {
        return { ok: false, reason: 'library_full', maxScores };
      }
      const createdAt = existing ? existing.createdAt : normalizeTimestamp(rawScore.createdAt, nowMs);
      const updatedAt = cfg.preserveTimestamp === true
        ? normalizeTimestamp(rawScore.updatedAt, existing ? existing.updatedAt : nowMs)
        : nowMs;
      let record = normalizeScoreRecord({
        ...rawScore,
        id: requestedId,
        createdAt,
        updatedAt
      }, {
        now: nowMs,
        preserveAudioMeta: hasAudioOption ? null : (existing || rawScore)
      });
      if (!record) return { ok: false, reason: 'invalid_score' };

      if (hasAudioOption) {
        if (nextAudioRecord) {
          fallbackAudio.set(requestedId, cloneAudioRecord(nextAudioRecord));
          record = applyAudioMetaToRecord(record, nextAudioRecord);
        } else {
          fallbackAudio.delete(requestedId);
          record = applyAudioMetaToRecord(record, null);
        }
      }

      fallbackScores.set(requestedId, record);
      const persistRes = persistFallbackScores();
      if (!persistRes.ok) {
        if (existing) fallbackScores.set(requestedId, existing);
        else fallbackScores.delete(requestedId);
        return persistRes;
      }

      syncSavedScoresToStore(Array.from(fallbackScores.values()), cfg.syncStore);
      return { ok: true, id: record.id, score: cloneScoreRecord(record), fallback: true };
    }

    let savedRecord = null;
    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const audioStore = tx.objectStore(audioStoreName);
        const existingRaw = await requestToPromise(scoresStore.get(requestedId));
        const existing = existingRaw ? normalizeScoreRecord(existingRaw, { now: nowMs }) : null;
        if (!existing) {
          const allKeys = await readAllKeysFromStore(scoresStore);
          if (allKeys.length >= maxScores) {
            const limitError = new Error('Library limit reached.');
            limitError.code = 'LIBRARY_FULL';
            throw limitError;
          }
        }
        const createdAt = existing ? existing.createdAt : normalizeTimestamp(rawScore.createdAt, nowMs);
        const updatedAt = cfg.preserveTimestamp === true
          ? normalizeTimestamp(rawScore.updatedAt, existing ? existing.updatedAt : nowMs)
          : nowMs;
        let record = normalizeScoreRecord({
          ...rawScore,
          id: requestedId,
          createdAt,
          updatedAt
        }, {
          now: nowMs,
          preserveAudioMeta: hasAudioOption ? null : (existing || rawScore)
        });
        if (!record) {
          throw new Error('Invalid score record.');
        }

        if (hasAudioOption) {
          if (nextAudioRecord) {
            audioStore.put(nextAudioRecord);
            record = applyAudioMetaToRecord(record, nextAudioRecord);
          } else {
            audioStore.delete(requestedId);
            record = applyAudioMetaToRecord(record, null);
          }
        }

        scoresStore.put(record);
        savedRecord = record;
      });
    } catch (error) {
      if (error && error.code === 'LIBRARY_FULL') {
        return { ok: false, reason: 'library_full', maxScores };
      }
      const reason = isQuotaExceededError(error) ? 'quota_exceeded' : 'write_failed';
      emitError(reason, error);
      return { ok: false, reason, error };
    }

    if (cfg.syncStore !== false && autoSyncStore) {
      await syncToStore({ sortBy: cfg.sortBy });
    }
    return { ok: true, id: savedRecord.id, score: cloneScoreRecord(savedRecord), fallback: false };
  };

  const saveScoresBatch = async (rawScores, batchOptions = {}) => {
    if (!Array.isArray(rawScores)) {
      return { ok: false, reason: 'invalid_payload' };
    }
    const cfg = isPlainObject(batchOptions) ? batchOptions : {};
    const replace = Boolean(cfg.replace);
    const conn = await ensureReady();
    if (!conn.ok) {
      return { ok: false, reason: 'db_unavailable' };
    }

    const nowMs = normalizeTimestamp(cfg.now, nowFn());
    const limited = rawScores.slice(0, maxScores);
    const normalizedList = [];
    for (let i = 0; i < limited.length; i += 1) {
      const record = normalizeScoreRecord(limited[i], {
        index: i,
        now: nowMs,
        preserveAudioMeta: limited[i]
      });
      if (record) normalizedList.push(record);
    }

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      const prevMap = new Map(fallbackScores);
      const nextIds = new Set(normalizedList.map((item) => item.id));
      if (replace) {
        Array.from(fallbackAudio.keys()).forEach((scoreId) => {
          if (!nextIds.has(scoreId)) {
            fallbackAudio.delete(scoreId);
          }
        });
        fallbackScores.clear();
      }
      normalizedList.forEach((record) => {
        const existing = prevMap.get(record.id);
        const merged = existing
          ? { ...record, ...extractAudioMeta(existing) }
          : record;
        fallbackScores.set(merged.id, merged);
      });
      const persistRes = persistFallbackScores();
      if (!persistRes.ok) {
        fallbackScores.clear();
        prevMap.forEach((v, k) => fallbackScores.set(k, v));
        return persistRes;
      }
      const all = sortScores(Array.from(fallbackScores.values()), cfg.sortBy || 'updated_desc');
      syncSavedScoresToStore(all, cfg.syncStore);
      return { ok: true, count: normalizedList.length, scores: all, fallback: true };
    }

    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const audioStore = tx.objectStore(audioStoreName);
        const existingRecords = await readAllFromStore(scoresStore);
        const existingMap = new Map();
        existingRecords.forEach((item) => {
          if (item && typeof item.id === 'string') {
            existingMap.set(item.id, item);
          }
        });

        const incomingIds = new Set(normalizedList.map((item) => item.id));
        if (replace) {
          scoresStore.clear();
          const audioKeys = await readAllKeysFromStore(audioStore);
          audioKeys.forEach((key) => {
            if (!incomingIds.has(key)) {
              audioStore.delete(key);
            }
          });
        }

        for (let i = 0; i < normalizedList.length; i += 1) {
          const item = normalizedList[i];
          const existing = existingMap.get(item.id);
          const merged = existing
            ? { ...item, ...extractAudioMeta(existing) }
            : item;
          scoresStore.put(merged);
        }
      });
    } catch (error) {
      const reason = isQuotaExceededError(error) ? 'quota_exceeded' : 'write_failed';
      emitError(reason, error);
      return { ok: false, reason, error };
    }

    const updated = await listScores({ sortBy: cfg.sortBy || 'updated_desc' });
    syncSavedScoresToStore(updated, cfg.syncStore);
    return { ok: true, count: normalizedList.length, scores: updated, fallback: false };
  };

  const mergeScores = async (incomingScores, mergeOptions = {}) => {
    const cfg = isPlainObject(mergeOptions) ? mergeOptions : {};
    const existing = await listScores({ sortBy: 'updated_desc' });
    const merged = mergeBackupScores(existing, incomingScores, {
      mode: cfg.mode || 'merge',
      conflictStrategy: cfg.conflictStrategy || 'newer',
      now: cfg.now ?? nowFn()
    });
    const saveRes = await saveScoresBatch(merged.scores, {
      replace: true,
      now: cfg.now ?? nowFn(),
      syncStore: cfg.syncStore,
      sortBy: cfg.sortBy
    });
    if (!saveRes.ok) {
      return saveRes;
    }
    return {
      ok: true,
      ...merged,
      scores: saveRes.scores
    };
  };

  const renameScore = async (id, nextTitle, renameOptions = {}) => {
    const safeId = normalizeId(id);
    if (!safeId) return { ok: false, reason: 'invalid_id' };
    const cleanTitle = normalizeTitle(nextTitle, '');
    if (!cleanTitle) return { ok: false, reason: 'invalid_title' };
    const existing = await getScore(safeId);
    if (!existing) return { ok: false, reason: 'not_found' };
    return saveScore({
      ...existing,
      title: cleanTitle
    }, {
      ...renameOptions,
      id: safeId
    });
  };

  const duplicateScore = async (id, dupOptions = {}) => {
    const safeId = normalizeId(id);
    if (!safeId) return { ok: false, reason: 'invalid_id' };
    const cfg = isPlainObject(dupOptions) ? dupOptions : {};
    const existing = await getScore(safeId);
    if (!existing) return { ok: false, reason: 'not_found' };

    const newId = generateScoreId('score');
    const nowMs = normalizeTimestamp(cfg.now, nowFn());
    const nextTitle = typeof cfg.title === 'string' && cfg.title.trim()
      ? normalizeTitle(cfg.title, existing.title)
      : normalizeTitle(existing.title ? `${existing.title} ${cfg.suffix || '(Copy)'}` : '', '');
    const notes = existing.notes.map((note, idx) => ({
      ...note,
      id: `${newId}_${idx}`
    }));

    let audioToCopy = null;
    if (cfg.copyAudio !== false && existing.hasAudio) {
      audioToCopy = await getAudio(safeId);
    }

    const payload = {
      ...existing,
      id: newId,
      title: nextTitle,
      notes,
      measureChords: cloneMeasureChordsMap(existing.measureChords),
      createdAt: nowMs,
      updatedAt: nowMs,
      ...emptyAudioMeta()
    };

    const saveOpts = {
      id: newId,
      now: nowMs,
      syncStore: cfg.syncStore,
      sortBy: cfg.sortBy
    };
    if (audioToCopy) {
      saveOpts.audio = audioToCopy;
    }

    return saveScore(payload, saveOpts);
  };

  const deleteScore = async (id, deleteOptions = {}) => {
    const safeId = normalizeId(id);
    if (!safeId) return { ok: false, reason: 'invalid_id' };
    const cfg = isPlainObject(deleteOptions) ? deleteOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return { ok: false, reason: 'db_unavailable' };

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      const existed = fallbackScores.delete(safeId);
      fallbackAudio.delete(safeId);
      const persistRes = persistFallbackScores();
      if (!persistRes.ok) return persistRes;
      syncSavedScoresToStore(Array.from(fallbackScores.values()), cfg.syncStore);
      return { ok: true, deleted: existed, id: safeId, fallback: true };
    }

    let deleted = false;
    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const audioStore = tx.objectStore(audioStoreName);
        const existing = await requestToPromise(scoresStore.getKey(safeId));
        deleted = existing !== undefined;
        scoresStore.delete(safeId);
        audioStore.delete(safeId);
      });
    } catch (error) {
      emitError('delete_failed', error);
      return { ok: false, reason: 'delete_failed', error };
    }

    if (cfg.syncStore !== false && autoSyncStore) {
      await syncToStore({ sortBy: cfg.sortBy });
    }
    return { ok: true, deleted, id: safeId, fallback: false };
  };

  const clearAll = async (clearOptions = {}) => {
    const cfg = isPlainObject(clearOptions) ? clearOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return { ok: false, reason: 'db_unavailable' };

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      fallbackScores.clear();
      fallbackAudio.clear();
      if (localStorageRef && typeof localStorageRef.removeItem === 'function') {
        try {
          localStorageRef.removeItem(fallbackKey);
          if (legacyKey && legacyKey !== fallbackKey) {
            localStorageRef.removeItem(legacyKey);
          }
        } catch {}
      }
      syncSavedScoresToStore([], cfg.syncStore);
      return { ok: true, fallback: true };
    }

    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', (tx) => {
        tx.objectStore(scoresStoreName).clear();
        tx.objectStore(audioStoreName).clear();
      });
    } catch (error) {
      emitError('clear_failed', error);
      return { ok: false, reason: 'clear_failed', error };
    }

    if (cfg.clearLegacyStorage !== false && localStorageRef && typeof localStorageRef.removeItem === 'function') {
      try {
        localStorageRef.removeItem(fallbackKey);
        if (legacyKey && legacyKey !== fallbackKey) {
          localStorageRef.removeItem(legacyKey);
        }
      } catch {}
    }

    syncSavedScoresToStore([], cfg.syncStore);
    return { ok: true, fallback: false };
  };

  const saveAudio = async (scoreId, audioInput, audioOptions = {}) => {
    const safeScoreId = normalizeId(scoreId);
    if (!safeScoreId) return { ok: false, reason: 'invalid_id' };
    const cfg = isPlainObject(audioOptions) ? audioOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return { ok: false, reason: 'db_unavailable' };

    const audioRecord = createAudioRecord(safeScoreId, audioInput, {
      ...cfg,
      now: normalizeTimestamp(cfg.now, nowFn())
    });
    if (!audioRecord) {
      return { ok: false, reason: 'invalid_audio' };
    }
    if (audioRecord.size > maxAudioBytes) {
      return { ok: false, reason: 'audio_too_large', size: audioRecord.size, maxBytes: maxAudioBytes };
    }

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      fallbackAudio.set(safeScoreId, cloneAudioRecord(audioRecord));
      const existing = fallbackScores.get(safeScoreId);
      if (existing) {
        const updated = applyAudioMetaToRecord(existing, audioRecord);
        fallbackScores.set(safeScoreId, updated);
        persistFallbackScores();
        syncSavedScoresToStore(Array.from(fallbackScores.values()), cfg.syncStore);
      }
      return { ok: true, audio: cloneAudioRecord(audioRecord), fallback: true };
    }

    let updatedScore = false;
    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const audioStore = tx.objectStore(audioStoreName);
        audioStore.put(audioRecord);
        const existingRaw = await requestToPromise(scoresStore.get(safeScoreId));
        if (existingRaw) {
          const normalized = normalizeScoreRecord(existingRaw, { now: nowFn() });
          if (normalized) {
            scoresStore.put(applyAudioMetaToRecord(normalized, audioRecord));
            updatedScore = true;
          }
        }
      });
    } catch (error) {
      const reason = isQuotaExceededError(error) ? 'quota_exceeded' : 'write_failed';
      emitError(reason, error);
      return { ok: false, reason, error };
    }

    if (updatedScore && cfg.syncStore !== false && autoSyncStore) {
      await syncToStore({ sortBy: cfg.sortBy });
    }
    return { ok: true, audio: cloneAudioRecord(audioRecord), fallback: false };
  };

  const getAudio = async (scoreId) => {
    const safeScoreId = normalizeId(scoreId);
    if (!safeScoreId) return null;
    const conn = await ensureReady();
    if (!conn.ok) return null;

    if (conn.fallback || !conn.db) {
      const found = fallbackAudio.get(safeScoreId);
      return found ? cloneAudioRecord(found) : null;
    }

    try {
      const raw = await runTransaction(conn.db, [audioStoreName], 'readonly', (tx) => (
        requestToPromise(tx.objectStore(audioStoreName).get(safeScoreId))
      ));
      return raw ? cloneAudioRecord(raw) : null;
    } catch (error) {
      emitError('audio_read_failed', error);
      return null;
    }
  };

  const getAudioBlob = async (scoreId) => {
    const record = await getAudio(scoreId);
    return record && record.blob ? record.blob : null;
  };

  const hasAudio = async (scoreId) => {
    const safeScoreId = normalizeId(scoreId);
    if (!safeScoreId) return false;
    const conn = await ensureReady();
    if (!conn.ok) return false;

    if (conn.fallback || !conn.db) {
      return fallbackAudio.has(safeScoreId);
    }

    try {
      const count = await runTransaction(conn.db, [audioStoreName], 'readonly', (tx) => {
        const audioStore = tx.objectStore(audioStoreName);
        if (typeof audioStore.count === 'function') {
          return requestToPromise(audioStore.count(safeScoreId));
        }
        return requestToPromise(audioStore.getKey(safeScoreId)).then((key) => (key !== undefined ? 1 : 0));
      });
      return Number(count) > 0;
    } catch {
      return false;
    }
  };

  const deleteAudio = async (scoreId, deleteOptions = {}) => {
    const safeScoreId = normalizeId(scoreId);
    if (!safeScoreId) return { ok: false, reason: 'invalid_id' };
    const cfg = isPlainObject(deleteOptions) ? deleteOptions : {};
    const conn = await ensureReady();
    if (!conn.ok) return { ok: false, reason: 'db_unavailable' };

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      const deleted = fallbackAudio.delete(safeScoreId);
      const existing = fallbackScores.get(safeScoreId);
      if (existing) {
        const updated = applyAudioMetaToRecord(existing, null);
        fallbackScores.set(safeScoreId, updated);
        persistFallbackScores();
        syncSavedScoresToStore(Array.from(fallbackScores.values()), cfg.syncStore);
      }
      return { ok: true, deleted, scoreId: safeScoreId, fallback: true };
    }

    let updatedScore = false;
    let deleted = false;
    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        const audioStore = tx.objectStore(audioStoreName);
        const existingKey = await requestToPromise(audioStore.getKey(safeScoreId));
        deleted = existingKey !== undefined;
        audioStore.delete(safeScoreId);
        const scoreRaw = await requestToPromise(scoresStore.get(safeScoreId));
        if (scoreRaw) {
          const normalized = normalizeScoreRecord(scoreRaw, { now: nowFn() });
          if (normalized && normalized.hasAudio) {
            scoresStore.put(applyAudioMetaToRecord(normalized, null));
            updatedScore = true;
          }
        }
      });
    } catch (error) {
      emitError('audio_delete_failed', error);
      return { ok: false, reason: 'audio_delete_failed', error };
    }

    if (updatedScore && cfg.syncStore !== false && autoSyncStore) {
      await syncToStore({ sortBy: cfg.sortBy });
    }
    return { ok: true, deleted, scoreId: safeScoreId, fallback: false };
  };

  const pruneOrphanAudio = async () => {
    const conn = await ensureReady();
    if (!conn.ok) return { ok: false, removedCount: 0 };

    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      let removedCount = 0;
      Array.from(fallbackAudio.keys()).forEach((scoreId) => {
        if (!fallbackScores.has(scoreId)) {
          fallbackAudio.delete(scoreId);
          removedCount += 1;
        }
      });
      return { ok: true, removedCount, fallback: true };
    }

    let removedCount = 0;
    try {
      await runTransaction(conn.db, [scoresStoreName, audioStoreName], 'readwrite', async (tx) => {
        const scoreKeys = new Set(await readAllKeysFromStore(tx.objectStore(scoresStoreName)));
        const audioStore = tx.objectStore(audioStoreName);
        const audioKeys = await readAllKeysFromStore(audioStore);
        audioKeys.forEach((key) => {
          if (!scoreKeys.has(key)) {
            audioStore.delete(key);
            removedCount += 1;
          }
        });
      });
      return { ok: true, removedCount, fallback: false };
    } catch (error) {
      emitError('prune_failed', error);
      return { ok: false, reason: 'prune_failed', error, removedCount: 0 };
    }
  };

  const countScores = async () => {
    const conn = await ensureReady();
    if (!conn.ok) return 0;
    if (conn.fallback || !conn.db) {
      ensureFallbackLoaded();
      return fallbackScores.size;
    }
    try {
      const count = await runTransaction(conn.db, [scoresStoreName], 'readonly', (tx) => {
        const scoresStore = tx.objectStore(scoresStoreName);
        if (typeof scoresStore.count === 'function') {
          return requestToPromise(scoresStore.count());
        }
        return readAllKeysFromStore(scoresStore).then((keys) => keys.length);
      });
      return Math.max(0, Math.round(Number(count) || 0));
    } catch {
      return 0;
    }
  };

  const getStats = async (statsOptions = {}) => {
    const cfg = isPlainObject(statsOptions) ? statsOptions : {};
    const conn = await ensureReady();
    let scoreCount = 0;
    let audioCount = 0;
    let totalAudioBytes = 0;

    if (conn.ok) {
      if (conn.fallback || !conn.db) {
        ensureFallbackLoaded();
        scoreCount = fallbackScores.size;
        audioCount = fallbackAudio.size;
        fallbackAudio.forEach((item) => {
          totalAudioBytes += toNonNegativeNumber(item && item.size, 0);
        });
      } else {
        try {
          const allScores = await readAllScoresInternal(conn);
          scoreCount = allScores.length;
          allScores.forEach((score) => {
            if (score.hasAudio) {
              audioCount += 1;
              totalAudioBytes += toNonNegativeNumber(score.audioSize, 0);
            }
          });
        } catch (error) {
          emitError('stats_failed', error);
        }
      }
    }

    let quotaBytes = null;
    let usageBytes = null;
    if (
      cfg.includeEstimate !== false &&
      nav &&
      nav.storage &&
      typeof nav.storage.estimate === 'function'
    ) {
      try {
        const est = await nav.storage.estimate();
        if (est && Number.isFinite(Number(est.quota))) quotaBytes = Number(est.quota);
        if (est && Number.isFinite(Number(est.usage))) usageBytes = Number(est.usage);
      } catch {}
    }

    return {
      dbName,
      dbVersion,
      scoreCount,
      audioCount,
      totalAudioBytes,
      quotaBytes,
      usageBytes,
      usingFallback,
      isOpen: Boolean(dbInstance),
      lastError
    };
  };

  const setErrorHandler = (handler) => {
    onErrorHandler = typeof handler === 'function' ? handler : null;
  };

  const getState = () => ({
    dbName,
    dbVersion,
    isOpen: Boolean(dbInstance),
    usingFallback,
    migrated: migratedOnce,
    disposed,
    lastError
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    close();
    fallbackScores.clear();
    fallbackAudio.clear();
    onErrorHandler = null;
  };

  return Object.freeze({
    open,
    close,
    migrateLegacyStorage,
    listScores,
    syncToStore,
    getScore,
    saveScore,
    saveScoresBatch,
    replaceAllScores: (scores, replaceOpts = {}) => saveScoresBatch(scores, { ...replaceOpts, replace: true }),
    mergeScores,
    renameScore,
    duplicateScore,
    deleteScore,
    clearAll,
    saveAudio,
    getAudio,
    getAudioBlob,
    hasAudio,
    deleteAudio,
    pruneOrphanAudio,
    countScores,
    getStats,
    setErrorHandler,
    isOpen: () => Boolean(dbInstance),
    isUsingFallback: () => usingFallback,
    isAvailable: () => Boolean(idbFactory && typeof idbFactory.open === 'function'),
    getState,
    dispose
  });
}

export const libraryDb = createLibraryDb();

export const {
  open: openLibraryDb,
  close: closeLibraryDb,
  migrateLegacyStorage,
  listScores,
  syncToStore: syncLibraryToStore,
  getScore,
  saveScore,
  saveScoresBatch,
  replaceAllScores,
  mergeScores: mergeLibraryScores,
  renameScore,
  duplicateScore,
  deleteScore,
  clearAll: clearLibrary,
  saveAudio: saveScoreAudio,
  getAudio: getScoreAudio,
  getAudioBlob: getScoreAudioBlob,
  hasAudio: hasScoreAudio,
  deleteAudio: deleteScoreAudio,
  pruneOrphanAudio,
  countScores,
  getStats: getLibraryStats
} = libraryDb;

export default libraryDb;
