import { TABS } from '../shared/core/constants.js';
import {
  closeStudioDialog as defaultCloseStudioDialog,
  isDialogOpen as defaultIsDialogOpen
} from '../shared/ui/domHelpers.js';
import { featureHost as defaultFeatureHost } from './featureHost.js';

export const TAB_SHORTCUT_MAP = Object.freeze({
  1: TABS.DETECTOR,
  2: TABS.SCORES,
  3: TABS.TUNER,
  4: TABS.METRONOME
});

const DIGIT_CODE_TO_TAB = Object.freeze({
  Digit1: TABS.DETECTOR,
  Digit2: TABS.SCORES,
  Digit3: TABS.TUNER,
  Digit4: TABS.METRONOME
});

const TOGGLE_REPEAT_GUARD_KEYS = new Set([
  'r',
  't',
  'm',
  'c',
  'a',
  'l',
  'u'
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

export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const isComposingEvent = (event) => Boolean(
  event && (event.isComposing === true || event.keyCode === 229)
);

const isSpaceEvent = (event) => Boolean(
  event && (event.key === ' ' || event.code === 'Space')
);

const preventEvent = (event) => {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
};

const stopEvent = (event) => {
  if (event && typeof event.stopPropagation === 'function') {
    event.stopPropagation();
  }
};

const resolveTabShortcut = (event) => {
  if (!event || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  if (typeof event.code === 'string' && Object.prototype.hasOwnProperty.call(DIGIT_CODE_TO_TAB, event.code)) {
    return DIGIT_CODE_TO_TAB[event.code];
  }
  if (typeof event.key === 'string' && Object.prototype.hasOwnProperty.call(TAB_SHORTCUT_MAP, event.key)) {
    return TAB_SHORTCUT_MAP[event.key];
  }
  return null;
};

const resolveWindow = (overrideWin) => {
  if (overrideWin !== undefined) return overrideWin;
  return typeof window !== 'undefined' ? window : null;
};

const isToggleRepeatBlocked = (event) => {
  if (!event || !event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  if (isSpaceEvent(event)) return true;
  const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  return TOGGLE_REPEAT_GUARD_KEYS.has(key);
};

export function createShortcutsRouter(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const checkDialogOpen = typeof opts.isDialogOpen === 'function'
    ? opts.isDialogOpen
    : defaultIsDialogOpen;
  const closeDialog = typeof opts.closeDialog === 'function'
    ? opts.closeDialog
    : defaultCloseStudioDialog;

  let targetHost = opts.featureHost !== undefined ? opts.featureHost : defaultFeatureHost;
  let shellView = opts.shellView || null;
  let enabled = opts.enabled !== false;
  let enableTabShortcuts = opts.enableTabShortcuts !== false;
  let boundWindow = null;
  let attached = false;
  let disposed = false;

  const callbacks = {
    onTabChange: typeof opts.onTabChange === 'function' ? opts.onTabChange : null,
    onShellShortcut: typeof opts.onShellShortcut === 'function' ? opts.onShellShortcut : null,
    onFeatureShortcut: typeof opts.onFeatureShortcut === 'function' ? opts.onFeatureShortcut : null,
    onUnhandled: typeof opts.onUnhandled === 'function' ? opts.onUnhandled : null
  };

  const isInfoOverlayOpen = () => Boolean(
    shellView &&
    typeof shellView.isInfoModalOpen === 'function' &&
    safeInvoke(() => shellView.isInfoModalOpen())
  );

  const handleCaptureKeyDown = (event) => {
    if (disposed || !enabled || !event || isComposingEvent(event)) {
      return false;
    }
    if (!safeInvoke(checkDialogOpen)) {
      return false;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Escape') {
      preventEvent(event);
      stopEvent(event);
      safeInvoke(closeDialog, false);
      return true;
    }
    return false;
  };

  const routeTabShortcut = (event) => {
    if (!enableTabShortcuts) return false;
    const targetTab = resolveTabShortcut(event);
    if (!targetTab) return false;
    if (event.repeat) {
      preventEvent(event);
      return true;
    }
    preventEvent(event);
    if (callbacks.onTabChange) {
      safeInvoke(callbacks.onTabChange, targetTab, event);
      return true;
    }
    if (targetHost && typeof targetHost.activateTab === 'function') {
      safeInvoke(() => targetHost.activateTab(targetTab));
      return true;
    }
    return false;
  };

  const handleShellShortcut = (event) => {
    if (callbacks.onShellShortcut) {
      return Boolean(safeInvoke(callbacks.onShellShortcut, event));
    }
    if (shellView && typeof shellView.handleShortcut === 'function') {
      return Boolean(safeInvoke(() => shellView.handleShortcut(event)));
    }
    if (
      isInfoOverlayOpen() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.key === 'Escape' &&
      typeof shellView.closeInfoModal === 'function'
    ) {
      preventEvent(event);
      safeInvoke(() => shellView.closeInfoModal({ emit: true }));
      return true;
    }
    return false;
  };

  const handleFeatureShortcut = (event) => {
    if (callbacks.onFeatureShortcut) {
      return Boolean(safeInvoke(callbacks.onFeatureShortcut, event));
    }
    if (targetHost && typeof targetHost.handleShortcut === 'function') {
      return Boolean(safeInvoke(() => targetHost.handleShortcut(event)));
    }
    return false;
  };

  const handleKeyDown = (event) => {
    if (disposed || !enabled || !event || event.defaultPrevented || isComposingEvent(event)) {
      return false;
    }

    if (safeInvoke(checkDialogOpen)) {
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Escape') {
        preventEvent(event);
        stopEvent(event);
        safeInvoke(closeDialog, false);
        return true;
      }
      return false;
    }

    if (handleShellShortcut(event)) {
      return true;
    }

    if (isInfoOverlayOpen()) {
      return false;
    }

    const editable = isEditableTarget(event.target);

    if (!editable && routeTabShortcut(event)) {
      return true;
    }

    if (!editable && isToggleRepeatBlocked(event)) {
      if (isSpaceEvent(event)) {
        preventEvent(event);
      }
      return true;
    }

    if (handleFeatureShortcut(event)) {
      return true;
    }

    if (callbacks.onUnhandled) {
      return Boolean(safeInvoke(callbacks.onUnhandled, event));
    }

    return false;
  };

  const detach = () => {
    if (boundWindow && typeof boundWindow.removeEventListener === 'function') {
      boundWindow.removeEventListener('keydown', handleCaptureKeyDown, true);
      boundWindow.removeEventListener('keydown', handleKeyDown, false);
    }
    boundWindow = null;
    attached = false;
    return true;
  };

  const attach = (targetWindow = undefined) => {
    if (disposed) return false;
    const win = resolveWindow(targetWindow);
    if (!win || typeof win.addEventListener !== 'function') {
      return false;
    }
    if (boundWindow === win && attached) {
      return true;
    }
    detach();
    win.addEventListener('keydown', handleCaptureKeyDown, true);
    win.addEventListener('keydown', handleKeyDown, false);
    boundWindow = win;
    attached = true;
    return true;
  };

  const setEnabled = (nextEnabled) => {
    enabled = Boolean(nextEnabled);
    return enabled;
  };

  const setTabShortcutsEnabled = (nextEnabled) => {
    enableTabShortcuts = Boolean(nextEnabled);
    return enableTabShortcuts;
  };

  const setFeatureHost = (nextHost) => {
    targetHost = nextHost || null;
  };

  const setShellView = (nextShell) => {
    shellView = nextShell || null;
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
    Object.keys(callbacks).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(nextCallbacks, key)) {
        callbacks[key] = typeof nextCallbacks[key] === 'function' ? nextCallbacks[key] : null;
      }
    });
  };

  const getState = () => ({
    attached,
    enabled,
    enableTabShortcuts,
    disposed,
    hasFeatureHost: Boolean(targetHost),
    hasShellView: Boolean(shellView)
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detach();
    targetHost = null;
    shellView = null;
    callbacks.onTabChange = null;
    callbacks.onShellShortcut = null;
    callbacks.onFeatureShortcut = null;
    callbacks.onUnhandled = null;
  };

  return Object.freeze({
    attach,
    detach,
    handleKeyDown,
    setEnabled,
    setTabShortcutsEnabled,
    setFeatureHost,
    setShellView,
    setCallbacks,
    isAttached: () => attached,
    isEnabled: () => enabled,
    getState,
    dispose
  });
}

export const shortcutsRouter = createShortcutsRouter();

export const {
  attach,
  detach,
  handleKeyDown,
  setEnabled,
  setTabShortcutsEnabled,
  setFeatureHost,
  setShellView,
  setCallbacks,
  isAttached,
  isEnabled,
  getState,
  dispose
} = shortcutsRouter;

export default shortcutsRouter;
