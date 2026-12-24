import './shared/styles/base.css';
import './shared/styles/components.css';
import './shared/styles/print.css';
import {
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  EVENTS,
  FEATURES,
  TABS
} from './shared/core/constants.js';
import { appConfig as defaultAppConfig } from './shared/core/appConfig.js';
import { eventBus as defaultEventBus } from './shared/core/eventBus.js';
import { sharedI18n as defaultI18n } from './shared/i18n/index.js';
import { domHelpers as defaultDomHelpers } from './shared/ui/domHelpers.js';
import { showErrorFallback } from './shared/ui/errorBoundary.js';
import { audioContextManager as defaultAudioContext } from './shared/audio/audioContext.js';
import { micEngine as defaultMicEngine } from './shared/audio/micEngine.js';
import { createShellView } from './app/templates/shellView.js';
import { featureHost as defaultFeatureHost } from './app/featureHost.js';
import { shortcutsRouter as defaultShortcutsRouter } from './app/shortcuts.js';

const VALID_TABS = Object.freeze(Object.values(TABS));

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

const isBusyStatusPayload = (payload) => Boolean(
  payload &&
  (payload.isRecording || payload.isCountIn || payload.isAnalyzing || payload.isPlaying)
);

const resolveRootElement = (doc, candidate, id) => {
  if (candidate && typeof candidate === 'object') return candidate;
  if (doc && typeof doc.getElementById === 'function') {
    return doc.getElementById(id) || null;
  }
  return null;
};

export function createHumNoteApp(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const win = opts.window !== undefined
    ? opts.window
    : (typeof window !== 'undefined' ? window : null);
  const doc = opts.document !== undefined
    ? opts.document
    : (typeof document !== 'undefined' ? document : null);
  const config = opts.appConfig || defaultAppConfig;
  const bus = opts.bus || defaultEventBus;
  const i18n = opts.i18n || defaultI18n;
  const dom = opts.domHelpers || defaultDomHelpers;
  const audioCtx = opts.audioContext || defaultAudioContext;
  const mic = opts.micEngine || defaultMicEngine;
  const shell = opts.shellView || createShellView(opts.shellOptions);
  const host = opts.featureHost || defaultFeatureHost;
  const shortcuts = opts.shortcutsRouter || defaultShortcutsRouter;

  let started = false;
  let disposed = false;
  let bootPromise = null;
  let internalTabChange = false;
  let langSeq = 0;
  let appRootEl = null;
  let modalsRootEl = null;
  let lastHumNoteStatus = null;
  let unsubBusList = [];

  const unbindBus = () => {
    while (unsubBusList.length > 0) {
      const off = unsubBusList.pop();
      safeInvoke(off);
    }
  };

  const applyLanguage = async (nextLang) => {
    if (disposed) return i18n.getDict();
    const seq = ++langSeq;
    const dict = await i18n.loadLanguage(nextLang);
    if (disposed || seq !== langSeq) {
      return i18n.getDict();
    }
    const resolvedLang = i18n.getLang();
    if (dom && typeof dom.setDefaultDialogLabels === 'function' && dict && dict.dialog) {
      dom.setDefaultDialogLabels(dict.dialog);
    }
    if (shell && typeof shell.isMounted === 'function' && shell.isMounted()) {
      shell.syncDict(dict, {
        lang: resolvedLang,
        availableLangs: typeof i18n.getAvailableLangs === 'function'
          ? i18n.getAvailableLangs()
          : [resolvedLang]
      });
    }
    if (host && typeof host.syncLanguage === 'function') {
      await host.syncLanguage(resolvedLang);
    }
    return dict;
  };

  const applyA4 = (nextA4) => {
    if (disposed) return config.getA4Freq();
    const numeric = Number(nextA4);
    const a4Freq = Number.isFinite(numeric) && numeric > 0 ? numeric : DEFAULT_A4_FREQ;
    if (shell && typeof shell.isMounted === 'function' && shell.isMounted()) {
      shell.syncState({ a4Freq });
    }
    if (host && typeof host.syncA4 === 'function') {
      host.syncA4(a4Freq);
    }
    return a4Freq;
  };

  const switchTab = async (tab, switchOptions = {}) => {
    if (disposed) {
      return { ok: false, reason: 'disposed' };
    }
    const targetTab = normalizeTab(tab, config.getActiveTab());
    internalTabChange = true;
    try {
      config.setActiveTab(targetTab);
    } finally {
      internalTabChange = false;
    }
    if (shell && typeof shell.isMounted === 'function' && shell.isMounted()) {
      shell.setActiveTab(targetTab);
    }
    return host.activateTab(targetTab, switchOptions);
  };

  const ensureDetectorReady = async () => {
    if (
      host.getActiveTab() === TABS.DETECTOR &&
      typeof host.isFeatureMounted === 'function' &&
      host.isFeatureMounted(FEATURES.HUMNOTE)
    ) {
      return true;
    }
    const res = await switchTab(TABS.DETECTOR);
    return Boolean(!disposed && res && res.ok !== false && !res.stale);
  };

  const handleTransportRec = async () => {
    if (disposed) return;
    const ready = await ensureDetectorReady();
    if (!ready || !bus || typeof bus.emit !== 'function') return;
    bus.emit(EVENTS.APP_TRANSPORT_REC);
  };

  const handleTransportTest = async () => {
    if (disposed) return;
    const ready = await ensureDetectorReady();
    if (!ready || !bus || typeof bus.emit !== 'function') return;
    bus.emit(EVENTS.APP_TRANSPORT_TEST);
  };

  const handleTransportFile = async (file) => {
    if (disposed || !file) return;
    const ready = await ensureDetectorReady();
    if (!ready || !bus || typeof bus.emit !== 'function') return;
    bus.emit(EVENTS.APP_TRANSPORT_FILE, file);
  };

  const handleLangSelect = (nextLang) => {
    if (disposed) return;
    const prevLang = config.getLang();
    const appliedLang = config.setLang(nextLang);
    if (appliedLang === prevLang && shell.isMounted()) {
      shell.syncState({ lang: i18n.getLang() });
    }
  };

  const handleA4Select = (nextA4) => {
    if (disposed) return;
    const prevA4 = config.getA4Freq();
    const appliedA4 = config.setA4Freq(nextA4);
    if (appliedA4 === prevA4 && shell.isMounted()) {
      shell.syncState({ a4Freq: appliedA4 });
    }
  };

  const bindBus = () => {
    unbindBus();
    if (!bus || typeof bus.on !== 'function') return;
    unsubBusList = [
      bus.on(EVENTS.APP_LANG_CHANGE, (nextLang) => {
        applyLanguage(nextLang);
      }),
      bus.on(EVENTS.APP_A4_CHANGE, (nextA4) => {
        applyA4(nextA4);
      }),
      bus.on(EVENTS.APP_TAB_CHANGE, (nextTab) => {
        if (internalTabChange || disposed) return;
        switchTab(nextTab);
      }),
      bus.on(EVENTS.APP_STATUS_CHANGE, (payload) => {
        if (disposed || !isPlainObject(payload)) return;
        if (payload.source === 'humnote') {
          lastHumNoteStatus = payload;
        }
        if (shell && typeof shell.isMounted === 'function' && shell.isMounted()) {
          shell.syncStatus(payload);
        }
      }),
      bus.on(EVENTS.MIC_STATE_CHANGE, (payload) => {
        if (disposed || !isPlainObject(payload)) return;
        if (isBusyStatusPayload(lastHumNoteStatus)) return;
        if (payload.owner !== 'tuner') return;
        if (shell && typeof shell.isMounted === 'function' && shell.isMounted()) {
          shell.syncStatus({ status: payload.isRunning ? 'listen' : 'ready' });
        }
      })
    ];
  };

  const runBoot = async () => {
    if (disposed) {
      return { ok: false, reason: 'disposed' };
    }

    appRootEl = resolveRootElement(doc, opts.appEl, 'app');
    modalsRootEl = resolveRootElement(doc, opts.modalsRoot, 'modals-root');

    if (!appRootEl) {
      return { ok: false, reason: 'missing_app_root' };
    }

    try {
      if (config && typeof config.loadConfig === 'function') {
        config.loadConfig({ silent: true });
      }
      const initialLang = typeof config.getLang === 'function' ? config.getLang() : DEFAULT_LANG;
      const initialA4 = typeof config.getA4Freq === 'function' ? config.getA4Freq() : DEFAULT_A4_FREQ;
      const initialTab = normalizeTab(
        typeof config.getActiveTab === 'function' ? config.getActiveTab() : TABS.DETECTOR,
        TABS.DETECTOR
      );

      const dict = await i18n.loadLanguage(initialLang);
      if (disposed) {
        return { ok: false, reason: 'disposed' };
      }
      const resolvedLang = i18n.getLang();
      const availableLangs = typeof i18n.getAvailableLangs === 'function'
        ? i18n.getAvailableLangs()
        : [resolvedLang];

      if (dom && typeof dom.setDefaultDialogLabels === 'function' && dict && dict.dialog) {
        dom.setDefaultDialogLabels(dict.dialog);
      }

      if (shell && typeof shell.setCallbacks === 'function') {
        shell.setCallbacks({
          onTabChange: (tab) => {
            switchTab(tab);
          },
          onLangChange: handleLangSelect,
          onA4Change: handleA4Select,
          onTransportRec: handleTransportRec,
          onTransportTest: handleTransportTest,
          onTransportFile: handleTransportFile
        });
      }

      const shellMounted = shell.mount(
        appRootEl,
        modalsRootEl,
        {
          lang: resolvedLang,
          availableLangs,
          a4Freq: initialA4,
          activeTab: initialTab,
          status: 'ready'
        },
        dict
      );
      if (!shellMounted) {
        throw new Error('Failed to mount application shell.');
      }

      if (dom && typeof dom.bindDialogEvents === 'function') {
        dom.bindDialogEvents();
      }
      if (dom && typeof dom.connectToastBus === 'function') {
        dom.connectToastBus(bus);
      }

      const featureMountEl = shell.getFeatureMountEl();
      const resolvedModalsRoot = shell.getModalsRootEl() || modalsRootEl;

      host.setCallbacks({
        onTabChange: (tab) => {
          switchTab(tab);
        }
      });

      host.attach(featureMountEl, {
        modalsRoot: resolvedModalsRoot,
        lang: resolvedLang,
        a4Freq: initialA4,
        initialTab,
        bindBus: true,
        autoActivate: false
      });

      shortcuts.setShellView(shell);
      shortcuts.setFeatureHost(host);
      shortcuts.setCallbacks({
        onTabChange: (tab) => {
          switchTab(tab);
        }
      });
      shortcuts.attach(win);

      bindBus();
      started = true;

      const activation = await host.activateTab(initialTab);
      if (disposed) {
        return { ok: false, reason: 'disposed' };
      }

      return {
        ok: true,
        tab: initialTab,
        lang: resolvedLang,
        a4Freq: initialA4,
        activation
      };
    } catch (error) {
      if (!disposed && appRootEl) {
        const dict = safeInvoke(() => i18n.getDict());
        const labels = isPlainObject(dict && dict.errorBoundary) ? dict.errorBoundary : {};
        showErrorFallback(appRootEl, {
          featureName: 'HumNote',
          error,
          labels,
          showRetry: true,
          showDetails: true,
          onRetry: () => {
            started = false;
            bootPromise = null;
            return start();
          }
        });
      }
      return { ok: false, reason: 'boot_failed', error };
    }
  };

  const start = () => {
    if (disposed) {
      return Promise.resolve({ ok: false, reason: 'disposed' });
    }
    if (bootPromise) {
      return bootPromise;
    }
    bootPromise = runBoot();
    return bootPromise;
  };

  const getState = () => ({
    started,
    disposed,
    lang: i18n.getLang(),
    a4Freq: config.getA4Freq(),
    activeTab: config.getActiveTab(),
    host: host.getState()
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    started = false;
    langSeq += 1;
    unbindBus();
    if (shortcuts && typeof shortcuts.dispose === 'function') {
      safeInvoke(() => shortcuts.dispose());
    }
    if (host && typeof host.dispose === 'function') {
      safeInvoke(() => host.dispose());
    }
    if (shell && typeof shell.dispose === 'function') {
      safeInvoke(() => shell.dispose());
    }
    if (dom && typeof dom.dispose === 'function') {
      safeInvoke(() => dom.dispose());
    }
    if (mic && typeof mic.stop === 'function') {
      safeInvoke(() => mic.stop(null, { force: true, reason: 'dispose' }));
    }
    if (audioCtx && typeof audioCtx.dispose === 'function') {
      safeInvoke(() => audioCtx.dispose());
    }
    appRootEl = null;
    modalsRootEl = null;
    lastHumNoteStatus = null;
  };

  return Object.freeze({
    start,
    mount: start,
    switchTab,
    applyLanguage,
    applyA4,
    getState,
    dispose
  });
}

export const app = createHumNoteApp();

const hasBrowserDom = typeof window !== 'undefined' && typeof document !== 'undefined';
let domReadyHandler = null;

if (hasBrowserDom) {
  if (document.readyState === 'loading') {
    domReadyHandler = () => {
      document.removeEventListener('DOMContentLoaded', domReadyHandler);
      domReadyHandler = null;
      app.start();
    };
    document.addEventListener('DOMContentLoaded', domReadyHandler);
  } else {
    app.start();
  }

  if (import.meta.hot && typeof import.meta.hot.dispose === 'function') {
    import.meta.hot.dispose(() => {
      if (domReadyHandler) {
        document.removeEventListener('DOMContentLoaded', domReadyHandler);
        domReadyHandler = null;
      }
      app.dispose();
    });
  }
}

export default app;
