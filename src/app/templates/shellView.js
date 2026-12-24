import {
  A4_FREQ_OPTIONS,
  APP_NAME,
  APP_VERSION,
  DEFAULT_A4_FREQ,
  DEFAULT_LANG,
  TABS
} from '../../shared/core/constants.js';
import { getAvailableLangs as defaultGetAvailableLangs } from '../../shared/i18n/index.js';
import { ko } from '../../shared/i18n/ko.js';
import { escapeAttr, escapeHtml } from '../../shared/ui/domHelpers.js';
import { getIcon } from '../../shared/ui/icons.js';

export const INFO_MODAL_ID = 'infoModal';
export const STUDIO_DIALOG_MODAL_ID = 'studioDialogModal';
export const TOAST_BOX_ID = 'toastBox';

const TAB_DEFS = Object.freeze([
  Object.freeze({ id: TABS.DETECTOR, labelKey: 'tabDetector' }),
  Object.freeze({ id: TABS.SCORES, labelKey: 'tabScores' }),
  Object.freeze({ id: TABS.TUNER, labelKey: 'tabTuner' }),
  Object.freeze({ id: TABS.METRONOME, labelKey: 'tabMetronome' })
]);

const VALID_TABS = Object.freeze(TAB_DEFS.map((item) => item.id));

const STATUS_PILL_ALL_CLASSES = Object.freeze([
  'bg-slate-900',
  'border-slate-700',
  'text-slate-300',
  'bg-emerald-500/15',
  'border-emerald-500/40',
  'text-emerald-300',
  'bg-rose-500/20',
  'border-rose-400/70',
  'text-rose-200',
  'bg-amber-500/20',
  'border-amber-400/70',
  'text-amber-200',
  'bg-sky-500/20',
  'border-sky-400/60',
  'text-sky-200'
]);

const STATUS_DOT_ALL_CLASSES = Object.freeze([
  'bg-slate-500',
  'bg-emerald-400',
  'bg-rose-400',
  'bg-amber-400',
  'bg-sky-400',
  'animate-pulse'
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

const normalizeDict = (rawDict) => {
  const src = isPlainObject(rawDict) ? rawDict : {};
  return {
    ...ko,
    ...src,
    langNames: {
      ...ko.langNames,
      ...(isPlainObject(src.langNames) ? src.langNames : {})
    },
    dialog: {
      ...ko.dialog,
      ...(isPlainObject(src.dialog) ? src.dialog : {})
    },
    infoModal: {
      ...ko.infoModal,
      ...(isPlainObject(src.infoModal) ? src.infoModal : {})
    }
  };
};

const normalizeLangList = (rawLangs, selectedLang) => {
  const source = Array.isArray(rawLangs) && rawLangs.length > 0
    ? rawLangs
    : safeInvoke(defaultGetAvailableLangs);
  const list = Array.isArray(source) && source.length > 0
    ? source.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
    : [DEFAULT_LANG];
  if (typeof selectedLang === 'string' && selectedLang.trim() && !list.includes(selectedLang.trim())) {
    list.push(selectedLang.trim());
  }
  return Array.from(new Set(list));
};

const normalizeA4 = (value) => {
  const numeric = Number(value);
  return A4_FREQ_OPTIONS.includes(numeric) ? numeric : DEFAULT_A4_FREQ;
};

const normalizeTab = (value) => (
  VALID_TABS.includes(value) ? value : TABS.DETECTOR
);

const normalizeStatusKey = (rawStatus) => {
  if (typeof rawStatus !== 'string') return 'ready';
  const key = rawStatus.trim().toLowerCase();
  if (key === 'rec' || key === 'recording') return 'rec';
  if (key === 'count' || key === 'countin' || key === 'count-in') return 'count';
  if (key === 'analyzing' || key === 'analysis') return 'analyzing';
  if (key === 'playing' || key === 'play') return 'playing';
  if (key === 'locked') return 'locked';
  if (key === 'listen' || key === 'listening') return 'listen';
  if (key === 'wait' || key === 'waiting') return 'wait';
  return 'ready';
};

const normalizeState = (rawState = {}) => {
  const src = isPlainObject(rawState) ? rawState : {};
  const lang = typeof src.lang === 'string' && src.lang.trim() ? src.lang.trim() : DEFAULT_LANG;
  const availableLangs = normalizeLangList(src.availableLangs, lang);
  const isRecording = Boolean(src.isRecording);
  const isCountIn = Boolean(src.isCountIn);
  const isAnalyzing = Boolean(src.isAnalyzing);
  const isPlaying = Boolean(src.isPlaying);
  let status = normalizeStatusKey(src.status);
  if (src.status === undefined) {
    if (isCountIn) status = 'count';
    else if (isRecording) status = 'rec';
    else if (isAnalyzing) status = 'analyzing';
    else if (isPlaying) status = 'playing';
  }
  return {
    lang,
    availableLangs,
    a4Freq: normalizeA4(src.a4Freq),
    activeTab: normalizeTab(src.activeTab),
    status,
    isRecording: isRecording || status === 'rec',
    isCountIn: isCountIn || status === 'count',
    countInBeat: clampInt(src.countInBeat, 0, 16, 0),
    recElapsedSec: Math.max(0, Number(src.recElapsedSec) || 0),
    isAnalyzing: isAnalyzing || status === 'analyzing',
    analysisProgressPct: clampInt(src.analysisProgressPct, 0, 100, 0),
    isPlaying: isPlaying || status === 'playing',
    isDirty: Boolean(src.isDirty),
    scoreTitle: typeof src.scoreTitle === 'string' ? src.scoreTitle : '',
    infoModalOpen: Boolean(src.infoModalOpen)
  };
};

const resolveStatusVisual = (state, dict) => {
  if (state.status === 'count' || state.isCountIn) {
    const beat = Math.max(1, state.countInBeat);
    return {
      text: typeof dict.statusCountBeat === 'function'
        ? dict.statusCountBeat(beat)
        : `${dict.statusCount} ${beat}`,
      pillClasses: ['bg-amber-500/20', 'border-amber-400/70', 'text-amber-200'],
      dotClasses: ['bg-amber-400', 'animate-pulse']
    };
  }
  if (state.status === 'rec' || state.isRecording) {
    return {
      text: typeof dict.statusRecElapsed === 'function'
        ? dict.statusRecElapsed(state.recElapsedSec)
        : dict.statusRec,
      pillClasses: ['bg-rose-500/20', 'border-rose-400/70', 'text-rose-200'],
      dotClasses: ['bg-rose-400', 'animate-pulse']
    };
  }
  if (state.status === 'analyzing' || state.isAnalyzing) {
    const pct = clampInt(state.analysisProgressPct, 0, 100, 0);
    return {
      text: pct > 0 ? `ANALYZING ${pct}%` : 'ANALYZING',
      pillClasses: ['bg-sky-500/20', 'border-sky-400/60', 'text-sky-200'],
      dotClasses: ['bg-sky-400', 'animate-pulse']
    };
  }
  if (state.status === 'playing' || state.isPlaying) {
    return {
      text: 'PLAYING',
      pillClasses: ['bg-emerald-500/15', 'border-emerald-500/40', 'text-emerald-300'],
      dotClasses: ['bg-emerald-400']
    };
  }
  if (state.status === 'locked') {
    return {
      text: dict.statusLocked,
      pillClasses: ['bg-emerald-500/15', 'border-emerald-500/40', 'text-emerald-300'],
      dotClasses: ['bg-emerald-400']
    };
  }
  if (state.status === 'listen') {
    return {
      text: dict.statusListen,
      pillClasses: ['bg-sky-500/20', 'border-sky-400/60', 'text-sky-200'],
      dotClasses: ['bg-sky-400']
    };
  }
  if (state.status === 'wait') {
    return {
      text: dict.statusWait,
      pillClasses: ['bg-amber-500/20', 'border-amber-400/70', 'text-amber-200'],
      dotClasses: ['bg-amber-400']
    };
  }
  return {
    text: dict.statusReady,
    pillClasses: ['bg-slate-900', 'border-slate-700', 'text-slate-300'],
    dotClasses: ['bg-slate-500']
  };
};

const replaceClasses = (el, removeList, addList) => {
  if (!el || !el.classList) return;
  removeList.forEach((cls) => el.classList.remove(cls));
  addList.forEach((cls) => el.classList.add(cls));
};

const resolveModalsRoot = (overrideRoot, appContainer) => {
  if (overrideRoot && typeof overrideRoot.appendChild === 'function') {
    return overrideRoot;
  }
  const doc = (appContainer && appContainer.ownerDocument)
    || (typeof document !== 'undefined' ? document : null);
  if (doc) {
    const found = typeof doc.getElementById === 'function' ? doc.getElementById('modals-root') : null;
    if (found && typeof found.appendChild === 'function') return found;
    if (doc.body && typeof doc.body.appendChild === 'function') return doc.body;
  }
  return null;
};

export function buildA4OptionsMarkup(selectedA4 = DEFAULT_A4_FREQ) {
  const safeA4 = normalizeA4(selectedA4);
  return A4_FREQ_OPTIONS.map((freq) => {
    const selectedAttr = freq === safeA4 ? ' selected' : '';
    return `<option value="${freq}"${selectedAttr}>A4 ${freq}Hz</option>`;
  }).join('');
}

export function buildLangOptionsMarkup(
  selectedLang = DEFAULT_LANG,
  availableLangs = undefined,
  rawDict = ko
) {
  const dict = normalizeDict(rawDict);
  const list = normalizeLangList(availableLangs, selectedLang);
  return list.map((code) => {
    const selectedAttr = code === selectedLang ? ' selected' : '';
    const label = dict.langNames[code] || code.toUpperCase();
    return `<option value="${escapeAttr(code)}"${selectedAttr}>${escapeHtml(label)}</option>`;
  }).join('');
}

export function renderHeaderMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const statusVisual = resolveStatusVisual(state, dict);

  return `<header class="studio-card no-print p-3 space-y-2.5" data-print-hide="true" data-shell-header="true">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
          ${getIcon('wave', { size: 18 })}
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 min-w-0">
            <h1 class="text-sm sm:text-base font-black tracking-tight text-white truncate" data-shell-app-name="true">${escapeHtml(dict.appName || APP_NAME)}</h1>
            <span class="px-1.5 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[9px] font-extrabold text-slate-400 tabular-nums shrink-0">v${escapeHtml(APP_VERSION)}</span>
          </div>
          <p class="text-[11px] font-semibold text-slate-400 truncate" data-shell-subtitle="true">${escapeHtml(dict.subtitle)}</p>
        </div>
      </div>

      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black tracking-wider uppercase tabular-nums shrink-0 ${statusVisual.pillClasses.join(' ')}" data-shell-status-pill="true" aria-live="polite">
        <span class="w-1.5 h-1.5 rounded-full shrink-0 ${statusVisual.dotClasses.join(' ')}" data-shell-status-dot="true" aria-hidden="true"></span>
        <span data-shell-status-text="true">${escapeHtml(statusVisual.text)}</span>
      </span>
    </div>

    <div class="grid grid-cols-[1fr_auto_auto] gap-2 items-center">
      <select data-shell-a4-select="true" class="studio-select min-h-[34px] px-2 text-[11px] font-extrabold tabular-nums" aria-label="${escapeAttr(dict.a4SelectLabel)}">${buildA4OptionsMarkup(state.a4Freq)}</select>
      <select data-shell-lang-select="true" class="studio-select min-h-[34px] min-w-[74px] px-2 text-[11px] font-extrabold" aria-label="${escapeAttr(dict.langSelectLabel)}">${buildLangOptionsMarkup(state.lang, state.availableLangs, dict)}</select>
      <button type="button" data-shell-info-btn="true" class="studio-btn-muted w-[34px] h-[34px] inline-flex items-center justify-center shrink-0 text-slate-200" title="${escapeAttr(dict.infoBtnLabel)}" aria-label="${escapeAttr(dict.infoBtnLabel)}">
        ${getIcon('info', { size: 15 })}
      </button>
    </div>
  </header>`;
}

export function renderTransportMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const isBusyRec = state.status === 'rec' || state.status === 'count' || state.isRecording || state.isCountIn;
  const isAnalyzing = state.status === 'analyzing' || state.isAnalyzing;
  const recBtnClass = isBusyRec
    ? 'studio-btn-rose min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5'
    : 'studio-btn-primary min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5';

  return `<section class="studio-card no-print p-2" data-print-hide="true" data-shell-transport="true" aria-label="Master Transport">
    <div class="grid grid-cols-3 gap-2">
      <button type="button" data-shell-rec-btn="true" class="${recBtnClass}" aria-label="${escapeAttr(dict.micBtnLabel)}" aria-pressed="${isBusyRec ? 'true' : 'false'}"${isAnalyzing ? ' disabled' : ''}>
        <span data-shell-rec-icon="true">${getIcon(isBusyRec ? 'stop' : 'mic', { size: 13 })}</span>
        <span data-shell-rec-label="true">${escapeHtml(isBusyRec ? dict.stop : dict.rec)}</span>
      </button>
      <button type="button" data-shell-test-btn="true" class="studio-btn-muted min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.testBtnLabel)}"${isBusyRec || isAnalyzing ? ' disabled' : ''}>
        <span>${getIcon('wave', { size: 13 })}</span>
        <span data-shell-test-label="true">${escapeHtml(dict.test)}</span>
      </button>
      <button type="button" data-shell-file-btn="true" class="studio-btn-muted min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.fileBtnLabel)}"${isBusyRec || isAnalyzing ? ' disabled' : ''}>
        <span>${getIcon('upload', { size: 13 })}</span>
        <span data-shell-file-label="true">${escapeHtml(dict.file)}</span>
      </button>
    </div>
    <input type="file" accept="audio/*" class="hidden" data-shell-file-input="true" />
  </section>`;
}

export function renderTabsMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);

  const buttons = TAB_DEFS.map((def) => {
    const isActive = state.activeTab === def.id;
    const cls = isActive
      ? 'tab-btn active min-h-[38px] px-2 text-xs font-black truncate'
      : 'tab-btn min-h-[38px] px-2 text-xs font-extrabold text-slate-400 truncate';
    return `<button type="button" role="tab" data-shell-tab="${escapeAttr(def.id)}" class="${cls}" aria-selected="${isActive ? 'true' : 'false'}" tabindex="${isActive ? '0' : '-1'}">${escapeHtml(dict[def.labelKey] || def.id)}</button>`;
  }).join('');

  return `<nav class="studio-card no-print p-1.5" data-print-hide="true" data-shell-tabs="true" aria-label="Workspace Tabs">
    <div class="grid grid-cols-4 gap-1" role="tablist" data-shell-tablist="true">${buttons}</div>
  </nav>`;
}

export function renderInfoModalMarkup(rawDict = ko, isOpen = false) {
  const dict = normalizeDict(rawDict);
  const info = dict.infoModal;
  const hiddenClass = isOpen ? '' : ' hidden';

  return `<div id="${INFO_MODAL_ID}" class="no-print fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm overflow-y-auto flex items-center justify-center p-4${hiddenClass}" role="dialog" aria-modal="true" aria-labelledby="shellInfoModalTitle" data-print-hide="true" data-shell-info-modal="true" data-shell-info-backdrop="true">
    <div class="studio-card w-full max-w-md p-4 sm:p-5 space-y-3.5 shadow-2xl">
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
            ${getIcon('info', { size: 14 })}
          </span>
          <h2 id="shellInfoModalTitle" class="text-sm font-black text-white truncate" data-shell-info-title="true">${escapeHtml(info.title)}</h2>
        </div>
        <button type="button" data-shell-info-close="true" class="studio-btn-muted w-7 h-7 inline-flex items-center justify-center shrink-0" aria-label="${escapeAttr(info.closeLabel)}">
          ${getIcon('close', { size: 13 })}
        </button>
      </div>

      <div class="space-y-2.5 text-xs leading-relaxed text-slate-300">
        <div class="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-1">
          <p class="font-black text-emerald-300" data-shell-info-engine-label="true">${escapeHtml(info.engineLabel)}</p>
          <p class="font-medium text-slate-300" data-shell-info-engine-body="true">${escapeHtml(info.engineBody)}</p>
        </div>
        <div class="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-1">
          <p class="font-black text-sky-300" data-shell-info-chord-label="true">${escapeHtml(info.chordLabel)}</p>
          <p class="font-medium text-slate-300" data-shell-info-chord-body="true">${escapeHtml(info.chordBody)}</p>
        </div>
        <div class="rounded-xl bg-slate-950/80 border border-slate-800 p-3 space-y-1">
          <p class="font-black text-amber-300" data-shell-info-shortcuts-label="true">${escapeHtml(info.shortcutsLabel)}</p>
          <p class="font-semibold text-slate-200" data-shell-info-shortcuts-body="true">${escapeHtml(info.shortcutsBody)}</p>
        </div>
      </div>

      <div class="flex justify-end pt-0.5">
        <button type="button" data-shell-info-close="true" class="studio-btn-primary min-h-[36px] px-4 text-xs font-black" data-shell-info-close-label="true">${escapeHtml(info.closeLabel)}</button>
      </div>
    </div>
  </div>`;
}

export function renderStudioDialogMarkup(rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const dlg = dict.dialog;

  return `<div id="${STUDIO_DIALOG_MODAL_ID}" class="no-print hidden fixed inset-0 z-[60] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="studioDialogTitle" data-print-hide="true">
    <div class="studio-card w-full max-w-sm p-4 sm:p-5 space-y-3.5 shadow-2xl">
      <h2 id="studioDialogTitle" class="text-sm font-black text-white">${escapeHtml(dlg.title)}</h2>
      <p id="studioDialogMessage" class="text-xs font-semibold text-slate-300 leading-relaxed whitespace-pre-line"></p>
      <input id="studioDialogInput" type="text" class="hidden studio-select w-full min-h-[38px] px-3 text-xs font-bold" />
      <div class="flex items-center justify-end gap-2 pt-1">
        <button id="studioDialogCancelBtn" type="button" class="studio-btn-muted min-h-[36px] px-3.5 text-xs font-extrabold">${escapeHtml(dlg.cancelText)}</button>
        <button id="studioDialogOkBtn" type="button" class="studio-btn-primary min-h-[36px] px-4 text-xs font-black">${escapeHtml(dlg.okText)}</button>
      </div>
    </div>
  </div>`;
}

export function renderToastMarkup() {
  return `<div id="${TOAST_BOX_ID}" class="no-print hidden fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] max-w-[92vw] px-4 py-2.5 rounded-xl bg-slate-900/95 border border-emerald-500/50 text-emerald-200 text-xs font-extrabold shadow-2xl backdrop-blur-sm text-center pointer-events-none" role="status" aria-live="polite" data-print-hide="true"></div>`;
}

export function renderShellModalsMarkup(rawDict = ko, infoOpen = false) {
  return [
    renderInfoModalMarkup(rawDict, infoOpen),
    renderStudioDialogMarkup(rawDict),
    renderToastMarkup()
  ].join('');
}

export function renderShellMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);

  return `<div class="space-y-3" data-shell-root="true">
    ${renderHeaderMarkup(state, dict)}
    ${renderTransportMarkup(state, dict)}
    ${renderTabsMarkup(state, dict)}
    <main class="min-w-0" data-shell-feature-mount="true" role="tabpanel" aria-live="off"></main>
  </div>`;
}

export function createShellView(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const syncDocumentTitle = opts.syncDocumentTitle !== false;
  const callbacks = {
    onTabChange: typeof opts.onTabChange === 'function' ? opts.onTabChange : null,
    onLangChange: typeof opts.onLangChange === 'function' ? opts.onLangChange : null,
    onA4Change: typeof opts.onA4Change === 'function' ? opts.onA4Change : null,
    onTransportRec: typeof opts.onTransportRec === 'function' ? opts.onTransportRec : null,
    onTransportTest: typeof opts.onTransportTest === 'function' ? opts.onTransportTest : null,
    onTransportFile: typeof opts.onTransportFile === 'function' ? opts.onTransportFile : null,
    onOpenInfo: typeof opts.onOpenInfo === 'function' ? opts.onOpenInfo : null,
    onCloseInfo: typeof opts.onCloseInfo === 'function' ? opts.onCloseInfo : null
  };

  let appContainerEl = null;
  let modalsRootEl = null;
  let modalsWrapperEl = null;
  let els = null;
  let state = normalizeState(opts.initialState);
  let dict = normalizeDict(opts.initialDict);
  let keyListenerBound = false;
  let bodyOverflowLocked = false;
  let prevBodyOverflow = '';
  let lastFocusedEl = null;

  const invoke = (name, ...args) => {
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {}
  };

  const getWindow = () => (typeof window !== 'undefined' ? window : null);
  const getDocument = () => (
    (appContainerEl && appContainerEl.ownerDocument)
    || (typeof document !== 'undefined' ? document : null)
  );

  const queryElements = (appContainer, modalsWrapper) => {
    const q = (root, sel) => (root && typeof root.querySelector === 'function' ? root.querySelector(sel) : null);
    const qa = (root, sel) => (root && typeof root.querySelectorAll === 'function' ? Array.from(root.querySelectorAll(sel)) : []);
    return {
      root: q(appContainer, '[data-shell-root]'),
      header: q(appContainer, '[data-shell-header]'),
      appName: q(appContainer, '[data-shell-app-name]'),
      subtitle: q(appContainer, '[data-shell-subtitle]'),
      statusPill: q(appContainer, '[data-shell-status-pill]'),
      statusDot: q(appContainer, '[data-shell-status-dot]'),
      statusText: q(appContainer, '[data-shell-status-text]'),
      a4Select: q(appContainer, '[data-shell-a4-select]'),
      langSelect: q(appContainer, '[data-shell-lang-select]'),
      infoBtn: q(appContainer, '[data-shell-info-btn]'),
      transport: q(appContainer, '[data-shell-transport]'),
      recBtn: q(appContainer, '[data-shell-rec-btn]'),
      recIcon: q(appContainer, '[data-shell-rec-icon]'),
      recLabel: q(appContainer, '[data-shell-rec-label]'),
      testBtn: q(appContainer, '[data-shell-test-btn]'),
      testLabel: q(appContainer, '[data-shell-test-label]'),
      fileBtn: q(appContainer, '[data-shell-file-btn]'),
      fileLabel: q(appContainer, '[data-shell-file-label]'),
      fileInput: q(appContainer, '[data-shell-file-input]'),
      tablist: q(appContainer, '[data-shell-tablist]'),
      tabBtns: qa(appContainer, '[data-shell-tab]'),
      featureMount: q(appContainer, '[data-shell-feature-mount]'),
      infoModal: q(modalsWrapper, '[data-shell-info-modal]'),
      infoTitle: q(modalsWrapper, '[data-shell-info-title]'),
      infoCloseBtns: qa(modalsWrapper, '[data-shell-info-close]'),
      infoCloseLabel: q(modalsWrapper, '[data-shell-info-close-label]'),
      infoEngineLabel: q(modalsWrapper, '[data-shell-info-engine-label]'),
      infoEngineBody: q(modalsWrapper, '[data-shell-info-engine-body]'),
      infoChordLabel: q(modalsWrapper, '[data-shell-info-chord-label]'),
      infoChordBody: q(modalsWrapper, '[data-shell-info-chord-body]'),
      infoShortcutsLabel: q(modalsWrapper, '[data-shell-info-shortcuts-label]'),
      infoShortcutsBody: q(modalsWrapper, '[data-shell-info-shortcuts-body]'),
      dialogModal: q(modalsWrapper, `#${STUDIO_DIALOG_MODAL_ID}`),
      toastBox: q(modalsWrapper, `#${TOAST_BOX_ID}`)
    };
  };

  const lockBodyScroll = () => {
    const doc = getDocument();
    const body = doc && doc.body;
    if (!body || !body.style || bodyOverflowLocked) return;
    prevBodyOverflow = body.style.overflow || '';
    body.style.overflow = 'hidden';
    bodyOverflowLocked = true;
  };

  const restoreBodyScroll = () => {
    const doc = getDocument();
    const body = doc && doc.body;
    if (!bodyOverflowLocked) return;
    if (body && body.style) {
      try {
        body.style.overflow = prevBodyOverflow;
      } catch {}
    }
    prevBodyOverflow = '';
    bodyOverflowLocked = false;
  };

  const restoreFocus = () => {
    const target = lastFocusedEl;
    lastFocusedEl = null;
    if (target && target.isConnected !== false && typeof target.focus === 'function') {
      try {
        target.focus();
      } catch {}
    }
  };

  const applyStatusAndTransport = () => {
    if (!els) return;
    const statusVisual = resolveStatusVisual(state, dict);
    const isBusyRec = state.status === 'rec' || state.status === 'count' || state.isRecording || state.isCountIn;
    const isAnalyzing = state.status === 'analyzing' || state.isAnalyzing;

    if (els.statusPill) {
      replaceClasses(els.statusPill, STATUS_PILL_ALL_CLASSES, statusVisual.pillClasses);
    }
    if (els.statusDot) {
      replaceClasses(els.statusDot, STATUS_DOT_ALL_CLASSES, statusVisual.dotClasses);
    }
    if (els.statusText) {
      els.statusText.textContent = statusVisual.text;
    }

    if (els.recBtn) {
      els.recBtn.disabled = isAnalyzing;
      els.recBtn.classList.toggle('studio-btn-rose', isBusyRec);
      els.recBtn.classList.toggle('studio-btn-primary', !isBusyRec);
      els.recBtn.setAttribute('aria-pressed', isBusyRec ? 'true' : 'false');
    }
    if (els.recIcon) {
      els.recIcon.innerHTML = getIcon(isBusyRec ? 'stop' : 'mic', { size: 13 });
    }
    if (els.recLabel) {
      els.recLabel.textContent = isBusyRec ? dict.stop : dict.rec;
    }
    if (els.testBtn) {
      els.testBtn.disabled = isBusyRec || isAnalyzing;
    }
    if (els.fileBtn) {
      els.fileBtn.disabled = isBusyRec || isAnalyzing;
    }
  };

  const applyTabs = () => {
    if (!els) return;
    els.tabBtns.forEach((btn) => {
      const id = btn.getAttribute('data-shell-tab');
      const isActive = id === state.activeTab;
      btn.classList.toggle('active', isActive);
      btn.classList.toggle('font-black', isActive);
      btn.classList.toggle('font-extrabold', !isActive);
      btn.classList.toggle('text-slate-400', !isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.setAttribute('tabindex', isActive ? '0' : '-1');
      const def = TAB_DEFS.find((item) => item.id === id);
      if (def) {
        btn.textContent = dict[def.labelKey] || id;
      }
    });
  };

  const handleInfoKeyDown = (event) => {
    if (!state.infoModalOpen || !event || event.key !== 'Escape') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    closeInfoModal({ emit: true });
  };

  const bindInfoKeyListener = () => {
    if (keyListenerBound) return;
    const win = getWindow();
    if (!win || typeof win.addEventListener !== 'function') return;
    win.addEventListener('keydown', handleInfoKeyDown, true);
    keyListenerBound = true;
  };

  const unbindInfoKeyListener = () => {
    if (!keyListenerBound) return;
    const win = getWindow();
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('keydown', handleInfoKeyDown, true);
    }
    keyListenerBound = false;
  };

  const closeInfoModal = (closeOptions = {}) => {
    const cfg = isPlainObject(closeOptions) ? closeOptions : {};
    const wasOpen = state.infoModalOpen;
    state.infoModalOpen = false;
    unbindInfoKeyListener();
    restoreBodyScroll();
    if (els && els.infoModal && els.infoModal.classList) {
      els.infoModal.classList.add('hidden');
    }
    if (wasOpen) {
      restoreFocus();
      if (cfg.emit !== false) {
        invoke('onCloseInfo');
      }
    }
    return wasOpen;
  };

  const openInfoModal = () => {
    if (!els || !els.infoModal) return false;
    const doc = getDocument();
    if (!bodyOverflowLocked && doc && doc.activeElement && doc.activeElement !== doc.body) {
      lastFocusedEl = doc.activeElement;
    }
    state.infoModalOpen = true;
    els.infoModal.classList.remove('hidden');
    if (typeof els.infoModal.scrollTop === 'number') {
      els.infoModal.scrollTop = 0;
    }
    lockBodyScroll();
    bindInfoKeyListener();
    const closeBtn = els.infoCloseBtns[0];
    if (closeBtn && typeof closeBtn.focus === 'function') {
      try {
        closeBtn.focus();
      } catch {}
    }
    invoke('onOpenInfo');
    return true;
  };

  const syncState = (nextState = undefined) => {
    if (isPlainObject(nextState)) {
      const merged = { ...state, ...nextState };
      if (!Object.prototype.hasOwnProperty.call(nextState, 'availableLangs')) {
        merged.availableLangs = state.availableLangs;
      }
      if (!Object.prototype.hasOwnProperty.call(nextState, 'status')) {
        merged.status = undefined;
      }
      state = normalizeState(merged);
    }
    if (!els) return;

    if (els.a4Select && Number(els.a4Select.value) !== state.a4Freq) {
      els.a4Select.value = String(state.a4Freq);
    }
    if (els.langSelect) {
      if (Array.isArray(nextState && nextState.availableLangs)) {
        els.langSelect.innerHTML = buildLangOptionsMarkup(state.lang, state.availableLangs, dict);
      }
      if (els.langSelect.value !== state.lang) {
        els.langSelect.value = state.lang;
      }
    }

    applyTabs();
    applyStatusAndTransport();

    if (els.infoModal) {
      if (state.infoModalOpen) {
        els.infoModal.classList.remove('hidden');
        lockBodyScroll();
        bindInfoKeyListener();
      } else {
        els.infoModal.classList.add('hidden');
        unbindInfoKeyListener();
        restoreBodyScroll();
      }
    }
  };

  const syncStatus = (payload = {}) => {
    if (!isPlainObject(payload)) return;
    const patch = {
      isRecording: Boolean(payload.isRecording),
      isCountIn: Boolean(payload.isCountIn),
      countInBeat: clampInt(payload.countInBeat, 0, 16, 0),
      recElapsedSec: Math.max(0, Number(payload.recElapsedSec) || 0),
      isAnalyzing: Boolean(payload.isAnalyzing),
      analysisProgressPct: clampInt(payload.analysisProgressPct, 0, 100, 0),
      isPlaying: Boolean(payload.isPlaying),
      isDirty: Boolean(payload.isDirty),
      scoreTitle: typeof payload.scoreTitle === 'string' ? payload.scoreTitle : state.scoreTitle
    };
    if (typeof payload.status === 'string' && payload.status.trim()) {
      patch.status = normalizeStatusKey(payload.status);
    }
    syncState(patch);
  };

  const setActiveTab = (tab) => {
    state.activeTab = normalizeTab(tab);
    applyTabs();
    return state.activeTab;
  };

  const syncDict = (nextDict = undefined, nextState = undefined) => {
    if (isPlainObject(nextDict)) {
      dict = normalizeDict(nextDict);
    }
    if (isPlainObject(nextState)) {
      syncState(nextState);
    }
    if (syncDocumentTitle) {
      const doc = getDocument();
      if (doc && dict.appTitle) {
        doc.title = dict.appTitle;
      }
    }
    if (!els) return;

    if (els.appName) els.appName.textContent = dict.appName || APP_NAME;
    if (els.subtitle) els.subtitle.textContent = dict.subtitle;
    if (els.a4Select) els.a4Select.setAttribute('aria-label', dict.a4SelectLabel);
    if (els.langSelect) {
      els.langSelect.setAttribute('aria-label', dict.langSelectLabel);
      els.langSelect.innerHTML = buildLangOptionsMarkup(state.lang, state.availableLangs, dict);
      els.langSelect.value = state.lang;
    }
    if (els.infoBtn) {
      els.infoBtn.title = dict.infoBtnLabel;
      els.infoBtn.setAttribute('aria-label', dict.infoBtnLabel);
    }
    if (els.recBtn) els.recBtn.setAttribute('aria-label', dict.micBtnLabel);
    if (els.testBtn) els.testBtn.setAttribute('aria-label', dict.testBtnLabel);
    if (els.testLabel) els.testLabel.textContent = dict.test;
    if (els.fileBtn) els.fileBtn.setAttribute('aria-label', dict.fileBtnLabel);
    if (els.fileLabel) els.fileLabel.textContent = dict.file;

    const info = dict.infoModal;
    if (els.infoTitle) els.infoTitle.textContent = info.title;
    if (els.infoCloseBtns[0]) els.infoCloseBtns[0].setAttribute('aria-label', info.closeLabel);
    if (els.infoCloseLabel) els.infoCloseLabel.textContent = info.closeLabel;
    if (els.infoEngineLabel) els.infoEngineLabel.textContent = info.engineLabel;
    if (els.infoEngineBody) els.infoEngineBody.textContent = info.engineBody;
    if (els.infoChordLabel) els.infoChordLabel.textContent = info.chordLabel;
    if (els.infoChordBody) els.infoChordBody.textContent = info.chordBody;
    if (els.infoShortcutsLabel) els.infoShortcutsLabel.textContent = info.shortcutsLabel;
    if (els.infoShortcutsBody) els.infoShortcutsBody.textContent = info.shortcutsBody;

    applyTabs();
    applyStatusAndTransport();
  };

  const triggerFilePicker = () => {
    if (!els || !els.fileInput) return false;
    els.fileInput.value = '';
    if (typeof els.fileInput.click === 'function') {
      els.fileInput.click();
      return true;
    }
    return false;
  };

  const handleRootClick = (event) => {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;
    const btn = target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.hasAttribute('data-shell-info-btn')) {
      openInfoModal();
      return;
    }
    if (btn.hasAttribute('data-shell-rec-btn')) {
      invoke('onTransportRec');
      return;
    }
    if (btn.hasAttribute('data-shell-test-btn')) {
      invoke('onTransportTest');
      return;
    }
    if (btn.hasAttribute('data-shell-file-btn')) {
      if (callbacks.onTransportFile) {
        triggerFilePicker();
      } else {
        invoke('onTransportFile');
      }
      return;
    }
    if (btn.hasAttribute('data-shell-tab')) {
      const tabId = normalizeTab(btn.getAttribute('data-shell-tab'));
      invoke('onTabChange', tabId);
    }
  };

  const handleRootChange = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;

    if (target.hasAttribute('data-shell-a4-select')) {
      const nextA4 = normalizeA4(target.value);
      state.a4Freq = nextA4;
      invoke('onA4Change', nextA4);
      return;
    }
    if (target.hasAttribute('data-shell-lang-select')) {
      const nextLang = typeof target.value === 'string' && target.value.trim()
        ? target.value.trim()
        : DEFAULT_LANG;
      state.lang = nextLang;
      invoke('onLangChange', nextLang);
      return;
    }
    if (target.hasAttribute('data-shell-file-input')) {
      const file = target.files && target.files[0] ? target.files[0] : null;
      if (file) {
        invoke('onTransportFile', file);
      }
      target.value = '';
    }
  };

  const handleTablistKeyDown = (event) => {
    if (!els || !event || els.tabBtns.length === 0) return;
    const key = event.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') {
      return;
    }
    const target = event.target;
    const currentIdx = els.tabBtns.indexOf(target);
    if (currentIdx < 0) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();

    let nextIdx = currentIdx;
    if (key === 'ArrowRight') nextIdx = (currentIdx + 1) % els.tabBtns.length;
    else if (key === 'ArrowLeft') nextIdx = (currentIdx - 1 + els.tabBtns.length) % els.tabBtns.length;
    else if (key === 'Home') nextIdx = 0;
    else if (key === 'End') nextIdx = els.tabBtns.length - 1;

    const nextBtn = els.tabBtns[nextIdx];
    if (nextBtn) {
      if (typeof nextBtn.focus === 'function') {
        nextBtn.focus();
      }
      const nextTabId = normalizeTab(nextBtn.getAttribute('data-shell-tab'));
      invoke('onTabChange', nextTabId);
    }
  };

  const handleInfoModalClick = (event) => {
    const target = event && event.target;
    if (!target) return;
    if (typeof target.hasAttribute === 'function' && target.hasAttribute('data-shell-info-backdrop')) {
      closeInfoModal({ emit: true });
      return;
    }
    if (typeof target.closest === 'function' && target.closest('[data-shell-info-close]')) {
      closeInfoModal({ emit: true });
    }
  };

  const bindListeners = () => {
    if (!els) return;
    if (els.root) {
      els.root.addEventListener('click', handleRootClick);
      els.root.addEventListener('change', handleRootChange);
    }
    if (els.tablist) {
      els.tablist.addEventListener('keydown', handleTablistKeyDown);
    }
    if (els.infoModal) {
      els.infoModal.addEventListener('click', handleInfoModalClick);
    }
  };

  const unbindListeners = () => {
    if (!els) return;
    if (els.root) {
      els.root.removeEventListener('click', handleRootClick);
      els.root.removeEventListener('change', handleRootChange);
    }
    if (els.tablist) {
      els.tablist.removeEventListener('keydown', handleTablistKeyDown);
    }
    if (els.infoModal) {
      els.infoModal.removeEventListener('click', handleInfoModalClick);
    }
  };

  const handleShortcut = (event) => {
    if (!event || !state.infoModalOpen) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === 'Escape') {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      closeInfoModal({ emit: true });
      return true;
    }
    return false;
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
    Object.keys(callbacks).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(nextCallbacks, key)) {
        callbacks[key] = typeof nextCallbacks[key] === 'function' ? nextCallbacks[key] : null;
      }
    });
  };

  const unmount = () => {
    unbindInfoKeyListener();
    unbindListeners();
    restoreBodyScroll();
    lastFocusedEl = null;
    if (modalsWrapperEl && typeof modalsWrapperEl.remove === 'function') {
      modalsWrapperEl.remove();
    }
    modalsWrapperEl = null;
    if (appContainerEl && typeof appContainerEl.innerHTML === 'string') {
      appContainerEl.innerHTML = '';
    }
    appContainerEl = null;
    modalsRootEl = null;
    els = null;
  };

  const mount = (appContainer, modalsRoot = undefined, initialState = undefined, initialDict = undefined) => {
    if (!appContainer) return false;
    unmount();
    if (isPlainObject(initialState)) {
      state = normalizeState({ ...state, ...initialState });
    }
    if (isPlainObject(initialDict)) {
      dict = normalizeDict(initialDict);
    }

    appContainerEl = appContainer;
    appContainerEl.innerHTML = renderShellMarkup(state, dict);

    const doc = getDocument();
    modalsRootEl = resolveModalsRoot(modalsRoot, appContainerEl);
    if (doc && typeof doc.createElement === 'function' && modalsRootEl && typeof modalsRootEl.appendChild === 'function') {
      modalsWrapperEl = doc.createElement('div');
      modalsWrapperEl.setAttribute('data-shell-modals', 'true');
      modalsWrapperEl.innerHTML = renderShellModalsMarkup(dict, state.infoModalOpen);
      modalsRootEl.appendChild(modalsWrapperEl);
    }

    els = queryElements(appContainerEl, modalsWrapperEl);
    bindListeners();
    syncDict(undefined, state);
    return true;
  };

  const getFeatureMountEl = () => (els ? els.featureMount : null);
  const getModalsRootEl = () => modalsRootEl;
  const getElements = () => (els ? { ...els } : null);
  const isMounted = () => Boolean(appContainerEl && els && els.featureMount);
  const isInfoModalOpen = () => Boolean(state.infoModalOpen);

  const dispose = () => {
    unmount();
    state.infoModalOpen = false;
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    mount,
    unmount,
    syncState,
    syncStatus,
    syncDict,
    setActiveTab,
    openInfoModal,
    closeInfoModal,
    isInfoModalOpen,
    triggerFilePicker,
    handleShortcut,
    setCallbacks,
    getFeatureMountEl,
    getModalsRootEl,
    getElements,
    isMounted,
    dispose
  });
}

export default createShellView;
