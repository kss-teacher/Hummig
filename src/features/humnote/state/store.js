import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_EMPTY_BARS,
  DEFAULT_NOISE_GATE_DB,
  DEFAULT_NOTE_MIDI,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE,
  EVENTS,
  MAX_CHORD_LENGTH,
  MAX_TITLE_LENGTH,
  MIDI_MAX,
  MIDI_MIN,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import { eventBus as defaultEventBus } from '../../../shared/core/eventBus.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';

export const DEFAULT_ACTIVE_DURATION = 1;
export const VALID_SCALE_MODES = Object.freeze(['chromatic', 'diatonic']);
export const VALID_SUB_VIEWS = Object.freeze(['detector', 'scores']);
export const VALID_LIBRARY_SORTS = Object.freeze([
  'updated_desc',
  'updated_asc',
  'title_asc',
  'title_desc'
]);

const DEFAULT_NOTE_ID_PREFIX = 'note';
let noteIdCounter = 0;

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

const clampBpm = (value) => clampInt(value, BPM_MIN, BPM_MAX, DEFAULT_BPM);

const clampNoiseGateDb = (value) => (
  clampInt(value, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, DEFAULT_NOISE_GATE_DB)
);

const clampEmptyBars = (value) => clampInt(value, 1, 64, DEFAULT_EMPTY_BARS);

const clampMidi = (value) => clampInt(value, MIDI_MIN, MIDI_MAX, DEFAULT_NOTE_MIDI);

const clampBaseBeats = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_ACTIVE_DURATION;
  return Math.max(0.125, Math.min(8, numeric));
};

const clampProgressPct = (value) => clampInt(value, 0, 100, 0);

const normalizeSubView = (value) => (
  VALID_SUB_VIEWS.includes(value) ? value : 'detector'
);

const normalizeScaleMode = (value) => (
  VALID_SCALE_MODES.includes(value) ? value : DEFAULT_SCALE_MODE
);

const normalizeLibrarySort = (value) => (
  VALID_LIBRARY_SORTS.includes(value) ? value : 'updated_desc'
);

const normalizeNullableString = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
};

const normalizeNullableNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export function normalizeTitle(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, MAX_TITLE_LENGTH) : fallback;
}

export function normalizeChordTextValue(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/\s+/g, '');
  return cleaned ? cleaned.slice(0, MAX_CHORD_LENGTH) : null;
}

const nextNoteId = (prefix = DEFAULT_NOTE_ID_PREFIX, index = 0) => {
  noteIdCounter += 1;
  return `${prefix}_${index}_${noteIdCounter}`;
};

const computeNoteTicks = (raw, baseBeats, dotted, triplet) => {
  const directTicks = Number(raw.ticks);
  if (Number.isFinite(directTicks) && directTicks > 0) {
    return Math.max(1, Math.round(directTicks));
  }
  const factor = (dotted ? 1.5 : 1) * (triplet ? 2 / 3 : 1);
  return Math.max(1, Math.round(baseBeats * factor * TICKS_PER_QUARTER));
};

export function cloneNote(raw, index = 0, idPrefix = DEFAULT_NOTE_ID_PREFIX) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isRest = Boolean(src.isRest);
  const baseBeats = clampBaseBeats(src.baseBeats ?? src.beats ?? src.duration ?? DEFAULT_ACTIVE_DURATION);
  const dotted = Boolean(src.dotted);
  const triplet = Boolean(src.triplet);
  const ticks = computeNoteTicks(src, baseBeats, dotted, triplet);
  const beats = ticks / TICKS_PER_QUARTER;
  const id = typeof src.id === 'string' && src.id.trim()
    ? src.id.trim()
    : nextNoteId(idPrefix, index);

  return {
    id,
    midi: isRest ? DEFAULT_NOTE_MIDI : clampMidi(src.midi),
    isRest,
    baseBeats,
    dotted,
    triplet,
    beats,
    duration: beats,
    ticks,
    preferFlat: isRest ? false : Boolean(src.preferFlat),
    tieToNext: isRest ? false : Boolean(src.tieToNext),
    repeatStart: Boolean(src.repeatStart),
    repeatEnd: Boolean(src.repeatEnd)
  };
}

export function cloneNotes(rawNotes, idPrefix = DEFAULT_NOTE_ID_PREFIX) {
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) {
    return [];
  }
  return rawNotes.map((note, idx) => cloneNote(note, idx, idPrefix));
}

const normalizeBarSlots = (entry, slotCount) => {
  const slots = new Array(slotCount).fill(null);
  const rawSlots = Array.isArray(entry)
    ? entry
    : (entry && Array.isArray(entry.slots) ? entry.slots : null);
  if (rawSlots) {
    for (let i = 0; i < slotCount; i += 1) {
      slots[i] = normalizeChordTextValue(rawSlots[i]);
    }
  }
  return slots;
};

export function cloneMeasureChords(rawMeasureChords, slotCount = 4) {
  const safeSlots = Math.max(1, Math.round(Number(slotCount) || 4));
  const result = {};
  if (!rawMeasureChords || typeof rawMeasureChords !== 'object') {
    return result;
  }
  Object.keys(rawMeasureChords).forEach((rawKey) => {
    const barIdx = Number(rawKey);
    if (!Number.isInteger(barIdx) || barIdx < 0) return;
    const slots = normalizeBarSlots(rawMeasureChords[rawKey], safeSlots);
    if (slots.some((item) => item !== null)) {
      result[barIdx] = { slots };
    }
  });
  return result;
}

const cloneTranscribeMeta = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  return {
    count: Math.max(0, Math.round(Number(raw.count) || 0)),
    cents: Math.round(Number(raw.cents) || 0),
    keyShift: Math.round(Number(raw.keyShift) || 0),
    keyShiftLabel: typeof raw.keyShiftLabel === 'string' ? raw.keyShiftLabel : '',
    bpm: Math.max(0, Math.round(Number(raw.bpm) || 0)),
    truncated: Boolean(raw.truncated)
  };
};

const cloneSavedScores = (rawList) => {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({ ...item }));
};

const clampNoteIndex = (idx, noteCount) => {
  const numeric = Number(idx);
  if (!Number.isInteger(numeric) || numeric < 0 || noteCount <= 0) {
    return -1;
  }
  return Math.min(numeric, noteCount - 1);
};

const clampSlotIndex = (idx, slotCount) => (
  clampInt(idx, 0, Math.max(0, slotCount - 1), 0)
);

const clampBarIndex = (idx) => {
  const numeric = Number(idx);
  if (!Number.isInteger(numeric) || numeric < 0) return 0;
  return numeric;
};

const clampPickerRootPc = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? normalizePitchClass(numeric) : null;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch (error) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[HumNoteStore] Error in subscriber:', error);
    }
  }
};

export function createInitialState(overrides = {}) {
  const opts = overrides && typeof overrides === 'object' ? overrides : {};
  const ts = getTimeSignature(opts.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(opts.transposeSemitones || 0);
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof opts.preferFlat === 'boolean'
    ? opts.preferFlat
    : ks.type === 'flat';
  const scoreNotes = cloneNotes(opts.scoreNotes ?? opts.notes);
  const measureChords = cloneMeasureChords(opts.measureChords, ts.beats);

  return {
    activeScoreId: normalizeNullableString(opts.activeScoreId),
    scoreTitle: normalizeTitle(opts.scoreTitle ?? opts.title, ''),
    composer: typeof opts.composer === 'string' ? opts.composer.trim() : '',
    demoId: normalizeNullableString(opts.demoId),
    isDemo: Boolean(opts.isDemo),
    bpm: clampBpm(opts.bpm),
    timeSignature: ts.id,
    transposeSemitones,
    preferFlat,
    scaleMode: normalizeScaleMode(opts.scaleMode),
    emptyBars: clampEmptyBars(opts.emptyBars),
    scoreNotes,
    measureChords,
    isDirty: Boolean(opts.isDirty),
    lastSavedAt: normalizeNullableNumber(opts.lastSavedAt),
    activeSubView: normalizeSubView(opts.activeSubView),
    selectedNoteIdx: clampNoteIndex(opts.selectedNoteIdx ?? -1, scoreNotes.length),
    activeDuration: clampBaseBeats(opts.activeDuration ?? DEFAULT_ACTIVE_DURATION),
    activeDotted: Boolean(opts.activeDotted),
    activeTriplet: Boolean(opts.activeTriplet),
    activeRestMode: Boolean(opts.activeRestMode),
    showSolfege: Boolean(opts.showSolfege),
    showChords: opts.showChords !== undefined ? Boolean(opts.showChords) : true,
    chordCheckEnabled: opts.chordCheckEnabled !== undefined ? Boolean(opts.chordCheckEnabled) : true,
    chordEditorOpen: Boolean(opts.chordEditorOpen),
    chordEditorBarIdx: clampBarIndex(opts.chordEditorBarIdx ?? 0),
    chordEditorSlotIdx: clampSlotIndex(opts.chordEditorSlotIdx ?? 0, ts.beats),
    chordPickerRootPc: clampPickerRootPc(opts.chordPickerRootPc),
    chordPickerExpanded: Boolean(opts.chordPickerExpanded),
    toolsDrawerOpen: Boolean(opts.toolsDrawerOpen),
    a4ModalOpen: Boolean(opts.a4ModalOpen),
    isPlaying: Boolean(opts.isPlaying),
    playingNoteIdx: clampNoteIndex(opts.playingNoteIdx ?? -1, scoreNotes.length),
    playingBarIdx: Number.isInteger(Number(opts.playingBarIdx)) && Number(opts.playingBarIdx) >= 0
      ? Number(opts.playingBarIdx)
      : -1,
    playingSlotIdx: Number.isInteger(Number(opts.playingSlotIdx)) && Number(opts.playingSlotIdx) >= 0
      ? Number(opts.playingSlotIdx)
      : -1,
    accompanimentEnabled: opts.accompanimentEnabled !== undefined
      ? Boolean(opts.accompanimentEnabled)
      : true,
    hasRawHum: Boolean(opts.hasRawHum),
    isRawHumPlaying: Boolean(opts.isRawHumPlaying),
    isRecording: Boolean(opts.isRecording),
    isCountIn: Boolean(opts.isCountIn),
    countInBeat: clampInt(opts.countInBeat ?? 0, 0, 16, 0),
    recStartedOnDetector: Boolean(opts.recStartedOnDetector),
    recElapsedSec: Math.max(0, Number(opts.recElapsedSec) || 0),
    isAnalyzing: Boolean(opts.isAnalyzing),
    analysisProgressPct: clampProgressPct(opts.analysisProgressPct),
    noiseGateDb: clampNoiseGateDb(opts.noiseGateDb),
    useCountIn: opts.useCountIn !== undefined ? Boolean(opts.useCountIn) : true,
    useFixedMetronome: Boolean(opts.useFixedMetronome),
    autoRestEnabled: opts.autoRestEnabled !== undefined ? Boolean(opts.autoRestEnabled) : true,
    autoDetectKey: opts.autoDetectKey !== undefined ? Boolean(opts.autoDetectKey) : true,
    autoSuggestChords: opts.autoSuggestChords !== undefined ? Boolean(opts.autoSuggestChords) : true,
    isCalibrating: Boolean(opts.isCalibrating),
    lastTranscribeMeta: cloneTranscribeMeta(opts.lastTranscribeMeta),
    savedScores: cloneSavedScores(opts.savedScores),
    librarySearchQuery: typeof opts.librarySearchQuery === 'string' ? opts.librarySearchQuery : '',
    librarySortBy: normalizeLibrarySort(opts.librarySortBy),
    libraryLoading: Boolean(opts.libraryLoading),
    canUndo: Boolean(opts.canUndo),
    canRedo: Boolean(opts.canRedo),
    undoCount: Math.max(0, Math.round(Number(opts.undoCount) || 0)),
    redoCount: Math.max(0, Math.round(Number(opts.redoCount) || 0)),
    isDraggingNote: Boolean(opts.isDraggingNote),
    draggingNoteIdx: clampNoteIndex(opts.draggingNoteIdx ?? -1, scoreNotes.length)
  };
}

export const DEFAULT_EMPTY_STATE = Object.freeze(createInitialState());

const SCORE_DIRTY_KEYS = new Set([
  'scoreTitle',
  'composer',
  'bpm',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'scaleMode',
  'scoreNotes',
  'measureChords'
]);

export function createHumNoteStore(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const bus = opts.bus !== undefined ? opts.bus : defaultEventBus;
  const subscribers = new Set();

  let state = createInitialState(opts.initialState);
  let batchDepth = 0;
  let batchedChangedKeys = new Set();
  let batchedPrevState = null;
  let pendingTimeSigEvent = false;
  let pendingDirtyEvent = false;
  let pendingSilent = true;
  let pendingEmitEvents = true;

  const getState = () => ({ ...state });

  const emitBusEvents = (emitTimeSig, emitDirty) => {
    if (!bus || typeof bus.emit !== 'function') return;
    if (emitTimeSig) {
      bus.emit(EVENTS.SCORE_TIME_SIG_CHANGE, getTimeSignature(state.timeSignature));
    }
    if (emitDirty) {
      bus.emit(EVENTS.SCORE_DIRTY_CHANGE, {
        isDirty: state.isDirty,
        activeScoreId: state.activeScoreId,
        title: state.scoreTitle
      });
    }
  };

  const notifySubscribers = (changedKeys, prevState) => {
    if (changedKeys.length === 0 || subscribers.size === 0) return;
    const snapshot = getState();
    const keysCopy = changedKeys.slice();
    Array.from(subscribers).forEach((handler) => {
      if (!subscribers.has(handler)) return;
      safeInvoke(handler, snapshot, keysCopy, prevState);
    });
  };

  const finalizeChanges = (changedKeys, prevState, timeSigChanged, dirtyChanged, silent, emitEvents) => {
    if (changedKeys.length === 0) return;
    if (batchDepth > 0) {
      if (!batchedPrevState) {
        batchedPrevState = prevState;
      }
      changedKeys.forEach((key) => batchedChangedKeys.add(key));
      if (timeSigChanged) pendingTimeSigEvent = true;
      if (dirtyChanged) pendingDirtyEvent = true;
      if (!silent) pendingSilent = false;
      if (!emitEvents) pendingEmitEvents = false;
      return;
    }
    if (!silent) {
      if (emitEvents) {
        emitBusEvents(timeSigChanged, dirtyChanged);
      }
      notifySubscribers(changedKeys, prevState);
    }
  };

  const normalizeFieldValue = (key, value, working) => {
    switch (key) {
      case 'activeScoreId':
      case 'demoId':
        return normalizeNullableString(value);
      case 'scoreTitle':
        return normalizeTitle(value, '');
      case 'composer':
        return typeof value === 'string' ? value.trim() : '';
      case 'bpm':
        return clampBpm(value);
      case 'timeSignature':
        return getTimeSignature(value).id;
      case 'transposeSemitones':
        return normalizePitchClass(value);
      case 'scaleMode':
        return normalizeScaleMode(value);
      case 'emptyBars':
        return clampEmptyBars(value);
      case 'scoreNotes':
        return cloneNotes(value);
      case 'measureChords':
        return cloneMeasureChords(value, getTimeSignature(working.timeSignature).beats);
      case 'lastSavedAt':
        return normalizeNullableNumber(value);
      case 'activeSubView':
        return normalizeSubView(value);
      case 'selectedNoteIdx':
        return clampNoteIndex(value, working.scoreNotes.length);
      case 'playingNoteIdx':
        return clampNoteIndex(value, working.scoreNotes.length);
      case 'draggingNoteIdx':
        return clampNoteIndex(value, working.scoreNotes.length);
      case 'playingBarIdx':
      case 'playingSlotIdx': {
        const numeric = Number(value);
        return Number.isInteger(numeric) && numeric >= 0 ? numeric : -1;
      }
      case 'activeDuration':
        return clampBaseBeats(value);
      case 'chordEditorBarIdx':
        return clampBarIndex(value);
      case 'chordEditorSlotIdx':
        return clampSlotIndex(value, getTimeSignature(working.timeSignature).beats);
      case 'chordPickerRootPc':
        return clampPickerRootPc(value);
      case 'countInBeat':
        return clampInt(value, 0, 16, 0);
      case 'recElapsedSec':
        return Math.max(0, Number(value) || 0);
      case 'analysisProgressPct':
        return clampProgressPct(value);
      case 'noiseGateDb':
        return clampNoiseGateDb(value);
      case 'lastTranscribeMeta':
        return cloneTranscribeMeta(value);
      case 'savedScores':
        return cloneSavedScores(value);
      case 'librarySearchQuery':
        return typeof value === 'string' ? value : '';
      case 'librarySortBy':
        return normalizeLibrarySort(value);
      case 'undoCount':
      case 'redoCount':
        return Math.max(0, Math.round(Number(value) || 0));
      case 'isDemo':
      case 'preferFlat':
      case 'isDirty':
      case 'activeDotted':
      case 'activeTriplet':
      case 'activeRestMode':
      case 'showSolfege':
      case 'showChords':
      case 'chordCheckEnabled':
      case 'chordEditorOpen':
      case 'chordPickerExpanded':
      case 'toolsDrawerOpen':
      case 'a4ModalOpen':
      case 'isPlaying':
      case 'accompanimentEnabled':
      case 'hasRawHum':
      case 'isRawHumPlaying':
      case 'isRecording':
      case 'isCountIn':
      case 'recStartedOnDetector':
      case 'isAnalyzing':
      case 'useCountIn':
      case 'useFixedMetronome':
      case 'autoRestEnabled':
      case 'autoDetectKey':
      case 'autoSuggestChords':
      case 'isCalibrating':
      case 'libraryLoading':
      case 'canUndo':
      case 'canRedo':
      case 'isDraggingNote':
        return Boolean(value);
      default:
        return value;
    }
  };

  const setState = (patch, setOptions = {}) => {
    if (!patch || typeof patch !== 'object') {
      return getState();
    }
    const cfg = setOptions && typeof setOptions === 'object' ? setOptions : {};
    const silent = Boolean(cfg.silent);
    const emitEvents = cfg.emitEvents !== false;
    const prevState = { ...state };
    const working = { ...state };
    const changedKeys = [];
    const providedKeys = Object.keys(patch).filter((key) => hasOwn(state, key));

    const orderedKeys = [];
    if (providedKeys.includes('timeSignature')) orderedKeys.push('timeSignature');
    if (providedKeys.includes('scoreNotes')) orderedKeys.push('scoreNotes');
    if (providedKeys.includes('measureChords')) orderedKeys.push('measureChords');
    providedKeys.forEach((key) => {
      if (!orderedKeys.includes(key)) orderedKeys.push(key);
    });

    const prevTimeSig = state.timeSignature;
    const prevDirty = state.isDirty;
    let shouldResizeChords = false;
    let notesUpdated = false;

    orderedKeys.forEach((key) => {
      const nextVal = normalizeFieldValue(key, patch[key], working);
      const isRefField = key === 'scoreNotes' || key === 'measureChords' || key === 'savedScores' || key === 'lastTranscribeMeta';
      if (isRefField || !Object.is(working[key], nextVal)) {
        working[key] = nextVal;
        changedKeys.push(key);
        if (key === 'timeSignature' && nextVal !== prevTimeSig) {
          shouldResizeChords = true;
        }
        if (key === 'scoreNotes') {
          notesUpdated = true;
        }
      }
    });

    if (shouldResizeChords) {
      const nextSlots = getTimeSignature(working.timeSignature).beats;
      if (!providedKeys.includes('measureChords')) {
        working.measureChords = cloneMeasureChords(working.measureChords, nextSlots);
        if (!changedKeys.includes('measureChords')) {
          changedKeys.push('measureChords');
        }
      }
      const clampedSlot = clampSlotIndex(working.chordEditorSlotIdx, nextSlots);
      if (clampedSlot !== working.chordEditorSlotIdx) {
        working.chordEditorSlotIdx = clampedSlot;
        if (!changedKeys.includes('chordEditorSlotIdx')) {
          changedKeys.push('chordEditorSlotIdx');
        }
      }
    }

    if (notesUpdated) {
      const nextSel = clampNoteIndex(working.selectedNoteIdx, working.scoreNotes.length);
      if (nextSel !== working.selectedNoteIdx) {
        working.selectedNoteIdx = nextSel;
        if (!changedKeys.includes('selectedNoteIdx')) {
          changedKeys.push('selectedNoteIdx');
        }
      }
      const nextPlay = clampNoteIndex(working.playingNoteIdx, working.scoreNotes.length);
      if (nextPlay !== working.playingNoteIdx) {
        working.playingNoteIdx = nextPlay;
        if (!changedKeys.includes('playingNoteIdx')) {
          changedKeys.push('playingNoteIdx');
        }
      }
      const nextDrag = clampNoteIndex(working.draggingNoteIdx, working.scoreNotes.length);
      if (nextDrag !== working.draggingNoteIdx) {
        working.draggingNoteIdx = nextDrag;
        if (!changedKeys.includes('draggingNoteIdx')) {
          changedKeys.push('draggingNoteIdx');
        }
      }
    }

    if (cfg.markDirty === true && !working.isDirty) {
      working.isDirty = true;
      if (!changedKeys.includes('isDirty')) {
        changedKeys.push('isDirty');
      }
    } else if (
      cfg.markDirty === undefined &&
      !providedKeys.includes('isDirty') &&
      changedKeys.some((key) => SCORE_DIRTY_KEYS.has(key)) &&
      !working.isDirty
    ) {
      working.isDirty = true;
      changedKeys.push('isDirty');
    }

    if (changedKeys.length === 0) {
      return getState();
    }

    state = working;
    const timeSigChanged = state.timeSignature !== prevTimeSig;
    const dirtyChanged = state.isDirty !== prevDirty;
    finalizeChanges(changedKeys, prevState, timeSigChanged, dirtyChanged, silent, emitEvents);
    return getState();
  };

  const update = (updater, updateOptions = {}) => {
    if (typeof updater !== 'function') {
      return getState();
    }
    const patch = updater(getState());
    return setState(patch, updateOptions);
  };

  const batch = (fn) => {
    if (typeof fn !== 'function') return undefined;
    batchDepth += 1;
    try {
      return fn(api);
    } finally {
      batchDepth -= 1;
      if (batchDepth === 0 && batchedChangedKeys.size > 0) {
        const changed = Array.from(batchedChangedKeys);
        const prev = batchedPrevState || getState();
        const emitTimeSig = pendingTimeSigEvent;
        const emitDirty = pendingDirtyEvent;
        const silent = pendingSilent;
        const emitEvents = pendingEmitEvents;
        batchedChangedKeys = new Set();
        batchedPrevState = null;
        pendingTimeSigEvent = false;
        pendingDirtyEvent = false;
        pendingSilent = true;
        pendingEmitEvents = true;
        if (!silent) {
          if (emitEvents) {
            emitBusEvents(emitTimeSig, emitDirty);
          }
          notifySubscribers(changed, prev);
        }
      } else if (batchDepth === 0) {
        batchedPrevState = null;
        pendingTimeSigEvent = false;
        pendingDirtyEvent = false;
        pendingSilent = true;
        pendingEmitEvents = true;
      }
    }
  };

  const subscribe = (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    subscribers.add(handler);
    return () => {
      subscribers.delete(handler);
    };
  };

  const subscribeKeys = (keys, handler) => {
    if (!Array.isArray(keys) || keys.length === 0 || typeof handler !== 'function') {
      return () => {};
    }
    const watched = new Set(keys);
    return subscribe((snapshot, changedKeys, prevState) => {
      if (changedKeys.some((key) => watched.has(key))) {
        handler(snapshot, changedKeys, prevState);
      }
    });
  };

  const getScoreSnapshot = () => {
    const ts = getTimeSignature(state.timeSignature);
    return {
      title: state.scoreTitle,
      composer: state.composer,
      bpm: state.bpm,
      timeSignature: ts.id,
      transposeSemitones: state.transposeSemitones,
      preferFlat: state.preferFlat,
      scaleMode: state.scaleMode,
      notes: cloneNotes(state.scoreNotes),
      measureChords: cloneMeasureChords(state.measureChords, ts.beats),
      selectedNoteIdx: state.selectedNoteIdx,
      chordEditorBarIdx: state.chordEditorBarIdx,
      chordEditorSlotIdx: state.chordEditorSlotIdx,
      demoId: state.demoId,
      isDemo: state.isDemo
    };
  };

  const getScoreData = () => {
    const snapshot = getScoreSnapshot();
    return {
      id: state.activeScoreId,
      title: snapshot.title,
      composer: snapshot.composer,
      bpm: snapshot.bpm,
      timeSignature: snapshot.timeSignature,
      transposeSemitones: snapshot.transposeSemitones,
      preferFlat: snapshot.preferFlat,
      scaleMode: snapshot.scaleMode,
      notes: snapshot.notes,
      measureChords: snapshot.measureChords,
      demoId: snapshot.demoId,
      isDemo: snapshot.isDemo,
      isDirty: state.isDirty,
      lastSavedAt: state.lastSavedAt
    };
  };

  const applyScoreSnapshot = (snapshot, applyOptions = {}) => {
    if (!snapshot || typeof snapshot !== 'object') {
      return getState();
    }
    const ts = getTimeSignature(snapshot.timeSignature || state.timeSignature);
    const transposeSemitones = hasOwn(snapshot, 'transposeSemitones')
      ? normalizePitchClass(snapshot.transposeSemitones)
      : state.transposeSemitones;
    const ks = getKeySignature(transposeSemitones);
    const preferFlat = typeof snapshot.preferFlat === 'boolean'
      ? snapshot.preferFlat
      : (hasOwn(snapshot, 'transposeSemitones') ? ks.type === 'flat' : state.preferFlat);

    const patch = {
      scoreTitle: hasOwn(snapshot, 'title')
        ? snapshot.title
        : (hasOwn(snapshot, 'scoreTitle') ? snapshot.scoreTitle : state.scoreTitle),
      composer: hasOwn(snapshot, 'composer') ? snapshot.composer : state.composer,
      bpm: hasOwn(snapshot, 'bpm') ? snapshot.bpm : state.bpm,
      timeSignature: ts.id,
      transposeSemitones,
      preferFlat,
      scaleMode: hasOwn(snapshot, 'scaleMode') ? snapshot.scaleMode : state.scaleMode,
      scoreNotes: snapshot.notes ?? snapshot.scoreNotes ?? state.scoreNotes,
      measureChords: snapshot.measureChords ?? state.measureChords,
      selectedNoteIdx: hasOwn(snapshot, 'selectedNoteIdx')
        ? snapshot.selectedNoteIdx
        : state.selectedNoteIdx,
      chordEditorBarIdx: hasOwn(snapshot, 'chordEditorBarIdx')
        ? snapshot.chordEditorBarIdx
        : state.chordEditorBarIdx,
      chordEditorSlotIdx: hasOwn(snapshot, 'chordEditorSlotIdx')
        ? snapshot.chordEditorSlotIdx
        : state.chordEditorSlotIdx,
      demoId: hasOwn(snapshot, 'demoId') ? snapshot.demoId : state.demoId,
      isDemo: hasOwn(snapshot, 'isDemo') ? snapshot.isDemo : state.isDemo
    };

    return setState(patch, {
      silent: Boolean(applyOptions.silent),
      emitEvents: applyOptions.emitEvents !== false,
      markDirty: applyOptions.markDirty !== undefined ? Boolean(applyOptions.markDirty) : true
    });
  };

  const loadScoreData = (payload, loadOptions = {}) => {
    const src = payload && typeof payload === 'object' ? payload : {};
    const cfg = loadOptions && typeof loadOptions === 'object' ? loadOptions : {};
    const ts = getTimeSignature(src.timeSignature || DEFAULT_TIME_SIGNATURE);
    const transposeSemitones = normalizePitchClass(src.transposeSemitones || 0);
    const ks = getKeySignature(transposeSemitones);
    const preferFlat = typeof src.preferFlat === 'boolean'
      ? src.preferFlat
      : ks.type === 'flat';
    const nextIsDemo = Boolean(src.isDemo);

    return setState({
      activeScoreId: hasOwn(cfg, 'activeScoreId')
        ? cfg.activeScoreId
        : (nextIsDemo ? null : (src.id ?? null)),
      scoreTitle: src.title ?? src.scoreTitle ?? '',
      composer: src.composer ?? '',
      demoId: src.demoId ?? (nextIsDemo && typeof src.id === 'string' ? src.id : null),
      isDemo: nextIsDemo,
      bpm: src.bpm ?? DEFAULT_BPM,
      timeSignature: ts.id,
      transposeSemitones,
      preferFlat,
      scaleMode: src.scaleMode ?? DEFAULT_SCALE_MODE,
      scoreNotes: src.notes ?? src.scoreNotes ?? [],
      measureChords: src.measureChords ?? {},
      selectedNoteIdx: -1,
      playingNoteIdx: -1,
      playingBarIdx: -1,
      playingSlotIdx: -1,
      isPlaying: false,
      chordEditorBarIdx: 0,
      chordEditorSlotIdx: 0,
      chordPickerRootPc: null,
      chordPickerExpanded: false,
      isDirty: Boolean(cfg.markDirty),
      lastSavedAt: hasOwn(cfg, 'lastSavedAt') ? cfg.lastSavedAt : (src.updatedAt ?? src.lastSavedAt ?? null)
    }, {
      silent: Boolean(cfg.silent),
      emitEvents: cfg.emitEvents !== false,
      markDirty: Boolean(cfg.markDirty)
    });
  };

  const resetScore = (resetOptions = {}) => {
    const cfg = resetOptions && typeof resetOptions === 'object' ? resetOptions : {};
    const ts = getTimeSignature(cfg.timeSignature || DEFAULT_TIME_SIGNATURE);
    return setState({
      activeScoreId: null,
      scoreTitle: normalizeTitle(cfg.title, ''),
      composer: typeof cfg.composer === 'string' ? cfg.composer.trim() : '',
      demoId: null,
      isDemo: false,
      bpm: cfg.bpm ?? DEFAULT_BPM,
      timeSignature: ts.id,
      transposeSemitones: 0,
      preferFlat: false,
      scaleMode: cfg.scaleMode ?? DEFAULT_SCALE_MODE,
      emptyBars: cfg.emptyBars ?? state.emptyBars,
      scoreNotes: [],
      measureChords: {},
      selectedNoteIdx: -1,
      playingNoteIdx: -1,
      playingBarIdx: -1,
      playingSlotIdx: -1,
      isPlaying: false,
      chordEditorBarIdx: 0,
      chordEditorSlotIdx: 0,
      chordPickerRootPc: null,
      chordPickerExpanded: false,
      lastTranscribeMeta: null,
      isDirty: Boolean(cfg.markDirty),
      lastSavedAt: null
    }, {
      silent: Boolean(cfg.silent),
      emitEvents: cfg.emitEvents !== false,
      markDirty: Boolean(cfg.markDirty)
    });
  };

  const setScoreNotes = (notes, noteOptions = {}) => (
    setState({ scoreNotes: notes }, noteOptions)
  );

  const setMeasureChords = (measureChords, chordOptions = {}) => (
    setState({ measureChords }, chordOptions)
  );

  const getChordAt = (barIdx, slotIdx = 0) => {
    const safeBar = clampBarIndex(barIdx);
    const entry = state.measureChords[safeBar];
    if (!entry || !Array.isArray(entry.slots)) return null;
    const safeSlot = Number(slotIdx);
    if (!Number.isInteger(safeSlot) || safeSlot < 0 || safeSlot >= entry.slots.length) {
      return null;
    }
    return entry.slots[safeSlot] || null;
  };

  const setChordAt = (barIdx, slotIdx, symbol, chordOptions = {}) => {
    const safeBar = clampBarIndex(barIdx);
    const slotCount = getTimeSignature(state.timeSignature).beats;
    const safeSlot = clampSlotIndex(slotIdx, slotCount);
    const nextSymbol = normalizeChordTextValue(symbol);
    const nextMap = cloneMeasureChords(state.measureChords, slotCount);
    const slots = nextMap[safeBar] ? nextMap[safeBar].slots.slice() : new Array(slotCount).fill(null);
    slots[safeSlot] = nextSymbol;
    if (slots.some((item) => item !== null)) {
      nextMap[safeBar] = { slots };
    } else {
      delete nextMap[safeBar];
    }
    return setState({ measureChords: nextMap }, chordOptions);
  };

  const setTimeSignature = (timeSignature, tsOptions = {}) => (
    setState({ timeSignature }, tsOptions)
  );

  const setBpm = (bpm, bpmOptions = {}) => (
    setState({ bpm }, bpmOptions)
  );

  const setTranspose = (semitones, transposeOptions = {}) => {
    const cfg = transposeOptions && typeof transposeOptions === 'object' ? transposeOptions : {};
    const normalized = normalizePitchClass(semitones);
    const ks = getKeySignature(normalized);
    const patch = { transposeSemitones: normalized };
    if (cfg.updatePreferFlat !== false) {
      patch.preferFlat = typeof cfg.preferFlat === 'boolean' ? cfg.preferFlat : ks.type === 'flat';
    }
    return setState(patch, cfg);
  };

  const setSelectedNoteIdx = (idx, selOptions = {}) => (
    setState({ selectedNoteIdx: idx }, { ...selOptions, markDirty: false })
  );

  const setChordEditorTarget = (barIdx, slotIdx = 0, targetOptions = {}) => (
    setState({
      chordEditorBarIdx: barIdx,
      chordEditorSlotIdx: slotIdx
    }, { ...targetOptions, markDirty: false })
  );

  const setDirty = (dirty, dirtyOptions = {}) => (
    setState({ isDirty: Boolean(dirty) }, dirtyOptions)
  );

  const setSavedScores = (savedScores, listOptions = {}) => (
    setState({ savedScores }, { ...listOptions, markDirty: false })
  );

  const setHistoryMeta = (meta = {}, metaOptions = {}) => {
    const src = meta && typeof meta === 'object' ? meta : {};
    const patch = {};
    if (hasOwn(src, 'canUndo')) patch.canUndo = src.canUndo;
    if (hasOwn(src, 'canRedo')) patch.canRedo = src.canRedo;
    if (hasOwn(src, 'undoCount')) patch.undoCount = src.undoCount;
    if (hasOwn(src, 'redoCount')) patch.redoCount = src.redoCount;
    return setState(patch, { ...metaOptions, markDirty: false });
  };

  const resetTransientState = (resetOptions = {}) => (
    setState({
      isPlaying: false,
      playingNoteIdx: -1,
      playingBarIdx: -1,
      playingSlotIdx: -1,
      isRawHumPlaying: false,
      isRecording: false,
      isCountIn: false,
      countInBeat: 0,
      recStartedOnDetector: false,
      recElapsedSec: 0,
      isAnalyzing: false,
      analysisProgressPct: 0,
      isCalibrating: false,
      isDraggingNote: false,
      draggingNoteIdx: -1
    }, { ...resetOptions, markDirty: false })
  );

  const dispose = () => {
    subscribers.clear();
    batchedChangedKeys.clear();
    batchedPrevState = null;
    batchDepth = 0;
  };

  const api = Object.freeze({
    getState,
    setState,
    update,
    batch,
    subscribe,
    subscribeKeys,
    getScoreSnapshot,
    getScoreData,
    applyScoreSnapshot,
    loadScoreData,
    resetScore,
    setScoreNotes,
    setMeasureChords,
    getChordAt,
    setChordAt,
    setTimeSignature,
    setBpm,
    setTranspose,
    setSelectedNoteIdx,
    setChordEditorTarget,
    setDirty,
    setSavedScores,
    setHistoryMeta,
    resetTransientState,
    dispose
  });

  return api;
}

export const humnoteStore = createHumNoteStore();

export const {
  getState,
  setState,
  update,
  batch,
  subscribe,
  subscribeKeys,
  getScoreSnapshot,
  getScoreData,
  applyScoreSnapshot,
  loadScoreData,
  resetScore,
  setScoreNotes,
  setMeasureChords,
  getChordAt,
  setChordAt,
  setTimeSignature,
  setBpm,
  setTranspose,
  setSelectedNoteIdx,
  setChordEditorTarget,
  setDirty,
  setSavedScores,
  setHistoryMeta,
  resetTransientState,
  dispose
} = humnoteStore;

export default humnoteStore;
