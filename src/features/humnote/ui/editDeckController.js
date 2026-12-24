import {
  DEFAULT_NOTE_MIDI,
  MIDI_MAX,
  MIDI_MIN
} from '../../../shared/core/constants.js';
import {
  clampMidi,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  DEFAULT_CHORD_QUALITY,
  formatChordSymbol
} from '../data/chordCatalog.js';
import { suggestChordsHMM } from '../dsp/harmony.js';
import { humnoteStore as defaultStore } from '../state/store.js';
import { historyManager as defaultHistory } from '../state/history.js';
import {
  createNoteEvent,
  createRestEvent,
  getNoteDisplayInfo,
  toggleNoteRest,
  updateNoteEvent
} from '../score/noteModel.js';
import {
  checkMeasureChords,
  parseChordSymbol
} from '../score/chordChecker.js';
import {
  clearMeasureChords,
  getBarCount,
  getChordSlot,
  getMeasureChordSlots,
  getNoteBarIndex,
  getSyncChordEditorBarIdx,
  setChordSlot,
  toggleNoteTriplet
} from '../score/measureUtils.js';
import { scorePlayback as defaultPlayback } from '../audio/scorePlayback.js';
import { ko } from '../i18n/ko.js';

const BLACK_KEY_PCS = Object.freeze([1, 3, 6, 8, 10]);
const MAX_CHORD_BAR_INDEX = 63;

const WATCHED_STORE_KEYS = Object.freeze([
  'scoreNotes',
  'measureChords',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'emptyBars',
  'selectedNoteIdx',
  'activeDuration',
  'activeDotted',
  'activeTriplet',
  'activeRestMode',
  'chordCheckEnabled',
  'chordEditorOpen',
  'chordEditorBarIdx',
  'chordEditorSlotIdx',
  'chordPickerRootPc',
  'chordPickerExpanded',
  'canUndo',
  'canRedo'
]);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const clampInt = (value, min, max, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.round(numeric)));
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch {
    return undefined;
  }
};

const isBlackKeyPc = (pc) => BLACK_KEY_PCS.includes(normalizePitchClass(pc));

const isEditableTarget = (target) => {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

const normalizeDict = (rawDict) => {
  const src = isPlainObject(rawDict) ? rawDict : {};
  return {
    ...ko,
    ...src,
    staff: {
      ...ko.staff,
      ...(isPlainObject(src.staff) ? src.staff : {})
    },
    toasts: {
      ...ko.toasts,
      ...(isPlainObject(src.toasts) ? src.toasts : {})
    },
    errors: {
      ...ko.errors,
      ...(isPlainObject(src.errors) ? src.errors : {})
    }
  };
};

const countChordsInMap = (measureChords) => {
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

const sanitizeAdjacentTies = (notes, startIdx = 0, endIdx = notes.length - 1) => {
  if (!Array.isArray(notes) || notes.length === 0) return notes;
  const lo = Math.max(0, startIdx);
  const hi = Math.min(notes.length - 1, endIdx);
  for (let i = lo; i <= hi; i += 1) {
    const cur = notes[i];
    if (!cur || !cur.tieToNext) continue;
    const next = i + 1 < notes.length ? notes[i + 1] : null;
    const valid = Boolean(!cur.isRest && next && !next.isRest && next.midi === cur.midi);
    if (!valid) {
      notes[i] = updateNoteEvent(cur, { tieToNext: false });
    }
  }
  return notes;
};

const findLastPitchedMidi = (notes, fallbackMidi = DEFAULT_NOTE_MIDI) => {
  if (Array.isArray(notes)) {
    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const note = notes[i];
      if (note && !note.isRest && Number.isFinite(Number(note.midi))) {
        return clampMidi(note.midi, MIDI_MIN, MIDI_MAX);
      }
    }
  }
  return clampMidi(fallbackMidi, MIDI_MIN, MIDI_MAX);
};

const computeRespelledNote = (note, kind, ks) => {
  if (!note || note.isRest) {
    return { changed: false, blocked: false, note };
  }
  const midi = clampMidi(note.midi, MIDI_MIN, MIDI_MAX);
  const pc = normalizePitchClass(midi);
  const isBlack = isBlackKeyPc(pc);
  const keyPrefersFlat = Boolean(ks && ks.type === 'flat');

  if (kind === 'sharp') {
    if (isBlack && note.preferFlat) {
      return {
        changed: true,
        blocked: false,
        note: updateNoteEvent(note, { preferFlat: false })
      };
    }
    const nextMidi = midi + 1;
    if (nextMidi > MIDI_MAX) {
      return { changed: false, blocked: true, note };
    }
    return {
      changed: true,
      blocked: false,
      note: updateNoteEvent(note, { midi: nextMidi, preferFlat: false })
    };
  }

  if (kind === 'flat') {
    if (isBlack && !note.preferFlat) {
      return {
        changed: true,
        blocked: false,
        note: updateNoteEvent(note, { preferFlat: true })
      };
    }
    const nextMidi = midi - 1;
    if (nextMidi < MIDI_MIN) {
      return { changed: false, blocked: true, note };
    }
    return {
      changed: true,
      blocked: false,
      note: updateNoteEvent(note, { midi: nextMidi, preferFlat: true })
    };
  }

  if (kind === 'natural') {
    if (!isBlack) {
      return { changed: false, blocked: false, note };
    }
    const candidate = note.preferFlat ? midi + 1 : midi - 1;
    if (candidate < MIDI_MIN || candidate > MIDI_MAX) {
      return { changed: false, blocked: true, note };
    }
    return {
      changed: true,
      blocked: false,
      note: updateNoteEvent(note, { midi: candidate, preferFlat: keyPrefersFlat })
    };
  }

  return { changed: false, blocked: false, note };
};

const buildSelectedLabel = (note, dict) => {
  if (!note) return '';
  if (note.isRest) {
    return dict.staff.restLabel || 'Rest';
  }
  const info = getNoteDisplayInfo(note, {
    solfege: dict.solfege,
    solfegeFlat: dict.solfegeFlat
  });
  return info.solfege ? `${info.name} (${info.solfege})` : info.name;
};

const findSlotClashReason = (clashInfo, barIdx, slotIdx) => {
  if (!clashInfo || !Array.isArray(clashInfo.clashes) || clashInfo.clashes.length === 0) {
    return '';
  }
  const hit = clashInfo.clashes.find((item) => (
    (item.barIdx === barIdx && item.slotIdx === slotIdx) ||
    (item.originBarIdx === barIdx && item.originSlotIdx === slotIdx)
  ));
  return hit && typeof hit.reason === 'string' ? hit.reason : '';
};

const isViewMounted = (view) => {
  if (!view) return false;
  if (typeof view.isMounted === 'function') {
    return Boolean(view.isMounted());
  }
  return true;
};

export function createEditDeckController(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const store = opts.store || defaultStore;
  const history = opts.history || defaultHistory;
  const playback = opts.playback !== undefined ? opts.playback : defaultPlayback;
  let view = opts.view || null;
  let dict = normalizeDict(opts.dict || opts.initialDict);
  let notifyToast = typeof opts.showToast === 'function' ? opts.showToast : null;
  let onScoreChange = typeof opts.onScoreChange === 'function' ? opts.onScoreChange : null;
  let onRenderRequest = typeof opts.onRenderRequest === 'function' ? opts.onRenderRequest : null;
  let onBeforeMutate = typeof opts.onBeforeMutate === 'function' ? opts.onBeforeMutate : null;
  let previewAudio = opts.previewAudio !== false;

  let pickerQualityId = DEFAULT_CHORD_QUALITY.id;
  let pickerBassPc = null;
  let lastPitchMidi = DEFAULT_NOTE_MIDI;
  let lastSyncedBarIdx = -1;
  let lastSyncedSlotIdx = -1;
  let unsubStore = null;
  let disposed = false;

  const readState = () => (
    store && typeof store.getState === 'function' ? store.getState() : {}
  );

  const toast = (message, variant = 'info') => {
    if (!message || typeof notifyToast !== 'function') return;
    safeInvoke(notifyToast, message, { variant });
  };

  const previewNote = (midi) => {
    if (!previewAudio || !playback || typeof playback.playNotePreview !== 'function') return;
    safeInvoke(() => playback.playNotePreview(midi, 0.28));
  };

  const previewChord = (symbolOverride = undefined) => {
    if (!previewAudio || !playback || typeof playback.playChordPreview !== 'function') return false;
    const st = readState();
    const symbol = typeof symbolOverride === 'string' && symbolOverride.trim()
      ? symbolOverride.trim()
      : buildActiveChordCandidate(st);
    if (!symbol) return false;
    safeInvoke(() => playback.playChordPreview(symbol, 0.58));
    return true;
  };

  const notifyMutated = (reason, meta = {}) => {
    const payload = { reason, ...meta };
    safeInvoke(onScoreChange, payload);
    safeInvoke(onRenderRequest, payload);
  };

  const pushHistory = (label) => {
    if (!history || typeof history.push !== 'function') return false;
    return history.push(undefined, { label });
  };

  const runBeforeMutate = (reason) => {
    safeInvoke(onBeforeMutate, reason);
  };

  const createNoteFromDeck = (st, midiOverride = undefined, isRestOverride = undefined) => {
    const isRest = typeof isRestOverride === 'boolean' ? isRestOverride : Boolean(st.activeRestMode);
    const baseBeats = Number.isFinite(Number(st.activeDuration)) && Number(st.activeDuration) > 0
      ? Number(st.activeDuration)
      : 1;
    const dotted = Boolean(st.activeDotted);
    const triplet = dotted ? false : Boolean(st.activeTriplet);

    if (isRest) {
      return createRestEvent(baseBeats, { dotted, triplet, idPrefix: 'note' });
    }

    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const rawMidi = Number.isFinite(Number(midiOverride))
      ? Number(midiOverride)
      : findLastPitchedMidi(st.scoreNotes, lastPitchMidi);
    const midi = clampMidi(rawMidi, MIDI_MIN, MIDI_MAX);
    lastPitchMidi = midi;

    return createNoteEvent({
      midi,
      isRest: false,
      baseBeats,
      dotted,
      triplet,
      preferFlat
    }, { idPrefix: 'note' });
  };

  const buildActiveChordCandidate = (st) => {
    const existing = getChordSlot(
      st.measureChords,
      st.chordEditorBarIdx,
      st.chordEditorSlotIdx,
      st.timeSignature
    );
    if (existing) return existing;
    if (st.chordPickerRootPc === null || st.chordPickerRootPc === undefined) {
      return '';
    }
    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    return formatChordSymbol(st.chordPickerRootPc, pickerQualityId, pickerBassPc, { preferFlat });
  };

  const syncPickerFromSlot = (st, forceStoreUpdate = false) => {
    const symbol = getChordSlot(
      st.measureChords,
      st.chordEditorBarIdx,
      st.chordEditorSlotIdx,
      st.timeSignature
    );
    lastSyncedBarIdx = st.chordEditorBarIdx;
    lastSyncedSlotIdx = st.chordEditorSlotIdx;

    let nextRootPc = null;
    if (symbol) {
      const parsed = parseChordSymbol(symbol, { strict: false });
      if (parsed) {
        nextRootPc = parsed.rootPc;
        pickerQualityId = parsed.qualityId || DEFAULT_CHORD_QUALITY.id;
        pickerBassPc = parsed.bassPc !== null ? parsed.bassPc : null;
      } else {
        pickerQualityId = DEFAULT_CHORD_QUALITY.id;
        pickerBassPc = null;
      }
    } else {
      pickerQualityId = DEFAULT_CHORD_QUALITY.id;
      pickerBassPc = null;
    }

    if ((forceStoreUpdate || st.chordPickerRootPc !== nextRootPc) && store && typeof store.setState === 'function') {
      store.setState({ chordPickerRootPc: nextRootPc }, { markDirty: false });
    }
  };

  const getClashInfo = (st) => {
    if (!st.chordCheckEnabled || !Array.isArray(st.scoreNotes) || st.scoreNotes.length === 0) {
      return null;
    }
    return checkMeasureChords(st.scoreNotes, st.measureChords, st.timeSignature);
  };

  const buildChordEditorViewData = (rawState = undefined) => {
    const st = rawState || readState();
    const ts = getTimeSignature(st.timeSignature);
    const barCount = getBarCount(st.scoreNotes, st.measureChords, ts.id, st.emptyBars);
    const barIdx = clampInt(st.chordEditorBarIdx, 0, MAX_CHORD_BAR_INDEX, 0);
    const slotIdx = clampInt(st.chordEditorSlotIdx, 0, Math.max(0, ts.beats - 1), 0);
    const slots = getMeasureChordSlots(st.measureChords, barIdx, ts.id);
    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const clashInfo = getClashInfo(st);

    return {
      barIdx,
      totalBars: Math.max(barCount, barIdx + 1),
      slotIdx,
      beats: ts.beats,
      slots,
      clashSlotKeys: clashInfo ? clashInfo.clashSlotKeys : new Set(),
      keySemitones: normalizePitchClass(st.transposeSemitones || 0),
      preferFlat,
      rootPc: st.chordPickerRootPc,
      qualityId: pickerQualityId,
      bassPc: pickerBassPc,
      expanded: Boolean(st.chordPickerExpanded),
      clashReason: findSlotClashReason(clashInfo, barIdx, slotIdx)
    };
  };

  const buildStaffMetaData = (rawState = undefined) => {
    const st = rawState || readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const barCount = Math.max(1, getBarCount(notes, st.measureChords, st.timeSignature, st.emptyBars));
    const noteCount = notes.filter((note) => note && !note.isRest).length;
    const chordCount = countChordsInMap(st.measureChords);
    const selectedNoteIdx = Number.isInteger(st.selectedNoteIdx) && st.selectedNoteIdx >= 0 && st.selectedNoteIdx < notes.length
      ? st.selectedNoteIdx
      : -1;
    const selectedNote = selectedNoteIdx >= 0 ? notes[selectedNoteIdx] : null;
    const clashInfo = getClashInfo(st);

    return {
      barCount,
      noteCount,
      chordCount,
      hasNotes: notes.length > 0,
      selectedNoteIdx,
      selectedLabel: buildSelectedLabel(selectedNote, dict),
      clashCount: clashInfo ? clashInfo.clashCount : 0
    };
  };

  const syncView = (rawState = undefined) => {
    if (disposed || !isViewMounted(view)) return;
    const st = rawState || readState();
    if (typeof view.syncStaffMeta === 'function') {
      view.syncStaffMeta(buildStaffMetaData(st));
    }
    if (typeof view.syncChordEditor === 'function') {
      view.syncChordEditor(buildChordEditorViewData(st));
    }
  };

  const getSelectedContext = () => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const idx = Number.isInteger(st.selectedNoteIdx) ? st.selectedNoteIdx : -1;
    if (idx < 0 || idx >= notes.length) {
      return { st, notes, idx: -1, note: null };
    }
    return { st, notes, idx, note: notes[idx] };
  };

  const selectNote = (noteIdx, selectOptions = {}) => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const rawIdx = Number(noteIdx);
    const nextIdx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < notes.length
      ? rawIdx
      : -1;

    const patch = { selectedNoteIdx: nextIdx };
    if (nextIdx >= 0) {
      const targetNote = notes[nextIdx];
      if (!targetNote.isRest) {
        lastPitchMidi = clampMidi(targetNote.midi, MIDI_MIN, MIDI_MAX);
      }
      if (!selectOptions || selectOptions.syncDuration !== false) {
        patch.activeDuration = targetNote.baseBeats;
        patch.activeDotted = Boolean(targetNote.dotted);
        patch.activeTriplet = Boolean(targetNote.triplet);
      }
      const nextBarIdx = getSyncChordEditorBarIdx(notes, nextIdx, st.timeSignature, st.chordEditorBarIdx);
      patch.chordEditorBarIdx = clampInt(nextBarIdx, 0, MAX_CHORD_BAR_INDEX, 0);
      if (nextBarIdx !== st.chordEditorBarIdx) {
        patch.chordEditorSlotIdx = 0;
      }
    }

    const updated = store.setState(patch, { markDirty: false });
    if (updated.chordEditorBarIdx !== lastSyncedBarIdx || updated.chordEditorSlotIdx !== lastSyncedSlotIdx) {
      syncPickerFromSlot(updated);
    }
    if (nextIdx >= 0 && selectOptions && selectOptions.preview && !notes[nextIdx].isRest) {
      previewNote(notes[nextIdx].midi);
    }
    syncView(updated);
    return updated.selectedNoteIdx;
  };

  const selectDuration = (baseBeats) => {
    const numeric = Number(baseBeats);
    if (!Number.isFinite(numeric) || numeric <= 0) return false;
    const { st, notes, idx, note } = getSelectedContext();

    if (!note) {
      const updated = store.setState({ activeDuration: numeric }, { markDirty: false });
      syncView(updated);
      return true;
    }

    runBeforeMutate('duration');
    pushHistory('duration');
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { baseBeats: numeric });
    const nextBarIdx = clampInt(
      getSyncChordEditorBarIdx(nextNotes, idx, st.timeSignature, st.chordEditorBarIdx),
      0,
      MAX_CHORD_BAR_INDEX,
      0
    );
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx,
      activeDuration: numeric,
      chordEditorBarIdx: nextBarIdx,
      ...(nextBarIdx !== st.chordEditorBarIdx ? { chordEditorSlotIdx: 0 } : {})
    });
    if (nextBarIdx !== lastSyncedBarIdx) {
      syncPickerFromSlot(updated);
    }
    syncView(updated);
    notifyMutated('duration', { noteIdx: idx });
    return true;
  };

  const toggleDot = () => {
    const { st, notes, idx, note } = getSelectedContext();
    if (!note) {
      const nextDotted = !st.activeDotted;
      const updated = store.setState({
        activeDotted: nextDotted,
        ...(nextDotted ? { activeTriplet: false } : {})
      }, { markDirty: false });
      syncView(updated);
      return nextDotted;
    }

    const nextDotted = !note.dotted;
    const nextTriplet = nextDotted ? false : Boolean(note.triplet);
    runBeforeMutate('dot');
    pushHistory('dot');
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { dotted: nextDotted, triplet: nextTriplet });
    const nextBarIdx = clampInt(
      getSyncChordEditorBarIdx(nextNotes, idx, st.timeSignature, st.chordEditorBarIdx),
      0,
      MAX_CHORD_BAR_INDEX,
      0
    );
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx,
      activeDotted: nextDotted,
      activeTriplet: nextTriplet,
      chordEditorBarIdx: nextBarIdx,
      ...(nextBarIdx !== st.chordEditorBarIdx ? { chordEditorSlotIdx: 0 } : {})
    });
    if (nextBarIdx !== lastSyncedBarIdx) {
      syncPickerFromSlot(updated);
    }
    syncView(updated);
    notifyMutated('dot', { noteIdx: idx });
    return nextDotted;
  };

  const toggleTriplet = () => {
    const { st, notes, idx, note } = getSelectedContext();
    if (!note) {
      const nextTriplet = !st.activeTriplet;
      const updated = store.setState({
        activeTriplet: nextTriplet,
        ...(nextTriplet ? { activeDotted: false } : {})
      }, { markDirty: false });
      syncView(updated);
      return nextTriplet;
    }

    const nextTriplet = !note.triplet;
    const nextDotted = nextTriplet ? false : Boolean(note.dotted);
    runBeforeMutate('triplet');
    pushHistory('triplet');
    const nextNotes = notes.slice();
    const toggled = toggleNoteTriplet(note, nextTriplet);
    nextNotes[idx] = updateNoteEvent(toggled, { dotted: nextDotted, triplet: nextTriplet });
    const nextBarIdx = clampInt(
      getSyncChordEditorBarIdx(nextNotes, idx, st.timeSignature, st.chordEditorBarIdx),
      0,
      MAX_CHORD_BAR_INDEX,
      0
    );
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx,
      activeTriplet: nextTriplet,
      activeDotted: nextDotted,
      chordEditorBarIdx: nextBarIdx,
      ...(nextBarIdx !== st.chordEditorBarIdx ? { chordEditorSlotIdx: 0 } : {})
    });
    if (nextBarIdx !== lastSyncedBarIdx) {
      syncPickerFromSlot(updated);
    }
    syncView(updated);
    notifyMutated('triplet', { noteIdx: idx });
    return nextTriplet;
  };

  const toggleRest = () => {
    const { st, notes, idx, note } = getSelectedContext();
    if (!note) {
      const nextRestMode = !st.activeRestMode;
      const updated = store.setState({ activeRestMode: nextRestMode }, { markDirty: false });
      syncView(updated);
      return nextRestMode;
    }

    runBeforeMutate('rest');
    pushHistory('rest');
    const nextNotes = notes.slice();
    nextNotes[idx] = toggleNoteRest(note, lastPitchMidi);
    sanitizeAdjacentTies(nextNotes, idx - 1, idx);
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    if (!updated.scoreNotes[idx].isRest) {
      lastPitchMidi = updated.scoreNotes[idx].midi;
      previewNote(lastPitchMidi);
    }
    syncView(updated);
    notifyMutated('rest', { noteIdx: idx });
    return Boolean(updated.scoreNotes[idx].isRest);
  };

  const toggleTie = () => {
    const { notes, idx, note } = getSelectedContext();
    if (!note || note.isRest) return false;
    runBeforeMutate('tie');
    pushHistory('tie');
    const nextTie = !note.tieToNext;
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { tieToNext: nextTie });
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    syncView(updated);
    notifyMutated('tie', { noteIdx: idx });
    return nextTie;
  };

  const applyAccidental = (kind) => {
    const { st, notes, idx, note } = getSelectedContext();
    if (!note || note.isRest) return false;
    const ks = getKeySignature(st.transposeSemitones || 0);
    const res = computeRespelledNote(note, kind, ks);
    if (res.blocked) {
      toast(dict.toasts.transposeBlocked || dict.errors.range_limit, 'warning');
      return false;
    }
    if (!res.changed) return false;

    runBeforeMutate('accidental');
    pushHistory('accidental');
    const nextNotes = notes.slice();
    nextNotes[idx] = res.note;
    sanitizeAdjacentTies(nextNotes, idx - 1, idx);
    lastPitchMidi = res.note.midi;
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    previewNote(res.note.midi);
    syncView(updated);
    notifyMutated('accidental', { noteIdx: idx });
    return true;
  };

  const stepPitch = (delta) => {
    const step = Math.round(Number(delta) || 0);
    if (step === 0) return false;
    const { notes, idx, note } = getSelectedContext();
    if (!note || note.isRest) return false;
    const nextMidi = note.midi + step;
    if (nextMidi < MIDI_MIN || nextMidi > MIDI_MAX) {
      toast(dict.toasts.transposeBlocked || dict.errors.range_limit, 'warning');
      return false;
    }

    runBeforeMutate('pitch');
    pushHistory('pitch');
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { midi: nextMidi });
    sanitizeAdjacentTies(nextNotes, idx - 1, idx);
    lastPitchMidi = nextMidi;
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    previewNote(nextMidi);
    syncView(updated);
    notifyMutated('pitch', { noteIdx: idx, midi: nextMidi });
    return true;
  };

  const stepOctave = (delta) => {
    const octs = Math.round(Number(delta) || 0);
    if (octs === 0) return false;
    return stepPitch(octs * 12);
  };

  const toggleRepeatStart = () => {
    const { notes, idx, note } = getSelectedContext();
    if (!note) return false;
    runBeforeMutate('repeat_start');
    pushHistory('repeat_start');
    const nextFlag = !note.repeatStart;
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { repeatStart: nextFlag });
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    syncView(updated);
    notifyMutated('repeat_start', { noteIdx: idx });
    return nextFlag;
  };

  const toggleRepeatEnd = () => {
    const { notes, idx, note } = getSelectedContext();
    if (!note) return false;
    runBeforeMutate('repeat_end');
    pushHistory('repeat_end');
    const nextFlag = !note.repeatEnd;
    const nextNotes = notes.slice();
    nextNotes[idx] = updateNoteEvent(note, { repeatEnd: nextFlag });
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: idx
    });
    syncView(updated);
    notifyMutated('repeat_end', { noteIdx: idx });
    return nextFlag;
  };

  const insertAt = (targetIdx, midiOverride = undefined, isRestOverride = undefined, reason = 'insert') => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const safeIdx = clampInt(targetIdx, 0, notes.length, notes.length);
    const refNote = notes[Math.min(safeIdx, notes.length - 1)] || null;
    const defaultMidi = midiOverride !== undefined
      ? midiOverride
      : (refNote && !refNote.isRest ? refNote.midi : findLastPitchedMidi(notes, lastPitchMidi));
    const newNote = createNoteFromDeck(st, defaultMidi, isRestOverride);

    runBeforeMutate(reason);
    pushHistory(reason);
    const nextNotes = notes.slice();
    nextNotes.splice(safeIdx, 0, newNote);
    sanitizeAdjacentTies(nextNotes, safeIdx - 1, safeIdx + 1);
    const nextBarIdx = clampInt(
      getSyncChordEditorBarIdx(nextNotes, safeIdx, st.timeSignature, st.chordEditorBarIdx),
      0,
      MAX_CHORD_BAR_INDEX,
      0
    );
    const updated = store.setState({
      scoreNotes: nextNotes,
      selectedNoteIdx: safeIdx,
      chordEditorBarIdx: nextBarIdx,
      ...(nextBarIdx !== st.chordEditorBarIdx ? { chordEditorSlotIdx: 0 } : {})
    });
    if (nextBarIdx !== lastSyncedBarIdx) {
      syncPickerFromSlot(updated);
    }
    if (!newNote.isRest) {
      previewNote(newNote.midi);
    }
    syncView(updated);
    notifyMutated(reason, { noteIdx: safeIdx });
    return safeIdx;
  };

  const insertBefore = (customOptions = {}) => {
    const { idx, note } = getSelectedContext();
    if (!note) return -1;
    const cfg = isPlainObject(customOptions) ? customOptions : {};
    const midi = cfg.midi !== undefined ? cfg.midi : (note.isRest ? lastPitchMidi : note.midi);
    return insertAt(idx, midi, cfg.isRest, 'insert_before');
  };

  const insertAfter = (customOptions = {}) => {
    const { idx, note } = getSelectedContext();
    if (!note) return -1;
    const cfg = isPlainObject(customOptions) ? customOptions : {};
    const midi = cfg.midi !== undefined ? cfg.midi : (note.isRest ? lastPitchMidi : note.midi);
    return insertAt(idx + 1, midi, cfg.isRest, 'insert_after');
  };

  const appendNote = (customOptions = {}) => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const cfg = isPlainObject(customOptions) ? customOptions : {};
    const midi = cfg.midi !== undefined
      ? cfg.midi
      : findLastPitchedMidi(notes, lastPitchMidi);
    return insertAt(notes.length, midi, cfg.isRest, 'append');
  };

  const addNoteAtStaffTap = (tapInfo = {}) => {
    const info = isPlainObject(tapInfo) ? tapInfo : {};
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const midi = Number.isFinite(Number(info.midi))
      ? clampMidi(info.midi, MIDI_MIN, MIDI_MAX)
      : findLastPitchedMidi(notes, lastPitchMidi);
    return appendNote({ midi, isRest: Boolean(st.activeRestMode) });
  };

  const deleteNote = (explicitIdx = undefined) => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const idx = explicitIdx !== undefined ? Math.floor(Number(explicitIdx)) : st.selectedNoteIdx;
    if (!Number.isInteger(idx) || idx < 0 || idx >= notes.length) return false;

    runBeforeMutate('delete');
    pushHistory('delete');
    const nextNotes = notes.slice();
    nextNotes.splice(idx, 1);
    sanitizeAdjacentTies(nextNotes, idx - 1, idx);

    const nextSel = nextNotes.length === 0 ? -1 : Math.min(idx, nextNotes.length - 1);
    const maxBar = Math.max(0, getBarCount(nextNotes, st.measureChords, st.timeSignature, st.emptyBars) - 1);
    const syncedBar = getSyncChordEditorBarIdx(nextNotes, nextSel, st.timeSignature, 0);
    const nextBarIdx = clampInt(syncedBar, 0, Math.min(MAX_CHORD_BAR_INDEX, maxBar), 0);

    const patch = {
      scoreNotes: nextNotes,
      selectedNoteIdx: nextSel,
      chordEditorBarIdx: nextBarIdx,
      ...(nextBarIdx !== st.chordEditorBarIdx ? { chordEditorSlotIdx: 0 } : {})
    };
    if (nextSel >= 0) {
      const selNote = nextNotes[nextSel];
      patch.activeDuration = selNote.baseBeats;
      patch.activeDotted = Boolean(selNote.dotted);
      patch.activeTriplet = Boolean(selNote.triplet);
      if (!selNote.isRest) {
        lastPitchMidi = clampMidi(selNote.midi, MIDI_MIN, MIDI_MAX);
      }
    }

    const updated = store.setState(patch);
    if (nextBarIdx !== lastSyncedBarIdx || updated.chordEditorSlotIdx !== lastSyncedSlotIdx) {
      syncPickerFromSlot(updated);
    }
    syncView(updated);
    notifyMutated('delete', { noteIdx: idx, nextSelectedIdx: nextSel });
    return true;
  };

  const commitRestoredHistory = (direction) => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const maxBar = Math.max(0, getBarCount(notes, st.measureChords, st.timeSignature, st.emptyBars) - 1);
    const syncedBar = getSyncChordEditorBarIdx(notes, st.selectedNoteIdx, st.timeSignature, st.chordEditorBarIdx);
    const nextBarIdx = clampInt(syncedBar, 0, Math.min(MAX_CHORD_BAR_INDEX, maxBar), 0);
    const ts = getTimeSignature(st.timeSignature);
    const nextSlotIdx = clampInt(st.chordEditorSlotIdx, 0, Math.max(0, ts.beats - 1), 0);
    let updated = st;
    if (nextBarIdx !== st.chordEditorBarIdx || nextSlotIdx !== st.chordEditorSlotIdx) {
      updated = store.setState({
        chordEditorBarIdx: nextBarIdx,
        chordEditorSlotIdx: nextSlotIdx
      }, { markDirty: false });
    }
    if (notes.length > 0) {
      lastPitchMidi = findLastPitchedMidi(notes, lastPitchMidi);
    }
    syncPickerFromSlot(updated, true);
    syncView(updated);
    notifyMutated(direction);
  };

  const undoAction = () => {
    if (!history || typeof history.undo !== 'function') return false;
    runBeforeMutate('undo');
    const restored = history.undo();
    if (!restored) {
      toast(dict.toasts.nothingToUndo, 'info');
      return false;
    }
    commitRestoredHistory('undo');
    toast(dict.toasts.undoDone, 'info');
    return true;
  };

  const redoAction = () => {
    if (!history || typeof history.redo !== 'function') return false;
    runBeforeMutate('redo');
    const restored = history.redo();
    if (!restored) {
      toast(dict.toasts.nothingToRedo, 'info');
      return false;
    }
    commitRestoredHistory('redo');
    toast(dict.toasts.redoDone, 'info');
    return true;
  };

  const setChordTarget = (barIdx, slotIdx = 0, targetOptions = {}) => {
    const st = readState();
    const ts = getTimeSignature(st.timeSignature);
    const nextBarIdx = clampInt(barIdx, 0, MAX_CHORD_BAR_INDEX, 0);
    const nextSlotIdx = clampInt(slotIdx, 0, Math.max(0, ts.beats - 1), 0);
    const patch = {
      chordEditorBarIdx: nextBarIdx,
      chordEditorSlotIdx: nextSlotIdx
    };
    if (targetOptions && targetOptions.open) {
      patch.chordEditorOpen = true;
    }
    const updated = store.setState(patch, { markDirty: false });
    syncPickerFromSlot(updated, true);
    syncView(updated);
    notifyMutated('chord_target', { barIdx: nextBarIdx, slotIdx: nextSlotIdx });
    return { barIdx: nextBarIdx, slotIdx: nextSlotIdx };
  };

  const toggleChordEditor = (forceValue = undefined) => {
    const st = readState();
    const nextOpen = typeof forceValue === 'boolean' ? forceValue : !st.chordEditorOpen;
    const patch = { chordEditorOpen: nextOpen };
    if (nextOpen && st.selectedNoteIdx >= 0 && Array.isArray(st.scoreNotes) && st.scoreNotes.length > 0) {
      const targetBar = clampInt(
        getSyncChordEditorBarIdx(st.scoreNotes, st.selectedNoteIdx, st.timeSignature, st.chordEditorBarIdx),
        0,
        MAX_CHORD_BAR_INDEX,
        0
      );
      if (targetBar !== st.chordEditorBarIdx) {
        patch.chordEditorBarIdx = targetBar;
        patch.chordEditorSlotIdx = 0;
      }
    }
    const updated = store.setState(patch, { markDirty: false });
    if (nextOpen) {
      syncPickerFromSlot(updated, true);
    }
    syncView(updated);
    notifyMutated('chord_editor_toggle', { open: nextOpen });
    return nextOpen;
  };

  const closeChordEditor = () => toggleChordEditor(false);

  const prevChordBar = () => {
    const st = readState();
    if (st.chordEditorBarIdx <= 0) return 0;
    return setChordTarget(st.chordEditorBarIdx - 1, 0).barIdx;
  };

  const nextChordBar = () => {
    const st = readState();
    if (st.chordEditorBarIdx >= MAX_CHORD_BAR_INDEX) return MAX_CHORD_BAR_INDEX;
    return setChordTarget(st.chordEditorBarIdx + 1, 0).barIdx;
  };

  const selectChordSlot = (slotIdx) => {
    const st = readState();
    return setChordTarget(st.chordEditorBarIdx, slotIdx).slotIdx;
  };

  const applyChordSymbolToSlot = (symbol, barIdxOverride = undefined, slotIdxOverride = undefined) => {
    const st = readState();
    const ts = getTimeSignature(st.timeSignature);
    const barIdx = clampInt(
      barIdxOverride !== undefined ? barIdxOverride : st.chordEditorBarIdx,
      0,
      MAX_CHORD_BAR_INDEX,
      0
    );
    const slotIdx = clampInt(
      slotIdxOverride !== undefined ? slotIdxOverride : st.chordEditorSlotIdx,
      0,
      Math.max(0, ts.beats - 1),
      0
    );
    const cleanSymbol = typeof symbol === 'string' && symbol.trim() ? symbol.trim() : null;
    const prevSymbol = getChordSlot(st.measureChords, barIdx, slotIdx, ts.id);

    if (cleanSymbol === prevSymbol) {
      if (cleanSymbol) {
        previewChord(cleanSymbol);
      }
      syncView(st);
      return cleanSymbol;
    }

    runBeforeMutate('chord_change');
    pushHistory('chord_change');
    const nextChords = setChordSlot(st.measureChords, barIdx, slotIdx, cleanSymbol, ts.id);
    const updated = store.setState({
      measureChords: nextChords,
      chordEditorBarIdx: barIdx,
      chordEditorSlotIdx: slotIdx
    });
    if (cleanSymbol) {
      previewChord(cleanSymbol);
    }
    syncView(updated);
    notifyMutated('chord_change', { barIdx, slotIdx, symbol: cleanSymbol });
    return cleanSymbol;
  };

  const selectChordRoot = (rootPc) => {
    const numeric = Number(rootPc);
    if (!Number.isFinite(numeric)) return '';
    const st = readState();
    const nextRoot = normalizePitchClass(numeric);
    const prevRoot = st.chordPickerRootPc;
    if (prevRoot !== nextRoot) {
      pickerBassPc = null;
    }
    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const symbol = formatChordSymbol(nextRoot, pickerQualityId, pickerBassPc, { preferFlat });
    store.setState({ chordPickerRootPc: nextRoot }, { markDirty: false });
    return applyChordSymbolToSlot(symbol);
  };

  const selectChordQuality = (qualityId) => {
    if (typeof qualityId !== 'string' || !qualityId.trim()) return '';
    const st = readState();
    pickerQualityId = qualityId.trim();

    let rootPc = st.chordPickerRootPc;
    if (rootPc === null || rootPc === undefined) {
      const existing = getChordSlot(
        st.measureChords,
        st.chordEditorBarIdx,
        st.chordEditorSlotIdx,
        st.timeSignature
      );
      const parsed = existing ? parseChordSymbol(existing, { strict: false }) : null;
      rootPc = parsed ? parsed.rootPc : normalizePitchClass(st.transposeSemitones || 0);
      store.setState({ chordPickerRootPc: rootPc }, { markDirty: false });
    }

    if (pickerBassPc !== null && normalizePitchClass(pickerBassPc) === normalizePitchClass(rootPc)) {
      pickerBassPc = null;
    }

    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const symbol = formatChordSymbol(rootPc, pickerQualityId, pickerBassPc, { preferFlat });
    return applyChordSymbolToSlot(symbol);
  };

  const selectChordBass = (bassPc) => {
    const st = readState();
    const normalizedBass = (bassPc === null || bassPc === undefined || bassPc === '' || bassPc === 'none')
      ? null
      : (Number.isFinite(Number(bassPc)) ? normalizePitchClass(bassPc) : null);
    let rootPc = st.chordPickerRootPc;
    if (rootPc === null || rootPc === undefined) {
      const existing = getChordSlot(
        st.measureChords,
        st.chordEditorBarIdx,
        st.chordEditorSlotIdx,
        st.timeSignature
      );
      const parsed = existing ? parseChordSymbol(existing, { strict: false }) : null;
      if (!parsed) {
        pickerBassPc = null;
        syncView(st);
        return '';
      }
      rootPc = parsed.rootPc;
      pickerQualityId = parsed.qualityId || DEFAULT_CHORD_QUALITY.id;
      store.setState({ chordPickerRootPc: rootPc }, { markDirty: false });
    }

    pickerBassPc = normalizedBass !== null && normalizedBass !== normalizePitchClass(rootPc)
      ? normalizedBass
      : null;
    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const symbol = formatChordSymbol(rootPc, pickerQualityId, pickerBassPc, { preferFlat });
    return applyChordSymbolToSlot(symbol);
  };

  const selectDiatonicChord = (symbol) => {
    if (typeof symbol !== 'string' || !symbol.trim()) return '';
    const clean = symbol.trim();
    const parsed = parseChordSymbol(clean, { strict: false });
    if (parsed) {
      pickerQualityId = parsed.qualityId || DEFAULT_CHORD_QUALITY.id;
      pickerBassPc = parsed.bassPc !== null ? parsed.bassPc : null;
      store.setState({ chordPickerRootPc: parsed.rootPc }, { markDirty: false });
    }
    return applyChordSymbolToSlot(clean);
  };

  const toggleChordExpanded = () => {
    const st = readState();
    const nextExpanded = !st.chordPickerExpanded;
    const updated = store.setState({ chordPickerExpanded: nextExpanded }, { markDirty: false });
    syncView(updated);
    return nextExpanded;
  };

  const clearCurrentChordSlot = () => {
    const st = readState();
    const existing = getChordSlot(
      st.measureChords,
      st.chordEditorBarIdx,
      st.chordEditorSlotIdx,
      st.timeSignature
    );
    if (!existing) {
      pickerQualityId = DEFAULT_CHORD_QUALITY.id;
      pickerBassPc = null;
      if (st.chordPickerRootPc !== null) {
        store.setState({ chordPickerRootPc: null }, { markDirty: false });
      }
      syncView(readState());
      return false;
    }

    runBeforeMutate('chord_clear_slot');
    pushHistory('chord_clear_slot');
    const nextChords = setChordSlot(
      st.measureChords,
      st.chordEditorBarIdx,
      st.chordEditorSlotIdx,
      null,
      st.timeSignature
    );
    pickerQualityId = DEFAULT_CHORD_QUALITY.id;
    pickerBassPc = null;
    const updated = store.setState({
      measureChords: nextChords,
      chordPickerRootPc: null
    });
    syncView(updated);
    notifyMutated('chord_clear_slot', {
      barIdx: st.chordEditorBarIdx,
      slotIdx: st.chordEditorSlotIdx
    });
    toast(dict.toasts.chordCleared, 'info');
    return true;
  };

  const clearCurrentBarChords = () => {
    const st = readState();
    const slots = getMeasureChordSlots(st.measureChords, st.chordEditorBarIdx, st.timeSignature);
    if (!slots.some((item) => item !== null)) {
      return false;
    }

    runBeforeMutate('chord_clear_bar');
    pushHistory('chord_clear_bar');
    const nextChords = clearMeasureChords(
      st.measureChords,
      st.chordEditorBarIdx,
      st.timeSignature
    );
    pickerQualityId = DEFAULT_CHORD_QUALITY.id;
    pickerBassPc = null;
    const updated = store.setState({
      measureChords: nextChords,
      chordPickerRootPc: null
    });
    syncView(updated);
    notifyMutated('chord_clear_bar', { barIdx: st.chordEditorBarIdx });
    toast(dict.toasts.barChordsCleared, 'info');
    return true;
  };

  const autoSuggestChords = () => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const hasPitched = notes.some((note) => note && !note.isRest);
    if (!hasPitched) {
      toast(dict.errors.no_notes, 'warning');
      return null;
    }

    const ks = getKeySignature(st.transposeSemitones || 0);
    const preferFlat = typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat';
    const result = suggestChordsHMM(notes, {
      timeSignature: st.timeSignature,
      bpm: st.bpm,
      keySemitones: normalizePitchClass(st.transposeSemitones || 0),
      preferFlat,
      repeatChordEachBar: true
    });

    if (!result || !result.measureChords || result.barCount <= 0) {
      toast(dict.errors.no_notes, 'warning');
      return null;
    }

    runBeforeMutate('chord_auto_suggest');
    pushHistory('chord_auto_suggest');
    const updated = store.setState({ measureChords: result.measureChords });
    syncPickerFromSlot(updated, true);
    syncView(updated);
    notifyMutated('chord_auto_suggest', { barCount: result.barCount });
    toast(dict.toasts.harmonySuggested(result.key ? result.key.name : ks.name, result.barCount), 'success');
    return result;
  };

  const handleStoreChange = (snapshot, changedKeys) => {
    if (disposed || !Array.isArray(changedKeys) || changedKeys.length === 0) return;
    if (
      changedKeys.includes('chordEditorBarIdx') ||
      changedKeys.includes('chordEditorSlotIdx') ||
      changedKeys.includes('measureChords') ||
      changedKeys.includes('timeSignature')
    ) {
      if (snapshot.chordEditorBarIdx !== lastSyncedBarIdx || snapshot.chordEditorSlotIdx !== lastSyncedSlotIdx) {
        syncPickerFromSlot(snapshot);
      }
    }
    syncView(snapshot);
  };

  const connectStore = () => {
    if (typeof unsubStore === 'function') {
      safeInvoke(unsubStore);
      unsubStore = null;
    }
    if (!store) return;
    if (typeof store.subscribeKeys === 'function') {
      unsubStore = store.subscribeKeys(WATCHED_STORE_KEYS, handleStoreChange);
    } else if (typeof store.subscribe === 'function') {
      unsubStore = store.subscribe(handleStoreChange);
    }
  };

  const handleShortcut = (event) => {
    if (disposed || !event || event.defaultPrevented) return false;
    if (isEditableTarget(event.target)) return false;

    const key = typeof event.key === 'string' ? event.key : '';
    const lower = key.toLowerCase();
    const hasMod = Boolean(event.ctrlKey || event.metaKey);
    const prevent = () => {
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    };

    if (hasMod && !event.altKey) {
      if (lower === 'z' && !event.shiftKey) {
        prevent();
        return undoAction();
      }
      if ((lower === 'z' && event.shiftKey) || lower === 'y') {
        prevent();
        return redoAction();
      }
      return false;
    }

    if (event.altKey) return false;

    const st = readState();

    if (key === 'ArrowUp' && st.selectedNoteIdx >= 0) {
      prevent();
      return event.shiftKey ? stepOctave(1) : stepPitch(1);
    }
    if (key === 'ArrowDown' && st.selectedNoteIdx >= 0) {
      prevent();
      return event.shiftKey ? stepOctave(-1) : stepPitch(-1);
    }
    if ((key === 'Delete' || key === 'Backspace') && st.selectedNoteIdx >= 0) {
      prevent();
      return deleteNote();
    }
    if (key === 'ArrowLeft' && Array.isArray(st.scoreNotes) && st.scoreNotes.length > 0) {
      prevent();
      const nextIdx = st.selectedNoteIdx < 0
        ? st.scoreNotes.length - 1
        : Math.max(0, st.selectedNoteIdx - 1);
      selectNote(nextIdx, { preview: true });
      return true;
    }
    if (key === 'ArrowRight' && Array.isArray(st.scoreNotes) && st.scoreNotes.length > 0) {
      prevent();
      const nextIdx = st.selectedNoteIdx < 0
        ? 0
        : Math.min(st.scoreNotes.length - 1, st.selectedNoteIdx + 1);
      selectNote(nextIdx, { preview: true });
      return true;
    }
    if (key === 'Escape') {
      if (st.chordEditorOpen) {
        prevent();
        closeChordEditor();
        return true;
      }
      if (st.selectedNoteIdx >= 0) {
        prevent();
        selectNote(-1);
        return true;
      }
    }
    return false;
  };

  const getViewCallbacks = () => ({
    onSelectDuration: selectDuration,
    onToggleDot: toggleDot,
    onToggleTriplet: toggleTriplet,
    onToggleRest: toggleRest,
    onToggleTie: toggleTie,
    onAccidental: applyAccidental,
    onPitchStep: stepPitch,
    onOctaveStep: stepOctave,
    onInsertBefore: () => insertBefore(),
    onInsertAfter: () => insertAfter(),
    onAppendNote: () => appendNote(),
    onDeleteNote: () => deleteNote(),
    onToggleRepeatStart: toggleRepeatStart,
    onToggleRepeatEnd: toggleRepeatEnd,
    onUndo: undoAction,
    onRedo: redoAction,
    onToggleChordEditor: toggleChordEditor,
    onChordPrevBar: prevChordBar,
    onChordNextBar: nextChordBar,
    onChordSelectSlot: selectChordSlot,
    onChordSelectRoot: selectChordRoot,
    onChordSelectQuality: selectChordQuality,
    onChordSelectBass: selectChordBass,
    onChordSelectDiatonic: selectDiatonicChord,
    onChordToggleExpanded: toggleChordExpanded,
    onChordPreview: () => previewChord(),
    onChordAutoSuggest: autoSuggestChords,
    onChordClearSlot: clearCurrentChordSlot,
    onChordClearBar: clearCurrentBarChords,
    onChordClose: closeChordEditor
  });

  const attachView = (nextView) => {
    view = nextView || null;
    if (view && typeof view.setCallbacks === 'function') {
      view.setCallbacks(getViewCallbacks());
    }
    const st = readState();
    syncPickerFromSlot(st);
    syncView(st);
    connectStore();
  };

  const detachView = () => {
    if (typeof unsubStore === 'function') {
      safeInvoke(unsubStore);
      unsubStore = null;
    }
    view = null;
  };

  const setDict = (nextDict) => {
    dict = normalizeDict(nextDict);
    syncView();
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'showToast')) {
      notifyToast = typeof nextCallbacks.showToast === 'function' ? nextCallbacks.showToast : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onScoreChange')) {
      onScoreChange = typeof nextCallbacks.onScoreChange === 'function' ? nextCallbacks.onScoreChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onRenderRequest')) {
      onRenderRequest = typeof nextCallbacks.onRenderRequest === 'function' ? nextCallbacks.onRenderRequest : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onBeforeMutate')) {
      onBeforeMutate = typeof nextCallbacks.onBeforeMutate === 'function' ? nextCallbacks.onBeforeMutate : null;
    }
  };

  const setPreviewAudio = (enabled) => {
    previewAudio = Boolean(enabled);
    return previewAudio;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachView();
    notifyToast = null;
    onScoreChange = null;
    onRenderRequest = null;
    onBeforeMutate = null;
  };

  if (view) {
    attachView(view);
  } else {
    const st = readState();
    syncPickerFromSlot(st);
  }

  return Object.freeze({
    attachView,
    detachView,
    getViewCallbacks,
    setDict,
    setCallbacks,
    setPreviewAudio,
    syncView,
    getChordEditorViewData: buildChordEditorViewData,
    getStaffMetaData: buildStaffMetaData,
    selectNote,
    selectDuration,
    toggleDot,
    toggleTriplet,
    toggleRest,
    toggleTie,
    applyAccidental,
    stepPitch,
    stepOctave,
    toggleRepeatStart,
    toggleRepeatEnd,
    insertBefore,
    insertAfter,
    appendNote,
    addNoteAtStaffTap,
    deleteNote,
    undo: undoAction,
    redo: redoAction,
    setChordTarget,
    toggleChordEditor,
    closeChordEditor,
    prevChordBar,
    nextChordBar,
    selectChordSlot,
    selectChordRoot,
    selectChordQuality,
    selectChordBass,
    selectDiatonicChord,
    toggleChordExpanded,
    previewChord,
    autoSuggestChords,
    clearCurrentChordSlot,
    clearCurrentBarChords,
    handleShortcut,
    dispose
  });
}

export const editDeckController = createEditDeckController();

export default createEditDeckController;
