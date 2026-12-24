const DEFAULT_VIEW_BOX = '0 0 24 24';
const DEFAULT_STROKE_WIDTH = 2;

const escapeAttr = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

export function makeSvg(w, h, viewBox, inner, filled = false, options = {}) {
  const width = Number.isFinite(Number(w)) && Number(w) > 0 ? Number(w) : 14;
  const height = Number.isFinite(Number(h)) && Number(h) > 0 ? Number(h) : width;
  const vb = typeof viewBox === 'string' && viewBox.trim() ? viewBox.trim() : DEFAULT_VIEW_BOX;
  const opts = options && typeof options === 'object' ? options : {};
  const strokeWidth = Number.isFinite(Number(opts.strokeWidth)) && Number(opts.strokeWidth) > 0
    ? Number(opts.strokeWidth)
    : DEFAULT_STROKE_WIDTH;
  const fill = filled ? 'currentColor' : 'none';
  const stroke = filled ? 'none' : 'currentColor';
  const classAttr = typeof opts.className === 'string' && opts.className.trim()
    ? ` class="${escapeAttr(opts.className.trim())}"`
    : '';
  const ariaAttr = typeof opts.ariaLabel === 'string' && opts.ariaLabel.trim()
    ? ` role="img" aria-label="${escapeAttr(opts.ariaLabel.trim())}"`
    : ' aria-hidden="true"';
  return `<svg width="${width}" height="${height}" viewBox="${escapeAttr(vb)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${classAttr}${ariaAttr}>${inner}</svg>`;
}

export const ICON_DEFS = Object.freeze({
  mic: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/>'
  }),
  stop: Object.freeze({
    width: 13,
    height: 13,
    viewBox: DEFAULT_VIEW_BOX,
    filled: true,
    inner: '<rect x="5" y="5" width="14" height="14" rx="2"/>'
  }),
  play: Object.freeze({
    width: 13,
    height: 13,
    viewBox: DEFAULT_VIEW_BOX,
    filled: true,
    inner: '<polygon points="6 4 20 12 6 20 6 4"/>'
  }),
  wave: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="2 12 6 12 9 4 15 20 18 12 22 12"/>'
  }),
  expand: Object.freeze({
    width: 13,
    height: 13,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>'
  }),
  save: Object.freeze({
    width: 13,
    height: 13,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>'
  }),
  undo: Object.freeze({
    width: 15,
    height: 15,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'
  }),
  redo: Object.freeze({
    width: 15,
    height: 15,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>'
  }),
  trash: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>'
  }),
  xml: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/><line x1="14" y1="4" x2="10" y2="20"/>'
  }),
  upload: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'
  }),
  download: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'
  }),
  share: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>'
  }),
  sliders: Object.freeze({
    width: 13,
    height: 13,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/>'
  }),
  close: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'
  }),
  info: Object.freeze({
    width: 15,
    height: 15,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'
  }),
  alert: Object.freeze({
    width: 15,
    height: 15,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'
  }),
  refresh: Object.freeze({
    width: 14,
    height: 14,
    viewBox: DEFAULT_VIEW_BOX,
    filled: false,
    inner: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'
  })
});

export const SVG_ICONS = Object.freeze(
  Object.fromEntries(
    Object.entries(ICON_DEFS).map(([key, def]) => [
      key,
      makeSvg(def.width, def.height, def.viewBox, def.inner, def.filled)
    ])
  )
);

export function hasIcon(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(ICON_DEFS, name);
}

export function getIcon(name, options = undefined) {
  if (!hasIcon(name)) return '';
  if (!options || typeof options !== 'object') {
    return SVG_ICONS[name];
  }
  const def = ICON_DEFS[name];
  const width = options.width ?? options.size ?? def.width;
  const height = options.height ?? options.size ?? def.height;
  return makeSvg(width, height, def.viewBox, def.inner, def.filled, options);
}

export function renderIcons(root = undefined) {
  const scope = root !== undefined
    ? root
    : (typeof document !== 'undefined' ? document : null);
  if (!scope) return 0;

  let count = 0;
  const injectNode = (node) => {
    if (!node || typeof node.getAttribute !== 'function') return;
    const key = node.getAttribute('data-icon');
    const svg = getIcon(key);
    if (!svg) return;
    node.innerHTML = svg;
    count += 1;
  };

  if (typeof scope.hasAttribute === 'function' && scope.hasAttribute('data-icon')) {
    injectNode(scope);
  }
  if (typeof scope.querySelectorAll === 'function') {
    scope.querySelectorAll('[data-icon]').forEach(injectNode);
  }
  return count;
}

export function setButtonIcon(btn, iconKey, options = undefined) {
  if (!btn) return false;
  const svg = getIcon(iconKey, options);
  if (!svg) return false;

  if (typeof btn.hasAttribute === 'function' && btn.hasAttribute('data-icon')) {
    btn.setAttribute('data-icon', iconKey);
    btn.innerHTML = svg;
    return true;
  }

  const slot = typeof btn.querySelector === 'function' ? btn.querySelector('[data-icon]') : null;
  if (!slot) return false;
  slot.setAttribute('data-icon', iconKey);
  slot.innerHTML = svg;
  return true;
}

export default SVG_ICONS;
