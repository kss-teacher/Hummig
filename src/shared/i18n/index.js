import { DEFAULT_LANG, EVENTS, SUPPORTED_LANGS } from '../core/constants.js';
import { getLang as getConfiguredLang } from '../core/appConfig.js';
import { eventBus } from '../core/eventBus.js';
import { ko } from './ko.js';

const LOCALE_MODULES = import.meta.glob(['./*.js', '!./index.js', '!./ko.js']);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const mergeDict = (base, override) => {
  if (!isPlainObject(base)) {
    return isPlainObject(override) ? Object.freeze({ ...override }) : override;
  }
  if (!isPlainObject(override)) {
    return base;
  }
  const merged = { ...base };
  Object.keys(override).forEach((key) => {
    const nextVal = override[key];
    if (nextVal === undefined) return;
    const baseVal = merged[key];
    merged[key] = isPlainObject(baseVal) && isPlainObject(nextVal)
      ? mergeDict(baseVal, nextVal)
      : nextVal;
  });
  return Object.freeze(merged);
};

const buildLoaderMap = (globModules) => {
  const loaders = new Map();
  if (!globModules || typeof globModules !== 'object') {
    return loaders;
  }
  Object.keys(globModules).forEach((path) => {
    const loader = globModules[path];
    if (typeof loader !== 'function') return;
    const match = path.match(/^\.\/([^/]+)\.js$/);
    if (!match || !match[1] || match[1] === 'index') return;
    loaders.set(match[1], loader);
  });
  return loaders;
};

const extractModuleDict = (mod, lang) => {
  if (!mod || typeof mod !== 'object') return null;
  if (isPlainObject(mod.default)) return mod.default;
  if (lang && isPlainObject(mod[lang])) return mod[lang];
  const values = Object.values(mod);
  for (let i = 0; i < values.length; i += 1) {
    if (isPlainObject(values[i])) return values[i];
  }
  return null;
};

const resolveKeyPath = (dict, key) => {
  if (!dict || typeof dict !== 'object' || typeof key !== 'string' || !key) {
    return undefined;
  }
  const parts = key.split('.');
  let current = dict;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (
      current === null ||
      typeof current !== 'object' ||
      !Object.prototype.hasOwnProperty.call(current, part)
    ) {
      return undefined;
    }
    current = current[part];
  }
  return current;
};

const sortLangKeys = (keys) => {
  const known = SUPPORTED_LANGS.filter((code) => keys.includes(code));
  const extras = keys.filter((code) => !SUPPORTED_LANGS.includes(code)).sort();
  return Object.freeze(known.concat(extras));
};

const normalizeCode = (value, fallback) => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);

export function applyI18nAttributes(root = undefined, dictOrTranslate = undefined) {
  const scope = root !== undefined
    ? root
    : (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return 0;

  const resolveText = (key) => {
    if (!key) return null;
    if (typeof dictOrTranslate === 'function') {
      const value = dictOrTranslate(key);
      return value !== undefined && value !== null && value !== key ? String(value) : null;
    }
    const value = resolveKeyPath(dictOrTranslate, key);
    return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  };

  let count = 0;
  const applyAttr = (attr, setter) => {
    scope.querySelectorAll(`[${attr}]`).forEach((node) => {
      if (!node || typeof node.getAttribute !== 'function') return;
      const value = resolveText(node.getAttribute(attr));
      if (value === null) return;
      setter(node, value);
      count += 1;
    });
  };

  applyAttr('data-i18n', (node, value) => {
    node.textContent = value;
  });
  applyAttr('data-i18n-title', (node, value) => {
    node.title = value;
  });
  applyAttr('data-i18n-aria-label', (node, value) => {
    if (typeof node.setAttribute === 'function') {
      node.setAttribute('aria-label', value);
    }
  });
  applyAttr('data-i18n-placeholder', (node, value) => {
    if (typeof node.setAttribute === 'function') {
      node.setAttribute('placeholder', value);
    }
  });

  return count;
}

export function createI18nLoader(globModules = {}, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const loaders = buildLoaderMap(globModules);
  const baseLang = normalizeCode(opts.baseLang, DEFAULT_LANG);
  const baseDict = isPlainObject(opts.baseDict) ? opts.baseDict : Object.freeze({});
  const fallbackLang = normalizeCode(opts.fallbackLang, 'en');
  const defaultLang = normalizeCode(opts.defaultLang, baseLang);
  const syncDocumentLang = Boolean(opts.syncDocumentLang);
  const cache = new Map([[baseLang, baseDict]]);
  const pending = new Map();
  const subscribers = new Set();

  let activeLang = baseLang;
  let activeDict = baseDict;
  let loadSeq = 0;
  let unsubscribeBus = null;

  const hasLanguage = (lang) => {
    if (typeof lang !== 'string' || !lang.trim()) return false;
    const code = lang.trim();
    return cache.has(code) || loaders.has(code);
  };

  const getAvailableLangs = () => {
    const keys = new Set([baseLang]);
    loaders.forEach((_, code) => keys.add(code));
    cache.forEach((_, code) => keys.add(code));
    return sortLangKeys(Array.from(keys));
  };

  const resolveTargetLang = (requested) => {
    const code = normalizeCode(requested, defaultLang);
    if (hasLanguage(code)) return code;
    if (hasLanguage(fallbackLang)) return fallbackLang;
    return baseLang;
  };

  const syncHtmlLang = (lang) => {
    if (!syncDocumentLang) return;
    if (typeof document !== 'undefined' && document && document.documentElement) {
      document.documentElement.lang = lang;
    }
  };

  const notifySubscribers = (lang, prevLang) => {
    if (subscribers.size === 0) return;
    const snapshot = activeDict;
    Array.from(subscribers).forEach((handler) => {
      if (!subscribers.has(handler)) return;
      try {
        handler(snapshot, lang, prevLang);
      } catch (error) {
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error('[i18n] Error in subscriber:', error);
        }
      }
    });
  };

  const loadIntoCache = async (lang) => {
    if (cache.has(lang)) return cache.get(lang);
    if (pending.has(lang)) return pending.get(lang);
    const loader = loaders.get(lang);
    if (!loader) return null;

    const task = (async () => {
      try {
        const mod = await loader();
        const rawDict = extractModuleDict(mod, lang);
        if (!rawDict) return null;
        const merged = lang === baseLang ? rawDict : mergeDict(baseDict, rawDict);
        cache.set(lang, merged);
        return merged;
      } catch (error) {
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error(`[i18n] Failed to load "${lang}":`, error);
        }
        return null;
      } finally {
        pending.delete(lang);
      }
    })();

    pending.set(lang, task);
    return task;
  };

  const loadLanguage = async (lang = undefined) => {
    const seq = ++loadSeq;
    const requested = lang !== undefined ? lang : (
      typeof opts.getConfiguredLang === 'function' ? opts.getConfiguredLang() : defaultLang
    );
    let resolvedLang = resolveTargetLang(requested);
    let loaded = await loadIntoCache(resolvedLang);

    if (!loaded && resolvedLang !== fallbackLang && hasLanguage(fallbackLang)) {
      resolvedLang = fallbackLang;
      loaded = await loadIntoCache(resolvedLang);
    }

    if (!loaded) {
      resolvedLang = baseLang;
      loaded = baseDict;
    }

    if (seq !== loadSeq) {
      return activeDict;
    }

    const prevLang = activeLang;
    const changed = activeLang !== resolvedLang || activeDict !== loaded;
    activeLang = resolvedLang;
    activeDict = loaded;
    syncHtmlLang(activeLang);

    if (changed) {
      notifySubscribers(activeLang, prevLang);
    }

    return activeDict;
  };

  const getDict = (lang = undefined) => {
    if (lang === undefined) return activeDict;
    const resolved = resolveTargetLang(lang);
    return cache.get(resolved) || activeDict;
  };

  const getLang = () => activeLang;

  const t = (key, ...args) => {
    let value = resolveKeyPath(activeDict, key);
    if (value === undefined && activeDict !== baseDict) {
      value = resolveKeyPath(baseDict, key);
    }
    if (typeof value === 'function') {
      return value(...args);
    }
    if (value !== undefined && value !== null) {
      return value;
    }
    return key;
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

  const applyToDom = (root = undefined) => applyI18nAttributes(root, t);

  const disconnectBus = () => {
    if (typeof unsubscribeBus === 'function') {
      unsubscribeBus();
    }
    unsubscribeBus = null;
  };

  const connectBus = (targetBus = eventBus) => {
    disconnectBus();
    if (!targetBus || typeof targetBus.on !== 'function') {
      return () => {};
    }
    unsubscribeBus = targetBus.on(EVENTS.APP_LANG_CHANGE, (nextLang) => {
      loadLanguage(nextLang);
    });
    return disconnectBus;
  };

  const dispose = () => {
    disconnectBus();
    subscribers.clear();
  };

  return Object.freeze({
    loadLanguage,
    getDict,
    getLang,
    hasLanguage,
    getAvailableLangs,
    t,
    subscribe,
    applyToDom,
    connectBus,
    disconnectBus,
    dispose
  });
}

export const sharedI18n = createI18nLoader(LOCALE_MODULES, {
  baseDict: ko,
  baseLang: 'ko',
  fallbackLang: 'en',
  defaultLang: DEFAULT_LANG,
  syncDocumentLang: true,
  getConfiguredLang
});

export const getMicErrorMessage = (reason, dict = sharedI18n.getDict()) => {
  const source = dict && typeof dict === 'object' ? dict : ko;
  const map = source.micErrors && typeof source.micErrors === 'object'
    ? source.micErrors
    : ko.micErrors;
  if (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(map, reason)) {
    return map[reason];
  }
  return map.start_failed || source.toastMicGeneric || ko.toastMicGeneric;
};

export const {
  loadLanguage,
  getDict,
  getLang,
  hasLanguage,
  getAvailableLangs,
  t,
  subscribe: subscribeLangChange,
  applyToDom: applySharedI18n,
  connectBus: connectLangSync,
  disconnectBus: disconnectLangSync
} = sharedI18n;

export default sharedI18n;
