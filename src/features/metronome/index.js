import './styles/metronome.css';
import { DEFAULT_LANG, EVENTS } from '../../shared/core/constants.js';
import { getLang as getConfiguredLang } from '../../shared/core/appConfig.js';
import { eventBus as defaultEventBus } from '../../shared/core/eventBus.js';
import { createI18nLoader } from '../../shared/i18n/index.js';
import { createLookaheadEngine } from './engine/lookaheadEngine.js';
import { createTapTempo } from './engine/tapTempo.js';
import { ko } from './i18n/ko.js';
import { createMetronomeView } from './ui/metronomeView.js';

const RAW_LOCALE_MODULES = import.meta.glob(['./i18n/*.js', '!./i18n/ko.js']);

const LOCALE_MODULES = Object.fromEntries(
  Object.entries(RAW_LOCALE_MODULES).map(([path, loader]) => [
    path.replace(/^\.\/i18n\//, './'),
    loader
  ])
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

const extractTimeSig = (payload) => {
  if (typeof payload === 'string' && payload.trim()) return payload.trim();
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.timeSignature === 'string' && payload.timeSignature.trim()) {
    return payload.timeSignature.trim();
  }
  if (typeof payload.id === 'string' && payload.id.trim()) {
    return payload.id.trim();
  }
  return null;
};

const extractBpm = (payload) => {
  if (typeof payload === 'number' && Number.isFinite(payload)) return payload;
  if (typeof payload === 'string' && payload.trim() !== '') {
    const parsed = Number(payload);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (payload && typeof payload === 'object') {
    const parsed = Number(payload.bpm);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const extractMuted = (payload) => {
  if (typeof payload === 'boolean') return payload;
  if (payload && typeof payload === 'object' && typeof payload.muted === 'boolean') {
    return payload.muted;
  }
  return null;
};

export function createMetronomeFeature(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const resolveConfiguredLang = typeof opts.getLang === 'function' ? opts.getLang : getConfiguredLang;
  const defaultBus = opts.bus || defaultEventBus;

  const i18n = opts.i18n || createI18nLoader(LOCALE_MODULES, {
    baseDict: ko,
    baseLang: 'ko',
    fallbackLang: 'en',
    defaultLang: DEFAULT_LANG,
    syncDocumentLang: false,
    getConfiguredLang: resolveConfiguredLang
  });

  const engine = opts.engine || createLookaheadEngine(opts.engineOptions);
  const tapTempo = opts.tapTempo || createTapTempo(opts.tapTempoOptions);
  const view = opts.view || createMetronomeView(opts.viewOptions);

  let hostCtx = null;
  let activeBus = defaultBus;
  let containerEl = null;
  let isViewVisible = false;
  let mountSeq = 0;
  let langSeq = 0;
  let disposed = false;
  let unsubscribers = [];

  const emitBus = (event, ...args) => {
    if (!activeBus || typeof activeBus.emit !== 'function') return 0;
    return activeBus.emit(event, ...args);
  };

  const notifyToast = (message, variant = 'info') => {
    if (!message) return;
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

  const getState = () => ({
    ...engine.getState(),
    lang: i18n.getLang(),
    mounted: view.isMounted(),
    activeView: isViewVisible
  });

  const handleEngineBeat = (payload) => {
    if (isViewVisible && view.isMounted()) {
      view.pulseBeat(payload);
    }
    emitBus(EVENTS.METRO_BEAT, payload);
  };

  const handleEngineCountInBeat = (payload) => {
    emitBus(EVENTS.METRO_COUNT_IN_TICK, payload);
  };

  const handleEngineStateChange = (nextState) => {
    if (view.isMounted()) {
      view.syncState(nextState);
    }
    emitBus(EVENTS.METRO_STATE_CHANGE, nextState);
  };

  const handleEngineBpmChange = (bpm, tempoMarking) => {
    emitBus(EVENTS.METRO_BPM_CHANGE, bpm, tempoMarking);
  };

  const handleEngineTimeSigChange = (ts) => {
    emitBus(EVENTS.METRO_TIME_SIG_CHANGE, ts);
  };

  const bindEngineCallbacks = () => {
    engine.setCallbacks({
      onBeat: handleEngineBeat,
      onCountInBeat: handleEngineCountInBeat,
      onStateChange: handleEngineStateChange,
      onBpmChange: handleEngineBpmChange,
      onTimeSigChange: handleEngineTimeSigChange
    });
  };

  const handleUiToggleStart = () => {
    const dict = i18n.getDict();
    if (engine.isActive()) {
      engine.stop('user_stop');
      notifyToast(dict.toastStopped, 'info');
      return false;
    }
    const result = engine.start();
    if (!result || !result.ok) {
      const message = result && result.reason === 'audio_context_unavailable'
        ? dict.toastAudioUnavailable
        : dict.toastStartFailed;
      notifyToast(message, 'error');
      return false;
    }
    notifyToast(dict.toastStarted(result.bpm, result.timeSignature), 'success');
    return true;
  };

  const handleUiBpmChange = (nextBpm) => {
    const parsed = extractBpm(nextBpm);
    if (parsed === null) return engine.getBpm();
    return engine.setBpm(parsed);
  };

  const handleUiBpmStep = (step) => {
    const delta = Number(step);
    if (!Number.isFinite(delta) || delta === 0) return engine.getBpm();
    return engine.nudgeBpm(delta);
  };

  const handleUiTimeSigChange = (nextTimeSig) => {
    const prevId = engine.getTimeSignatureId();
    const ts = engine.setTimeSignature(nextTimeSig);
    if (ts.id !== prevId) {
      notifyToast(i18n.getDict().toastTimeSigUpdated(ts.id), 'info');
    }
    return ts;
  };

  const handleUiSubdivChange = (nextSubdiv) => engine.setSubdiv(nextSubdiv);

  const handleUiTap = () => {
    const result = tapTempo.tap();
    if (!result || result.ignored) return result;
    if (result.bpm !== null) {
      engine.setBpm(result.bpm);
      if (view.isMounted()) {
        view.setTapFeedback({
          type: 'result',
          bpm: result.bpm,
          count: result.tapCount,
          flash: true
        });
      }
      return result;
    }
    if (view.isMounted()) {
      view.setTapFeedback({
        type: result.reset ? 'reset' : 'first',
        flash: true
      });
    }
    return result;
  };

  const handleUiToggleCountIn = () => {
    const nextEnabled = engine.setCountInEnabled(!engine.isCountInEnabled());
    const dict = i18n.getDict();
    notifyToast(nextEnabled ? dict.toastCountInOn : dict.toastCountInOff, 'info');
    return nextEnabled;
  };

  const handleUiToggleMute = () => {
    const nextMuted = engine.setMuted(!engine.isMuted());
    const dict = i18n.getDict();
    notifyToast(nextMuted ? dict.toastMuted : dict.toastUnmuted, 'info');
    return nextMuted;
  };

  const bindViewCallbacks = () => {
    view.setCallbacks({
      onToggleStart: handleUiToggleStart,
      onBpmChange: handleUiBpmChange,
      onBpmStep: handleUiBpmStep,
      onTimeSigChange: handleUiTimeSigChange,
      onSubdivChange: handleUiSubdivChange,
      onTap: handleUiTap,
      onToggleCountIn: handleUiToggleCountIn,
      onToggleMute: handleUiToggleMute
    });
  };

  const handleSetBpmEvent = (payload) => {
    const parsed = extractBpm(payload);
    if (parsed === null) return;
    engine.setBpm(parsed);
  };

  const handleSetTimeSigEvent = (payload) => {
    const tsId = extractTimeSig(payload);
    if (!tsId) return;
    engine.setTimeSignature(tsId);
  };

  const handleSetMutedEvent = (payload) => {
    const muted = extractMuted(payload);
    if (muted === null) return;
    engine.setMuted(muted);
  };

  const handleCountInRequest = (payload = {}) => {
    const req = payload && typeof payload === 'object' ? payload : {};
    const skip = !engine.isCountInEnabled() && (req.force === false || req.respectEnabled === true);
    if (skip) {
      const skippedResult = {
        ok: true,
        completed: true,
        skipped: true,
        resumed: false
      };
      safeInvoke(req.onComplete, skippedResult);
      safeInvoke(req.onResult, skippedResult);
      return Promise.resolve(skippedResult);
    }

    const reqBpm = extractBpm(req.bpm);
    if (reqBpm !== null) {
      engine.setBpm(reqBpm);
    }
    const reqTimeSig = extractTimeSig(req.timeSignature);
    if (reqTimeSig) {
      engine.setTimeSignature(reqTimeSig);
    }

    return engine.startCountIn({
      beats: req.beats,
      resumeMetronome: Boolean(req.resumeMetronome),
      muted: typeof req.muted === 'boolean' ? req.muted : undefined,
      onBeat: typeof req.onBeat === 'function' ? req.onBeat : undefined,
      onComplete: typeof req.onComplete === 'function' ? req.onComplete : undefined
    }).then((result) => {
      safeInvoke(req.onResult, result);
      return result;
    }).catch((error) => {
      const failResult = {
        ok: false,
        completed: false,
        resumed: false,
        reason: 'start_failed',
        error
      };
      safeInvoke(req.onResult, failResult);
      return failResult;
    });
  };

  const handleCancelCountInEvent = (payload) => {
    const reason = typeof payload === 'string' && payload.trim()
      ? payload.trim()
      : (payload && typeof payload === 'object' && typeof payload.reason === 'string'
        ? payload.reason
        : 'cancelled');
    engine.cancelCountIn(reason);
  };

  const syncLanguage = async (lang = undefined) => {
    if (disposed) return i18n.getDict();
    const seq = ++langSeq;
    const dict = await i18n.loadLanguage(resolveLang(lang));
    if (disposed || seq !== langSeq) return i18n.getDict();
    if (view.isMounted()) {
      view.syncDict(dict, engine.getState());
    }
    return dict;
  };

  const unbindBus = () => {
    while (unsubscribers.length > 0) {
      const off = unsubscribers.pop();
      safeInvoke(off);
    }
  };

  const bindBus = (bus) => {
    unbindBus();
    activeBus = bus || defaultBus;
    if (!activeBus || typeof activeBus.on !== 'function') return;
    unsubscribers = [
      activeBus.on(EVENTS.APP_LANG_CHANGE, (nextLang) => {
        syncLanguage(nextLang);
      }),
      activeBus.on(EVENTS.METRO_SET_BPM, handleSetBpmEvent),
      activeBus.on(EVENTS.METRO_SET_TIME_SIG, handleSetTimeSigEvent),
      activeBus.on(EVENTS.METRO_SET_MUTED, handleSetMutedEvent),
      activeBus.on(EVENTS.SCORE_TIME_SIG_CHANGE, handleSetTimeSigEvent),
      activeBus.on(EVENTS.METRO_REQUEST_COUNT_IN, handleCountInRequest),
      activeBus.on(EVENTS.METRO_CANCEL_COUNT_IN, handleCancelCountInEvent)
    ];
  };

  const unmount = () => {
    mountSeq += 1;
    langSeq += 1;
    isViewVisible = false;
    engine.stop('unmount');
    tapTempo.reset('unmount');
    unbindBus();
    engine.setCallbacks({
      onBeat: null,
      onCountInBeat: null,
      onStateChange: null,
      onBpmChange: null,
      onTimeSigChange: null
    });
    view.unmount();
    containerEl = null;
    hostCtx = null;
  };

  const mount = async (container, ctx = {}) => {
    if (disposed || !container) return false;
    unmount();

    const seq = ++mountSeq;
    hostCtx = ctx && typeof ctx === 'object' ? ctx : {};
    containerEl = container;

    const initBpm = extractBpm(hostCtx.bpm);
    if (initBpm !== null) {
      engine.setBpm(initBpm);
    }
    const initTimeSig = extractTimeSig(hostCtx.timeSignature);
    if (initTimeSig) {
      engine.setTimeSignature(initTimeSig);
    }

    const dict = await i18n.loadLanguage(resolveLang(hostCtx.lang));
    if (disposed || seq !== mountSeq || containerEl !== container) {
      return false;
    }

    bindEngineCallbacks();
    bindViewCallbacks();
    bindBus(hostCtx.bus);

    const mounted = view.mount(container, engine.getState(), dict);
    if (!mounted) {
      unmount();
      return false;
    }

    isViewVisible = true;
    emitBus(EVENTS.METRO_STATE_CHANGE, { ...engine.getState(), reason: 'mount' });
    return true;
  };

  const activate = () => {
    if (disposed) return false;
    isViewVisible = true;
    if (view.isMounted()) {
      view.syncState(engine.getState());
    }
    return true;
  };

  const deactivate = () => {
    isViewVisible = false;
    if (view.isMounted()) {
      view.clearBeatHighlights();
    }
    return true;
  };

  const syncA4 = () => true;

  const handleShortcut = (event) => {
    if (disposed || !event || !isViewVisible || !view.isMounted()) return false;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (isEditableTarget(event.target)) return false;

    const key = typeof event.key === 'string' ? event.key : '';
    const lower = key.toLowerCase();
    const prevent = () => {
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    };

    if (key === ' ' || event.code === 'Space') {
      prevent();
      handleUiToggleStart();
      return true;
    }
    if (lower === 't') {
      prevent();
      handleUiTap();
      return true;
    }
    if (lower === 'm') {
      prevent();
      handleUiToggleMute();
      return true;
    }
    if (lower === 'c') {
      prevent();
      handleUiToggleCountIn();
      return true;
    }
    if (key === 'ArrowUp') {
      prevent();
      engine.nudgeBpm(event.shiftKey ? 5 : 1);
      return true;
    }
    if (key === 'ArrowDown') {
      prevent();
      engine.nudgeBpm(event.shiftKey ? -5 : -1);
      return true;
    }
    if (key === 'ArrowRight') {
      prevent();
      engine.nudgeBpm(5);
      return true;
    }
    if (key === 'ArrowLeft') {
      prevent();
      engine.nudgeBpm(-5);
      return true;
    }
    if (key === 'Escape' && engine.isActive()) {
      prevent();
      engine.stop('escape');
      notifyToast(i18n.getDict().toastStopped, 'info');
      return true;
    }
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unmount();
    view.dispose();
    tapTempo.dispose();
    engine.dispose();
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
    start: () => engine.start(),
    stop: (reason) => engine.stop(reason),
    toggleStart: handleUiToggleStart,
    startCountIn: (config) => engine.startCountIn(config),
    cancelCountIn: (reason) => engine.cancelCountIn(reason),
    setBpm: (bpm) => engine.setBpm(bpm),
    nudgeBpm: (delta) => engine.nudgeBpm(delta),
    setTimeSignature: (timeSig) => engine.setTimeSignature(timeSig),
    setSubdiv: (subdiv) => engine.setSubdiv(subdiv),
    setMuted: (muted) => engine.setMuted(muted),
    setCountInEnabled: (enabled) => engine.setCountInEnabled(enabled),
    tap: handleUiTap,
    getState,
    dispose
  });
}

export const metronomeFeature = createMetronomeFeature();

export const {
  mount,
  unmount,
  activate,
  deactivate,
  syncLanguage,
  syncA4,
  handleShortcut,
  start,
  stop,
  toggleStart,
  startCountIn,
  cancelCountIn,
  setBpm,
  nudgeBpm,
  setTimeSignature,
  setSubdiv,
  setMuted,
  setCountInEnabled,
  tap,
  getState,
  dispose
} = metronomeFeature;

export default metronomeFeature;
