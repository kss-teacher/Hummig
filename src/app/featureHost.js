import {
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  EVENTS,
  FEATURES,
  TABS,
  TAB_TO_FEATURE
} from '../shared/core/constants.js';
import {
  getA4Freq as defaultGetA4Freq,
  getLang as defaultGetConfiguredLang
} from '../shared/core/appConfig.js';
import { eventBus as defaultEventBus } from '../shared/core/eventBus.js';
import { showToast as defaultShowToast } from '../shared/ui/domHelpers.js';
import { createErrorBoundary } from '../shared/ui/errorBoundary.js';
import { getDict as defaultGetSharedDict } from '../shared/i18n/index.js';

const FEATURE_IDS = Object.freeze([
  FEATURES.HUMNOTE,
  FEATURES.TUNER,
  FEATURES.METRONOME
]);

const VALID_TABS = Object.freeze(Object.values(TABS));

const DEFAULT_FEATURE_LOADERS = Object.freeze({
  [FEATURES.HUMNOTE]: () => import('../features/humnote/index.js'),
  [FEATURES.TUNER]: () => import('../features/tuner/index.js'),
  [FEATURES.METRONOME]: () => import('../features/metronome/index.js')
});

const FALLBACK_FEATURE_LABELS = Object.freeze({
  [FEATURES.HUMNOTE]: 'HumNote',
  [FEATURES.TUNER]: 'Tuner',
  [FEATURES.METRONOME]: 'Metronome'
});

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

const normalizeTab = (tab, fallback = TABS.DETECTOR) => {
  if (VALID_TABS.includes(tab)) return tab;
  return VALID_TABS.includes(fallback) ? fallback : TABS.DETECTOR;
};

const isValidFeatureId = (featureId) => (
  typeof featureId === 'string' && FEATURE_IDS.includes(featureId)
);

const resolveFeatureForTab = (tab) => (
  TAB_TO_FEATURE[normalizeTab(tab)] || FEATURES.HUMNOTE
);

const resolveSubViewForTab = (tab) => (
  tab === TABS.SCORES ? TABS.SCORES : (tab === TABS.DETECTOR ? TABS.DETECTOR : undefined)
);

const normalizeLangCode = (value, fallback = DEFAULT_LANG) => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);

const toPositiveFreq = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const isFeatureApi = (candidate) => Boolean(
  candidate &&
  typeof candidate === 'object' &&
  typeof candidate.mount === 'function'
);

const extractFeatureApi = (mod) => {
  if (!mod) return null;
  if (isFeatureApi(mod)) return mod;
  if (isFeatureApi(mod.default)) return mod.default;
  return null;
};

const resolveDocument = (container, overrideDoc) => {
  if (overrideDoc) return overrideDoc;
  if (container && container.ownerDocument) return container.ownerDocument;
  return typeof document !== 'undefined' ? document : null;
};

export function createFeatureHost(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const bus = opts.bus !== undefined ? opts.bus : defaultEventBus;
  const resolveConfiguredLang = typeof opts.getLang === 'function'
    ? opts.getLang
    : defaultGetConfiguredLang;
  const resolveConfiguredA4 = typeof opts.getA4Freq === 'function'
    ? opts.getA4Freq
    : defaultGetA4Freq;
  const resolveSharedDict = typeof opts.getSharedDict === 'function'
    ? opts.getSharedDict
    : defaultGetSharedDict;
  const toastFn = typeof opts.showToast === 'function'
    ? opts.showToast
    : defaultShowToast;
  const loaders = {
    ...DEFAULT_FEATURE_LOADERS,
    ...(isPlainObject(opts.loaders) ? opts.loaders : {})
  };
  const errorBoundary = opts.errorBoundary || createErrorBoundary({
    document: opts.document,
    onError: typeof opts.onError === 'function' ? opts.onError : undefined
  });

  const callbacks = {
    onTabChange: typeof opts.onTabChange === 'function' ? opts.onTabChange : null,
    onStateChange: typeof opts.onStateChange === 'function' ? opts.onStateChange : null,
    onError: typeof opts.onError === 'function' ? opts.onError : null
  };

  const moduleCache = new Map();
  const records = new Map();

  let hostContainerEl = null;
  let modalsRootEl = opts.modalsRoot || null;
  let currentLang = normalizeLangCode(opts.lang ?? safeInvoke(resolveConfiguredLang), DEFAULT_LANG);
  let currentA4Freq = toPositiveFreq(opts.a4Freq) ?? toPositiveFreq(safeInvoke(resolveConfiguredA4)) ?? DEFAULT_A4_FREQ;
  let activeTab = normalizeTab(opts.initialTab, TABS.DETECTOR);
  let activeFeatureId = resolveFeatureForTab(activeTab);
  let switchSeq = 0;
  let mountCounter = 0;
  let unsubBusList = [];
  let disposed = false;

  const getSharedDict = () => {
    const raw = safeInvoke(resolveSharedDict);
    return isPlainObject(raw) ? raw : {};
  };

  const getErrorBoundaryLabels = () => {
    const dict = getSharedDict();
    return isPlainObject(dict.errorBoundary) ? dict.errorBoundary : {};
  };

  const getFeatureDisplayName = (featureId) => {
    const dict = getSharedDict();
    if (featureId === FEATURES.HUMNOTE) {
      const det = typeof dict.tabDetector === 'string' ? dict.tabDetector.trim() : '';
      const lib = typeof dict.tabScores === 'string' ? dict.tabScores.trim() : '';
      if (det && lib) return `${det} · ${lib}`;
      return FALLBACK_FEATURE_LABELS[FEATURES.HUMNOTE];
    }
    if (featureId === FEATURES.TUNER) {
      return typeof dict.tabTuner === 'string' && dict.tabTuner.trim()
        ? dict.tabTuner.trim()
        : FALLBACK_FEATURE_LABELS[FEATURES.TUNER];
    }
    if (featureId === FEATURES.METRONOME) {
      return typeof dict.tabMetronome === 'string' && dict.tabMetronome.trim()
        ? dict.tabMetronome.trim()
        : FALLBACK_FEATURE_LABELS[FEATURES.METRONOME];
    }
    return String(featureId || '');
  };

  const syncBoundaryLabels = () => {
    if (errorBoundary && typeof errorBoundary.setDefaultLabels === 'function') {
      safeInvoke(() => errorBoundary.setDefaultLabels(getErrorBoundaryLabels()));
    }
  };

  const notifyToast = (message, variant = 'error') => {
    if (!message || typeof toastFn !== 'function') return;
    safeInvoke(toastFn, message, { variant });
  };

  const ensureRecord = (featureId) => {
    let record = records.get(featureId);
    if (!record) {
      record = {
        id: featureId,
        status: 'idle',
        instance: null,
        error: null,
        active: false,
        mounted: false,
        mountSeq: 0,
        loadPromise: null,
        slotEl: null,
        loadingEl: null,
        contentEl: null,
        errorEl: null
      };
      records.set(featureId, record);
    }
    return record;
  };

  const emitStateChange = (reason = 'update', featureId = activeFeatureId) => {
    if (!callbacks.onStateChange) return;
    safeInvoke(callbacks.onStateChange, getState(), { reason, featureId });
  };

  const resolveLang = (langOverride = undefined) => (
    normalizeLangCode(langOverride ?? safeInvoke(resolveConfiguredLang), currentLang)
  );

  const resolveA4 = (a4Override = undefined) => (
    toPositiveFreq(a4Override)
    ?? toPositiveFreq(safeInvoke(resolveConfiguredA4))
    ?? currentA4Freq
    ?? DEFAULT_A4_FREQ
  );

  const setElHidden = (el, hidden) => {
    if (!el || !el.classList) return;
    el.classList.toggle('hidden', Boolean(hidden));
  };

  const createFeatureSlotDom = (record) => {
    if (record.slotEl && record.contentEl && record.errorEl) {
      return true;
    }
    if (!hostContainerEl) return false;
    const doc = resolveDocument(hostContainerEl, opts.document);
    if (!doc || typeof doc.createElement !== 'function' || typeof hostContainerEl.appendChild !== 'function') {
      return false;
    }

    const slotEl = doc.createElement('div');
    slotEl.setAttribute('data-feature-slot', record.id);
    if (slotEl.classList) {
      slotEl.classList.add('hidden');
    }

    const loadingEl = doc.createElement('div');
    loadingEl.setAttribute('data-feature-loading', record.id);
    loadingEl.setAttribute('role', 'status');
    loadingEl.setAttribute('aria-live', 'polite');
    loadingEl.className = 'hidden studio-card p-6 text-center text-xs font-bold text-slate-400';
    loadingEl.textContent = 'Loading…';

    const contentEl = doc.createElement('div');
    contentEl.setAttribute('data-feature-content', record.id);

    const errorEl = doc.createElement('div');
    errorEl.setAttribute('data-feature-error', record.id);
    if (errorEl.classList) {
      errorEl.classList.add('hidden');
    }

    slotEl.appendChild(loadingEl);
    slotEl.appendChild(contentEl);
    slotEl.appendChild(errorEl);
    hostContainerEl.appendChild(slotEl);

    record.slotEl = slotEl;
    record.loadingEl = loadingEl;
    record.contentEl = contentEl;
    record.errorEl = errorEl;
    return true;
  };

  const removeFeatureSlotDom = (record) => {
    if (record.errorEl && errorBoundary && typeof errorBoundary.clear === 'function') {
      safeInvoke(() => errorBoundary.clear(record.errorEl));
    }
    if (record.slotEl && typeof record.slotEl.remove === 'function') {
      record.slotEl.remove();
    }
    record.slotEl = null;
    record.loadingEl = null;
    record.contentEl = null;
    record.errorEl = null;
  };

  const setSlotMode = (record, mode) => {
    if (!record) return;
    setElHidden(record.loadingEl, mode !== 'loading');
    setElHidden(record.contentEl, mode !== 'content');
    setElHidden(record.errorEl, mode !== 'error');
  };

  const hideAllOtherSlots = (visibleFeatureId) => {
    records.forEach((record) => {
      if (record.id !== visibleFeatureId) {
        setElHidden(record.slotEl, true);
      }
    });
  };

  const buildFeatureContext = (featureId, subView, tab) => ({
    bus,
    lang: currentLang,
    a4Freq: currentA4Freq,
    featureId,
    tab: tab || activeTab,
    subView,
    modalsRoot: modalsRootEl,
    showToast: (message, toastOptions) => {
      if (typeof toastFn === 'function') {
        safeInvoke(toastFn, message, toastOptions);
      } else if (bus && typeof bus.emit === 'function') {
        bus.emit(EVENTS.APP_TOAST, message, toastOptions);
      }
    },
    setActiveTab: (nextTab) => {
      const normalized = normalizeTab(nextTab, activeTab);
      if (callbacks.onTabChange) {
        safeInvoke(callbacks.onTabChange, normalized);
        return normalized;
      }
      activateTab(normalized);
      return normalized;
    }
  });

  const safeUnmountInstance = (instance) => {
    if (!instance || typeof instance.unmount !== 'function') return;
    try {
      instance.unmount();
    } catch {}
  };

  const isolateFeatureError = (record, error, phase = 'runtime', notify = true) => {
    if (!record) return;
    record.error = error;
    record.status = 'error';
    record.active = false;
    record.mounted = false;

    if (record.instance) {
      safeUnmountInstance(record.instance);
    }

    if (callbacks.onError) {
      safeInvoke(callbacks.onError, error, { featureId: record.id, phase });
    }

    syncBoundaryLabels();
    if (record.errorEl && errorBoundary && typeof errorBoundary.show === 'function') {
      setSlotMode(record, 'error');
      const labels = getErrorBoundaryLabels();
      errorBoundary.show(record.errorEl, {
        featureName: getFeatureDisplayName(record.id),
        error,
        title: labels.title,
        message: labels.message,
        retryLabel: labels.retryLabel,
        detailLabel: labels.detailLabel,
        labels,
        showRetry: true,
        showDetails: true,
        onError: callbacks.onError,
        onRetry: () => retryFeature(record.id)
      });
    }

    if (notify) {
      const dict = getSharedDict();
      if (typeof dict.toastFeatureLoadError === 'string' && dict.toastFeatureLoadError) {
        notifyToast(dict.toastFeatureLoadError, 'error');
      }
    }

    emitStateChange('error', record.id);
  };

  const loadFeatureModule = async (featureId) => {
    if (!isValidFeatureId(featureId)) {
      throw new Error(`Unknown feature: ${String(featureId)}`);
    }
    if (moduleCache.has(featureId)) {
      return moduleCache.get(featureId);
    }
    const record = ensureRecord(featureId);
    if (record.loadPromise) {
      return record.loadPromise;
    }
    const loader = loaders[featureId];
    if (typeof loader !== 'function') {
      throw new Error(`Missing loader for feature: ${featureId}`);
    }

    const promise = Promise.resolve()
      .then(() => loader())
      .then((mod) => {
        const api = extractFeatureApi(mod);
        if (!api) {
          throw new Error(`Invalid feature entry module: ${featureId}`);
        }
        moduleCache.set(featureId, api);
        return api;
      })
      .finally(() => {
        if (record.loadPromise === promise) {
          record.loadPromise = null;
        }
      });

    record.loadPromise = promise;
    return promise;
  };

  const deactivateRecord = (record) => {
    if (!record) return;
    record.active = false;
    setElHidden(record.slotEl, true);
    if (!record.mounted || !record.instance || record.status !== 'mounted') {
      return;
    }
    if (typeof record.instance.deactivate === 'function') {
      try {
        record.instance.deactivate();
      } catch (error) {
        isolateFeatureError(record, error, 'deactivate', false);
      }
    }
  };

  const invokeActivateOnRecord = async (record, subView) => {
    if (!record || !record.instance || record.status !== 'mounted') return false;
    try {
      if (typeof record.instance.activate === 'function') {
        await record.instance.activate(subView);
      }
      record.active = true;
      setSlotMode(record, 'content');
      setElHidden(record.slotEl, false);
      return true;
    } catch (error) {
      isolateFeatureError(record, error, 'activate', true);
      return false;
    }
  };

  const mountFeature = async (featureId, mountOptions = {}) => {
    if (disposed || !isValidFeatureId(featureId)) {
      return { ok: false, reason: disposed ? 'disposed' : 'invalid_feature', featureId };
    }
    if (!hostContainerEl) {
      return { ok: false, reason: 'not_attached', featureId };
    }

    const cfg = isPlainObject(mountOptions) ? mountOptions : {};
    const record = ensureRecord(featureId);
    if (!createFeatureSlotDom(record)) {
      return { ok: false, reason: 'slot_failed', featureId };
    }

    if (record.mounted && record.instance && record.status === 'mounted' && cfg.force !== true) {
      if (cfg.activate === true) {
        const activated = await invokeActivateOnRecord(record, cfg.subView);
        return { ok: activated, featureId, instance: record.instance, reused: true };
      }
      return { ok: true, featureId, instance: record.instance, reused: true };
    }

    const seq = ++mountCounter;
    record.mountSeq = seq;
    record.error = null;
    record.status = 'loading';
    if (record.errorEl && errorBoundary && typeof errorBoundary.clear === 'function') {
      safeInvoke(() => errorBoundary.clear(record.errorEl));
    }

    const shouldShowSlot = cfg.show !== false && featureId === activeFeatureId;
    if (shouldShowSlot) {
      setElHidden(record.slotEl, false);
    }
    if (!moduleCache.has(featureId) && shouldShowSlot) {
      setSlotMode(record, 'loading');
    } else {
      setSlotMode(record, 'content');
    }
    emitStateChange('loading', featureId);

    let api = null;
    try {
      api = await loadFeatureModule(featureId);
    } catch (error) {
      if (disposed || record.mountSeq !== seq) {
        return { ok: false, cancelled: true, featureId };
      }
      isolateFeatureError(record, error, 'load', cfg.silent !== true);
      return { ok: false, reason: 'load_failed', error, featureId };
    }

    if (disposed || record.mountSeq !== seq) {
      return { ok: false, cancelled: true, featureId };
    }

    record.instance = api;
    setSlotMode(record, 'content');

    currentLang = resolveLang(cfg.lang);
    currentA4Freq = resolveA4(cfg.a4Freq);
    const ctx = buildFeatureContext(featureId, cfg.subView, cfg.tab);

    let mountResult = true;
    try {
      mountResult = await api.mount(record.contentEl, ctx);
    } catch (error) {
      if (disposed || record.mountSeq !== seq) {
        safeUnmountInstance(api);
        return { ok: false, cancelled: true, featureId };
      }
      isolateFeatureError(record, error, 'mount', cfg.silent !== true);
      return { ok: false, reason: 'mount_failed', error, featureId };
    }

    if (disposed || record.mountSeq !== seq) {
      return { ok: false, cancelled: true, featureId };
    }

    if (mountResult === false) {
      const failError = new Error(`Feature "${featureId}" failed to mount.`);
      isolateFeatureError(record, failError, 'mount', cfg.silent !== true);
      return { ok: false, reason: 'mount_failed', error: failError, featureId };
    }

    record.mounted = true;
    record.status = 'mounted';
    record.error = null;

    const isStaleSwitch = cfg.expectedSwitchSeq !== undefined && cfg.expectedSwitchSeq !== switchSeq;
    const shouldStayActive = !isStaleSwitch && (
      cfg.activate === true || (cfg.activate !== false && featureId === activeFeatureId)
    );

    if (shouldStayActive) {
      record.active = true;
      hideAllOtherSlots(featureId);
      setElHidden(record.slotEl, false);
      setSlotMode(record, 'content');
      if (cfg.callActivate === true && typeof api.activate === 'function') {
        try {
          await api.activate(cfg.subView);
        } catch (error) {
          isolateFeatureError(record, error, 'activate', cfg.silent !== true);
          return { ok: false, reason: 'activate_failed', error, featureId };
        }
      }
    } else {
      record.active = false;
      setElHidden(record.slotEl, true);
      if (typeof api.deactivate === 'function') {
        try {
          api.deactivate();
        } catch {}
      }
    }

    emitStateChange('mounted', featureId);
    return {
      ok: true,
      stale: isStaleSwitch,
      featureId,
      instance: api
    };
  };

  const activateTab = async (tab, tabOptions = {}) => {
    if (disposed) {
      return { ok: false, reason: 'disposed' };
    }
    const cfg = isPlainObject(tabOptions) ? tabOptions : {};
    const nextTab = normalizeTab(tab, activeTab);
    const nextFeatureId = resolveFeatureForTab(nextTab);
    const nextSubView = resolveSubViewForTab(nextTab);
    const prevFeatureId = activeFeatureId;
    const seq = ++switchSeq;

    activeTab = nextTab;
    activeFeatureId = nextFeatureId;

    if (!hostContainerEl) {
      emitStateChange('tab_change', nextFeatureId);
      return { ok: false, reason: 'not_attached', tab: nextTab, featureId: nextFeatureId };
    }

    if (prevFeatureId !== nextFeatureId) {
      const prevRecord = records.get(prevFeatureId);
      if (prevRecord) {
        deactivateRecord(prevRecord);
      }
    }

    const nextRecord = ensureRecord(nextFeatureId);
    createFeatureSlotDom(nextRecord);
    hideAllOtherSlots(nextFeatureId);
    setElHidden(nextRecord.slotEl, false);

    if (nextRecord.status === 'error' && cfg.retryIfErrored !== true) {
      setSlotMode(nextRecord, 'error');
      emitStateChange('tab_change', nextFeatureId);
      return {
        ok: false,
        reason: 'feature_errored',
        tab: nextTab,
        featureId: nextFeatureId,
        error: nextRecord.error
      };
    }

    if (nextRecord.mounted && nextRecord.instance && nextRecord.status === 'mounted') {
      const ok = await invokeActivateOnRecord(nextRecord, nextSubView);
      if (seq !== switchSeq) {
        return { ok, stale: true, tab: nextTab, featureId: nextFeatureId };
      }
      emitStateChange('tab_change', nextFeatureId);
      return {
        ok,
        tab: nextTab,
        featureId: nextFeatureId,
        instance: nextRecord.instance
      };
    }

    const res = await mountFeature(nextFeatureId, {
      tab: nextTab,
      subView: nextSubView,
      lang: cfg.lang,
      a4Freq: cfg.a4Freq,
      activate: true,
      callActivate: false,
      show: true,
      expectedSwitchSeq: seq,
      force: cfg.retryIfErrored === true,
      silent: Boolean(cfg.silent)
    });

    if (seq === switchSeq) {
      emitStateChange('tab_change', nextFeatureId);
    }
    return {
      ...res,
      tab: nextTab
    };
  };

  const activateFeature = (featureId, subView = undefined, featureOptions = {}) => {
    if (!isValidFeatureId(featureId)) {
      return Promise.resolve({ ok: false, reason: 'invalid_feature', featureId });
    }
    if (featureId === FEATURES.HUMNOTE) {
      const tab = subView === TABS.SCORES ? TABS.SCORES : TABS.DETECTOR;
      return activateTab(tab, featureOptions);
    }
    if (featureId === FEATURES.TUNER) {
      return activateTab(TABS.TUNER, featureOptions);
    }
    return activateTab(TABS.METRONOME, featureOptions);
  };

  const retryFeature = async (featureId = activeFeatureId) => {
    if (disposed || !isValidFeatureId(featureId)) {
      return { ok: false, reason: disposed ? 'disposed' : 'invalid_feature', featureId };
    }
    const record = ensureRecord(featureId);
    if (record.errorEl && errorBoundary && typeof errorBoundary.clear === 'function') {
      safeInvoke(() => errorBoundary.clear(record.errorEl));
    }
    if (record.instance) {
      safeUnmountInstance(record.instance);
    }
    record.instance = null;
    record.mounted = false;
    record.active = false;
    record.error = null;
    record.status = 'idle';
    record.loadPromise = null;

    if (record.contentEl && typeof record.contentEl.innerHTML === 'string') {
      record.contentEl.innerHTML = '';
    }

    const isTargetActive = featureId === activeFeatureId;
    return mountFeature(featureId, {
      tab: isTargetActive ? activeTab : undefined,
      subView: isTargetActive ? resolveSubViewForTab(activeTab) : undefined,
      activate: isTargetActive,
      show: isTargetActive,
      expectedSwitchSeq: isTargetActive ? switchSeq : undefined,
      force: true
    });
  };

  const preloadFeature = async (featureId) => {
    if (disposed || !isValidFeatureId(featureId)) {
      return { ok: false, reason: disposed ? 'disposed' : 'invalid_feature', featureId };
    }
    try {
      const instance = await loadFeatureModule(featureId);
      return { ok: true, featureId, instance };
    } catch (error) {
      return { ok: false, reason: 'load_failed', error, featureId };
    }
  };

  const preloadAll = () => Promise.all(FEATURE_IDS.map((id) => preloadFeature(id)));

  const unmountFeature = (featureId) => {
    const record = records.get(featureId);
    if (!record) return false;
    record.mountSeq += 1;
    record.active = false;
    if (record.instance) {
      safeUnmountInstance(record.instance);
    }
    record.mounted = false;
    record.status = 'idle';
    record.error = null;
    removeFeatureSlotDom(record);
    emitStateChange('unmount', featureId);
    return true;
  };

  const syncLanguage = async (lang = undefined) => {
    if (disposed) return currentLang;
    currentLang = resolveLang(lang);
    syncBoundaryLabels();

    const tasks = [];
    records.forEach((record) => {
      if (!record.mounted || !record.instance || record.status !== 'mounted') return;
      if (typeof record.instance.syncLanguage !== 'function') return;
      tasks.push(
        Promise.resolve()
          .then(() => record.instance.syncLanguage(currentLang))
          .catch((error) => {
            isolateFeatureError(record, error, 'syncLanguage', false);
          })
      );
    });

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
    return currentLang;
  };

  const syncA4 = (a4Freq = undefined) => {
    if (disposed) return currentA4Freq;
    currentA4Freq = resolveA4(a4Freq);

    records.forEach((record) => {
      if (!record.mounted || !record.instance || record.status !== 'mounted') return;
      if (typeof record.instance.syncA4 !== 'function') return;
      try {
        record.instance.syncA4(currentA4Freq);
      } catch (error) {
        isolateFeatureError(record, error, 'syncA4', false);
      }
    });
    return currentA4Freq;
  };

  const handleShortcut = (event) => {
    if (disposed || !event) return false;
    const record = records.get(activeFeatureId);
    if (!record || !record.mounted || !record.instance || record.status !== 'mounted') {
      return false;
    }
    if (typeof record.instance.handleShortcut !== 'function') {
      return false;
    }
    try {
      return Boolean(record.instance.handleShortcut(event));
    } catch (error) {
      isolateFeatureError(record, error, 'shortcut', true);
      return false;
    }
  };

  const disconnectBus = () => {
    while (unsubBusList.length > 0) {
      const off = unsubBusList.pop();
      safeInvoke(off);
    }
  };

  const connectBus = (targetBus = bus) => {
    disconnectBus();
    if (!targetBus || typeof targetBus.on !== 'function') {
      return () => {};
    }
    unsubBusList = [
      targetBus.on(EVENTS.APP_LANG_CHANGE, (nextLang) => {
        currentLang = resolveLang(nextLang);
        syncBoundaryLabels();
      }),
      targetBus.on(EVENTS.APP_A4_CHANGE, (nextA4) => {
        currentA4Freq = resolveA4(nextA4);
      })
    ];
    return disconnectBus;
  };

  const detach = () => {
    switchSeq += 1;
    disconnectBus();
    records.forEach((record) => {
      record.mountSeq += 1;
      record.active = false;
      if (record.instance) {
        safeUnmountInstance(record.instance);
      }
      record.mounted = false;
      record.status = 'idle';
      record.error = null;
      removeFeatureSlotDom(record);
    });
    if (hostContainerEl && typeof hostContainerEl.innerHTML === 'string') {
      hostContainerEl.innerHTML = '';
    }
    hostContainerEl = null;
  };

  const attach = (container, attachOptions = {}) => {
    if (disposed || !container) return false;
    const cfg = isPlainObject(attachOptions) ? attachOptions : {};
    if (hostContainerEl && hostContainerEl !== container) {
      detach();
    }
    hostContainerEl = container;
    if (cfg.modalsRoot !== undefined) {
      modalsRootEl = cfg.modalsRoot;
    }
    if (cfg.lang !== undefined) {
      currentLang = resolveLang(cfg.lang);
    }
    if (cfg.a4Freq !== undefined) {
      currentA4Freq = resolveA4(cfg.a4Freq);
    }
    if (cfg.initialTab !== undefined) {
      activeTab = normalizeTab(cfg.initialTab, activeTab);
      activeFeatureId = resolveFeatureForTab(activeTab);
    }
    syncBoundaryLabels();
    if (cfg.bindBus !== false) {
      connectBus(cfg.bus || bus);
    }
    if (cfg.autoActivate === true) {
      activateTab(activeTab);
    }
    return true;
  };

  const setModalsRoot = (el) => {
    modalsRootEl = el || null;
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
    Object.keys(callbacks).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(nextCallbacks, key)) {
        callbacks[key] = typeof nextCallbacks[key] === 'function' ? nextCallbacks[key] : null;
      }
    });
  };

  const getActiveTab = () => activeTab;
  const getActiveFeatureId = () => activeFeatureId;
  const getFeatureInstance = (featureId) => {
    const record = records.get(featureId);
    return record ? record.instance : null;
  };
  const getFeatureStatus = (featureId) => {
    const record = records.get(featureId);
    return record ? record.status : 'idle';
  };
  const isFeatureMounted = (featureId) => {
    const record = records.get(featureId);
    return Boolean(record && record.mounted && record.status === 'mounted');
  };
  const isFeatureErrored = (featureId) => {
    const record = records.get(featureId);
    return Boolean(record && record.status === 'error');
  };
  const getLoadedFeatures = () => Array.from(moduleCache.keys());

  const getState = () => {
    const features = {};
    FEATURE_IDS.forEach((id) => {
      const record = records.get(id);
      features[id] = {
        status: record ? record.status : 'idle',
        mounted: Boolean(record && record.mounted),
        active: Boolean(record && record.active),
        loaded: moduleCache.has(id),
        hasError: Boolean(record && record.status === 'error')
      };
    });
    return {
      attached: Boolean(hostContainerEl),
      activeTab,
      activeFeatureId,
      lang: currentLang,
      a4Freq: currentA4Freq,
      features
    };
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    switchSeq += 1;
    disconnectBus();
    records.forEach((record) => {
      record.mountSeq += 1;
      record.active = false;
      if (record.instance) {
        if (typeof record.instance.dispose === 'function') {
          try {
            record.instance.dispose();
          } catch {}
        } else {
          safeUnmountInstance(record.instance);
        }
      }
      record.instance = null;
      record.mounted = false;
      record.status = 'idle';
      record.error = null;
      record.loadPromise = null;
      removeFeatureSlotDom(record);
    });
    records.clear();
    moduleCache.clear();
    if (hostContainerEl && typeof hostContainerEl.innerHTML === 'string') {
      hostContainerEl.innerHTML = '';
    }
    hostContainerEl = null;
    modalsRootEl = null;
    callbacks.onTabChange = null;
    callbacks.onStateChange = null;
    callbacks.onError = null;
  };

  return Object.freeze({
    attach,
    detach,
    activateTab,
    setActiveTab: activateTab,
    activateFeature,
    mountFeature,
    preloadFeature,
    preloadAll,
    retryFeature,
    unmountFeature,
    syncLanguage,
    syncA4,
    handleShortcut,
    connectBus,
    disconnectBus,
    setModalsRoot,
    setCallbacks,
    getActiveTab,
    getActiveFeatureId,
    getFeatureInstance,
    getFeatureStatus,
    getLoadedFeatures,
    isFeatureMounted,
    isFeatureErrored,
    getState,
    dispose
  });
}

export const featureHost = createFeatureHost();

export const {
  attach,
  detach,
  activateTab,
  activateFeature,
  mountFeature,
  preloadFeature,
  preloadAll,
  retryFeature,
  unmountFeature,
  syncLanguage,
  syncA4,
  handleShortcut,
  getActiveTab,
  getActiveFeatureId,
  getFeatureInstance,
  getFeatureStatus,
  getLoadedFeatures,
  isFeatureMounted,
  isFeatureErrored,
  getState,
  dispose
} = featureHost;

export default featureHost;
