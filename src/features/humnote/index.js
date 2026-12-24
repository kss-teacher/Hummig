import './styles/humnote.css';
import {
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  EVENTS,
  TABS
} from '../../shared/core/constants.js';
import {
  getA4Freq as getConfiguredA4Freq,
  getLang as getConfiguredLang
} from '../../shared/core/appConfig.js';
import { eventBus as defaultEventBus } from '../../shared/core/eventBus.js';
import { createI18nLoader } from '../../shared/i18n/index.js';
import { humnoteStore as defaultStore } from './state/store.js';
import { historyManager as defaultHistory } from './state/history.js';
import { captureBridge as defaultCapture } from './audio/captureBridge.js';
import { rawHumPlayer as defaultHumPlayer } from './audio/rawHumPlayer.js';
import { scorePlayback as defaultPlayback } from './audio/scorePlayback.js';
import { renderStaffSvg as defaultRenderStaffSvg } from './render/staffSvg.js';
import { createStaffInteraction } from './render/staffInteraction.js';
import { draftStorage as defaultDraftStorage } from './storage/draftStorage.js';
import { libraryDb as defaultLibraryDb } from './storage/libraryDb.js';
import { getDemoSongList } from './data/demoSongs.js';
import { ko } from './i18n/ko.js';
import { createDetectorView } from './ui/detectorView.js';
import { createScoresView } from './ui/scoresView.js';
import { createA4ModalView } from './ui/a4ModalView.js';
import { createEditDeckController } from './ui/editDeckController.js';
import { createLibraryController } from './ui/libraryController.js';
import { createDetectorController } from './ui/detectorController.js';

const RAW_LOCALE_MODULES = import.meta.glob(['./i18n/*.js', '!./i18n/ko.js']);

const LOCALE_MODULES = Object.fromEntries(
  Object.entries(RAW_LOCALE_MODULES).map(([path, loader]) => [
    path.replace(/^\.\/i18n\//, './'),
    loader
  ])
);

const STATUS_WATCHED_KEYS = Object.freeze([
  'isRecording',
  'isCountIn',
  'countInBeat',
  'recElapsedSec',
  'isAnalyzing',
  'analysisProgressPct',
  'isPlaying',
  'isDirty',
  'scoreTitle'
]);

const A4_WATCHED_KEYS = Object.freeze([
  'a4ModalOpen',
  'scoreTitle',
  'composer',
  'bpm',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'emptyBars',
  'scoreNotes',
  'measureChords',
  'showSolfege',
  'showChords'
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

const isEditableTarget = (target) => {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

const toPositiveFreq = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const normalizeSubView = (subView, fallback = TABS.DETECTOR) => {
  if (subView === TABS.SCORES) return TABS.SCORES;
  if (subView === TABS.DETECTOR) return TABS.DETECTOR;
  return fallback === TABS.SCORES ? TABS.SCORES : TABS.DETECTOR;
};

const resolveModalsRoot = (ctx, fallbackContainer) => {
  if (ctx && ctx.modalsRoot && typeof ctx.modalsRoot.appendChild === 'function') {
    return ctx.modalsRoot;
  }
  const doc = (fallbackContainer && fallbackContainer.ownerDocument)
    || (typeof document !== 'undefined' ? document : null);
  if (doc) {
    const found = typeof doc.getElementById === 'function' ? doc.getElementById('modals-root') : null;
    if (found && typeof found.appendChild === 'function') return found;
    if (doc.body && typeof doc.body.appendChild === 'function') return doc.body;
  }
  return fallbackContainer;
};

export function createHumNoteFeature(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const resolveConfiguredLang = typeof opts.getLang === 'function' ? opts.getLang : getConfiguredLang;
  const resolveConfiguredA4 = typeof opts.getA4Freq === 'function' ? opts.getA4Freq : getConfiguredA4Freq;
  const defaultBus = opts.bus || defaultEventBus;

  const store = opts.store || defaultStore;
  const history = opts.history || defaultHistory;
  const capture = opts.capture || defaultCapture;
  const humPlayer = opts.humPlayer || defaultHumPlayer;
  const playback = opts.playback || defaultPlayback;
  const db = opts.db || defaultLibraryDb;
  const draft = opts.draft || defaultDraftStorage;
  const renderStaffFn = typeof opts.renderStaffSvg === 'function' ? opts.renderStaffSvg : defaultRenderStaffSvg;
  const staffInteraction = opts.staffInteraction || createStaffInteraction({ store });
  const ownsStaffInteraction = !opts.staffInteraction;

  const i18n = opts.i18n || createI18nLoader(LOCALE_MODULES, {
    baseDict: ko,
    baseLang: 'ko',
    fallbackLang: 'en',
    defaultLang: DEFAULT_LANG,
    syncDocumentLang: false,
    getConfiguredLang: resolveConfiguredLang
  });

  const detectorView = opts.detectorView || createDetectorView(opts.detectorViewOptions);
  const scoresView = opts.scoresView || createScoresView(opts.scoresViewOptions);
  const a4ModalView = opts.a4ModalView || createA4ModalView(opts.a4ModalViewOptions);

  let hostCtx = null;
  let activeBus = defaultBus;
  let containerEl = null;
  let detectorSlotEl = null;
  let scoresSlotEl = null;
  let a4HostEl = null;
  let activeSubView = TABS.DETECTOR;
  let activeA4Freq = toPositiveFreq(opts.a4Freq) ?? toPositiveFreq(safeInvoke(resolveConfiguredA4)) ?? DEFAULT_A4_FREQ;
  let a4Exporting = false;
  let hasHydrated = false;
  let isFeatureVisible = false;
  let mountSeq = 0;
  let langSeq = 0;
  let disposed = false;
  let unsubBusList = [];
  let unsubStatusStore = null;
  let unsubA4Store = null;

  const emitBus = (event, ...args) => {
    if (!activeBus || typeof activeBus.emit !== 'function') return 0;
    return activeBus.emit(event, ...args);
  };

  const notifyToast = (message, variantOrOptions = 'info') => {
    if (!message) return;
    const variant = typeof variantOrOptions === 'string'
      ? variantOrOptions
      : ((variantOrOptions && variantOrOptions.variant) || 'info');
    if (hostCtx && typeof hostCtx.showToast === 'function') {
      safeInvoke(hostCtx.showToast, message, { variant });
      return;
    }
    emitBus(EVENTS.APP_TOAST, { message, variant });
  };

  const resolveLang = (langOverride = undefined) => {
    if (typeof langOverride === 'string' && langOverride.trim()) {
      return langOverride.trim();
    }
    const configured = safeInvoke(resolveConfiguredLang);
    if (typeof configured === 'string' && configured.trim()) {
      return configured.trim();
    }
    if (hostCtx && typeof hostCtx.lang === 'string' && hostCtx.lang.trim()) {
      return hostCtx.lang.trim();
    }
    return DEFAULT_LANG;
  };

  const resolveA4 = (a4Override = undefined) => (
    toPositiveFreq(a4Override)
    ?? toPositiveFreq(safeInvoke(resolveConfiguredA4))
    ?? toPositiveFreq(hostCtx && hostCtx.a4Freq)
    ?? DEFAULT_A4_FREQ
  );

  const readState = () => (
    store && typeof store.getState === 'function' ? store.getState() : {}
  );

  const buildA4State = (rawState = undefined) => {
    const st = rawState || readState();
    return {
      isOpen: Boolean(st.a4ModalOpen),
      isExporting: a4Exporting,
      scoreTitle: st.scoreTitle || '',
      composer: st.composer || '',
      bpm: st.bpm,
      timeSignature: st.timeSignature,
      transposeSemitones: st.transposeSemitones,
      preferFlat: st.preferFlat,
      emptyBars: st.emptyBars,
      scoreNotes: Array.isArray(st.scoreNotes) ? st.scoreNotes : [],
      measureChords: isPlainObject(st.measureChords) ? st.measureChords : {},
      showSolfege: Boolean(st.showSolfege),
      showChords: st.showChords !== false
    };
  };

  const buildScoresInitState = () => {
    const st = readState();
    return {
      savedScores: Array.isArray(st.savedScores) ? st.savedScores : [],
      activeScoreId: st.activeScoreId || null,
      isDirty: Boolean(st.isDirty),
      librarySearchQuery: st.librarySearchQuery || '',
      librarySortBy: st.librarySortBy || 'updated_desc',
      libraryLoading: Boolean(st.libraryLoading),
      playingAudioScoreId: libraryCtrl.getPlayingAudioScoreId(),
      stats: libraryCtrl.getStats(),
      usingFallback: Boolean(libraryCtrl.getStats().usingFallback),
      demoSongs: getDemoSongList()
    };
  };

  const buildStatusPayload = (reason = 'update', rawState = undefined) => {
    const st = rawState || readState();
    const isRecording = Boolean(st.isRecording);
    const isCountIn = Boolean(st.isCountIn);
    const isAnalyzing = Boolean(st.isAnalyzing || detectorCtrl.isAnalyzing());
    const isPlaying = Boolean(st.isPlaying);
    let status = 'ready';
    if (isCountIn) status = 'count';
    else if (isRecording) status = 'rec';
    else if (isAnalyzing) status = 'analyzing';
    else if (isPlaying) status = 'playing';

    return {
      source: 'humnote',
      reason,
      status,
      subView: activeSubView,
      isRecording,
      isCountIn,
      countInBeat: Number(st.countInBeat) || 0,
      recElapsedSec: Number(st.recElapsedSec) || 0,
      isAnalyzing,
      analysisProgressPct: Number(st.analysisProgressPct) || 0,
      isPlaying,
      isDirty: Boolean(st.isDirty),
      scoreTitle: st.scoreTitle || ''
    };
  };

  const emitStatus = (reason = 'update', rawState = undefined) => {
    emitBus(EVENTS.APP_STATUS_CHANGE, buildStatusPayload(reason, rawState));
  };

  const openA4Modal = () => {
    if (disposed) return false;
    const st = readState();
    if (!st.a4ModalOpen) {
      store.setState({ a4ModalOpen: true }, { markDirty: false });
    }
    if (a4ModalView.isMounted() && !a4ModalView.isOpen()) {
      a4ModalView.open(buildA4State(), i18n.getDict());
    }
    return true;
  };

  const closeA4Modal = () => {
    if (disposed) return false;
    const st = readState();
    if (st.a4ModalOpen) {
      store.setState({ a4ModalOpen: false }, { markDirty: false });
    }
    if (a4ModalView.isMounted() && a4ModalView.isOpen()) {
      a4ModalView.close({ emit: false });
    }
    return true;
  };

  const applySubViewVisibility = () => {
    if (detectorSlotEl && detectorSlotEl.classList) {
      detectorSlotEl.classList.toggle('hidden', activeSubView !== TABS.DETECTOR);
    }
    if (scoresSlotEl && scoresSlotEl.classList) {
      scoresSlotEl.classList.toggle('hidden', activeSubView !== TABS.SCORES);
    }
  };

  const setSubView = (nextSubView, subViewOptions = {}) => {
    if (disposed) return activeSubView;
    const cfg = isPlainObject(subViewOptions) ? subViewOptions : {};
    const target = normalizeSubView(nextSubView, activeSubView);
    const changed = target !== activeSubView;
    activeSubView = target;

    if (store.getState().activeSubView !== target) {
      store.setState({ activeSubView: target }, { markDirty: false });
    }

    applySubViewVisibility();

    if (target === TABS.SCORES) {
      if (staffInteraction && typeof staffInteraction.endDrag === 'function') {
        staffInteraction.endDrag('subview_change');
      }
      if (cfg.refreshLibrary !== false) {
        libraryCtrl.refresh({ showLoading: false, silent: true });
      }
    } else {
      libraryCtrl.stopPreviewAudio();
      if (detectorView.isMounted()) {
        detectorCtrl.syncView();
        detectorCtrl.renderStaff();
      }
    }

    if (changed && cfg.notifyHost) {
      if (hostCtx && typeof hostCtx.setActiveTab === 'function') {
        safeInvoke(hostCtx.setActiveTab, target);
      } else {
        emitBus(EVENTS.APP_TAB_CHANGE, target);
      }
    }

    return target;
  };

  const handleA4Export = async (format) => {
    const showBusy = format !== 'a4' && format !== 'print';
    if (showBusy) {
      a4Exporting = true;
      if (a4ModalView.isMounted()) {
        a4ModalView.syncState(buildA4State());
      }
    }
    try {
      return await detectorCtrl.exportScore(format);
    } finally {
      if (showBusy) {
        a4Exporting = false;
        if (!disposed && a4ModalView.isMounted()) {
          a4ModalView.syncState(buildA4State());
        }
      }
    }
  };

  const editDeckCtrl = opts.editDeckController || createEditDeckController({
    store,
    history,
    playback,
    dict: i18n.getDict(),
    showToast: notifyToast,
    onBeforeMutate: () => {
      if (playback && typeof playback.isPlaying === 'function' && playback.isPlaying()) {
        playback.stop('edit');
      }
    }
  });

  const libraryCtrl = opts.libraryController || createLibraryController({
    store,
    history,
    db,
    draft,
    humPlayer,
    playback,
    dict: i18n.getDict(),
    showToast: notifyToast,
    onBeforeChange: () => {
      detectorCtrl.stopAll('library_switch');
    },
    onScoreLoaded: () => {
      if (detectorView.isMounted()) {
        detectorCtrl.renderStaff();
        detectorCtrl.syncView();
      }
    },
    onScoreCleared: () => {
      if (detectorView.isMounted()) {
        detectorCtrl.renderStaff();
        detectorCtrl.syncView();
      }
    },
    onRequestSubView: (subView) => {
      setSubView(subView, { notifyHost: true });
    }
  });

  const detectorCtrl = opts.detectorController || createDetectorController({
    store,
    history,
    bus: defaultBus,
    capture,
    humPlayer,
    playback,
    editDeck: editDeckCtrl,
    renderStaffSvg: renderStaffFn,
    staffInteraction,
    getA4Freq: () => activeA4Freq,
    dict: i18n.getDict(),
    showToast: notifyToast,
    onOpenA4: openA4Modal,
    onTestDemo: () => libraryCtrl.loadDemo(),
    onNewScore: () => libraryCtrl.newScore(),
    onSaveScore: () => libraryCtrl.saveCurrentScore(),
    onHasPendingAudio: (flag) => libraryCtrl.setHasPendingAudio(flag),
    onConfirmDiscard: () => libraryCtrl.confirmDiscardIfDirty()
  });

  const handleDraftError = (errInfo) => {
    if (disposed || !errInfo) return;
    if (errInfo.reason === 'quota_exceeded') {
      notifyToast(i18n.getDict().toasts.draftQuotaExceeded, 'warning');
    }
  };

  const preloadDraftAudio = async (scoreId, expectedMountSeq) => {
    if (!scoreId || !db || typeof db.getAudio !== 'function' || !humPlayer) return;
    if (typeof humPlayer.hasSource === 'function' && humPlayer.hasSource()) return;
    try {
      const audioRec = await db.getAudio(scoreId);
      if (disposed || expectedMountSeq !== mountSeq) return;
      if (readState().activeScoreId !== scoreId) return;
      if (typeof humPlayer.hasSource === 'function' && humPlayer.hasSource()) return;
      if (audioRec && (audioRec.blob || audioRec.bytes) && typeof humPlayer.setSource === 'function') {
        humPlayer.setSource(audioRec.blob || audioRec.bytes, {
          sampleRate: audioRec.sampleRate,
          mimeType: audioRec.mimeType,
          durationSec: audioRec.durationSec
        });
      }
    } catch {}
  };

  const bindA4Callbacks = () => {
    a4ModalView.setCallbacks({
      onClose: () => {
        if (readState().a4ModalOpen) {
          store.setState({ a4ModalOpen: false }, { markDirty: false });
        }
      },
      onPrint: () => handleA4Export('print'),
      onShare: () => handleA4Export('share'),
      onExport: handleA4Export,
      onToggleSolfege: (nextVal) => {
        store.setState({ showSolfege: Boolean(nextVal) }, { markDirty: false });
      },
      onToggleChords: (nextVal) => {
        store.setState({ showChords: Boolean(nextVal) }, { markDirty: false });
      }
    });
  };

  const handleStatusStoreChange = (snapshot, changedKeys) => {
    if (disposed) return;
    const isBusy = Boolean(
      snapshot.isRecording
      || snapshot.isCountIn
      || snapshot.isAnalyzing
      || snapshot.isPlaying
    );
    if (!isFeatureVisible && !isBusy) return;
    const reason = Array.isArray(changedKeys) && changedKeys.length > 0 ? changedKeys[0] : 'update';
    emitStatus(reason, snapshot);
  };

  const handleA4StoreChange = (snapshot, changedKeys) => {
    if (disposed || !a4ModalView.isMounted()) return;
    if (Array.isArray(changedKeys) && changedKeys.includes('a4ModalOpen')) {
      if (snapshot.a4ModalOpen && !a4ModalView.isOpen()) {
        a4ModalView.open(buildA4State(snapshot), i18n.getDict());
        return;
      }
      if (!snapshot.a4ModalOpen && a4ModalView.isOpen()) {
        a4ModalView.close({ emit: false });
        return;
      }
    }
    if (a4ModalView.isOpen()) {
      a4ModalView.syncState(buildA4State(snapshot));
    }
  };

  const unbindStore = () => {
    if (typeof unsubStatusStore === 'function') {
      safeInvoke(unsubStatusStore);
      unsubStatusStore = null;
    }
    if (typeof unsubA4Store === 'function') {
      safeInvoke(unsubA4Store);
      unsubA4Store = null;
    }
  };

  const bindStore = () => {
    unbindStore();
    if (!store || typeof store.subscribeKeys !== 'function') return;
    unsubStatusStore = store.subscribeKeys(STATUS_WATCHED_KEYS, handleStatusStoreChange);
    unsubA4Store = store.subscribeKeys(A4_WATCHED_KEYS, handleA4StoreChange);
  };

  const syncLanguage = async (lang = undefined) => {
    if (disposed) return i18n.getDict();
    const seq = ++langSeq;
    const dict = await i18n.loadLanguage(resolveLang(lang));
    if (disposed || seq !== langSeq) return i18n.getDict();
    if (detectorView.isMounted()) {
      detectorView.syncDict(dict);
    }
    if (scoresView.isMounted()) {
      scoresView.syncDict(dict);
    }
    if (a4ModalView.isMounted()) {
      a4ModalView.syncDict(dict, buildA4State());
    }
    detectorCtrl.setDict(dict);
    libraryCtrl.setDict(dict);
    return dict;
  };

  const syncA4 = (a4Freq = undefined) => {
    if (disposed) return activeA4Freq;
    activeA4Freq = resolveA4(a4Freq);
    if (detectorView.isMounted()) {
      detectorCtrl.syncView();
    }
    return activeA4Freq;
  };

  const unbindBus = () => {
    while (unsubBusList.length > 0) {
      const off = unsubBusList.pop();
      safeInvoke(off);
    }
  };

  const bindBus = (bus) => {
    unbindBus();
    activeBus = bus || defaultBus;
    if (!activeBus || typeof activeBus.on !== 'function') return;
    unsubBusList = [
      activeBus.on(EVENTS.APP_LANG_CHANGE, (nextLang) => {
        syncLanguage(nextLang);
      }),
      activeBus.on(EVENTS.APP_A4_CHANGE, (nextA4) => {
        syncA4(nextA4);
      })
    ];
  };

  const getState = () => {
    const st = readState();
    return {
      ...st,
      subView: activeSubView,
      lang: i18n.getLang(),
      a4Freq: activeA4Freq,
      isFeatureVisible,
      mounted: Boolean(containerEl && detectorView.isMounted() && scoresView.isMounted()),
      a4ModalOpen: a4ModalView.isOpen(),
      isAnalyzing: detectorCtrl.isAnalyzing(),
      repeatEnabled: detectorCtrl.isRepeatEnabled()
    };
  };

  const removeHostNodes = () => {
    if (a4HostEl && typeof a4HostEl.remove === 'function') {
      a4HostEl.remove();
    }
    a4HostEl = null;
    detectorSlotEl = null;
    scoresSlotEl = null;
    if (containerEl && typeof containerEl.innerHTML === 'string') {
      containerEl.innerHTML = '';
    }
  };

  const unmount = () => {
    mountSeq += 1;
    langSeq += 1;
    isFeatureVisible = false;
    closeA4Modal();
    detectorCtrl.stopAll('unmount');
    libraryCtrl.stopPreviewAudio();
    draft.detach({ flush: true });
    unbindStore();
    unbindBus();
    detectorCtrl.detachView();
    libraryCtrl.detachView();
    a4ModalView.unmount();
    detectorView.unmount();
    scoresView.unmount();
    removeHostNodes();
    containerEl = null;
    hostCtx = null;
  };

  const mount = async (container, ctx = {}) => {
    if (disposed || !container) return false;
    unmount();

    const seq = ++mountSeq;
    hostCtx = isPlainObject(ctx) ? ctx : {};
    containerEl = container;
    activeBus = hostCtx.bus || defaultEventBus;
    activeA4Freq = resolveA4(hostCtx.a4Freq);

    const dict = await i18n.loadLanguage(resolveLang(hostCtx.lang));
    if (disposed || seq !== mountSeq || containerEl !== container) {
      return false;
    }

    let restoredDraft = null;
    if (!hasHydrated) {
      hasHydrated = true;
      const restoreRes = draft.restoreToStore({
        store,
        requireContent: true,
        clearOnInvalid: true
      });
      if (restoreRes && restoreRes.ok && restoreRes.restored && restoreRes.draft) {
        restoredDraft = restoreRes.draft;
        history.clear({ captureBaseline: !restoredDraft.isDirty });
      } else {
        history.clear({ captureBaseline: true });
      }
    }

    const doc = (container && container.ownerDocument)
      || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.createElement !== 'function' || typeof container.appendChild !== 'function') {
      unmount();
      return false;
    }

    activeSubView = normalizeSubView(
      hostCtx.subView ?? readState().activeSubView,
      TABS.DETECTOR
    );
    store.setState({
      activeSubView,
      a4ModalOpen: false
    }, { markDirty: false });

    container.innerHTML = '';
    detectorSlotEl = doc.createElement('div');
    detectorSlotEl.setAttribute('data-hn-subview', TABS.DETECTOR);
    scoresSlotEl = doc.createElement('div');
    scoresSlotEl.setAttribute('data-hn-subview', TABS.SCORES);
    container.appendChild(detectorSlotEl);
    container.appendChild(scoresSlotEl);
    applySubViewVisibility();

    const modalsRoot = resolveModalsRoot(hostCtx, container);
    a4HostEl = doc.createElement('div');
    a4HostEl.setAttribute('data-hn-a4-host', 'true');
    if (modalsRoot && typeof modalsRoot.appendChild === 'function') {
      modalsRoot.appendChild(a4HostEl);
    }

    const detMounted = detectorView.mount(detectorSlotEl, readState(), dict);
    const libMounted = scoresView.mount(scoresSlotEl, buildScoresInitState(), dict);
    const a4Mounted = a4ModalView.mount(a4HostEl, buildA4State(), dict);
    if (!detMounted || !libMounted || !a4Mounted) {
      unmount();
      return false;
    }

    bindA4Callbacks();
    detectorCtrl.setDict(dict);
    libraryCtrl.setDict(dict);
    detectorCtrl.attachView(detectorView);
    libraryCtrl.attachView(scoresView);

    draft.setCallbacks({ onError: handleDraftError });
    draft.attach({ store, bindLifecycle: true });

    bindStore();
    bindBus(activeBus);

    isFeatureVisible = true;
    emitStatus('mount');

    libraryCtrl.init({ showLoading: true, silent: true });

    if (restoredDraft) {
      if (restoredDraft.activeScoreId) {
        preloadDraftAudio(restoredDraft.activeScoreId, seq);
      }
      notifyToast(dict.toasts.draftRestored, 'info');
    }

    return true;
  };

  const activate = (subView = undefined) => {
    if (disposed) return false;
    isFeatureVisible = true;
    activeA4Freq = resolveA4();
    const targetSubView = (subView === TABS.DETECTOR || subView === TABS.SCORES)
      ? subView
      : activeSubView;
    setSubView(targetSubView, {
      notifyHost: false,
      refreshLibrary: targetSubView === TABS.SCORES
    });
    if (scoresView.isMounted()) {
      libraryCtrl.syncView();
    }
    emitStatus('activate');
    return true;
  };

  const deactivate = () => {
    isFeatureVisible = false;
    closeA4Modal();
    libraryCtrl.stopPreviewAudio();
    if (playback && typeof playback.isPlaying === 'function' && playback.isPlaying()) {
      playback.stop('deactivate');
    }
    if (humPlayer && typeof humPlayer.isPlaying === 'function' && humPlayer.isPlaying()) {
      humPlayer.stop('deactivate');
    }
    if (staffInteraction && typeof staffInteraction.endDrag === 'function') {
      staffInteraction.endDrag('deactivate');
    }
    if (typeof draft.flush === 'function') {
      draft.flush();
    }
    return true;
  };

  const handleShortcut = (event) => {
    if (disposed || !event || !isFeatureVisible) return false;
    const key = typeof event.key === 'string' ? event.key : '';

    if (a4ModalView.isOpen()) {
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      if (key === 'Escape') {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        closeA4Modal();
        return true;
      }
      return (
        key === ' '
        || event.code === 'Space'
        || key === 'Delete'
        || key === 'Backspace'
        || key.startsWith('Arrow')
      );
    }

    if (activeSubView === TABS.SCORES) {
      if (event.defaultPrevented || isEditableTarget(event.target)) return false;
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      if (key === 'Escape') {
        if (libraryCtrl.getPlayingAudioScoreId()) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          libraryCtrl.stopPreviewAudio();
          return true;
        }
        if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          capture.cancel('escape');
          notifyToast(i18n.getDict().toasts.recordingCancelled, 'info');
          return true;
        }
        if (detectorCtrl.isAnalyzing()) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          detectorCtrl.cancelAnalysis('escape', false);
          return true;
        }
      }
      return false;
    }

    return detectorCtrl.handleShortcut(event);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    hasHydrated = false;
    unmount();
    detectorCtrl.dispose();
    editDeckCtrl.dispose();
    libraryCtrl.dispose();
    a4ModalView.dispose();
    detectorView.dispose();
    scoresView.dispose();
    if (ownsStaffInteraction && staffInteraction && typeof staffInteraction.dispose === 'function') {
      staffInteraction.dispose();
    }
    if (typeof i18n.dispose === 'function') {
      i18n.dispose();
    }
  };

  return Object.freeze({
    mount,
    unmount,
    activate,
    deactivate,
    syncLanguage,
    syncA4,
    handleShortcut,
    setSubView,
    openA4Modal,
    closeA4Modal,
    saveScore: (saveOpts) => libraryCtrl.saveCurrentScore(saveOpts),
    newScore: (newOpts) => libraryCtrl.newScore(newOpts),
    loadDemo: (demoId, demoOpts) => libraryCtrl.loadDemo(demoId, demoOpts),
    toggleRec: () => detectorCtrl.toggleRec(),
    togglePlay: () => detectorCtrl.togglePlay(),
    toggleRawHum: () => detectorCtrl.toggleRawHum(),
    exportScore: (format) => detectorCtrl.exportScore(format),
    getState,
    dispose
  });
}

export const humnoteFeature = createHumNoteFeature();

export const {
  mount,
  unmount,
  activate,
  deactivate,
  syncLanguage,
  syncA4,
  handleShortcut,
  setSubView,
  openA4Modal,
  closeA4Modal,
  saveScore,
  newScore,
  loadDemo,
  toggleRec,
  togglePlay,
  toggleRawHum,
  exportScore,
  getState,
  dispose
} = humnoteFeature;

export default humnoteFeature;
