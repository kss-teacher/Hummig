import {
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  EVENTS,
  MIC_PROFILES,
  TUNER_FFT_SIZE,
  TUNER_IN_TUNE_CENTS,
  TUNER_SILENCE_RESET_MS
} from '../../shared/core/constants.js';
import {
  getA4Freq as getConfiguredA4Freq,
  getLang as getConfiguredLang
} from '../../shared/core/appConfig.js';
import { eventBus as defaultEventBus } from '../../shared/core/eventBus.js';
import { micEngine as defaultMicEngine } from '../../shared/audio/micEngine.js';
import { createI18nLoader } from '../../shared/i18n/index.js';
import {
  DEFAULT_TUNER_PRESET_ID,
  getPresetStringByNumber,
  getTunerPreset,
  resolveTunerPresetId
} from './data/presets.js';
import {
  DEFAULT_MAX_DISPLAY_CENTS,
  createTunerAnalyzer
} from './engine/tunerAnalyzer.js';
import { createArpeggiator } from './engine/arpeggiator.js';
import { ko } from './i18n/ko.js';
import { createTunerView } from './ui/tunerView.js';

const MIC_OWNER = 'tuner';
const DEFAULT_ANALYSIS_INTERVAL_MS = 36;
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

const toPositiveFreq = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const getPresetLabel = (presetId, dict) => {
  const preset = getTunerPreset(presetId);
  if (dict && dict.presetLabels && dict.presetLabels[preset.id]) {
    return dict.presetLabels[preset.id];
  }
  return preset.label || preset.id;
};

const getErrorMessage = (reason, dict) => {
  const map = dict && dict.errors && typeof dict.errors === 'object' ? dict.errors : ko.errors;
  if (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(map, reason)) {
    return map[reason];
  }
  return (dict && dict.toastStartFailed) || ko.toastStartFailed;
};

export function createTunerFeature(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const resolveConfiguredLang = typeof opts.getLang === 'function' ? opts.getLang : getConfiguredLang;
  const resolveConfiguredA4 = typeof opts.getA4Freq === 'function' ? opts.getA4Freq : getConfiguredA4Freq;
  const defaultBus = opts.bus || defaultEventBus;
  const mic = opts.micEngine || defaultMicEngine;
  const forceMic = Boolean(opts.forceMic);
  const analysisIntervalMs = Number.isFinite(Number(opts.analysisIntervalMs)) && Number(opts.analysisIntervalMs) >= 10
    ? Number(opts.analysisIntervalMs)
    : DEFAULT_ANALYSIS_INTERVAL_MS;

  const i18n = opts.i18n || createI18nLoader(LOCALE_MODULES, {
    baseDict: ko,
    baseLang: 'ko',
    fallbackLang: 'en',
    defaultLang: DEFAULT_LANG,
    syncDocumentLang: false,
    getConfiguredLang: resolveConfiguredLang
  });

  const initialPresetId = resolveTunerPresetId(opts.presetId ?? DEFAULT_TUNER_PRESET_ID);
  const initialA4 = toPositiveFreq(opts.a4Freq) ?? toPositiveFreq(safeInvoke(resolveConfiguredA4)) ?? DEFAULT_A4_FREQ;

  const analyzer = opts.analyzer || createTunerAnalyzer({
    presetId: initialPresetId,
    a4Freq: initialA4,
    inTuneCents: TUNER_IN_TUNE_CENTS,
    silenceResetMs: TUNER_SILENCE_RESET_MS,
    maxDisplayCents: DEFAULT_MAX_DISPLAY_CENTS,
    ...(opts.analyzerOptions && typeof opts.analyzerOptions === 'object' ? opts.analyzerOptions : {})
  });

  const arpeggiator = opts.arpeggiator || createArpeggiator({
    presetId: initialPresetId,
    a4Freq: initialA4,
    getA4Freq: resolveConfiguredA4,
    ...(opts.arpeggiatorOptions && typeof opts.arpeggiatorOptions === 'object' ? opts.arpeggiatorOptions : {})
  });

  const view = opts.view || createTunerView(opts.viewOptions);

  let hostCtx = null;
  let activeBus = defaultBus;
  let containerEl = null;
  let isViewVisible = false;
  let isMicRunning = false;
  let isMicStarting = false;
  let micStartSeq = 0;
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

  const resolveA4 = (a4Override = undefined) => (
    toPositiveFreq(a4Override) ??
    toPositiveFreq(safeInvoke(resolveConfiguredA4)) ??
    toPositiveFreq(hostCtx && hostCtx.a4Freq) ??
    DEFAULT_A4_FREQ
  );

  const isOwnedMicActive = () => Boolean(
    mic && typeof mic.isOwnedBy === 'function' && mic.isOwnedBy(MIC_OWNER)
  );

  const buildViewState = () => {
    const aState = analyzer.getState();
    const pState = arpeggiator.getState();
    const isArpPlaying = Boolean(pState.isPlaying);
    const isRefPlaying = Boolean(pState.isRefPlaying);
    const activeNote = pState.activeNote && typeof pState.activeNote === 'object' ? pState.activeNote : null;
    const activeAudioStringNumber = (isArpPlaying || isRefPlaying) ? pState.activeStringNumber : null;
    const activeAudioMidi = (isArpPlaying || isRefPlaying) && pState.activeMidi >= 0 ? pState.activeMidi : null;
    const activeAudioFreq = (isArpPlaying || isRefPlaying) && activeNote
      ? (Number(activeNote.displayFreq ?? activeNote.freq) || 0)
      : 0;
    const activeAudioLabel = (isArpPlaying || isRefPlaying) && activeNote && typeof activeNote.label === 'string'
      ? activeNote.label
      : '';
    const isA4RefActive = Boolean(isRefPlaying && activeAudioStringNumber === null && activeAudioMidi === 69);

    return {
      presetId: aState.presetId,
      instrument: aState.instrument,
      mode: aState.mode,
      a4Freq: aState.a4Freq,
      inTuneCents: aState.inTuneCents,
      maxDisplayCents: aState.maxDisplayCents,
      isRunning: isMicRunning || isOwnedMicActive(),
      lockedStringNumber: aState.lockedStringNumber,
      direction: pState.direction,
      waveType: pState.waveType,
      loop: Boolean(pState.loop),
      isArpPlaying,
      isRefPlaying,
      isA4RefActive,
      activeAudioStringNumber,
      activeAudioMidi,
      activeAudioFreq,
      activeAudioLabel,
      arpStepIndex: isArpPlaying && pState.currentStepIndex >= 0 ? pState.currentStepIndex : null,
      arpTotalSteps: isArpPlaying ? pState.sequenceLength : 0
    };
  };

  const getState = () => ({
    ...buildViewState(),
    isMicStarting,
    lang: i18n.getLang(),
    mounted: view.isMounted(),
    activeView: isViewVisible,
    lastReading: analyzer.getResult()
  });

  const handleAnalyzerResult = (reading) => {
    if (!isViewVisible || !view.isMounted()) return;
    if (reading && reading.hasSignal) {
      view.updateReading(reading);
    } else {
      view.clearReading();
    }
  };

  const handleMicFrame = (frame) => {
    if (!isMicRunning) return;
    analyzer.processFrame(frame);
  };

  const clearMicState = (reason = 'stop') => {
    const wasRunning = isMicRunning;
    isMicRunning = false;
    isMicStarting = false;
    analyzer.reset(reason, { emit: false });
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    return wasRunning;
  };

  const handleMicRevoke = () => {
    micStartSeq += 1;
    const wasRunning = clearMicState('owner_preempted');
    if (wasRunning && !disposed) {
      notifyToast(i18n.getDict().toastMicPreempted, 'warning');
    }
  };

  const handleMicStateChange = (payload) => {
    if (!isMicRunning || isMicStarting) return;
    if (payload && payload.owner === MIC_OWNER && payload.isRunning) return;
    if (isOwnedMicActive()) return;
    clearMicState((payload && payload.reason) || 'mic_stopped');
  };

  const stopMic = (reason = 'stop', { silent = true } = {}) => {
    micStartSeq += 1;
    const owned = isOwnedMicActive();
    const hadActivity = isMicRunning || isMicStarting || owned;
    if (owned && mic && typeof mic.stop === 'function') {
      mic.stop(MIC_OWNER, { reason });
    } else if (isMicStarting && mic && typeof mic.stop === 'function') {
      mic.stop(MIC_OWNER, { reason });
    }
    clearMicState(reason);
    if (hadActivity && !silent) {
      notifyToast(i18n.getDict().toastStopped, 'info');
    }
    return hadActivity;
  };

  const startMic = async () => {
    if (disposed) return { ok: false, reason: 'disposed' };
    if (isMicStarting) return { ok: false, reason: 'starting' };
    if (isMicRunning && isOwnedMicActive()) {
      return { ok: true, reused: true, ...getState() };
    }
    if (!mic || typeof mic.start !== 'function') {
      const msg = getErrorMessage('start_failed', i18n.getDict());
      notifyToast(msg, 'error');
      return { ok: false, reason: 'start_failed' };
    }

    arpeggiator.stop('mic_start');

    const seq = ++micStartSeq;
    isMicStarting = true;
    analyzer.reset('mic_start', { emit: false });

    const result = await mic.start({
      owner: MIC_OWNER,
      profile: MIC_PROFILES.TUNER,
      fftSize: TUNER_FFT_SIZE,
      force: forceMic,
      analysisIntervalMs,
      emitFrames: false,
      analysisPaused: false,
      onFrame: handleMicFrame,
      onRevoke: handleMicRevoke
    });

    if (disposed || seq !== micStartSeq || !isViewVisible) {
      if (result && result.ok && isOwnedMicActive()) {
        mic.stop(MIC_OWNER, { reason: 'cancelled' });
      }
      if (seq === micStartSeq) {
        isMicStarting = false;
      }
      return { ok: false, reason: 'cancelled' };
    }

    isMicStarting = false;

    if (!result || !result.ok) {
      isMicRunning = false;
      if (view.isMounted()) {
        view.syncState(buildViewState());
      }
      const dict = i18n.getDict();
      const reason = (result && result.reason) || 'start_failed';
      const variant = reason === 'busy' ? 'warning' : 'error';
      notifyToast(getErrorMessage(reason, dict), variant);
      return { ok: false, reason };
    }

    isMicRunning = true;
    const dict = i18n.getDict();
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    notifyToast(dict.toastStarted(getPresetLabel(analyzer.getState().presetId, dict)), 'success');
    return { ok: true, ...getState() };
  };

  const handleToggleMic = () => {
    if (isMicRunning || isMicStarting || isOwnedMicActive()) {
      stopMic('user_stop', { silent: false });
      return Promise.resolve({ ok: true, isRunning: false });
    }
    return startMic();
  };

  const handlePresetChange = (presetId) => {
    const resolved = resolveTunerPresetId(presetId);
    const prevId = analyzer.getState().presetId;
    arpeggiator.setPreset(resolved);
    analyzer.setPreset(resolved, { reset: true });
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    if (resolved !== prevId) {
      const dict = i18n.getDict();
      notifyToast(dict.toastPresetChanged(getPresetLabel(resolved, dict)), 'info');
    }
    return getTunerPreset(resolved);
  };

  const handleSelectString = (stringNumber) => {
    const dict = i18n.getDict();
    const { presetId, a4Freq } = analyzer.getState();
    const result = arpeggiator.toggleString(stringNumber, { presetId, a4Freq });
    if (!result || !result.ok) {
      notifyToast(getErrorMessage(result && result.reason, dict), 'error');
      return result;
    }
    if (result.isRefPlaying && result.note) {
      notifyToast(dict.toastRefTone(result.note.label, result.note.displayFreq ?? result.note.freq), 'info');
    } else {
      notifyToast(dict.toastRefStopped, 'info');
    }
    return result;
  };

  const handleToggleLock = (stringNumber) => {
    const dict = i18n.getDict();
    const prevLocked = analyzer.getState().lockedStringNumber;
    const nextLocked = (stringNumber === null || stringNumber === undefined)
      ? analyzer.setLockedString(null)
      : analyzer.toggleLockedString(stringNumber);
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    if (nextLocked !== prevLocked) {
      if (nextLocked === null) {
        notifyToast(dict.toastStringUnlocked, 'info');
      } else {
        const { presetId, a4Freq } = analyzer.getState();
        const spec = getPresetStringByNumber(presetId, nextLocked, a4Freq);
        if (spec) {
          notifyToast(dict.toastStringLocked(spec.stringNumber, spec.label), 'info');
        }
      }
    }
    return nextLocked;
  };

  const handleToggleArp = () => {
    const dict = i18n.getDict();
    const { presetId, a4Freq, mode } = analyzer.getState();
    if (mode === 'chromatic') {
      notifyToast(dict.toastNoStrings, 'warning');
      return { ok: false, reason: 'no_strings', isPlaying: false };
    }
    const result = arpeggiator.toggleArpeggio({ presetId, a4Freq });
    if (!result || !result.ok) {
      const reason = (result && result.reason) || 'start_failed';
      notifyToast(getErrorMessage(reason, dict), reason === 'no_strings' ? 'warning' : 'error');
      return result;
    }
    if (result.isPlaying) {
      notifyToast(dict.toastArpStarted(getPresetLabel(presetId, dict)), 'info');
    } else {
      notifyToast(dict.toastArpStopped, 'info');
    }
    return result;
  };

  const handleDirectionChange = (direction) => arpeggiator.setDirection(direction);

  const handleToggleLoop = () => {
    const dict = i18n.getDict();
    const nextLoop = arpeggiator.setLoop(!arpeggiator.getState().loop);
    notifyToast(nextLoop ? dict.toastLoopOn : dict.toastLoopOff, 'info');
    return nextLoop;
  };

  const handleWaveChange = (waveType) => arpeggiator.setWaveType(waveType);

  const handleToggleA4Ref = () => {
    const dict = i18n.getDict();
    const pState = arpeggiator.getState();
    const isA4Active = Boolean(pState.isRefPlaying && pState.activeStringNumber === null && pState.activeMidi === 69);
    if (isA4Active) {
      arpeggiator.stopRefTone('toggle_stop');
      notifyToast(dict.toastRefStopped, 'info');
      return { ok: true, isRefPlaying: false };
    }
    const a4Freq = analyzer.getState().a4Freq;
    const result = arpeggiator.playReferenceA4({ a4Freq });
    if (!result || !result.ok) {
      notifyToast(getErrorMessage(result && result.reason, dict), 'error');
      return result;
    }
    const freq = result.note ? (result.note.displayFreq ?? result.note.freq) : a4Freq;
    notifyToast(dict.toastRefTone('A4', freq), 'info');
    return result;
  };

  const handleArpStateChange = (playbackState) => {
    if (view.isMounted()) {
      view.syncPlaybackState(playbackState);
    }
  };

  const handleArpComplete = () => {
    if (!isViewVisible) return;
    notifyToast(i18n.getDict().toastArpCompleted, 'info');
  };

  const bindEngineCallbacks = () => {
    analyzer.setCallbacks({ onResult: handleAnalyzerResult });
    arpeggiator.setCallbacks({
      onStateChange: handleArpStateChange,
      onComplete: handleArpComplete
    });
  };

  const unbindEngineCallbacks = () => {
    analyzer.setCallbacks({ onResult: null });
    arpeggiator.setCallbacks({ onStateChange: null, onComplete: null });
  };

  const bindViewCallbacks = () => {
    view.setCallbacks({
      onToggleMic: handleToggleMic,
      onPresetChange: handlePresetChange,
      onSelectString: handleSelectString,
      onToggleLock: handleToggleLock,
      onToggleArp: handleToggleArp,
      onDirectionChange: handleDirectionChange,
      onToggleLoop: handleToggleLoop,
      onWaveChange: handleWaveChange,
      onToggleA4Ref: handleToggleA4Ref
    });
  };

  const syncLanguage = async (lang = undefined) => {
    if (disposed) return i18n.getDict();
    const seq = ++langSeq;
    const dict = await i18n.loadLanguage(resolveLang(lang));
    if (disposed || seq !== langSeq) return i18n.getDict();
    if (view.isMounted()) {
      view.syncDict(dict, buildViewState());
    }
    return dict;
  };

  const syncA4 = (a4Freq = undefined, syncOptions = {}) => {
    if (disposed) return analyzer.getState().a4Freq;
    const nextA4 = resolveA4(a4Freq);
    const prevA4 = analyzer.getState().a4Freq;
    analyzer.setA4Freq(nextA4);
    arpeggiator.setA4Freq(nextA4);
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    if (syncOptions && syncOptions.notify && nextA4 !== prevA4) {
      notifyToast(i18n.getDict().toastA4Updated(nextA4), 'info');
    }
    return nextA4;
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
      activeBus.on(EVENTS.APP_A4_CHANGE, (nextA4) => {
        syncA4(nextA4, { notify: false });
      }),
      activeBus.on(EVENTS.MIC_STATE_CHANGE, handleMicStateChange)
    ];
  };

  const stopAudio = (reason = 'stop') => arpeggiator.stop(reason);

  const unmount = () => {
    mountSeq += 1;
    langSeq += 1;
    isViewVisible = false;
    stopMic('unmount', { silent: true });
    arpeggiator.stop('unmount');
    unbindBus();
    unbindEngineCallbacks();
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

    const a4Freq = resolveA4(hostCtx.a4Freq);
    analyzer.setA4Freq(a4Freq);
    arpeggiator.setA4Freq(a4Freq);
    if (hostCtx.presetId !== undefined) {
      const presetId = resolveTunerPresetId(hostCtx.presetId);
      analyzer.setPreset(presetId);
      arpeggiator.setPreset(presetId);
    }

    const dict = await i18n.loadLanguage(resolveLang(hostCtx.lang));
    if (disposed || seq !== mountSeq || containerEl !== container) {
      return false;
    }

    bindEngineCallbacks();
    bindViewCallbacks();
    bindBus(hostCtx.bus);

    const mounted = view.mount(container, buildViewState(), dict);
    if (!mounted) {
      unmount();
      return false;
    }

    isViewVisible = true;
    return true;
  };

  const activate = () => {
    if (disposed) return false;
    isViewVisible = true;
    syncA4(resolveA4(), { notify: false });
    if (view.isMounted()) {
      view.syncState(buildViewState());
    }
    return true;
  };

  const deactivate = () => {
    isViewVisible = false;
    stopMic('deactivate', { silent: true });
    arpeggiator.stop('deactivate');
    if (view.isMounted()) {
      view.clearReading();
      view.syncState(buildViewState());
    }
    return true;
  };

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
      handleToggleMic();
      return true;
    }
    if (lower === 'a' && analyzer.getState().mode !== 'chromatic') {
      prevent();
      handleToggleArp();
      return true;
    }
    if (lower === 'r') {
      prevent();
      handleToggleA4Ref();
      return true;
    }
    if (lower === 'l' && analyzer.getState().mode !== 'chromatic') {
      prevent();
      handleToggleLoop();
      return true;
    }
    if (lower === 'u' && analyzer.getState().lockedStringNumber !== null) {
      prevent();
      handleToggleLock(null);
      return true;
    }
    if (/^[1-9]$/.test(key)) {
      const num = Number(key);
      const { presetId, a4Freq, mode } = analyzer.getState();
      if (mode !== 'chromatic' && getPresetStringByNumber(presetId, num, a4Freq)) {
        prevent();
        if (event.shiftKey) {
          handleToggleLock(num);
        } else {
          handleSelectString(num);
        }
        return true;
      }
    }
    if (key === 'Escape') {
      if (arpeggiator.isActive()) {
        prevent();
        arpeggiator.stop('escape');
        notifyToast(i18n.getDict().toastArpStopped, 'info');
        return true;
      }
      if (isMicRunning || isMicStarting || isOwnedMicActive()) {
        prevent();
        stopMic('escape', { silent: false });
        return true;
      }
    }
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unmount();
    view.dispose();
    arpeggiator.dispose();
    analyzer.dispose();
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
    startMic,
    stopMic,
    toggleMic: handleToggleMic,
    setPreset: handlePresetChange,
    selectString: handleSelectString,
    setLockedString: (stringNumber) => analyzer.setLockedString(stringNumber),
    toggleLock: handleToggleLock,
    playArpeggio: (overrideOptions) => arpeggiator.playArpeggio(overrideOptions),
    toggleArp: handleToggleArp,
    stopAudio,
    toggleA4Ref: handleToggleA4Ref,
    setDirection: handleDirectionChange,
    setLoop: (loop) => arpeggiator.setLoop(loop),
    toggleLoop: handleToggleLoop,
    setWaveType: handleWaveChange,
    getState,
    dispose
  });
}

export const tunerFeature = createTunerFeature();

export const {
  mount,
  unmount,
  activate,
  deactivate,
  syncLanguage,
  syncA4,
  handleShortcut,
  startMic,
  stopMic,
  toggleMic,
  setPreset,
  selectString,
  setLockedString,
  toggleLock,
  playArpeggio,
  toggleArp,
  stopAudio,
  toggleA4Ref,
  setDirection,
  setLoop,
  toggleLoop,
  setWaveType,
  getState,
  dispose
} = tunerFeature;

export default tunerFeature;
