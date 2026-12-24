import { EVENTS, MAX_TITLE_LENGTH, TOAST_DURATION_MS } from '../core/constants.js';
import { eventBus } from '../core/eventBus.js';

const DEFAULT_DIALOG_LABELS = Object.freeze({
  title: 'Confirm',
  okText: 'OK',
  cancelText: 'Cancel'
});

const ELEMENT_IDS = Object.freeze({
  toastBox: 'toastBox',
  dialogModal: 'studioDialogModal',
  dialogTitle: 'studioDialogTitle',
  dialogMessage: 'studioDialogMessage',
  dialogInput: 'studioDialogInput',
  dialogCancelBtn: 'studioDialogCancelBtn',
  dialogOkBtn: 'studioDialogOkBtn'
});

const TOAST_VARIANT_CLASSES = Object.freeze({
  default: Object.freeze(['border-emerald-500/50', 'text-emerald-200']),
  success: Object.freeze(['border-emerald-500/50', 'text-emerald-200']),
  info: Object.freeze(['border-sky-500/50', 'text-sky-200']),
  warning: Object.freeze(['border-amber-500/50', 'text-amber-200']),
  error: Object.freeze(['border-rose-500/50', 'text-rose-200'])
});

const ALL_TOAST_VARIANT_CLASSES = Object.freeze(
  Array.from(new Set(Object.values(TOAST_VARIANT_CLASSES).flat()))
);

const PRIMARY_BTN_CLASS = 'studio-btn-primary';
const DANGER_BTN_CLASS = 'studio-btn-rose';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeAttr(value) {
  return escapeHtml(value);
}

export function clearTimerList(timers) {
  if (!Array.isArray(timers)) return 0;
  let cleared = 0;
  while (timers.length > 0) {
    const id = timers.pop();
    if (id !== null && id !== undefined) {
      clearTimeout(id);
      cleared += 1;
    }
  }
  return cleared;
}

export function debounce(fn, delayMs = 0) {
  if (typeof fn !== 'function') {
    const noop = () => {};
    noop.cancel = () => {};
    noop.flush = () => undefined;
    return noop;
  }

  const wait = Number.isFinite(Number(delayMs)) && Number(delayMs) > 0
    ? Number(delayMs)
    : 0;
  let timerId = null;
  let lastArgs = null;
  let lastThis = null;

  const cancel = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    lastArgs = null;
    lastThis = null;
  };

  const flush = () => {
    if (timerId === null) return undefined;
    clearTimeout(timerId);
    timerId = null;
    const args = lastArgs;
    const ctx = lastThis;
    lastArgs = null;
    lastThis = null;
    return fn.apply(ctx, args);
  };

  const debounced = function (...args) {
    lastArgs = args;
    lastThis = this;
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    timerId = setTimeout(() => {
      timerId = null;
      const callArgs = lastArgs;
      const callCtx = lastThis;
      lastArgs = null;
      lastThis = null;
      fn.apply(callCtx, callArgs);
    }, wait);
  };

  debounced.cancel = cancel;
  debounced.flush = flush;
  return debounced;
}

export function createDomCache(root = undefined) {
  const cache = Object.create(null);
  const resolveDoc = () => (
    root !== undefined
      ? root
      : (typeof document !== 'undefined' ? document : null)
  );

  return new Proxy(cache, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      const scope = resolveDoc();
      if (!scope || typeof scope.getElementById !== 'function') return null;
      const existing = target[prop];
      if (existing && existing.isConnected !== false) {
        return existing;
      }
      const found = scope.getElementById(prop);
      if (found) {
        target[prop] = found;
      } else {
        delete target[prop];
      }
      return found || null;
    },
    set() {
      return false;
    }
  });
}

export function createDomHelpers(options = {}) {
  const ids = {
    ...ELEMENT_IDS,
    ...(options.ids && typeof options.ids === 'object' ? options.ids : {})
  };
  const defaultBus = options.bus || eventBus;
  const resolveDoc = () => (
    options.document !== undefined
      ? options.document
      : (typeof document !== 'undefined' ? document : null)
  );
  const getNode = (id) => {
    const doc = resolveDoc();
    if (!doc || typeof doc.getElementById !== 'function') return null;
    return doc.getElementById(id) || null;
  };

  let defaultLabels = {
    ...DEFAULT_DIALOG_LABELS,
    ...(options.labels && typeof options.labels === 'object' ? options.labels : {})
  };

  let toastTimer = null;
  let dialogResolver = null;
  let dialogIsInput = false;
  let lastFocusedEl = null;
  let focusTimer = null;
  let unsubscribeToastBus = null;

  let boundModal = null;
  let boundOkBtn = null;
  let boundCancelBtn = null;
  let boundInput = null;

  const clearFocusTimer = () => {
    if (focusTimer !== null) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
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

  const applyToastVariant = (node, variant) => {
    if (!node || !node.classList) return;
    const key = Object.prototype.hasOwnProperty.call(TOAST_VARIANT_CLASSES, variant)
      ? variant
      : 'default';
    ALL_TOAST_VARIANT_CLASSES.forEach((cls) => node.classList.remove(cls));
    TOAST_VARIANT_CLASSES[key].forEach((cls) => node.classList.add(cls));
  };

  const hideToast = () => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    const toastEl = getNode(ids.toastBox);
    if (toastEl && toastEl.classList) {
      toastEl.classList.add('hidden');
    }
  };

  const showToast = (message, durationOrOptions = TOAST_DURATION_MS) => {
    if (message === null || message === undefined) return false;
    const text = String(message);
    if (!text) return false;

    const toastEl = getNode(ids.toastBox);
    if (!toastEl) return false;

    let durationMs = TOAST_DURATION_MS;
    let variant = 'default';
    if (typeof durationOrOptions === 'number') {
      durationMs = durationOrOptions;
    } else if (durationOrOptions && typeof durationOrOptions === 'object') {
      const candidate = durationOrOptions.durationMs ?? durationOrOptions.ms;
      if (candidate !== undefined) {
        durationMs = Number(candidate);
      }
      if (typeof durationOrOptions.variant === 'string') {
        variant = durationOrOptions.variant;
      }
    }

    toastEl.textContent = text;
    applyToastVariant(toastEl, variant);
    if (toastEl.classList) {
      toastEl.classList.remove('hidden');
    }

    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }

    if (durationMs === Infinity) {
      return true;
    }

    const safeDuration = Number.isFinite(durationMs) && durationMs > 0
      ? durationMs
      : TOAST_DURATION_MS;
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (toastEl.classList) {
        toastEl.classList.add('hidden');
      }
    }, safeDuration);

    return true;
  };

  const setDefaultDialogLabels = (labels = {}) => {
    if (!labels || typeof labels !== 'object') {
      return { ...defaultLabels };
    }
    if (typeof labels.title === 'string' && labels.title.trim()) {
      defaultLabels.title = labels.title;
    }
    if (typeof labels.okText === 'string' && labels.okText.trim()) {
      defaultLabels.okText = labels.okText;
    }
    if (typeof labels.cancelText === 'string' && labels.cancelText.trim()) {
      defaultLabels.cancelText = labels.cancelText;
    }
    return { ...defaultLabels };
  };

  const isDialogOpen = () => {
    const modalEl = getNode(ids.dialogModal);
    return Boolean(modalEl && modalEl.classList && !modalEl.classList.contains('hidden'));
  };

  const closeStudioDialog = (confirmed = false) => {
    clearFocusTimer();
    const modalEl = getNode(ids.dialogModal);
    const inputEl = getNode(ids.dialogInput);
    const wasOpen = Boolean(modalEl && modalEl.classList && !modalEl.classList.contains('hidden'));
    const resolve = dialogResolver;
    const isInput = dialogIsInput;

    if (!wasOpen && !resolve) return false;

    const value = confirmed
      ? (isInput ? (inputEl ? String(inputEl.value) : '') : true)
      : (isInput ? null : false);

    dialogResolver = null;
    dialogIsInput = false;

    if (modalEl && modalEl.classList) {
      modalEl.classList.add('hidden');
    }

    restoreFocus();

    if (resolve) {
      resolve(value);
    }
    return true;
  };

  const handleCancelClick = () => {
    closeStudioDialog(false);
  };

  const handleOkClick = () => {
    closeStudioDialog(true);
  };

  const handleInputKeydown = (event) => {
    if (!event || event.key !== 'Enter') return;
    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    closeStudioDialog(true);
  };

  const handleBackdropClick = (event) => {
    if (boundModal && event && event.target === boundModal) {
      closeStudioDialog(false);
    }
  };

  const unbindDialogEvents = () => {
    if (boundCancelBtn && typeof boundCancelBtn.removeEventListener === 'function') {
      boundCancelBtn.removeEventListener('click', handleCancelClick);
    }
    if (boundOkBtn && typeof boundOkBtn.removeEventListener === 'function') {
      boundOkBtn.removeEventListener('click', handleOkClick);
    }
    if (boundInput && typeof boundInput.removeEventListener === 'function') {
      boundInput.removeEventListener('keydown', handleInputKeydown);
    }
    if (boundModal && typeof boundModal.removeEventListener === 'function') {
      boundModal.removeEventListener('click', handleBackdropClick);
    }
    boundModal = null;
    boundOkBtn = null;
    boundCancelBtn = null;
    boundInput = null;
  };

  const bindDialogEvents = () => {
    const modalEl = getNode(ids.dialogModal);
    const okBtn = getNode(ids.dialogOkBtn);
    const cancelBtn = getNode(ids.dialogCancelBtn);
    const inputEl = getNode(ids.dialogInput);

    if (
      modalEl === boundModal &&
      okBtn === boundOkBtn &&
      cancelBtn === boundCancelBtn &&
      inputEl === boundInput
    ) {
      return Boolean(boundModal);
    }

    unbindDialogEvents();

    if (cancelBtn && typeof cancelBtn.addEventListener === 'function') {
      cancelBtn.addEventListener('click', handleCancelClick);
      boundCancelBtn = cancelBtn;
    }
    if (okBtn && typeof okBtn.addEventListener === 'function') {
      okBtn.addEventListener('click', handleOkClick);
      boundOkBtn = okBtn;
    }
    if (inputEl && typeof inputEl.addEventListener === 'function') {
      inputEl.addEventListener('keydown', handleInputKeydown);
      boundInput = inputEl;
    }
    if (modalEl && typeof modalEl.addEventListener === 'function') {
      modalEl.addEventListener('click', handleBackdropClick);
      boundModal = modalEl;
    }

    return Boolean(boundModal);
  };

  const openStudioDialog = (dialogOptions = {}) => {
    const opts = dialogOptions && typeof dialogOptions === 'object' ? dialogOptions : {};
    const showInput = Boolean(opts.showInput);

    if (!bindDialogEvents()) {
      return Promise.resolve(showInput ? null : false);
    }

    const modalEl = getNode(ids.dialogModal);
    const titleEl = getNode(ids.dialogTitle);
    const messageEl = getNode(ids.dialogMessage);
    const inputEl = getNode(ids.dialogInput);
    const cancelBtn = getNode(ids.dialogCancelBtn);
    const okBtn = getNode(ids.dialogOkBtn);

    if (!modalEl) {
      return Promise.resolve(showInput ? null : false);
    }

    if (dialogResolver) {
      const prevResolver = dialogResolver;
      const prevIsInput = dialogIsInput;
      dialogResolver = null;
      dialogIsInput = false;
      prevResolver(prevIsInput ? null : false);
    }

    clearFocusTimer();

    if (modalEl.classList && modalEl.classList.contains('hidden')) {
      const doc = resolveDoc();
      lastFocusedEl = doc && doc.activeElement ? doc.activeElement : null;
    }

    const title = opts.title ?? defaultLabels.title;
    const message = opts.message ?? '';
    const okText = opts.okText ?? defaultLabels.okText;
    const cancelText = opts.cancelText ?? defaultLabels.cancelText;
    const hideCancel = Boolean(opts.hideCancel);
    const danger = Boolean(opts.danger);

    if (titleEl) {
      titleEl.textContent = String(title);
    }
    if (messageEl) {
      messageEl.textContent = String(message);
    }
    if (okBtn) {
      okBtn.textContent = String(okText);
      if (okBtn.classList) {
        okBtn.classList.toggle(PRIMARY_BTN_CLASS, !danger);
        okBtn.classList.toggle(DANGER_BTN_CLASS, danger);
      }
    }
    if (cancelBtn) {
      cancelBtn.textContent = String(cancelText);
      if (cancelBtn.classList) {
        cancelBtn.classList.toggle('hidden', hideCancel);
      }
    }
    if (inputEl) {
      const nextMaxLen = Number(opts.maxLength);
      inputEl.type = typeof opts.inputType === 'string' && opts.inputType ? opts.inputType : 'text';
      inputEl.maxLength = Number.isInteger(nextMaxLen) && nextMaxLen > 0
        ? nextMaxLen
        : MAX_TITLE_LENGTH;
      inputEl.placeholder = typeof opts.placeholder === 'string' ? opts.placeholder : '';
      inputEl.value = showInput ? String(opts.defaultValue ?? '') : '';
      if (inputEl.classList) {
        inputEl.classList.toggle('hidden', !showInput);
      }
    }

    if (modalEl.classList) {
      modalEl.classList.remove('hidden');
    }

    return new Promise((resolve) => {
      dialogResolver = resolve;
      dialogIsInput = showInput;

      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (dialogResolver !== resolve) return;
        if (showInput && inputEl) {
          try {
            if (typeof inputEl.focus === 'function') inputEl.focus();
            if (typeof inputEl.select === 'function') inputEl.select();
          } catch {}
        } else if (okBtn && typeof okBtn.focus === 'function') {
          try {
            okBtn.focus();
          } catch {}
        }
      }, 30);
    });
  };

  const confirmDialog = (message, dialogOptions = {}) => openStudioDialog({
    ...dialogOptions,
    message,
    showInput: false
  });

  const promptDialog = (message, defaultValue = '', dialogOptions = {}) => openStudioDialog({
    ...dialogOptions,
    message,
    showInput: true,
    defaultValue
  });

  const disconnectToastBus = () => {
    if (typeof unsubscribeToastBus === 'function') {
      unsubscribeToastBus();
    }
    unsubscribeToastBus = null;
  };

  const connectToastBus = (targetBus = defaultBus) => {
    disconnectToastBus();
    if (!targetBus || typeof targetBus.on !== 'function') {
      return () => {};
    }
    unsubscribeToastBus = targetBus.on(EVENTS.APP_TOAST, (payload, durationOrOptions) => {
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        showToast(payload.message, payload);
        return;
      }
      showToast(payload, durationOrOptions);
    });
    return disconnectToastBus;
  };

  const dispose = () => {
    hideToast();
    closeStudioDialog(false);
    unbindDialogEvents();
    disconnectToastBus();
  };

  return Object.freeze({
    showToast,
    hideToast,
    openStudioDialog,
    closeStudioDialog,
    confirmDialog,
    promptDialog,
    isDialogOpen,
    setDefaultDialogLabels,
    bindDialogEvents,
    unbindDialogEvents,
    connectToastBus,
    disconnectToastBus,
    dispose
  });
}

export const domHelpers = createDomHelpers();

export const {
  showToast,
  hideToast,
  openStudioDialog,
  closeStudioDialog,
  confirmDialog,
  promptDialog,
  isDialogOpen,
  setDefaultDialogLabels,
  bindDialogEvents,
  unbindDialogEvents,
  connectToastBus,
  disconnectToastBus,
  dispose
} = domHelpers;

export default domHelpers;
