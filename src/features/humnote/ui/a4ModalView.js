import {
  DEFAULT_BPM,
  DEFAULT_EMPTY_BARS,
  DEFAULT_TIME_SIGNATURE
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { escapeAttr, escapeHtml } from '../../../shared/ui/domHelpers.js';
import { getIcon } from '../../../shared/ui/icons.js';
import {
  buildA4StaffSvgMarkup,
  getScoreHeaderMeta
} from '../export/imageExport.js';
import { ko } from '../i18n/ko.js';

export const A4_MODAL_ID = 'sheetFullscreenModal';
export const A4_SHEET_CONTAINER_ID = 'a4SheetContainer';
export const A4_STAFF_MOUNT_ID = 'a4StaffMount';

const DEFAULT_BARS_PER_LINE = 4;

const A4_EXPORT_BUTTONS = Object.freeze([
  Object.freeze({ id: 'jpg', labelKey: 'jpgBtn', icon: 'download' }),
  Object.freeze({ id: 'png', labelKey: 'pngBtn', icon: 'download' }),
  Object.freeze({ id: 'svg', labelKey: 'svgBtn', icon: 'download' }),
  Object.freeze({ id: 'midi', labelKey: 'midiBtn', icon: 'play' }),
  Object.freeze({ id: 'musicxml', labelKey: 'xmlBtn', icon: 'xml' }),
  Object.freeze({ id: 'json', labelKey: 'jsonBtn', icon: 'save' })
]);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const clampInt = (value, min, max, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.round(numeric)));
};

const toPositive = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const normalizeDict = (dict) => {
  const src = isPlainObject(dict) ? dict : {};
  const srcA4 = isPlainObject(src.a4Modal) ? src.a4Modal : {};
  const srcHeaders = isPlainObject(srcA4.headerLabels) ? srcA4.headerLabels : {};
  return {
    ...ko,
    ...src,
    a4Modal: {
      ...ko.a4Modal,
      ...srcA4,
      headerLabels: {
        ...ko.a4Modal.headerLabels,
        ...srcHeaders
      }
    }
  };
};

const normalizeState = (rawState = {}) => {
  const src = isPlainObject(rawState) ? rawState : {};
  const notes = Array.isArray(src.scoreNotes)
    ? src.scoreNotes
    : (Array.isArray(src.notes) ? src.notes : []);
  const ts = getTimeSignature(src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(src.transposeSemitones ?? src.keySemitones ?? 0);
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof src.preferFlat === 'boolean' ? src.preferFlat : ks.type === 'flat';
  const rawBarsPerLine = Number(src.barsPerLine);
  const barsPerLine = Number.isInteger(rawBarsPerLine) && rawBarsPerLine > 0
    ? rawBarsPerLine
    : DEFAULT_BARS_PER_LINE;
  const scoreTitle = typeof src.scoreTitle === 'string'
    ? src.scoreTitle
    : (typeof src.title === 'string' ? src.title : '');

  return {
    isOpen: Boolean(src.isOpen ?? src.a4ModalOpen),
    isExporting: Boolean(src.isExporting),
    scoreTitle,
    title: scoreTitle,
    composer: typeof src.composer === 'string' ? src.composer : '',
    bpm: clampInt(src.bpm, 30, 260, DEFAULT_BPM),
    timeSignature: ts.id,
    transposeSemitones,
    keySemitones: transposeSemitones,
    preferFlat,
    emptyBars: clampInt(src.emptyBars, 1, 64, DEFAULT_EMPTY_BARS),
    notes,
    scoreNotes: notes,
    measureChords: isPlainObject(src.measureChords) ? src.measureChords : {},
    showSolfege: Boolean(src.showSolfege),
    showChords: src.showChords !== undefined ? Boolean(src.showChords) : true,
    barsPerLine,
    lineSpacing: toPositive(src.lineSpacing, 10),
    systemWidth: toPositive(src.systemWidth, 760),
    dateText: typeof src.dateText === 'string' ? src.dateText : ''
  };
};

const buildHeaderLabels = (dict) => {
  const base = dict.a4Modal.headerLabels;
  const labels = {
    untitled: base.untitled || dict.untitledScore,
    key: base.key || 'Key',
    bars: base.bars || 'bars',
    footerLeft: base.footerLeft || dict.defaultComposer
  };
  if (typeof base.footerRight === 'string' && base.footerRight.trim()) {
    labels.footerRight = base.footerRight.trim();
  }
  return labels;
};

const buildScorePayload = (state, dict) => ({
  title: state.scoreTitle,
  composer: state.composer,
  bpm: state.bpm,
  timeSignature: state.timeSignature,
  transposeSemitones: state.transposeSemitones,
  keySemitones: state.transposeSemitones,
  preferFlat: state.preferFlat,
  emptyBars: state.emptyBars,
  notes: state.notes,
  measureChords: state.measureChords,
  showSolfege: state.showSolfege,
  showChords: state.showChords,
  barsPerLine: state.barsPerLine,
  lineSpacing: state.lineSpacing,
  systemWidth: state.systemWidth,
  solfegeLabels: {
    solfege: dict.solfege,
    solfegeFlat: dict.solfegeFlat
  }
});

const buildToggleClass = (active) => (
  active
    ? 'edit-deck-btn is-active min-h-[32px] px-2.5'
    : 'edit-deck-btn min-h-[32px] px-2.5'
);

const buildToggleDotClass = (active) => (
  active
    ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0'
    : 'w-2 h-2 rounded-full bg-slate-600 shrink-0'
);

const renderExportButtonsMarkup = (dict, disabled = false) => {
  const disabledAttr = disabled ? ' disabled' : '';
  return A4_EXPORT_BUTTONS.map((item) => (
    `<button type="button" data-hn-a4-export="${escapeAttr(item.id)}" class="edit-deck-btn min-h-[34px] px-2.5 justify-center"${disabledAttr}>`
    + `<span>${getIcon(item.icon, { size: 12 })}</span>`
    + `<span data-hn-a4-export-label="${escapeAttr(item.id)}">${escapeHtml(dict.a4Modal[item.labelKey] || item.id)}</span>`
    + `</button>`
  )).join('');
};

export function renderA4SheetContentMarkup(rawState = {}, options = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const opts = isPlainObject(options) ? options : {};
  const payload = buildScorePayload(state, dict);
  const labels = buildHeaderLabels(dict);
  const metaOptions = {
    labels,
    showSolfege: state.showSolfege,
    showChords: state.showChords,
    barsPerLine: opts.barsPerLine !== undefined ? opts.barsPerLine : state.barsPerLine,
    dateText: opts.dateText || state.dateText || undefined
  };
  const meta = getScoreHeaderMeta(payload, metaOptions);
  const svgMarkup = buildA4StaffSvgMarkup(payload, {
    ...metaOptions,
    solfegeLabels: payload.solfegeLabels,
    lineSpacing: state.lineSpacing,
    systemWidth: state.systemWidth,
    ariaLabel: meta.title
  });

  const composerMarkup = meta.composer
    ? `<p class="text-xs sm:text-sm font-semibold text-slate-600 truncate" data-hn-a4-sheet-composer="true">${escapeHtml(meta.composer)}</p>`
    : '';
  const footerRightMarkup = meta.footerRight
    ? `<span class="tabular-nums shrink-0" data-hn-a4-sheet-footer-right="true">${escapeHtml(meta.footerRight)}</span>`
    : `<span class="tabular-nums shrink-0 hidden" data-hn-a4-sheet-footer-right="true"></span>`;

  return `<div class="text-center pb-4 mb-4 border-b border-slate-300 space-y-1">
    <h3 class="text-xl sm:text-2xl font-black tracking-tight text-slate-900 break-words" data-hn-a4-sheet-title="true">${escapeHtml(meta.title)}</h3>
    ${composerMarkup}
    <p class="text-[11px] sm:text-xs font-bold text-slate-700 tabular-nums pt-0.5" data-hn-a4-sheet-meta="true">${escapeHtml(meta.metaLine)}</p>
  </div>
  <div id="${A4_STAFF_MOUNT_ID}" class="a4-staff-mount" data-hn-a4-staff-mount="true">${svgMarkup}</div>
  <div class="mt-6 pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-bold text-slate-500">
    <span class="truncate" data-hn-a4-sheet-footer-left="true">${escapeHtml(meta.footerLeft)}</span>
    ${footerRightMarkup}
  </div>`;
}

export function renderA4ModalMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const a4 = dict.a4Modal;
  const disabledAttr = state.isExporting ? ' disabled' : '';
  const hiddenClass = state.isOpen ? '' : ' hidden';
  const sheetHtml = renderA4SheetContentMarkup(state, {}, dict);

  return `<div id="${A4_MODAL_ID}" class="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm overflow-y-auto${hiddenClass}" role="dialog" aria-modal="true" aria-labelledby="hnA4ModalTitle" data-hn-a4-modal="true" data-hn-a4-backdrop="true">
    <div class="min-h-full max-w-4xl mx-auto p-3 sm:p-5 flex flex-col gap-3" data-hn-a4-backdrop="true">
      <div class="no-print studio-card p-3 sm:p-3.5 space-y-2.5" data-print-hide="true" data-hn-a4-chrome="true">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-0.5">
            <h2 id="hnA4ModalTitle" class="text-sm sm:text-base font-black text-white truncate" data-hn-a4-title="true">${escapeHtml(a4.title)}</h2>
            <p class="text-[11px] font-semibold text-slate-400" data-hn-a4-subtitle="true">${escapeHtml(a4.subtitle)}</p>
          </div>
          <button type="button" data-hn-a4-close="true" class="studio-btn-muted w-8 h-8 inline-flex items-center justify-center shrink-0" aria-label="${escapeAttr(a4.closeAriaLabel)}">
            ${getIcon('close', { size: 14 })}
          </button>
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-hn-a4-toggle-solfege="true" class="${buildToggleClass(state.showSolfege)}" aria-pressed="${state.showSolfege ? 'true' : 'false'}">
              <span data-hn-a4-solfege-label="true">${escapeHtml(a4.solfegeToggle)}</span>
              <span class="${buildToggleDotClass(state.showSolfege)}" data-hn-a4-solfege-dot="true" aria-hidden="true"></span>
            </button>
            <button type="button" data-hn-a4-toggle-chords="true" class="${buildToggleClass(state.showChords)}" aria-pressed="${state.showChords ? 'true' : 'false'}">
              <span data-hn-a4-chords-label="true">${escapeHtml(a4.chordsToggle)}</span>
              <span class="${buildToggleDotClass(state.showChords)}" data-hn-a4-chords-dot="true" aria-hidden="true"></span>
            </button>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-hn-a4-print="true" class="studio-btn-primary min-h-[34px] px-3 text-xs font-black inline-flex items-center gap-1.5"${disabledAttr}>
              <span>${getIcon('expand', { size: 12 })}</span>
              <span data-hn-a4-print-label="true">${escapeHtml(a4.printBtn)}</span>
            </button>
            <button type="button" data-hn-a4-share="true" class="studio-btn-muted min-h-[34px] px-3 text-xs font-extrabold inline-flex items-center gap-1.5"${disabledAttr}>
              <span>${getIcon('share', { size: 12 })}</span>
              <span data-hn-a4-share-label="true">${escapeHtml(a4.shareBtn)}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-3 sm:grid-cols-6 gap-1.5" data-hn-a4-export-grid="true">${renderExportButtonsMarkup(dict, state.isExporting)}</div>
      </div>

      <article id="${A4_SHEET_CONTAINER_ID}" class="a4-sheet w-full mx-auto p-5 sm:p-10 print-avoid-break" data-hn-a4-sheet="true">${sheetHtml}</article>

      <div class="no-print flex justify-end pb-2" data-print-hide="true">
        <button type="button" data-hn-a4-close="true" class="studio-btn-muted min-h-[38px] px-4 text-xs font-extrabold" data-hn-a4-close-label="true">${escapeHtml(a4.closeBtn)}</button>
      </div>
    </div>
  </div>`;
}

export function createA4ModalView(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const callbacks = {
    onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
    onPrint: typeof opts.onPrint === 'function' ? opts.onPrint : null,
    onShare: typeof opts.onShare === 'function' ? opts.onShare : null,
    onExport: typeof opts.onExport === 'function' ? opts.onExport : null,
    onToggleSolfege: typeof opts.onToggleSolfege === 'function' ? opts.onToggleSolfege : null,
    onToggleChords: typeof opts.onToggleChords === 'function' ? opts.onToggleChords : null
  };

  let containerEl = null;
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
  const getDocument = () => (typeof document !== 'undefined' ? document : null);

  const queryElements = (container) => {
    const q = (sel) => (container && typeof container.querySelector === 'function' ? container.querySelector(sel) : null);
    const qa = (sel) => (container && typeof container.querySelectorAll === 'function' ? Array.from(container.querySelectorAll(sel)) : []);
    return {
      modal: q('[data-hn-a4-modal]'),
      title: q('[data-hn-a4-title]'),
      subtitle: q('[data-hn-a4-subtitle]'),
      closeBtns: qa('[data-hn-a4-close]'),
      closeLabel: q('[data-hn-a4-close-label]'),
      solfegeBtn: q('[data-hn-a4-toggle-solfege]'),
      solfegeLabel: q('[data-hn-a4-solfege-label]'),
      solfegeDot: q('[data-hn-a4-solfege-dot]'),
      chordsBtn: q('[data-hn-a4-toggle-chords]'),
      chordsLabel: q('[data-hn-a4-chords-label]'),
      chordsDot: q('[data-hn-a4-chords-dot]'),
      printBtn: q('[data-hn-a4-print]'),
      printLabel: q('[data-hn-a4-print-label]'),
      shareBtn: q('[data-hn-a4-share]'),
      shareLabel: q('[data-hn-a4-share-label]'),
      exportGrid: q('[data-hn-a4-export-grid]'),
      exportBtns: qa('[data-hn-a4-export]'),
      sheet: q('[data-hn-a4-sheet]'),
      staffMount: q('[data-hn-a4-staff-mount]')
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

  const renderSheet = (nextState = undefined) => {
    if (isPlainObject(nextState)) {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els || !els.sheet) return false;
    els.sheet.innerHTML = renderA4SheetContentMarkup(state, {}, dict);
    els.staffMount = els.sheet.querySelector('[data-hn-a4-staff-mount]');
    return true;
  };

  const syncControls = () => {
    if (!els) return;
    const disabled = Boolean(state.isExporting);

    if (els.solfegeBtn) {
      els.solfegeBtn.className = buildToggleClass(state.showSolfege);
      els.solfegeBtn.setAttribute('aria-pressed', state.showSolfege ? 'true' : 'false');
    }
    if (els.solfegeDot) {
      els.solfegeDot.className = buildToggleDotClass(state.showSolfege);
    }
    if (els.chordsBtn) {
      els.chordsBtn.className = buildToggleClass(state.showChords);
      els.chordsBtn.setAttribute('aria-pressed', state.showChords ? 'true' : 'false');
    }
    if (els.chordsDot) {
      els.chordsDot.className = buildToggleDotClass(state.showChords);
    }
    if (els.printBtn) {
      els.printBtn.disabled = disabled;
    }
    if (els.shareBtn) {
      els.shareBtn.disabled = disabled;
    }
    els.exportBtns.forEach((btn) => {
      btn.disabled = disabled;
    });
  };

  const handleKeyDown = (event) => {
    if (!state.isOpen || !event || event.key !== 'Escape') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    close({ emit: true });
  };

  const bindKeyListener = () => {
    if (keyListenerBound) return;
    const win = getWindow();
    if (!win || typeof win.addEventListener !== 'function') return;
    win.addEventListener('keydown', handleKeyDown, true);
    keyListenerBound = true;
  };

  const unbindKeyListener = () => {
    if (!keyListenerBound) return;
    const win = getWindow();
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('keydown', handleKeyDown, true);
    }
    keyListenerBound = false;
  };

  const close = (closeOptions = {}) => {
    const cfg = isPlainObject(closeOptions) ? closeOptions : {};
    const wasOpen = state.isOpen;
    state.isOpen = false;
    unbindKeyListener();
    restoreBodyScroll();
    if (els && els.modal && els.modal.classList) {
      els.modal.classList.add('hidden');
    }
    if (wasOpen) {
      restoreFocus();
      if (cfg.emit !== false) {
        invoke('onClose');
      }
    }
    return wasOpen;
  };

  const open = (nextState = undefined, nextDict = undefined) => {
    if (isPlainObject(nextDict)) {
      dict = normalizeDict(nextDict);
    }
    if (isPlainObject(nextState)) {
      state = normalizeState({ ...state, ...nextState, isOpen: true });
    } else {
      state.isOpen = true;
    }

    if (!els || !els.modal) return false;

    const doc = getDocument();
    if (!bodyOverflowLocked && doc && doc.activeElement && doc.activeElement !== doc.body) {
      lastFocusedEl = doc.activeElement;
    }

    syncDict(undefined, state);
    els.modal.classList.remove('hidden');
    if (typeof els.modal.scrollTop === 'number') {
      els.modal.scrollTop = 0;
    }
    lockBodyScroll();
    bindKeyListener();

    const firstCloseBtn = els.closeBtns[0];
    if (firstCloseBtn && typeof firstCloseBtn.focus === 'function') {
      try {
        firstCloseBtn.focus();
      } catch {}
    }

    return true;
  };

  const syncState = (nextState = undefined) => {
    if (isPlainObject(nextState)) {
      const prevOpen = state.isOpen;
      const incomingHasOpen = Object.prototype.hasOwnProperty.call(nextState, 'isOpen')
        || Object.prototype.hasOwnProperty.call(nextState, 'a4ModalOpen');
      state = normalizeState({
        ...state,
        ...nextState,
        ...(incomingHasOpen ? {} : { isOpen: prevOpen })
      });
    }
    if (!els || !els.modal) return;

    syncControls();
    if (state.isOpen) {
      els.modal.classList.remove('hidden');
      lockBodyScroll();
      bindKeyListener();
      renderSheet();
    } else {
      els.modal.classList.add('hidden');
      unbindKeyListener();
      restoreBodyScroll();
    }
  };

  const syncDict = (nextDict = undefined, nextState = undefined) => {
    if (isPlainObject(nextDict)) {
      dict = normalizeDict(nextDict);
    }
    if (isPlainObject(nextState)) {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els) return;

    const a4 = dict.a4Modal;
    if (els.title) els.title.textContent = a4.title;
    if (els.subtitle) els.subtitle.textContent = a4.subtitle;
    if (els.closeBtns[0]) els.closeBtns[0].setAttribute('aria-label', a4.closeAriaLabel);
    if (els.closeLabel) els.closeLabel.textContent = a4.closeBtn;
    if (els.solfegeLabel) els.solfegeLabel.textContent = a4.solfegeToggle;
    if (els.chordsLabel) els.chordsLabel.textContent = a4.chordsToggle;
    if (els.printLabel) els.printLabel.textContent = a4.printBtn;
    if (els.shareLabel) els.shareLabel.textContent = a4.shareBtn;
    if (els.exportGrid) {
      els.exportGrid.innerHTML = renderExportButtonsMarkup(dict, state.isExporting);
      els.exportBtns = Array.from(els.exportGrid.querySelectorAll('[data-hn-a4-export]'));
    }

    syncControls();
    renderSheet();
  };

  const handleModalClick = (event) => {
    const target = event && event.target;
    if (!target) return;

    if (typeof target.hasAttribute === 'function' && target.hasAttribute('data-hn-a4-backdrop')) {
      close({ emit: true });
      return;
    }

    if (typeof target.closest !== 'function') return;
    const btn = target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.hasAttribute('data-hn-a4-close')) {
      close({ emit: true });
      return;
    }
    if (btn.hasAttribute('data-hn-a4-toggle-solfege')) {
      const nextValue = !state.showSolfege;
      state.showSolfege = nextValue;
      syncControls();
      renderSheet();
      invoke('onToggleSolfege', nextValue);
      return;
    }
    if (btn.hasAttribute('data-hn-a4-toggle-chords')) {
      const nextValue = !state.showChords;
      state.showChords = nextValue;
      syncControls();
      renderSheet();
      invoke('onToggleChords', nextValue);
      return;
    }
    if (btn.hasAttribute('data-hn-a4-print')) {
      if (callbacks.onPrint) {
        invoke('onPrint');
      } else {
        invoke('onExport', 'print');
      }
      return;
    }
    if (btn.hasAttribute('data-hn-a4-share')) {
      if (callbacks.onShare) {
        invoke('onShare');
      } else {
        invoke('onExport', 'share');
      }
      return;
    }
    if (btn.hasAttribute('data-hn-a4-export')) {
      invoke('onExport', btn.getAttribute('data-hn-a4-export'));
    }
  };

  const bindListeners = () => {
    if (!els || !els.modal) return;
    els.modal.addEventListener('click', handleModalClick);
  };

  const unbindListeners = () => {
    if (!els || !els.modal) return;
    els.modal.removeEventListener('click', handleModalClick);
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
    unbindKeyListener();
    unbindListeners();
    restoreBodyScroll();
    lastFocusedEl = null;
    if (containerEl) {
      containerEl.innerHTML = '';
    }
    containerEl = null;
    els = null;
  };

  const mount = (container, initialState = undefined, initialDict = undefined) => {
    if (!container) return false;
    unmount();
    if (isPlainObject(initialState)) {
      state = normalizeState({ ...state, ...initialState });
    }
    if (isPlainObject(initialDict)) {
      dict = normalizeDict(initialDict);
    }
    containerEl = container;
    containerEl.innerHTML = renderA4ModalMarkup(state, dict);
    els = queryElements(containerEl);
    bindListeners();
    if (state.isOpen) {
      lockBodyScroll();
      bindKeyListener();
    }
    return true;
  };

  const getModalEl = () => (els ? els.modal : null);
  const getSheetContainerEl = () => (els ? els.sheet : null);
  const getStaffMountEl = () => (els ? els.staffMount : null);
  const getSvgEl = () => (
    els && els.staffMount && typeof els.staffMount.querySelector === 'function'
      ? els.staffMount.querySelector('svg.staff-svg')
      : null
  );
  const getElements = () => (els ? { ...els } : null);
  const isMounted = () => Boolean(containerEl && els && els.modal);
  const isOpen = () => Boolean(state.isOpen);

  const dispose = () => {
    unmount();
    state.isOpen = false;
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    mount,
    unmount,
    open,
    close,
    syncState,
    syncDict,
    renderSheet,
    updatePreview: renderSheet,
    setCallbacks,
    getModalEl,
    getSheetContainerEl,
    getStaffMountEl,
    getSvgEl,
    getElements,
    isMounted,
    isOpen,
    dispose
  });
}

export default createA4ModalView;
