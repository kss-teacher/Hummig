import { escapeHtml } from './domHelpers.js';
import { getIcon } from './icons.js';

const DEFAULT_LABELS = Object.freeze({
  badge: 'ISOLATED',
  title: 'Module Error',
  message: 'An unexpected error occurred in this module. Other features remain available.',
  retryLabel: 'Retry',
  detailLabel: 'Details'
});

const BOUNDARY_ATTR = 'data-error-boundary';
const RETRY_ATTR = 'data-error-retry';

export function normalizeError(error, fallbackMessage = DEFAULT_LABELS.message) {
  const safeFallback = typeof fallbackMessage === 'string' && fallbackMessage.trim()
    ? fallbackMessage.trim()
    : DEFAULT_LABELS.message;

  if (error === null || error === undefined) {
    return { name: 'Error', message: safeFallback, detail: '' };
  }

  if (typeof error === 'string') {
    const trimmed = error.trim();
    return { name: 'Error', message: trimmed || safeFallback, detail: '' };
  }

  if (error instanceof Error) {
    const name = typeof error.name === 'string' && error.name.trim() ? error.name.trim() : 'Error';
    const message = typeof error.message === 'string' && error.message.trim()
      ? error.message.trim()
      : safeFallback;
    const detail = typeof error.stack === 'string' ? error.stack.trim() : '';
    return { name, message, detail };
  }

  if (typeof error === 'object') {
    const name = typeof error.name === 'string' && error.name.trim() ? error.name.trim() : 'Error';
    const rawMsg = typeof error.message === 'string' ? error.message.trim() : '';
    const rawDetail = typeof error.stack === 'string'
      ? error.stack.trim()
      : (typeof error.detail === 'string' ? error.detail.trim() : '');
    return {
      name,
      message: rawMsg || safeFallback,
      detail: rawDetail
    };
  }

  const text = String(error).trim();
  return { name: 'Error', message: text || safeFallback, detail: '' };
}

export function renderErrorFallbackMarkup(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const mergedLabels = {
    ...DEFAULT_LABELS,
    ...(opts.labels && typeof opts.labels === 'object' ? opts.labels : {})
  };
  const info = normalizeError(opts.error, opts.message || mergedLabels.message);
  const badgeText = typeof opts.featureName === 'string' && opts.featureName.trim()
    ? opts.featureName.trim()
    : (typeof opts.badge === 'string' && opts.badge.trim() ? opts.badge.trim() : mergedLabels.badge);
  const titleText = typeof opts.title === 'string' && opts.title.trim()
    ? opts.title.trim()
    : mergedLabels.title;
  const messageText = typeof opts.message === 'string' && opts.message.trim()
    ? opts.message.trim()
    : info.message;
  const retryText = typeof opts.retryLabel === 'string' && opts.retryLabel.trim()
    ? opts.retryLabel.trim()
    : mergedLabels.retryLabel;
  const detailText = typeof opts.detailLabel === 'string' && opts.detailLabel.trim()
    ? opts.detailLabel.trim()
    : mergedLabels.detailLabel;
  const showRetry = opts.showRetry !== undefined
    ? Boolean(opts.showRetry)
    : typeof opts.onRetry === 'function';
  const showDetails = opts.showDetails !== false && Boolean(info.detail);
  const alertIcon = getIcon('alert', { size: 16 });
  const refreshIcon = getIcon('refresh', { size: 13 });

  const detailsMarkup = showDetails
    ? `<details class="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2 text-left">
        <summary class="text-[11px] font-bold text-slate-400 cursor-pointer select-none">${escapeHtml(detailText)}</summary>
        <pre class="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all text-[10px] font-semibold text-rose-300/90">${escapeHtml(info.detail)}</pre>
      </details>`
    : '';

  const retryMarkup = showRetry
    ? `<div class="pt-1 flex justify-end">
        <button type="button" ${RETRY_ATTR}="true" class="studio-btn-muted min-h-[36px] px-3.5 text-xs font-extrabold text-emerald-300 border-emerald-500/40 inline-flex items-center gap-1.5">
          ${refreshIcon}
          <span>${escapeHtml(retryText)}</span>
        </button>
      </div>`
    : '';

  return `<div ${BOUNDARY_ATTR}="true" role="alert" class="studio-card p-4 space-y-3 border-rose-500/40">
    <div class="flex items-start gap-2.5">
      <div class="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
        ${alertIcon}
      </div>
      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-[10px] font-black tracking-wider uppercase text-rose-300">${escapeHtml(badgeText)}</span>
          <h3 class="text-sm font-black text-white truncate">${escapeHtml(titleText)}</h3>
        </div>
        <p class="text-xs font-semibold text-slate-300 leading-relaxed break-words">${escapeHtml(messageText)}</p>
      </div>
    </div>
    ${detailsMarkup}
    ${retryMarkup}
  </div>`;
}

export function createErrorBoundary(defaultOptions = {}) {
  const activeEntries = new WeakMap();
  const baseDefaults = defaultOptions && typeof defaultOptions === 'object' ? defaultOptions : {};
  let defaultLabels = {
    ...DEFAULT_LABELS,
    ...(baseDefaults.labels && typeof baseDefaults.labels === 'object' ? baseDefaults.labels : {})
  };
  const resolveDoc = (overrideDoc) => (
    overrideDoc !== undefined
      ? overrideDoc
      : (baseDefaults.document !== undefined
        ? baseDefaults.document
        : (typeof document !== 'undefined' ? document : null))
  );

  const reportError = (error, context, onError) => {
    const handler = typeof onError === 'function' ? onError : baseDefaults.onError;
    if (typeof handler === 'function') {
      try {
        handler(error, context);
      } catch {}
      return;
    }
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error(`[ErrorBoundary${context && context.featureName ? `:${context.featureName}` : ''}]`, error);
    }
  };

  const setDefaultLabels = (labels = {}) => {
    if (!labels || typeof labels !== 'object') {
      return { ...defaultLabels };
    }
    Object.keys(DEFAULT_LABELS).forEach((key) => {
      if (typeof labels[key] === 'string' && labels[key].trim()) {
        defaultLabels[key] = labels[key].trim();
      }
    });
    return { ...defaultLabels };
  };

  const clear = (container) => {
    if (!container) return false;
    const entry = activeEntries.get(container);
    if (!entry) return false;
    activeEntries.delete(container);
    entry.cleanup();
    return true;
  };

  const show = (container, options = {}) => {
    if (!container) return null;
    clear(container);

    const opts = options && typeof options === 'object' ? options : {};
    const mergedLabels = {
      ...defaultLabels,
      ...(opts.labels && typeof opts.labels === 'object' ? opts.labels : {})
    };
    const mergedOptions = {
      ...opts,
      labels: mergedLabels
    };
    const replace = opts.replace !== false;
    const onRetry = typeof opts.onRetry === 'function' ? opts.onRetry : null;
    const markup = renderErrorFallbackMarkup(mergedOptions);
    const doc = resolveDoc(opts.document);

    let rootEl = null;
    if (doc && typeof doc.createElement === 'function' && typeof container.appendChild === 'function') {
      const wrapper = doc.createElement('div');
      wrapper.innerHTML = markup;
      rootEl = wrapper.firstElementChild || null;
      if (replace) {
        container.innerHTML = '';
      }
      if (rootEl) {
        container.appendChild(rootEl);
      } else {
        container.innerHTML = markup;
        rootEl = typeof container.querySelector === 'function'
          ? container.querySelector(`[${BOUNDARY_ATTR}]`)
          : null;
      }
    } else if (typeof container.innerHTML === 'string') {
      container.innerHTML = replace ? markup : `${container.innerHTML}${markup}`;
      rootEl = typeof container.querySelector === 'function'
        ? container.querySelector(`[${BOUNDARY_ATTR}]`)
        : null;
    }

    let disposed = false;
    let retrying = false;
    const retryBtn = rootEl && typeof rootEl.querySelector === 'function'
      ? rootEl.querySelector(`[${RETRY_ATTR}]`)
      : null;

    const handleRetryClick = async () => {
      if (disposed || retrying || !onRetry) return;
      retrying = true;
      if (retryBtn) {
        retryBtn.disabled = true;
      }
      try {
        await onRetry();
      } catch (retryError) {
        reportError(retryError, { featureName: mergedOptions.featureName, phase: 'retry' }, mergedOptions.onError);
        if (!disposed) {
          show(container, { ...mergedOptions, error: retryError });
        }
      } finally {
        retrying = false;
        if (!disposed && retryBtn && retryBtn.isConnected !== false) {
          retryBtn.disabled = false;
        }
      }
    };

    if (retryBtn && onRetry && typeof retryBtn.addEventListener === 'function') {
      retryBtn.addEventListener('click', handleRetryClick);
    }

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      if (retryBtn && onRetry && typeof retryBtn.removeEventListener === 'function') {
        retryBtn.removeEventListener('click', handleRetryClick);
      }
      if (rootEl && typeof rootEl.remove === 'function') {
        rootEl.remove();
      } else if (replace && container && typeof container.innerHTML === 'string') {
        container.innerHTML = '';
      }
    };

    const entry = { cleanup, element: rootEl };
    activeEntries.set(container, entry);

    const unmount = () => {
      if (activeEntries.get(container) === entry) {
        activeEntries.delete(container);
      }
      cleanup();
    };

    return Object.freeze({
      element: rootEl,
      unmount,
      dispose: unmount
    });
  };

  const wrap = async (container, fn, options = {}) => {
    const opts = options && typeof options === 'object' ? options : {};
    if (typeof fn !== 'function') {
      const invalidError = new TypeError('Error boundary target must be a function.');
      reportError(invalidError, { featureName: opts.featureName, phase: 'validate' }, opts.onError);
      const fallback = show(container, { ...opts, error: invalidError });
      return { ok: false, error: invalidError, fallback };
    }

    clear(container);
    try {
      const value = await fn();
      return { ok: true, value };
    } catch (error) {
      reportError(error, { featureName: opts.featureName, phase: 'execute' }, opts.onError);
      const retryHandler = typeof opts.onRetry === 'function'
        ? opts.onRetry
        : () => wrap(container, fn, opts);
      const fallback = show(container, {
        ...opts,
        error,
        onRetry: opts.showRetry === false ? null : retryHandler
      });
      return { ok: false, error, fallback };
    }
  };

  return Object.freeze({
    show,
    clear,
    wrap,
    setDefaultLabels,
    renderMarkup: renderErrorFallbackMarkup,
    normalizeError
  });
}

export const errorBoundary = createErrorBoundary();

export const showErrorFallback = (container, options) => errorBoundary.show(container, options);
export const clearErrorFallback = (container) => errorBoundary.clear(container);
export const runWithErrorBoundary = (container, fn, options) => errorBoundary.wrap(container, fn, options);
export const setErrorBoundaryLabels = (labels) => errorBoundary.setDefaultLabels(labels);

export default errorBoundary;
