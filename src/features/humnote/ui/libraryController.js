import { MAX_TITLE_LENGTH } from '../../../shared/core/constants.js';
import {
  confirmDialog as defaultConfirmDialog,
  promptDialog as defaultPromptDialog
} from '../../../shared/ui/domHelpers.js';
import {
  DEMO_SONG_IDS,
  createDemoSongPayload,
  getDemoSongList
} from '../data/demoSongs.js';
import {
  VALID_LIBRARY_SORTS,
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import { historyManager as defaultHistory } from '../state/history.js';
import {
  createRawHumPlayer,
  rawHumPlayer as defaultHumPlayer
} from '../audio/rawHumPlayer.js';
import { scorePlayback as defaultPlayback } from '../audio/scorePlayback.js';
import {
  downloadLibraryBackup,
  downloadScoreBackup,
  importLibraryBackup
} from '../export/jsonBackup.js';
import { draftStorage as defaultDraft } from '../storage/draftStorage.js';
import {
  generateScoreId,
  libraryDb as defaultDb
} from '../storage/libraryDb.js';
import { ko } from '../i18n/ko.js';

const WATCHED_STORE_KEYS = Object.freeze([
  'savedScores',
  'activeScoreId',
  'isDirty',
  'librarySearchQuery',
  'librarySortBy',
  'libraryLoading'
]);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch {
    return undefined;
  }
};

const isViewMounted = (view) => {
  if (!view) return false;
  if (typeof view.isMounted === 'function') {
    return Boolean(view.isMounted());
  }
  return true;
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

const hasScoreContent = (state) => {
  if (!isPlainObject(state)) return false;
  if (Array.isArray(state.scoreNotes) && state.scoreNotes.length > 0) return true;
  if (countChordsInMap(state.measureChords) > 0) return true;
  return false;
};

const normalizeDict = (rawDict) => {
  const src = isPlainObject(rawDict) ? rawDict : {};
  const srcLib = isPlainObject(src.library) ? src.library : {};
  const srcDialogs = isPlainObject(src.dialogs) ? src.dialogs : {};
  const srcToasts = isPlainObject(src.toasts) ? src.toasts : {};
  const srcWarnings = isPlainObject(src.warnings) ? src.warnings : {};
  const srcErrors = isPlainObject(src.errors) ? src.errors : {};
  return {
    ...ko,
    ...src,
    library: {
      ...ko.library,
      ...srcLib,
      demoSongs: {
        ...ko.library.demoSongs,
        ...(isPlainObject(srcLib.demoSongs) ? srcLib.demoSongs : {})
      }
    },
    dialogs: {
      ...ko.dialogs,
      ...srcDialogs
    },
    toasts: {
      ...ko.toasts,
      ...srcToasts
    },
    warnings: {
      ...ko.warnings,
      ...srcWarnings
    },
    errors: {
      ...ko.errors,
      ...srcErrors
    }
  };
};

const getErrorMessage = (reason, dict) => {
  if (typeof reason === 'string' && dict.errors && Object.prototype.hasOwnProperty.call(dict.errors, reason)) {
    return dict.errors[reason];
  }
  return dict.errors.write_failed || 'Error';
};

const resolveAudioPayloadFromPlayer = (player) => {
  if (!player) return null;
  if (typeof player.hasSource === 'function' && !player.hasSource()) {
    return null;
  }
  const info = typeof player.getSourceInfo === 'function' ? player.getSourceInfo() : null;
  const blob = typeof player.getBlob === 'function' ? player.getBlob() : null;
  if (blob) {
    return {
      audio: blob,
      audioSampleRate: info && Number.isFinite(Number(info.sampleRate)) ? Number(info.sampleRate) : undefined,
      audioMimeType: (info && info.mimeType) || blob.type || undefined,
      audioDurationSec: info && Number.isFinite(Number(info.durationSec)) ? Number(info.durationSec) : undefined
    };
  }
  const pcmData = typeof player.getPcm === 'function' ? player.getPcm() : null;
  if (pcmData && pcmData.pcm && pcmData.pcm.length > 0) {
    return {
      audio: pcmData.pcm,
      audioSampleRate: pcmData.sampleRate,
      audioMimeType: 'audio/wav',
      audioDurationSec: pcmData.sampleRate > 0 ? pcmData.pcm.length / pcmData.sampleRate : undefined
    };
  }
  return null;
};

export function createLibraryController(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const store = opts.store || defaultStore;
  const history = opts.history || defaultHistory;
  const db = opts.db || defaultDb;
  const draft = opts.draft || defaultDraft;
  const humPlayer = opts.humPlayer !== undefined ? opts.humPlayer : defaultHumPlayer;
  const playback = opts.playback !== undefined ? opts.playback : defaultPlayback;
  const ownsPreviewPlayer = !opts.audioPlayer;
  const previewPlayer = opts.audioPlayer || createRawHumPlayer({ store: null });
  const confirmFn = typeof opts.confirm === 'function' ? opts.confirm : defaultConfirmDialog;
  const promptFn = typeof opts.prompt === 'function' ? opts.prompt : defaultPromptDialog;

  let view = opts.view || null;
  let dict = normalizeDict(opts.dict || opts.initialDict);
  let notifyToast = typeof opts.showToast === 'function' ? opts.showToast : null;
  let onScoreLoaded = typeof opts.onScoreLoaded === 'function' ? opts.onScoreLoaded : null;
  let onScoreSaved = typeof opts.onScoreSaved === 'function' ? opts.onScoreSaved : null;
  let onScoreCleared = typeof opts.onScoreCleared === 'function' ? opts.onScoreCleared : null;
  let onRequestSubView = typeof opts.onRequestSubView === 'function' ? opts.onRequestSubView : null;
  let onBeforeChange = typeof opts.onBeforeChange === 'function' ? opts.onBeforeChange : null;
  let onLibraryChange = typeof opts.onLibraryChange === 'function' ? opts.onLibraryChange : null;

  let playingAudioScoreId = null;
  let hasPendingAudio = false;
  let demoCursor = 0;
  let fallbackNotified = false;
  let refreshSeq = 0;
  let audioToggleSeq = 0;
  let lastStats = {
    scoreCount: 0,
    audioCount: 0,
    totalAudioBytes: 0,
    usingFallback: false
  };
  let unsubStore = null;
  let disposed = false;

  const readState = () => (
    store && typeof store.getState === 'function' ? store.getState() : {}
  );

  const toast = (message, variant = 'info') => {
    if (!message || typeof notifyToast !== 'function') return;
    safeInvoke(notifyToast, message, { variant });
  };

  const runWithoutDraftAutoSave = (fn) => {
    if (draft && typeof draft.runWithoutAutoSave === 'function') {
      return draft.runWithoutAutoSave(fn);
    }
    return fn();
  };

  const saveDraftSilently = (force = false) => {
    if (draft && typeof draft.saveNow === 'function') {
      safeInvoke(() => draft.saveNow(undefined, { silent: true, force }));
    }
  };

  const clearDraftSilently = () => {
    if (draft && typeof draft.clear === 'function') {
      safeInvoke(() => draft.clear({ silent: true }));
    }
  };

  const setPlayingAudioId = (scoreId) => {
    playingAudioScoreId = typeof scoreId === 'string' && scoreId.trim() ? scoreId.trim() : null;
    if (!disposed && isViewMounted(view) && typeof view.setPlayingAudioId === 'function') {
      view.setPlayingAudioId(playingAudioScoreId);
    }
  };

  const stopPreviewAudio = () => {
    audioToggleSeq += 1;
    if (previewPlayer && typeof previewPlayer.stop === 'function') {
      safeInvoke(() => previewPlayer.stop('library_stop'));
    }
    setPlayingAudioId(null);
  };

  const stopActiveAudios = () => {
    stopPreviewAudio();
    if (playback && typeof playback.stop === 'function') {
      safeInvoke(() => playback.stop('library_action'));
    }
    if (humPlayer && typeof humPlayer.stop === 'function') {
      safeInvoke(() => humPlayer.stop('library_action'));
    }
  };

  if (previewPlayer && typeof previewPlayer.setCallbacks === 'function') {
    previewPlayer.setCallbacks({
      onEnded: () => {
        if (!disposed) {
          setPlayingAudioId(null);
        }
      },
      onError: () => {
        if (!disposed) {
          setPlayingAudioId(null);
          toast(dict.toasts.audioLoadFailed, 'error');
        }
      },
      onStateChange: (pState) => {
        if (!disposed && pState && !pState.isPlaying && !pState.isDecoding && playingAudioScoreId !== null) {
          setPlayingAudioId(null);
        }
      }
    });
  }

  const buildViewState = (rawState = undefined) => {
    const st = rawState || readState();
    return {
      savedScores: Array.isArray(st.savedScores) ? st.savedScores : [],
      activeScoreId: st.activeScoreId || null,
      isDirty: Boolean(st.isDirty),
      librarySearchQuery: typeof st.librarySearchQuery === 'string' ? st.librarySearchQuery : '',
      librarySortBy: VALID_LIBRARY_SORTS.includes(st.librarySortBy) ? st.librarySortBy : 'updated_desc',
      libraryLoading: Boolean(st.libraryLoading),
      playingAudioScoreId,
      usingFallback: Boolean(lastStats.usingFallback),
      stats: { ...lastStats },
      demoSongs: getDemoSongList()
    };
  };

  const syncView = (rawState = undefined) => {
    if (disposed || !isViewMounted(view)) return;
    const viewState = buildViewState(rawState);
    if (typeof view.syncState === 'function') {
      view.syncState(viewState);
    }
    if (typeof view.syncStats === 'function') {
      view.syncStats({ ...lastStats });
    }
    if (typeof view.setPlayingAudioId === 'function') {
      view.setPlayingAudioId(playingAudioScoreId);
    }
  };

  const refreshStatsOnly = async (includeEstimate = false) => {
    if (!db || typeof db.getStats !== 'function') return lastStats;
    try {
      const stats = await db.getStats({ includeEstimate });
      if (stats && isPlainObject(stats)) {
        lastStats = {
          scoreCount: Number(stats.scoreCount) || 0,
          audioCount: Number(stats.audioCount) || 0,
          totalAudioBytes: Number(stats.totalAudioBytes) || 0,
          usingFallback: Boolean(stats.usingFallback)
        };
      }
    } catch {}
    return { ...lastStats };
  };

  const refresh = async (refreshOptions = {}) => {
    if (disposed || !db) return [];
    const cfg = isPlainObject(refreshOptions) ? refreshOptions : {};
    const seq = ++refreshSeq;
    const st = readState();

    if (cfg.showLoading !== false && store && typeof store.setState === 'function') {
      store.setState({ libraryLoading: true }, { markDirty: false });
    }

    try {
      const scores = await db.listScores({
        sortBy: st.librarySortBy || 'updated_desc',
        syncStore: true
      });
      const stats = await refreshStatsOnly(cfg.includeEstimate !== false);
      if (disposed || seq !== refreshSeq) return scores;

      if (store && typeof store.setState === 'function') {
        store.setState({ libraryLoading: false }, { markDirty: false });
      }
      if (stats.usingFallback && !fallbackNotified && cfg.silent !== true) {
        fallbackNotified = true;
        toast(dict.errors.idb_open_failed, 'warning');
      }
      syncView();
      safeInvoke(onLibraryChange, { reason: 'refresh', scores, stats });
      return scores;
    } catch (error) {
      if (disposed || seq !== refreshSeq) return [];
      if (store && typeof store.setState === 'function') {
        store.setState({ libraryLoading: false }, { markDirty: false });
      }
      if (cfg.silent !== true) {
        toast(dict.errors.read_failed, 'error');
      }
      syncView();
      return [];
    }
  };

  const init = (initOptions = {}) => refresh({ ...initOptions, showLoading: true });

  const confirmDiscardIfDirty = async () => {
    const st = readState();
    if (!st.isDirty) return true;
    try {
      const ok = await confirmFn(dict.dialogs.confirmUnsavedChanges, {
        title: dict.dialogs.unsavedTitle,
        okText: dict.dialogs.continueOkText,
        cancelText: dict.dialogs.cancelText
      });
      return Boolean(ok);
    } catch {
      return false;
    }
  };

  const setHasPendingAudio = (flag) => {
    hasPendingAudio = Boolean(flag);
    return hasPendingAudio;
  };

  const saveCurrentScore = async (saveOptions = {}) => {
    if (disposed || !db || typeof db.saveScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    const cfg = isPlainObject(saveOptions) ? saveOptions : {};
    const st = readState();
    const scoreData = store && typeof store.getScoreData === 'function'
      ? store.getScoreData()
      : {
        id: st.activeScoreId,
        title: st.scoreTitle,
        composer: st.composer,
        bpm: st.bpm,
        timeSignature: st.timeSignature,
        transposeSemitones: st.transposeSemitones,
        preferFlat: st.preferFlat,
        scaleMode: st.scaleMode,
        notes: st.scoreNotes,
        measureChords: st.measureChords,
        demoId: st.demoId,
        isDemo: st.isDemo
      };

    const isNewScore = Boolean(cfg.saveAs || !st.activeScoreId || st.isDemo);
    const targetId = isNewScore ? generateScoreId('score') : st.activeScoreId;
    let title = normalizeTitle(cfg.title !== undefined ? cfg.title : scoreData.title, '');

    if (!title && cfg.promptIfUntitled !== false && !cfg.silent) {
      let defaultVal = '';
      if (scoreData.isDemo && scoreData.demoId && dict.library.demoSongs[scoreData.demoId]) {
        defaultVal = dict.library.demoSongs[scoreData.demoId].title || '';
      }
      let prompted = null;
      try {
        prompted = await promptFn(dict.dialogs.saveAsMessage, defaultVal, {
          title: dict.dialogs.saveAsTitle,
          placeholder: dict.dialogs.saveAsPlaceholder,
          okText: dict.dialogs.okText,
          cancelText: dict.dialogs.cancelText,
          maxLength: MAX_TITLE_LENGTH
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (prompted === null) {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      title = normalizeTitle(prompted, dict.untitledScore);
    }

    if (!title) {
      title = dict.untitledScore;
    }

    const dbSaveOpts = {
      id: targetId,
      syncStore: true,
      sortBy: st.librarySortBy || 'updated_desc'
    };

    if (Object.prototype.hasOwnProperty.call(cfg, 'audio')) {
      dbSaveOpts.audio = cfg.audio;
      if (cfg.audioSampleRate !== undefined) dbSaveOpts.audioSampleRate = cfg.audioSampleRate;
      if (cfg.audioMimeType !== undefined) dbSaveOpts.audioMimeType = cfg.audioMimeType;
      if (cfg.audioDurationSec !== undefined) dbSaveOpts.audioDurationSec = cfg.audioDurationSec;
    } else if (cfg.includeAudio !== false && (isNewScore || hasPendingAudio || cfg.forceSaveAudio === true)) {
      const audioPayload = resolveAudioPayloadFromPlayer(humPlayer);
      if (audioPayload) {
        Object.assign(dbSaveOpts, audioPayload);
      }
    }

    const payload = {
      ...scoreData,
      id: targetId,
      title,
      isDemo: false
    };

    let res = null;
    try {
      res = await db.saveScore(payload, dbSaveOpts);
    } catch (error) {
      res = { ok: false, reason: 'write_failed', error };
    }

    if (!res || !res.ok) {
      if (!cfg.silent) {
        toast(getErrorMessage(res && res.reason, dict), 'error');
      }
      return res || { ok: false, reason: 'write_failed' };
    }

    hasPendingAudio = false;
    runWithoutDraftAutoSave(() => {
      if (store && typeof store.setState === 'function') {
        store.setState({
          activeScoreId: res.id,
          scoreTitle: title,
          isDemo: false,
          isDirty: false,
          lastSavedAt: res.score ? res.score.updatedAt : Date.now()
        }, { markDirty: false, emitEvents: true });
      }
    });
    if (history && typeof history.markSaved === 'function') {
      history.markSaved();
    }
    saveDraftSilently(true);
    await refreshStatsOnly(false);
    syncView();

    if (!cfg.silent) {
      toast(isNewScore ? dict.toasts.savedNew(title) : dict.toasts.saved(title), 'success');
    }
    safeInvoke(onScoreSaved, { id: res.id, score: res.score, isNew: isNewScore });
    safeInvoke(onLibraryChange, { reason: 'save', id: res.id, score: res.score });
    return res;
  };

  const openScore = async (scoreId, openOptions = {}) => {
    if (disposed || !db || typeof db.getScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    const cfg = isPlainObject(openOptions) ? openOptions : {};
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }

    stopPreviewAudio();

    if (cfg.skipConfirm !== true) {
      const canProceed = await confirmDiscardIfDirty();
      if (!canProceed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    let record = null;
    try {
      record = await db.getScore(scoreId);
    } catch (error) {
      toast(dict.errors.read_failed, 'error');
      return { ok: false, reason: 'read_failed', error };
    }

    if (!record) {
      toast(dict.errors.score_not_found, 'warning');
      await refresh({ silent: true });
      return { ok: false, reason: 'score_not_found' };
    }

    safeInvoke(onBeforeChange, 'open_score');
    stopActiveAudios();
    hasPendingAudio = false;

    const shouldSwitch = cfg.switchToDetector !== false;
    runWithoutDraftAutoSave(() => {
      if (store && typeof store.batch === 'function') {
        store.batch(() => {
          store.loadScoreData(record, {
            activeScoreId: record.id,
            markDirty: false,
            lastSavedAt: record.updatedAt
          });
          if (shouldSwitch) {
            store.setState({ activeSubView: 'detector' }, { markDirty: false });
          }
        });
      } else if (store && typeof store.loadScoreData === 'function') {
        store.loadScoreData(record, {
          activeScoreId: record.id,
          markDirty: false,
          lastSavedAt: record.updatedAt
        });
        if (shouldSwitch && typeof store.setState === 'function') {
          store.setState({ activeSubView: 'detector' }, { markDirty: false });
        }
      }
    });

    if (history && typeof history.clear === 'function') {
      history.clear({ captureBaseline: true });
    }

    if (humPlayer) {
      if (record.hasAudio && typeof db.getAudio === 'function') {
        try {
          const audioRec = await db.getAudio(record.id);
          if (audioRec && (audioRec.blob || audioRec.bytes) && typeof humPlayer.setSource === 'function') {
            humPlayer.setSource(audioRec.blob || audioRec.bytes, {
              sampleRate: audioRec.sampleRate,
              mimeType: audioRec.mimeType,
              durationSec: audioRec.durationSec
            });
          } else if (typeof humPlayer.clear === 'function') {
            humPlayer.clear();
          }
        } catch {
          if (typeof humPlayer.clear === 'function') {
            humPlayer.clear();
          }
        }
      } else if (typeof humPlayer.clear === 'function') {
        humPlayer.clear();
      }
    }

    saveDraftSilently(true);
    syncView();
    safeInvoke(onScoreLoaded, { reason: 'open', score: record });
    if (shouldSwitch) {
      safeInvoke(onRequestSubView, 'detector');
    }
    if (!cfg.silent) {
      toast(dict.toasts.opened(record.title || dict.untitledScore), 'info');
    }
    return { ok: true, score: record };
  };

  const renameScore = async (scoreId, explicitTitle = undefined) => {
    if (disposed || !db || typeof db.getScore !== 'function' || typeof db.renameScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }

    let existing = null;
    try {
      existing = await db.getScore(scoreId);
    } catch (error) {
      toast(dict.errors.read_failed, 'error');
      return { ok: false, reason: 'read_failed', error };
    }
    if (!existing) {
      toast(dict.errors.score_not_found, 'warning');
      await refresh({ silent: true });
      return { ok: false, reason: 'score_not_found' };
    }

    let rawTitle = explicitTitle;
    if (rawTitle === undefined) {
      try {
        rawTitle = await promptFn(dict.dialogs.renameMessage, existing.title || '', {
          title: dict.dialogs.renameTitle,
          placeholder: dict.dialogs.renamePlaceholder,
          okText: dict.dialogs.okText,
          cancelText: dict.dialogs.cancelText,
          maxLength: MAX_TITLE_LENGTH
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (rawTitle === null) {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
    }

    const cleanTitle = normalizeTitle(rawTitle, '');
    if (!cleanTitle) {
      toast(dict.errors.invalid_title, 'warning');
      return { ok: false, reason: 'invalid_title' };
    }

    const st = readState();
    let res = null;
    try {
      res = await db.renameScore(scoreId, cleanTitle, { sortBy: st.librarySortBy || 'updated_desc' });
    } catch (error) {
      res = { ok: false, reason: 'write_failed', error };
    }

    if (!res || !res.ok) {
      toast(getErrorMessage(res && res.reason, dict), 'error');
      return res || { ok: false, reason: 'write_failed' };
    }

    if (st.activeScoreId === scoreId) {
      runWithoutDraftAutoSave(() => {
        if (store && typeof store.setState === 'function') {
          store.setState({
            scoreTitle: cleanTitle,
            lastSavedAt: res.score ? res.score.updatedAt : st.lastSavedAt
          }, { markDirty: false });
        }
      });
      if (!st.isDirty && history && typeof history.markSaved === 'function') {
        history.markSaved();
      }
      saveDraftSilently(true);
    }

    await refreshStatsOnly(false);
    syncView();
    toast(dict.toasts.renamed(cleanTitle), 'success');
    safeInvoke(onLibraryChange, { reason: 'rename', id: scoreId, title: cleanTitle });
    return res;
  };

  const duplicateScore = async (scoreId, dupOptions = {}) => {
    if (disposed || !db || typeof db.duplicateScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }
    const cfg = isPlainObject(dupOptions) ? dupOptions : {};
    const st = readState();

    let res = null;
    try {
      res = await db.duplicateScore(scoreId, {
        suffix: '(Copy)',
        sortBy: st.librarySortBy || 'updated_desc',
        ...cfg
      });
    } catch (error) {
      res = { ok: false, reason: 'write_failed', error };
    }

    if (!res || !res.ok) {
      toast(getErrorMessage(res && res.reason, dict), 'error');
      return res || { ok: false, reason: 'write_failed' };
    }

    await refreshStatsOnly(false);
    syncView();
    toast(dict.toasts.duplicated((res.score && res.score.title) || dict.untitledScore), 'success');
    safeInvoke(onLibraryChange, { reason: 'duplicate', id: res.id, score: res.score });
    return res;
  };

  const deleteScore = async (scoreId, deleteOptions = {}) => {
    if (disposed || !db || typeof db.deleteScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }
    const cfg = isPlainObject(deleteOptions) ? deleteOptions : {};

    if (cfg.skipConfirm !== true) {
      let confirmed = false;
      try {
        confirmed = await confirmFn(dict.dialogs.confirmDeleteScore, {
          title: dict.dialogs.deleteScoreTitle,
          okText: dict.dialogs.deleteOkText,
          cancelText: dict.dialogs.cancelText,
          danger: true
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (!confirmed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    if (playingAudioScoreId === scoreId) {
      stopPreviewAudio();
    }

    const st = readState();
    let res = null;
    try {
      res = await db.deleteScore(scoreId, { sortBy: st.librarySortBy || 'updated_desc' });
    } catch (error) {
      res = { ok: false, reason: 'delete_failed', error };
    }

    if (!res || !res.ok) {
      toast(getErrorMessage(res && res.reason, dict), 'error');
      return res || { ok: false, reason: 'delete_failed' };
    }

    if (st.activeScoreId === scoreId) {
      runWithoutDraftAutoSave(() => {
        if (store && typeof store.setState === 'function') {
          store.setState({
            activeScoreId: null,
            lastSavedAt: null,
            isDirty: hasScoreContent(st)
          }, { markDirty: false });
        }
      });
      saveDraftSilently(true);
    }

    await refreshStatsOnly(false);
    syncView();
    toast(dict.toasts.deleted, 'info');
    safeInvoke(onLibraryChange, { reason: 'delete', id: scoreId });
    return res;
  };

  const deleteAudio = async (scoreId, deleteOptions = {}) => {
    if (disposed || !db || typeof db.deleteAudio !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }
    const cfg = isPlainObject(deleteOptions) ? deleteOptions : {};

    if (cfg.skipConfirm !== true) {
      let confirmed = false;
      try {
        confirmed = await confirmFn(dict.dialogs.confirmDeleteAudio, {
          title: dict.dialogs.deleteAudioTitle,
          okText: dict.dialogs.deleteOkText,
          cancelText: dict.dialogs.cancelText,
          danger: true
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (!confirmed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    if (playingAudioScoreId === scoreId) {
      stopPreviewAudio();
    }

    const st = readState();
    let res = null;
    try {
      res = await db.deleteAudio(scoreId, { sortBy: st.librarySortBy || 'updated_desc' });
    } catch (error) {
      res = { ok: false, reason: 'delete_failed', error };
    }

    if (!res || !res.ok) {
      toast(getErrorMessage(res && res.reason, dict), 'error');
      return res || { ok: false, reason: 'delete_failed' };
    }

    if (st.activeScoreId === scoreId) {
      hasPendingAudio = false;
      if (humPlayer && typeof humPlayer.clear === 'function') {
        humPlayer.clear();
      }
    }

    await refreshStatsOnly(false);
    syncView();
    toast(dict.toasts.audioDeleted, 'info');
    safeInvoke(onLibraryChange, { reason: 'delete_audio', id: scoreId });
    return res;
  };

  const toggleAudio = async (scoreId) => {
    if (disposed || !db || typeof db.getAudio !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }

    if (playingAudioScoreId === scoreId && previewPlayer && typeof previewPlayer.isPlaying === 'function' && previewPlayer.isPlaying()) {
      stopPreviewAudio();
      return { ok: true, isPlaying: false };
    }

    stopActiveAudios();
    const seq = ++audioToggleSeq;
    setPlayingAudioId(null);

    let audioRec = null;
    try {
      audioRec = await db.getAudio(scoreId);
    } catch (error) {
      if (seq !== audioToggleSeq) return { ok: false, reason: 'cancelled' };
      toast(dict.toasts.audioLoadFailed, 'error');
      return { ok: false, reason: 'decode_failed', error };
    }

    if (disposed || seq !== audioToggleSeq) {
      return { ok: false, reason: 'cancelled' };
    }

    if (!audioRec || (!audioRec.blob && !audioRec.bytes)) {
      toast(dict.toasts.rawHumMissing, 'warning');
      return { ok: false, reason: 'no_source' };
    }

    if (!previewPlayer || typeof previewPlayer.setSource !== 'function' || typeof previewPlayer.play !== 'function') {
      toast(dict.errors.audio_element_unavailable, 'error');
      return { ok: false, reason: 'audio_element_unavailable' };
    }

    const loaded = previewPlayer.setSource(audioRec.blob || audioRec.bytes, {
      sampleRate: audioRec.sampleRate,
      mimeType: audioRec.mimeType,
      durationSec: audioRec.durationSec
    });
    if (!loaded) {
      toast(dict.toasts.audioLoadFailed, 'error');
      return { ok: false, reason: 'decode_failed' };
    }

    const playRes = await previewPlayer.play();
    if (disposed || seq !== audioToggleSeq) {
      if (previewPlayer && typeof previewPlayer.stop === 'function') {
        previewPlayer.stop('cancelled');
      }
      return { ok: false, reason: 'cancelled' };
    }

    if (!playRes || !playRes.ok) {
      setPlayingAudioId(null);
      toast(getErrorMessage((playRes && playRes.reason) || 'play_failed', dict), 'error');
      return playRes || { ok: false, reason: 'play_failed' };
    }

    setPlayingAudioId(scoreId);
    return { ok: true, isPlaying: true, scoreId };
  };

  const clearLibrary = async (clearOptions = {}) => {
    if (disposed || !db || typeof db.clearAll !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    const cfg = isPlainObject(clearOptions) ? clearOptions : {};

    if (cfg.skipConfirm !== true) {
      let confirmed = false;
      try {
        confirmed = await confirmFn(dict.dialogs.confirmClearLibrary, {
          title: dict.dialogs.clearLibraryTitle,
          okText: dict.dialogs.clearOkText,
          cancelText: dict.dialogs.cancelText,
          danger: true
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (!confirmed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    stopPreviewAudio();
    const st = readState();
    let res = null;
    try {
      res = await db.clearAll();
    } catch (error) {
      res = { ok: false, reason: 'clear_failed', error };
    }

    if (!res || !res.ok) {
      toast(getErrorMessage(res && res.reason, dict), 'error');
      return res || { ok: false, reason: 'clear_failed' };
    }

    if (st.activeScoreId) {
      runWithoutDraftAutoSave(() => {
        if (store && typeof store.setState === 'function') {
          store.setState({
            activeScoreId: null,
            lastSavedAt: null,
            isDirty: hasScoreContent(st)
          }, { markDirty: false });
        }
      });
      saveDraftSilently(true);
    }

    await refreshStatsOnly(false);
    syncView();
    toast(dict.toasts.libraryCleared, 'info');
    safeInvoke(onLibraryChange, { reason: 'clear' });
    return res;
  };

  const newScore = async (newOptions = {}) => {
    const cfg = isPlainObject(newOptions) ? newOptions : {};
    if (cfg.skipConfirm !== true) {
      const canProceed = await confirmDiscardIfDirty();
      if (!canProceed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    safeInvoke(onBeforeChange, 'new_score');
    stopActiveAudios();
    hasPendingAudio = false;
    if (humPlayer && typeof humPlayer.clear === 'function') {
      humPlayer.clear();
    }

    const shouldSwitch = cfg.switchToDetector !== false;
    runWithoutDraftAutoSave(() => {
      if (store && typeof store.resetScore === 'function') {
        store.resetScore({ markDirty: false });
      }
      if (shouldSwitch && store && typeof store.setState === 'function') {
        store.setState({ activeSubView: 'detector' }, { markDirty: false });
      }
    });

    if (history && typeof history.clear === 'function') {
      history.clear({ captureBaseline: true });
    }
    clearDraftSilently();
    syncView();
    safeInvoke(onScoreCleared, { reason: 'new_score' });
    safeInvoke(onScoreLoaded, { reason: 'new_score', score: null });
    if (shouldSwitch) {
      safeInvoke(onRequestSubView, 'detector');
    }
    if (!cfg.silent) {
      toast(dict.toasts.newScoreCreated, 'info');
    }
    return { ok: true };
  };

  const loadDemo = async (demoId = undefined, demoOptions = {}) => {
    const cfg = isPlainObject(demoOptions) ? demoOptions : {};
    const targetId = typeof demoId === 'string' && demoId.trim()
      ? demoId.trim()
      : DEMO_SONG_IDS[demoCursor % DEMO_SONG_IDS.length];
    demoCursor = (DEMO_SONG_IDS.indexOf(targetId) + 1) % DEMO_SONG_IDS.length;

    if (cfg.skipConfirm !== true) {
      const canProceed = await confirmDiscardIfDirty();
      if (!canProceed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    safeInvoke(onBeforeChange, 'load_demo');
    stopActiveAudios();
    hasPendingAudio = false;
    if (humPlayer && typeof humPlayer.clear === 'function') {
      humPlayer.clear();
    }

    const locDemo = dict.library.demoSongs && dict.library.demoSongs[targetId];
    const demoPayload = createDemoSongPayload(targetId, locDemo && locDemo.title ? { title: locDemo.title } : {});
    const shouldSwitch = cfg.switchToDetector !== false;

    runWithoutDraftAutoSave(() => {
      if (store && typeof store.batch === 'function') {
        store.batch(() => {
          store.loadScoreData(demoPayload, {
            activeScoreId: null,
            markDirty: false,
            lastSavedAt: null
          });
          if (shouldSwitch) {
            store.setState({ activeSubView: 'detector' }, { markDirty: false });
          }
        });
      } else if (store && typeof store.loadScoreData === 'function') {
        store.loadScoreData(demoPayload, {
          activeScoreId: null,
          markDirty: false,
          lastSavedAt: null
        });
        if (shouldSwitch && typeof store.setState === 'function') {
          store.setState({ activeSubView: 'detector' }, { markDirty: false });
        }
      }
    });

    if (history && typeof history.clear === 'function') {
      history.clear({ captureBaseline: true });
    }
    saveDraftSilently(true);
    syncView();
    safeInvoke(onScoreLoaded, { reason: 'demo', score: demoPayload, demoId: targetId });
    if (shouldSwitch) {
      safeInvoke(onRequestSubView, 'detector');
    }
    if (!cfg.silent) {
      toast(dict.toasts.demoLoaded(demoPayload.title), 'success');
    }
    return { ok: true, demoId: targetId, score: demoPayload };
  };

  const exportBackup = async (exportOptions = {}) => {
    if (disposed || !db || typeof db.listScores !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    const cfg = isPlainObject(exportOptions) ? exportOptions : {};
    const st = readState();
    let scores = [];
    try {
      scores = await db.listScores({ sortBy: st.librarySortBy || 'updated_desc' });
    } catch (error) {
      toast(dict.errors.read_failed, 'error');
      return { ok: false, reason: 'read_failed', error };
    }

    const res = downloadLibraryBackup(scores, {
      ...cfg,
      includeActiveDraft: Boolean(cfg.includeActiveDraft),
      store
    });
    if (!res || !res.ok) {
      toast(getErrorMessage((res && res.reason) || 'export_failed', dict), 'error');
      return res || { ok: false, reason: 'export_failed' };
    }
    toast(dict.toasts.exportedJson(res.filename), 'success');
    return res;
  };

  const exportScore = async (scoreId, exportOptions = {}) => {
    if (disposed || !db || typeof db.getScore !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    if (!scoreId || typeof scoreId !== 'string') {
      return { ok: false, reason: 'invalid_id' };
    }
    let record = null;
    try {
      record = await db.getScore(scoreId);
    } catch (error) {
      toast(dict.errors.read_failed, 'error');
      return { ok: false, reason: 'read_failed', error };
    }
    if (!record) {
      toast(dict.errors.score_not_found, 'warning');
      await refresh({ silent: true });
      return { ok: false, reason: 'score_not_found' };
    }

    const res = downloadScoreBackup(record, {
      ...(isPlainObject(exportOptions) ? exportOptions : {}),
      fallbackTitle: dict.untitledScore
    });
    if (!res || !res.ok) {
      toast(getErrorMessage((res && res.reason) || 'export_failed', dict), 'error');
      return res || { ok: false, reason: 'export_failed' };
    }
    toast(dict.toasts.exportedJson(res.filename), 'success');
    return res;
  };

  const importBackup = async (fileOrPayload, importOptions = {}) => {
    if (disposed || !db || typeof db.mergeScores !== 'function') {
      return { ok: false, reason: 'db_unavailable' };
    }
    const cfg = isPlainObject(importOptions) ? importOptions : {};
    const mode = cfg.mode || 'merge';

    if (mode === 'replace' && cfg.skipConfirm !== true) {
      let confirmed = false;
      try {
        confirmed = await confirmFn(dict.dialogs.confirmReplaceLibrary, {
          title: dict.dialogs.confirmTitle,
          okText: dict.dialogs.continueOkText,
          cancelText: dict.dialogs.cancelText,
          danger: true
        });
      } catch {
        return { ok: false, cancelled: true, reason: 'cancelled' };
      }
      if (!confirmed) return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    let parsed = null;
    try {
      parsed = await importLibraryBackup(fileOrPayload, {
        allowEmpty: false,
        maxScores: cfg.maxScores,
        maxBytes: cfg.maxBytes
      });
    } catch (error) {
      parsed = { ok: false, reason: 'file_read_failed', error };
    }

    if (!parsed || !parsed.ok) {
      toast(getErrorMessage((parsed && parsed.reason) || 'invalid_payload', dict), 'error');
      return parsed || { ok: false, reason: 'invalid_payload' };
    }

    const st = readState();
    let mergeRes = null;
    try {
      mergeRes = await db.mergeScores(parsed.scores, {
        mode,
        conflictStrategy: cfg.conflictStrategy || 'newer',
        sortBy: st.librarySortBy || 'updated_desc',
        syncStore: true
      });
    } catch (error) {
      mergeRes = { ok: false, reason: 'write_failed', error };
    }

    if (!mergeRes || !mergeRes.ok) {
      toast(getErrorMessage((mergeRes && mergeRes.reason) || 'write_failed', dict), 'error');
      return mergeRes || { ok: false, reason: 'write_failed' };
    }

    await refreshStatsOnly(false);
    syncView();

    const baseMsg = dict.toasts.importedBackup(mergeRes.addedCount, mergeRes.updatedCount);
    const firstWarningKey = Array.isArray(parsed.warnings) && parsed.warnings.length > 0
      ? parsed.warnings[0]
      : '';
    const warningMsg = firstWarningKey && dict.warnings[firstWarningKey]
      ? dict.warnings[firstWarningKey]
      : '';
    toast(warningMsg ? `${baseMsg} · ${warningMsg}` : baseMsg, warningMsg ? 'warning' : 'success');
    safeInvoke(onLibraryChange, { reason: 'import', ...mergeRes, warnings: parsed.warnings });
    return {
      ...mergeRes,
      warnings: parsed.warnings || [],
      sourceVersion: parsed.sourceVersion,
      isLegacy: Boolean(parsed.isLegacy)
    };
  };

  const setSearchQuery = (query) => {
    const nextQuery = String(query ?? '');
    if (store && typeof store.setState === 'function') {
      store.setState({ librarySearchQuery: nextQuery }, { markDirty: false });
    }
    return nextQuery;
  };

  const setSortBy = (sortBy) => {
    const nextSort = VALID_LIBRARY_SORTS.includes(sortBy) ? sortBy : 'updated_desc';
    if (store && typeof store.setState === 'function') {
      store.setState({ librarySortBy: nextSort }, { markDirty: false });
    }
    return nextSort;
  };

  const handleStoreChange = (snapshot) => {
    if (disposed) return;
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

  const getViewCallbacks = () => ({
    onNewScore: () => newScore(),
    onImportBackup: (file) => importBackup(file),
    onExportBackup: () => exportBackup(),
    onClearLibrary: () => clearLibrary(),
    onSearchChange: setSearchQuery,
    onSortChange: setSortBy,
    onOpenScore: (scoreId) => openScore(scoreId),
    onRenameScore: (scoreId) => renameScore(scoreId),
    onDuplicateScore: (scoreId) => duplicateScore(scoreId),
    onDeleteScore: (scoreId) => deleteScore(scoreId),
    onExportScore: (scoreId) => exportScore(scoreId),
    onToggleAudio: (scoreId) => toggleAudio(scoreId),
    onDeleteAudio: (scoreId) => deleteAudio(scoreId),
    onLoadDemo: (demoId) => loadDemo(demoId)
  });

  const attachView = (nextView) => {
    view = nextView || null;
    if (view && typeof view.setCallbacks === 'function') {
      view.setCallbacks(getViewCallbacks());
    }
    syncView();
    connectStore();
  };

  const detachView = () => {
    stopPreviewAudio();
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
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onScoreLoaded')) {
      onScoreLoaded = typeof nextCallbacks.onScoreLoaded === 'function' ? nextCallbacks.onScoreLoaded : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onScoreSaved')) {
      onScoreSaved = typeof nextCallbacks.onScoreSaved === 'function' ? nextCallbacks.onScoreSaved : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onScoreCleared')) {
      onScoreCleared = typeof nextCallbacks.onScoreCleared === 'function' ? nextCallbacks.onScoreCleared : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onRequestSubView')) {
      onRequestSubView = typeof nextCallbacks.onRequestSubView === 'function' ? nextCallbacks.onRequestSubView : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onBeforeChange')) {
      onBeforeChange = typeof nextCallbacks.onBeforeChange === 'function' ? nextCallbacks.onBeforeChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onLibraryChange')) {
      onLibraryChange = typeof nextCallbacks.onLibraryChange === 'function' ? nextCallbacks.onLibraryChange : null;
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    refreshSeq += 1;
    detachView();
    if (ownsPreviewPlayer && previewPlayer && typeof previewPlayer.dispose === 'function') {
      safeInvoke(() => previewPlayer.dispose());
    }
    notifyToast = null;
    onScoreLoaded = null;
    onScoreSaved = null;
    onScoreCleared = null;
    onRequestSubView = null;
    onBeforeChange = null;
    onLibraryChange = null;
  };

  if (view) {
    attachView(view);
  }

  return Object.freeze({
    init,
    refresh,
    attachView,
    detachView,
    getViewCallbacks,
    setDict,
    setCallbacks,
    setHasPendingAudio,
    syncView,
    confirmDiscardIfDirty,
    saveCurrentScore,
    openScore,
    renameScore,
    duplicateScore,
    deleteScore,
    deleteAudio,
    toggleAudio,
    stopPreviewAudio,
    clearLibrary,
    newScore,
    loadDemo,
    exportBackup,
    exportScore,
    importBackup,
    setSearchQuery,
    setSortBy,
    getStats: () => ({ ...lastStats }),
    getPlayingAudioScoreId: () => playingAudioScoreId,
    dispose
  });
}

export const libraryController = createLibraryController();

export default createLibraryController;
