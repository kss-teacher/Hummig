import {
  A4_FREQ_OPTIONS,
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  EVENTS,
  STORAGE_KEYS,
  SUPPORTED_LANGS,
  TABS
} from './constants.js';
import { eventBus } from './eventBus.js';

const VALID_TABS = Object.freeze(Object.values(TABS));

export const DEFAULT_CONFIG = Object.freeze({
  lang: DEFAULT_LANG,
  a4Freq: DEFAULT_A4_FREQ,
  activeTab: TABS.DETECTOR
});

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

export function normalizeLang(value) {
  return SUPPORTED_LANGS.includes(value) ? value : DEFAULT_LANG;
}

export function normalizeA4Freq(value) {
  const numeric = Number(value);
  return A4_FREQ_OPTIONS.includes(numeric) ? numeric : DEFAULT_A4_FREQ;
}

export function normalizeTab(value) {
  return VALID_TABS.includes(value) ? value : TABS.DETECTOR;
}

const normalizeConfig = (raw) => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONFIG };
  }
  return {
    lang: normalizeLang(raw.lang),
    a4Freq: normalizeA4Freq(raw.a4Freq),
    activeTab: normalizeTab(raw.activeTab)
  };
};

export function createAppConfig(options = {}) {
  const bus = options.bus || eventBus;
  const storageKey = options.storageKey || STORAGE_KEYS.APP_CONFIG;
  const storage = options.storage !== undefined ? options.storage : resolveDefaultStorage();
  const subscribers = new Set();

  const readPersisted = () => {
    if (!storage || typeof storage.getItem !== 'function') {
      return { ...DEFAULT_CONFIG };
    }
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return { ...DEFAULT_CONFIG };
      return normalizeConfig(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  };

  let state = readPersisted();

  const writePersisted = () => {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    try {
      storage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  };

  const getConfig = () => ({ ...state });

  const getLang = () => state.lang;

  const getA4Freq = () => state.a4Freq;

  const getActiveTab = () => state.activeTab;

  const notifySubscribers = (changedKeys, prev) => {
    if (changedKeys.length === 0) return;
    const snapshot = getConfig();
    for (const handler of Array.from(subscribers)) {
      if (!subscribers.has(handler)) continue;
      try {
        handler(snapshot, changedKeys.slice(), prev);
      } catch (error) {
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error('[AppConfig] Error in subscriber:', error);
        }
      }
    }
  };

  const applyChanges = (patch = {}, { persist = true, silent = false } = {}) => {
    if (!patch || typeof patch !== 'object') {
      return getConfig();
    }
    const prev = { ...state };
    const changed = [];

    if (Object.prototype.hasOwnProperty.call(patch, 'lang')) {
      const nextLang = normalizeLang(patch.lang);
      if (nextLang !== state.lang) {
        state.lang = nextLang;
        changed.push('lang');
      }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'a4Freq')) {
      const nextA4 = normalizeA4Freq(patch.a4Freq);
      if (nextA4 !== state.a4Freq) {
        state.a4Freq = nextA4;
        changed.push('a4Freq');
      }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'activeTab')) {
      const nextTab = normalizeTab(patch.activeTab);
      if (nextTab !== state.activeTab) {
        state.activeTab = nextTab;
        changed.push('activeTab');
      }
    }

    if (changed.length === 0) {
      return getConfig();
    }

    if (persist) {
      writePersisted();
    }

    if (!silent) {
      if (changed.includes('lang') && bus && typeof bus.emit === 'function') {
        bus.emit(EVENTS.APP_LANG_CHANGE, state.lang, prev.lang);
      }
      if (changed.includes('a4Freq') && bus && typeof bus.emit === 'function') {
        bus.emit(EVENTS.APP_A4_CHANGE, state.a4Freq, prev.a4Freq);
      }
      if (changed.includes('activeTab') && bus && typeof bus.emit === 'function') {
        bus.emit(EVENTS.APP_TAB_CHANGE, state.activeTab, prev.activeTab);
      }
      notifySubscribers(changed, prev);
    }

    return getConfig();
  };

  const setLang = (lang, opts) => applyChanges({ lang }, opts).lang;

  const setA4Freq = (a4Freq, opts) => applyChanges({ a4Freq }, opts).a4Freq;

  const setActiveTab = (activeTab, opts) => applyChanges({ activeTab }, opts).activeTab;

  const updateConfig = (patch, opts) => applyChanges(patch, opts);

  const loadConfig = (opts = {}) => {
    const loaded = readPersisted();
    return applyChanges(loaded, { persist: false, silent: Boolean(opts.silent) });
  };

  const resetConfig = (opts = {}) => applyChanges({ ...DEFAULT_CONFIG }, opts);

  const subscribeConfig = (handler) => {
    if (typeof handler !== 'function') {
      return () => {};
    }
    subscribers.add(handler);
    return () => {
      subscribers.delete(handler);
    };
  };

  return Object.freeze({
    getConfig,
    getLang,
    getA4Freq,
    getActiveTab,
    setLang,
    setA4Freq,
    setActiveTab,
    updateConfig,
    loadConfig,
    resetConfig,
    subscribeConfig
  });
}

export const appConfig = createAppConfig();

export const {
  getConfig,
  getLang,
  getA4Freq,
  getActiveTab,
  setLang,
  setA4Freq,
  setActiveTab,
  updateConfig,
  loadConfig,
  resetConfig,
  subscribeConfig
} = appConfig;

export default appConfig;
