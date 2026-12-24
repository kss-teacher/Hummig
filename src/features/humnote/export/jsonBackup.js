import {
  APP_NAME,
  APP_VERSION,
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE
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
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import {
  DEFAULT_EXPORT_FILENAME,
  DEFAULT_UNTITLED_TITLE,
  buildExportFilename,
  triggerBlobDownload
} from './imageExport.js';

export const BACKUP_SCHEMA = 'humnote-backup';
export const BACKUP_SCORE_SCHEMA = 'humnote-score';
export const BACKUP_FORMAT_VERSION = 2;
export const JSON_MIME_TYPE = 'application/json';
export const DEFAULT_BACKUP_FILENAME = 'humnote-library-backup';
export const DEFAULT_SCORE_JSON_FILENAME = DEFAULT_EXPORT_FILENAME;
export const MAX_IMPORT_SCORES = 500;
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;

const MAX_COMPOSER_LENGTH = 80;
const MAX_ID_LENGTH = 80;
const SUPPORTED_APP_NAMES = new Set([
  'humnote',
  'humscore',
  'humnote studio',
  'humnote-studio'
]);
const SUPPORTED_SCHEMAS = new Set([
  BACKUP_SCHEMA,
  BACKUP_SCORE_SCHEMA,
  'humnote-library',
  'humscore-backup'
]);
const CONFLICT_STRATEGIES = new Set([
  'newer',
  'overwrite',
  'keep-existing',
  'duplicate'
]);
const MERGE_MODES = new Set([
  'merge',
  'replace',
  'append'
]);

let backupIdSeq = 0;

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

const formatDateStamp = (dateValue = undefined) => {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue ?? Date.now());
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatIsoTimestamp = (dateValue = undefined) => {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue ?? Date.now());
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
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

const normalizeNullableId = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, MAX_ID_LENGTH);
  return trimmed || null;
};

const generateScoreId = (prefix = 'score', index = 0) => {
  backupIdSeq += 1;
  return `${prefix}_${Date.now()}_${index}_${backupIdSeq}`;
};

const makeUniqueScoreId = (baseId, usedIds, prefix = 'score', index = 0) => {
  const candidate = normalizeNullableId(baseId);
  if (candidate && !usedIds.has(candidate)) {
    return candidate;
  }
  let attempt = 1;
  const root = candidate ? candidate.slice(0, MAX_ID_LENGTH - 8) : `${prefix}_${Date.now()}_${index}`;
  while (attempt < 10000) {
    const nextId = `${root}_${attempt}`;
    if (!usedIds.has(nextId)) {
      return nextId;
    }
    attempt += 1;
  }
  return generateScoreId(prefix, index);
};

const parseMajorMinor = (versionText) => {
  if (typeof versionText === 'number' && Number.isFinite(versionText)) {
    const major = Math.floor(versionText);
    const minor = Math.round((versionText - major) * 10);
    return { major, minor, patch: 0 };
  }
  if (typeof versionText !== 'string') return null;
  const match = versionText.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (!match) return null;
  return {
    major: Number(match[1]) || 0,
    minor: Number(match[2]) || 0,
    patch: Number(match[3]) || 0
  };
};

const compareSemver = (a, b) => {
  if (!a || !b) return 0;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
};

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const normalizeRawChordsInput = (rawChords, slotCount) => {
  if (Array.isArray(rawChords)) {
    const hasPrimitiveEntries = rawChords.some((item) => typeof item === 'string');
    const converted = {};
    if (hasPrimitiveEntries) {
      rawChords.forEach((item, barIdx) => {
        if (typeof item === 'string' && item.trim()) {
          converted[barIdx] = [item.trim()];
        } else if (Array.isArray(item) || (isPlainObject(item) && Array.isArray(item.slots))) {
          converted[barIdx] = item;
        }
      });
      return cloneMeasureChords(converted, slotCount);
    }
    rawChords.forEach((entry, barIdx) => {
      if (Array.isArray(entry) || (isPlainObject(entry) && Array.isArray(entry.slots))) {
        converted[barIdx] = entry;
      }
    });
    return cloneMeasureChords(converted, slotCount);
  }
  if (isPlainObject(rawChords)) {
    return cloneMeasureChords(rawChords, slotCount);
  }
  return {};
};

const isScoreLikeObject = (value) => {
  if (!isPlainObject(value)) return false;
  return (
    Array.isArray(value.notes) ||
    Array.isArray(value.scoreNotes) ||
    isPlainObject(value.measureChords) ||
    Array.isArray(value.measureChords) ||
    isPlainObject(value.chords) ||
    Array.isArray(value.chords)
  );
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
  if (isPlainObject(raw.ts) && Number.isFinite(Number(raw.ts.beats)) && Number.isFinite(Number(raw.ts.beatUnit))) {
    return `${Math.round(Number(raw.ts.beats))}/${Math.round(Number(raw.ts.beatUnit))}`;
  }
  return DEFAULT_TIME_SIGNATURE;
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

export function normalizeBackupScoreRecord(raw, options = {}) {
  if (!isPlainObject(raw)) return null;
  const opts = isPlainObject(options) ? options : {};
  if (opts.requireScoreShape !== false && !isScoreLikeObject(raw)) {
    return null;
  }

  const index = Number.isInteger(opts.index) ? opts.index : 0;
  const nowMs = normalizeTimestamp(opts.now, Date.now());
  const idPrefix = typeof opts.idPrefix === 'string' && opts.idPrefix.trim()
    ? opts.idPrefix.trim()
    : 'score';
  const fallbackTitle = typeof opts.fallbackTitle === 'string'
    ? opts.fallbackTitle
    : '';
  const allowEmptyNotes = opts.allowEmptyNotes !== false;

  const rawNotes = Array.isArray(raw.notes)
    ? raw.notes
    : (Array.isArray(raw.scoreNotes) ? raw.scoreNotes : []);
  const notes = cloneNotes(rawNotes, `${idPrefix}_${index}`);

  const ts = getTimeSignature(resolveRawTimeSig(raw));
  const rawChords = raw.measureChords !== undefined ? raw.measureChords : raw.chords;
  const measureChords = normalizeRawChordsInput(rawChords, ts.beats);

  if (!allowEmptyNotes && notes.length === 0 && countMeasureChords(measureChords) === 0) {
    return null;
  }

  const transposeSemitones = normalizePitchClass(
    raw.transposeSemitones ?? raw.keySemitones ?? 0
  );
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof raw.preferFlat === 'boolean'
    ? raw.preferFlat
    : ks.type === 'flat';
  const scaleMode = VALID_SCALE_MODES.includes(raw.scaleMode)
    ? raw.scaleMode
    : DEFAULT_SCALE_MODE;
  const title = normalizeTitle(raw.title ?? raw.scoreTitle, fallbackTitle);
  const composer = typeof raw.composer === 'string'
    ? raw.composer.trim().slice(0, MAX_COMPOSER_LENGTH)
    : '';
  const bpm = clampInt(raw.bpm, BPM_MIN, BPM_MAX, DEFAULT_BPM);
  const id = normalizeNullableId(raw.id) || generateScoreId(idPrefix, index);
  const updatedAt = normalizeTimestamp(raw.updatedAt ?? raw.lastSavedAt ?? raw.modifiedAt, nowMs);
  const createdAt = normalizeTimestamp(raw.createdAt, updatedAt);

  return {
    id,
    title,
    composer,
    bpm,
    timeSignature: ts.id,
    transposeSemitones,
    preferFlat,
    scaleMode,
    notes,
    measureChords,
    demoId: normalizeNullableId(raw.demoId),
    isDemo: Boolean(raw.isDemo),
    createdAt,
    updatedAt
  };
}

const cloneScoreWithNewId = (score, usedIds, prefix, index) => {
  const nextId = makeUniqueScoreId(`${score.id}_copy`, usedIds, prefix, index);
  const notes = score.notes.map((note, noteIdx) => ({
    ...note,
    id: `${nextId}_${noteIdx}`
  }));
  const measureChords = {};
  Object.keys(score.measureChords).forEach((key) => {
    const entry = score.measureChords[key];
    if (entry && Array.isArray(entry.slots)) {
      measureChords[key] = { slots: entry.slots.slice() };
    }
  });
  return {
    ...score,
    id: nextId,
    notes,
    measureChords
  };
};

const resolveLibrarySource = (scoresInput, options = {}) => {
  const opts = isPlainObject(options) ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const shouldReadStore = opts.fromStore === true || scoresInput === undefined || scoresInput === null;
  const storeState = shouldReadStore && store && typeof store.getState === 'function'
    ? store.getState()
    : null;
  if (Array.isArray(scoresInput)) return scoresInput;
  if (storeState && Array.isArray(storeState.savedScores)) return storeState.savedScores;
  return [];
};

const resolveScoreSource = (scoreInput, options = {}) => {
  const opts = isPlainObject(options) ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const shouldReadStore = opts.fromStore === true || scoreInput === undefined || scoreInput === null;
  if (isPlainObject(scoreInput)) return scoreInput;
  if (shouldReadStore && store) {
    if (typeof store.getScoreData === 'function') {
      return store.getScoreData();
    }
    if (typeof store.getState === 'function') {
      return store.getState();
    }
  }
  return {};
};

const resolveIndent = (options) => {
  if (options.pretty === false || options.compact === true) return 0;
  if (Number.isInteger(Number(options.indent)) && Number(options.indent) >= 0) {
    return clampNumber(Number(options.indent), 0, 8);
  }
  return 2;
};

export function createScoreBackupPayload(scoreInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const rawScore = resolveScoreSource(scoreInput, opts);
  const nowMs = normalizeTimestamp(opts.date ?? opts.now, Date.now());
  const normalized = normalizeBackupScoreRecord(rawScore, {
    index: 0,
    now: nowMs,
    requireScoreShape: false,
    allowEmptyNotes: true,
    fallbackTitle: typeof opts.fallbackTitle === 'string' ? opts.fallbackTitle : ''
  });
  if (!normalized) {
    throw new Error('Invalid score data for backup.');
  }

  return {
    app: APP_NAME,
    schema: BACKUP_SCORE_SCHEMA,
    type: 'score',
    formatVersion: BACKUP_FORMAT_VERSION,
    version: APP_VERSION,
    exportedAt: formatIsoTimestamp(nowMs),
    score: normalized
  };
}

export function createLibraryBackupPayload(scoresInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const rawScores = resolveLibrarySource(scoresInput, opts);
  const nowMs = normalizeTimestamp(opts.date ?? opts.now, Date.now());
  const usedIds = new Set();
  const scores = [];

  for (let i = 0; i < rawScores.length; i += 1) {
    const normalized = normalizeBackupScoreRecord(rawScores[i], {
      index: i,
      now: nowMs,
      requireScoreShape: opts.requireScoreShape !== false,
      allowEmptyNotes: opts.allowEmptyNotes !== false
    });
    if (!normalized) continue;
    const uniqueId = makeUniqueScoreId(normalized.id, usedIds, 'score', i);
    usedIds.add(uniqueId);
    scores.push(uniqueId === normalized.id ? normalized : { ...normalized, id: uniqueId });
  }

  const payload = {
    app: APP_NAME,
    schema: BACKUP_SCHEMA,
    type: 'library',
    formatVersion: BACKUP_FORMAT_VERSION,
    version: APP_VERSION,
    exportedAt: formatIsoTimestamp(nowMs),
    count: scores.length,
    scores
  };

  if (opts.activeDraft && isPlainObject(opts.activeDraft)) {
    const normalizedDraft = normalizeBackupScoreRecord(opts.activeDraft, {
      index: 0,
      now: nowMs,
      requireScoreShape: false,
      allowEmptyNotes: true,
      idPrefix: 'draft'
    });
    if (normalizedDraft) {
      payload.activeDraft = normalizedDraft;
    }
  } else if (opts.includeActiveDraft === true) {
    const store = opts.store !== undefined ? opts.store : defaultStore;
    if (store && typeof store.getScoreData === 'function') {
      const activeData = store.getScoreData();
      const normalizedDraft = normalizeBackupScoreRecord(activeData, {
        index: 0,
        now: nowMs,
        requireScoreShape: false,
        allowEmptyNotes: true,
        idPrefix: 'draft'
      });
      if (normalizedDraft) {
        payload.activeDraft = normalizedDraft;
      }
    }
  }

  return payload;
}

export function buildScoreBackupJson(scoreInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const payload = createScoreBackupPayload(scoreInput, opts);
  return JSON.stringify(payload, null, resolveIndent(opts));
}

export function buildLibraryBackupJson(scoresInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const payload = createLibraryBackupPayload(scoresInput, opts);
  return JSON.stringify(payload, null, resolveIndent(opts));
}

export function buildJsonBackupBlob(jsonText) {
  if (typeof Blob !== 'function') return null;
  return new Blob([String(jsonText ?? '')], { type: `${JSON_MIME_TYPE};charset=utf-8` });
}

const buildLibraryFilename = (options = {}) => {
  if (typeof options.filename === 'string' && options.filename.trim()) {
    return options.filename.trim();
  }
  const stamp = formatDateStamp(options.date ?? options.now);
  const baseName = stamp ? `${DEFAULT_BACKUP_FILENAME}-${stamp}` : DEFAULT_BACKUP_FILENAME;
  return buildExportFilename(baseName, 'json', DEFAULT_BACKUP_FILENAME);
};

export function exportScoreBackup(scoreInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  try {
    const payload = createScoreBackupPayload(scoreInput, opts);
    const json = JSON.stringify(payload, null, resolveIndent(opts));
    const blob = buildJsonBackupBlob(json);
    const displayTitle = payload.score.title || (typeof opts.fallbackTitle === 'string' && opts.fallbackTitle.trim() ? opts.fallbackTitle.trim() : DEFAULT_UNTITLED_TITLE);
    const filename = opts.filename || buildExportFilename(payload.score.title, 'json', DEFAULT_SCORE_JSON_FILENAME);
    const size = blob ? blob.size : getUtf8ByteLength(json);
    const noteCount = payload.score.notes.filter((note) => note && !note.isRest).length;

    return {
      ok: true,
      json,
      blob,
      payload,
      filename,
      mimeType: JSON_MIME_TYPE,
      size,
      app: APP_NAME,
      schema: BACKUP_SCORE_SCHEMA,
      version: APP_VERSION,
      formatVersion: BACKUP_FORMAT_VERSION,
      count: 1,
      meta: {
        title: displayTitle,
        rawTitle: payload.score.title,
        composer: payload.score.composer,
        timeSignature: payload.score.timeSignature,
        bpm: payload.score.bpm,
        noteCount,
        exportedAt: payload.exportedAt
      }
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function exportLibraryBackup(scoresInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  try {
    const payload = createLibraryBackupPayload(scoresInput, opts);
    const json = JSON.stringify(payload, null, resolveIndent(opts));
    const blob = buildJsonBackupBlob(json);
    const filename = buildLibraryFilename(opts);
    const size = blob ? blob.size : getUtf8ByteLength(json);

    return {
      ok: true,
      json,
      blob,
      payload,
      filename,
      mimeType: JSON_MIME_TYPE,
      size,
      app: APP_NAME,
      schema: BACKUP_SCHEMA,
      version: APP_VERSION,
      formatVersion: BACKUP_FORMAT_VERSION,
      count: payload.count,
      meta: {
        count: payload.count,
        version: APP_VERSION,
        formatVersion: BACKUP_FORMAT_VERSION,
        exportedAt: payload.exportedAt
      }
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function downloadScoreBackup(scoreInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const exported = exportScoreBackup(scoreInput, opts);
  if (!exported.ok) return exported;
  if (!exported.blob) {
    return {
      ok: false,
      reason: 'download_unavailable',
      filename: exported.filename,
      mimeType: exported.mimeType,
      size: exported.size,
      version: exported.version,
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
      version: exported.version,
      meta: exported.meta
    };
  }
  return {
    ok: true,
    filename: exported.filename,
    mimeType: exported.mimeType,
    size: exported.size,
    version: exported.version,
    formatVersion: exported.formatVersion,
    count: exported.count,
    meta: exported.meta
  };
}

export function downloadLibraryBackup(scoresInput = undefined, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const exported = exportLibraryBackup(scoresInput, opts);
  if (!exported.ok) return exported;
  if (!exported.blob) {
    return {
      ok: false,
      reason: 'download_unavailable',
      filename: exported.filename,
      mimeType: exported.mimeType,
      size: exported.size,
      version: exported.version,
      count: exported.count,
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
      version: exported.version,
      count: exported.count,
      meta: exported.meta
    };
  }
  return {
    ok: true,
    filename: exported.filename,
    mimeType: exported.mimeType,
    size: exported.size,
    version: exported.version,
    formatVersion: exported.formatVersion,
    count: exported.count,
    meta: exported.meta
  };
}

export function validateBackupPayload(data, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const maxScores = Math.max(1, Math.round(toPositive(opts.maxScores, MAX_IMPORT_SCORES)));
  const nowMs = normalizeTimestamp(opts.now, Date.now());
  const allowEmpty = Boolean(opts.allowEmpty);
  const warnings = [];

  if (data === null || data === undefined || (typeof data !== 'object')) {
    return { ok: false, reason: 'invalid_payload' };
  }

  let type = 'library';
  let rawScores = [];
  let app = '';
  let sourceVersion = null;
  let formatVersion = null;
  let exportedAt = null;
  let rawActiveDraft = null;
  let isLegacy = false;

  if (Array.isArray(data)) {
    type = 'library';
    rawScores = data;
    isLegacy = true;
    warnings.push('legacy_array_format');
  } else {
    const rawSchema = typeof data.schema === 'string' ? data.schema.trim().toLowerCase() : '';
    const rawApp = typeof data.app === 'string' ? data.app.trim() : '';
    const rawAppLower = rawApp.toLowerCase();
    app = rawApp;
    sourceVersion = data.version !== undefined && data.version !== null ? String(data.version) : null;
    formatVersion = Number.isFinite(Number(data.formatVersion)) ? Number(data.formatVersion) : null;
    exportedAt = typeof data.exportedAt === 'string' && data.exportedAt.trim() ? data.exportedAt.trim() : null;

    if (rawSchema && !SUPPORTED_SCHEMAS.has(rawSchema)) {
      return { ok: false, reason: 'unsupported_schema', schema: data.schema };
    }
    if (rawAppLower && !SUPPORTED_APP_NAMES.has(rawAppLower) && !rawSchema) {
      return { ok: false, reason: 'unsupported_schema', app: rawApp };
    }

    if (Array.isArray(data.scores)) {
      type = 'library';
      rawScores = data.scores;
    } else if (Array.isArray(data.savedScores)) {
      type = 'library';
      rawScores = data.savedScores;
      isLegacy = true;
    } else if (Array.isArray(data.library)) {
      type = 'library';
      rawScores = data.library;
      isLegacy = true;
    } else if (isPlainObject(data.score)) {
      type = 'score';
      rawScores = [data.score];
    } else if (isScoreLikeObject(data)) {
      type = 'score';
      rawScores = [data];
      if (!rawSchema) {
        isLegacy = true;
      }
    } else {
      return { ok: false, reason: 'invalid_payload' };
    }

    if (isPlainObject(data.activeDraft)) {
      rawActiveDraft = data.activeDraft;
    }

    if (formatVersion !== null && formatVersion > BACKUP_FORMAT_VERSION) {
      warnings.push('newer_format_version');
    } else if (formatVersion !== null && formatVersion < BACKUP_FORMAT_VERSION) {
      isLegacy = true;
      warnings.push('legacy_version');
    } else if (sourceVersion !== null) {
      const parsedSource = parseMajorMinor(sourceVersion);
      const parsedCurrent = parseMajorMinor(APP_VERSION);
      const cmp = compareSemver(parsedSource, parsedCurrent);
      if (cmp < 0) {
        isLegacy = true;
        warnings.push('legacy_version');
      } else if (cmp > 0) {
        warnings.push('newer_version');
      }
    } else if (!rawSchema) {
      isLegacy = true;
      warnings.push('legacy_version');
    }
  }

  let truncated = false;
  let limitedRaw = rawScores;
  if (rawScores.length > maxScores) {
    limitedRaw = rawScores.slice(0, maxScores);
    truncated = true;
    warnings.push('max_scores_truncated');
  }

  const usedIds = new Set();
  const scores = [];
  let skippedCount = 0;

  for (let i = 0; i < limitedRaw.length; i += 1) {
    const normalized = normalizeBackupScoreRecord(limitedRaw[i], {
      index: i,
      now: nowMs,
      requireScoreShape: opts.requireScoreShape !== false,
      allowEmptyNotes: opts.allowEmptyNotes !== false
    });
    if (!normalized) {
      skippedCount += 1;
      continue;
    }
    const uniqueId = makeUniqueScoreId(normalized.id, usedIds, 'score', i);
    usedIds.add(uniqueId);
    scores.push(uniqueId === normalized.id ? normalized : { ...normalized, id: uniqueId });
  }

  if (skippedCount > 0) {
    warnings.push('invalid_entries_skipped');
  }

  if (scores.length === 0 && !allowEmpty) {
    return {
      ok: false,
      reason: rawScores.length === 0 ? 'empty_backup' : 'no_valid_scores',
      skippedCount,
      warnings
    };
  }

  const activeDraft = rawActiveDraft
    ? normalizeBackupScoreRecord(rawActiveDraft, {
      index: 0,
      now: nowMs,
      requireScoreShape: false,
      allowEmptyNotes: true,
      idPrefix: 'draft'
    })
    : null;

  return {
    ok: true,
    type,
    app: app || APP_NAME,
    sourceVersion,
    currentVersion: APP_VERSION,
    formatVersion: formatVersion ?? (isLegacy ? 1 : BACKUP_FORMAT_VERSION),
    isLegacy,
    exportedAt,
    count: scores.length,
    scores,
    score: type === 'score' && scores.length > 0 ? scores[0] : null,
    activeDraft,
    skippedCount,
    truncated,
    warnings
  };
}

export function parseBackupJson(jsonText, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const maxBytes = toPositive(opts.maxBytes, MAX_BACKUP_BYTES);

  if (typeof jsonText !== 'string') {
    return { ok: false, reason: 'invalid_json' };
  }
  const stripped = jsonText.replace(/^\uFEFF/, '').trim();
  if (!stripped) {
    return { ok: false, reason: 'empty_input' };
  }
  if (getUtf8ByteLength(stripped) > maxBytes) {
    return { ok: false, reason: 'file_too_large' };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(stripped);
  } catch (error) {
    return { ok: false, reason: 'invalid_json', error };
  }

  return validateBackupPayload(parsed, opts);
}

const readTextWithFileReader = (file) => new Promise((resolve, reject) => {
  if (typeof FileReader !== 'function') {
    reject(new Error('FileReader is not available.'));
    return;
  }
  try {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read backup file.'));
    reader.readAsText(file, 'utf-8');
  } catch (error) {
    reject(error);
  }
});

export async function readBackupFile(file, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const maxBytes = toPositive(opts.maxBytes, MAX_BACKUP_BYTES);

  if (!file || typeof file !== 'object') {
    return { ok: false, reason: 'invalid_file' };
  }
  if (typeof file.size === 'number' && file.size > maxBytes) {
    return { ok: false, reason: 'file_too_large' };
  }

  let text = '';
  try {
    if (typeof file.text === 'function') {
      text = await file.text();
    } else {
      text = await readTextWithFileReader(file);
    }
  } catch (error) {
    return { ok: false, reason: 'file_read_failed', error };
  }

  const parsed = parseBackupJson(text, opts);
  if (!parsed.ok) return parsed;
  return {
    ...parsed,
    filename: typeof file.name === 'string' ? file.name : ''
  };
}

export async function importLibraryBackup(input, options = {}) {
  if (typeof input === 'string') {
    return parseBackupJson(input, options);
  }
  if (input && typeof input === 'object' && (typeof input.text === 'function' || typeof input.arrayBuffer === 'function')) {
    return readBackupFile(input, options);
  }
  return validateBackupPayload(input, options);
}

export function mergeBackupScores(existingScores, incomingScores, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const mode = MERGE_MODES.has(opts.mode) ? opts.mode : 'merge';
  const conflictStrategy = CONFLICT_STRATEGIES.has(opts.conflictStrategy)
    ? opts.conflictStrategy
    : 'newer';
  const nowMs = normalizeTimestamp(opts.now, Date.now());

  const existingList = [];
  const incomingList = [];
  const rawExisting = Array.isArray(existingScores) ? existingScores : [];
  const rawIncoming = Array.isArray(incomingScores) ? incomingScores : [];

  for (let i = 0; i < rawExisting.length; i += 1) {
    const normalized = normalizeBackupScoreRecord(rawExisting[i], {
      index: i,
      now: nowMs,
      requireScoreShape: false,
      allowEmptyNotes: true
    });
    if (normalized) existingList.push(normalized);
  }

  for (let i = 0; i < rawIncoming.length; i += 1) {
    const normalized = normalizeBackupScoreRecord(rawIncoming[i], {
      index: i,
      now: nowMs,
      requireScoreShape: false,
      allowEmptyNotes: true
    });
    if (normalized) incomingList.push(normalized);
  }

  const usedIds = new Set();
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let duplicateCount = 0;

  if (mode === 'replace') {
    const replaced = [];
    for (let i = 0; i < incomingList.length; i += 1) {
      const item = incomingList[i];
      if (usedIds.has(item.id)) {
        const cloned = cloneScoreWithNewId(item, usedIds, 'score', i);
        usedIds.add(cloned.id);
        replaced.push(cloned);
        duplicateCount += 1;
      } else {
        usedIds.add(item.id);
        replaced.push(item);
      }
      addedCount += 1;
    }
    return {
      scores: replaced,
      mode,
      conflictStrategy,
      addedCount,
      updatedCount,
      skippedCount,
      duplicateCount
    };
  }

  const result = [];
  const indexById = new Map();
  for (let i = 0; i < existingList.length; i += 1) {
    const item = existingList[i];
    const uniqueId = makeUniqueScoreId(item.id, usedIds, 'score', i);
    usedIds.add(uniqueId);
    const stored = uniqueId === item.id ? item : { ...item, id: uniqueId };
    indexById.set(stored.id, result.length);
    result.push(stored);
  }

  if (mode === 'append') {
    for (let i = 0; i < incomingList.length; i += 1) {
      const item = incomingList[i];
      if (usedIds.has(item.id)) {
        const cloned = cloneScoreWithNewId(item, usedIds, 'score', i);
        usedIds.add(cloned.id);
        indexById.set(cloned.id, result.length);
        result.push(cloned);
        duplicateCount += 1;
      } else {
        usedIds.add(item.id);
        indexById.set(item.id, result.length);
        result.push(item);
      }
      addedCount += 1;
    }
    return {
      scores: result,
      mode,
      conflictStrategy,
      addedCount,
      updatedCount,
      skippedCount,
      duplicateCount
    };
  }

  for (let i = 0; i < incomingList.length; i += 1) {
    const item = incomingList[i];
    if (!indexById.has(item.id)) {
      usedIds.add(item.id);
      indexById.set(item.id, result.length);
      result.push(item);
      addedCount += 1;
      continue;
    }

    const existingIdx = indexById.get(item.id);
    const existing = result[existingIdx];

    if (conflictStrategy === 'keep-existing') {
      skippedCount += 1;
      continue;
    }
    if (conflictStrategy === 'overwrite') {
      result[existingIdx] = item;
      updatedCount += 1;
      continue;
    }
    if (conflictStrategy === 'duplicate') {
      const cloned = cloneScoreWithNewId(item, usedIds, 'score', i);
      usedIds.add(cloned.id);
      indexById.set(cloned.id, result.length);
      result.push(cloned);
      addedCount += 1;
      duplicateCount += 1;
      continue;
    }

    if (item.updatedAt > existing.updatedAt) {
      result[existingIdx] = item;
      updatedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  return {
    scores: result,
    mode,
    conflictStrategy,
    addedCount,
    updatedCount,
    skippedCount,
    duplicateCount
  };
}

export const jsonBackup = Object.freeze({
  BACKUP_SCHEMA,
  BACKUP_SCORE_SCHEMA,
  BACKUP_FORMAT_VERSION,
  JSON_MIME_TYPE,
  DEFAULT_BACKUP_FILENAME,
  DEFAULT_SCORE_JSON_FILENAME,
  MAX_IMPORT_SCORES,
  MAX_BACKUP_BYTES,
  normalizeBackupScoreRecord,
  createScoreBackupPayload,
  createLibraryBackupPayload,
  buildScoreBackupJson,
  buildLibraryBackupJson,
  buildJsonBackupBlob,
  exportScoreBackup,
  exportLibraryBackup,
  downloadScoreBackup,
  downloadLibraryBackup,
  validateBackupPayload,
  parseBackupJson,
  readBackupFile,
  importLibraryBackup,
  mergeBackupScores
});

export default jsonBackup;
