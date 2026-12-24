import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_BPM,
  DEFAULT_EMPTY_BARS,
  DEFAULT_TIME_SIGNATURE,
  MAX_TITLE_LENGTH
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import {
  buildStaffSvgMarkup,
  computeStaffLayout
} from '../render/staffSvg.js';

export const A4_WIDTH_PX = 1240;
export const A4_HEIGHT_PX = 1754;
export const A4_PAGE_PADDING_X = 76;
export const A4_PAGE_PADDING_TOP = 84;
export const A4_PAGE_PADDING_BOTTOM = 72;
export const DEFAULT_JPG_QUALITY = 0.92;
export const DEFAULT_PNG_QUALITY = 1;
export const DEFAULT_EXPORT_FILENAME = 'humnote-score';
export const DEFAULT_UNTITLED_TITLE = 'Untitled Score';

const MAX_FILENAME_LENGTH = 64;
const MAX_CANVAS_DIM = 8192;
const MAX_CANVAS_AREA = 16000000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_FAMILY = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const DEFAULT_PRINT_MODAL_ID = 'sheetFullscreenModal';
const DEFAULT_BACKGROUND_COLOR = '#ffffff';
const HEADER_GAP_PX = 24;
const FOOTER_RESERVE_PX = 48;

export const EXPORT_SVG_PRINT_STYLE = [
  '.staff-line{stroke:#64748b;stroke-width:1;}',
  '.staff-ledger-line{stroke:#334155;stroke-width:1.2;}',
  '.staff-barline{stroke:#334155;stroke-width:1.3;}',
  '.staff-repeat-barline{stroke:#0f172a;}',
  '.staff-tie-path{fill:none;stroke:#0f172a;stroke-width:1.5;stroke-linecap:round;}',
  '.staff-triplet-bracket{fill:none;stroke:#475569;stroke-width:1;}',
  '.staff-triplet-label{fill:#334155;font-size:9px;font-weight:800;}',
  '.staff-chord-label{fill:#0f172a;font-weight:800;}',
  '.score-note-group.is-rest{opacity:0.92;}',
  '.staff-bar-highlight,.staff-tap-zone,.staff-playhead,.note-hit-area,.note-selection-box{display:none;}'
].join('');

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositive = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const toNonNegative = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
};

const escXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const resolveWindow = (override) => (
  override !== undefined
    ? override
    : (typeof window !== 'undefined' ? window : null)
);

const resolveDocument = (override) => (
  override !== undefined
    ? override
    : (typeof document !== 'undefined' ? document : null)
);

const resolveNavigator = (override) => (
  override !== undefined
    ? override
    : (typeof navigator !== 'undefined' ? navigator : null)
);

const resolveUrlApi = (override) => {
  if (override !== undefined) return override;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL;
  }
  return null;
};

const resolveScoreData = (scoreInput, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const shouldReadStore = opts.fromStore === true || scoreInput === undefined || scoreInput === null;
  const storeState = shouldReadStore && store && typeof store.getState === 'function'
    ? store.getState()
    : null;
  const src = scoreInput && typeof scoreInput === 'object' ? scoreInput : (storeState || {});

  const notes = Array.isArray(src.notes)
    ? src.notes
    : (Array.isArray(src.scoreNotes) ? src.scoreNotes : []);
  const ts = getTimeSignature(src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(src.keySemitones ?? src.transposeSemitones ?? 0);
  const ks = getKeySignature(transposeSemitones);
  const preferFlat = typeof src.preferFlat === 'boolean' ? src.preferFlat : ks.type === 'flat';
  const rawTitle = src.title ?? src.scoreTitle ?? '';
  const title = normalizeTitle(rawTitle, '');
  const composer = typeof src.composer === 'string' ? src.composer.trim() : '';
  const bpm = clampNumber(Math.round(toPositive(src.bpm, DEFAULT_BPM)), 30, 260);
  const emptyBars = clampNumber(Math.round(toPositive(src.emptyBars, DEFAULT_EMPTY_BARS)), 1, 64);
  const measureChords = src.measureChords && typeof src.measureChords === 'object'
    ? src.measureChords
    : {};
  const showSolfege = Boolean(opts.showSolfege ?? src.showSolfege);
  const showChords = opts.showChords !== undefined
    ? Boolean(opts.showChords)
    : (src.showChords !== undefined ? Boolean(src.showChords) : true);

  return {
    title,
    composer,
    notes,
    measureChords,
    timeSignature: ts.id,
    ts,
    transposeSemitones,
    keySemitones: transposeSemitones,
    ks,
    preferFlat,
    bpm,
    emptyBars,
    showSolfege,
    showChords
  };
};

const serializeSvgElement = (svgEl) => {
  if (!svgEl) return '';
  if (typeof svgEl.outerHTML === 'string' && svgEl.outerHTML.trim()) {
    return svgEl.outerHTML;
  }
  if (typeof XMLSerializer === 'function') {
    try {
      return new XMLSerializer().serializeToString(svgEl);
    } catch {}
  }
  return '';
};

const getOpenTagRange = (markup) => {
  const start = markup.search(/<svg\b/i);
  if (start < 0) return null;
  const end = markup.indexOf('>', start);
  if (end < 0) return null;
  return { start, end: end + 1 };
};

const readTagAttr = (openTag, attrName) => {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = openTag.match(re);
  return match ? (match[1] !== undefined ? match[1] : match[2]) : null;
};

const setOpenTagAttr = (openTag, attrName, attrValue) => {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'i');
  const formatted = `${attrName}="${escXml(attrValue)}"`;
  if (re.test(openTag)) {
    return openTag.replace(re, formatted);
  }
  return openTag.replace(/\s*(\/?>)$/, ` ${formatted}$1`);
};

const parseSvgDimensions = (openTag, fallbackWidth = 760, fallbackHeight = 200) => {
  const vbRaw = readTagAttr(openTag, 'viewBox');
  if (vbRaw) {
    const parts = vbRaw.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3], viewBox: vbRaw.trim() };
    }
  }
  const dataW = Number(readTagAttr(openTag, 'data-svg-width'));
  const dataH = Number(readTagAttr(openTag, 'data-svg-height'));
  if (Number.isFinite(dataW) && dataW > 0 && Number.isFinite(dataH) && dataH > 0) {
    return { width: dataW, height: dataH, viewBox: `0 0 ${dataW} ${dataH}` };
  }
  const attrW = parseFloat(readTagAttr(openTag, 'width') || '');
  const attrH = parseFloat(readTagAttr(openTag, 'height') || '');
  const width = Number.isFinite(attrW) && attrW > 0 && !String(readTagAttr(openTag, 'width')).includes('%')
    ? attrW
    : fallbackWidth;
  const height = Number.isFinite(attrH) && attrH > 0 && !String(readTagAttr(openTag, 'height')).includes('%')
    ? attrH
    : fallbackHeight;
  return { width, height, viewBox: `0 0 ${width} ${height}` };
};

export function sanitizeFilename(value, fallback = DEFAULT_EXPORT_FILENAME) {
  const safeFallback = typeof fallback === 'string' && fallback.trim()
    ? fallback.trim()
    : DEFAULT_EXPORT_FILENAME;
  const cleaned = String(value ?? '')
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
    .slice(0, MAX_FILENAME_LENGTH);
  return cleaned || safeFallback;
}

export function buildExportFilename(title, ext = 'jpg', fallback = DEFAULT_EXPORT_FILENAME) {
  const base = sanitizeFilename(title, fallback);
  const cleanExt = String(ext || 'jpg').trim().toLowerCase().replace(/^\.+/, '') || 'jpg';
  return `${base}.${cleanExt}`;
}

export function getScoreHeaderMeta(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const data = resolveScoreData(scoreInput, opts);
  const labels = opts.labels && typeof opts.labels === 'object' ? opts.labels : {};
  const untitledLabel = typeof labels.untitled === 'string' && labels.untitled.trim()
    ? labels.untitled.trim()
    : DEFAULT_UNTITLED_TITLE;
  const keyPrefix = typeof labels.key === 'string' && labels.key.trim() ? labels.key.trim() : 'Key';
  const barsUnit = typeof labels.bars === 'string' && labels.bars.trim() ? labels.bars.trim() : 'bars';
  const layout = opts.layout || computeStaffLayout(data, {
    isA4: true,
    interactive: false,
    chordCheckEnabled: false,
    showSolfege: data.showSolfege,
    showChords: data.showChords,
    barsPerLine: opts.barsPerLine
  });
  const noteCount = data.notes.filter((note) => note && !note.isRest).length;
  const barCount = layout ? layout.barCount : Math.max(data.emptyBars, 1);
  const title = (data.title || untitledLabel).slice(0, MAX_TITLE_LENGTH);
  const dateText = typeof opts.dateText === 'string' && opts.dateText.trim()
    ? opts.dateText.trim()
    : formatExportDate(opts.date);
  const metaParts = [
    `${keyPrefix} ${data.ks.name}`,
    data.ts.id,
    `♩= ${data.bpm}`,
    `${barCount} ${barsUnit}`
  ];
  const footerLeft = typeof labels.footerLeft === 'string' && labels.footerLeft.trim()
    ? labels.footerLeft.trim()
    : `${APP_NAME} Studio v${APP_VERSION}`;
  const footerRight = typeof labels.footerRight === 'string'
    ? labels.footerRight.trim()
    : dateText;

  return {
    title,
    rawTitle: data.title,
    composer: data.composer,
    keyName: data.ks.name,
    timeSignature: data.ts.id,
    bpm: data.bpm,
    barCount,
    noteCount,
    metaLine: metaParts.join('  ·  '),
    footerLeft,
    footerRight,
    dateText
  };
}

const formatExportDate = (dateValue = undefined) => {
  const date = dateValue instanceof Date ? dateValue : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export function buildA4StaffSvgMarkup(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const data = resolveScoreData(scoreInput, opts);
  const svgOptions = {
    ...(opts.staffOptions && typeof opts.staffOptions === 'object' ? opts.staffOptions : {}),
    isA4: true,
    isPrint: true,
    interactive: false,
    chordCheckEnabled: false,
    showSolfege: data.showSolfege,
    showChords: data.showChords,
    labelMode: opts.labelMode,
    solfegeLabels: opts.solfegeLabels,
    barsPerLine: opts.barsPerLine !== undefined ? opts.barsPerLine : 4,
    systemWidth: toPositive(opts.systemWidth, 760),
    lineSpacing: toPositive(opts.lineSpacing, 10),
    emptyBars: data.emptyBars,
    useCommonSymbol: Boolean(opts.useCommonSymbol),
    showMeasureNumbers: opts.showMeasureNumbers === undefined ? 'system' : opts.showMeasureNumbers,
    ariaLabel: opts.ariaLabel || data.title || DEFAULT_UNTITLED_TITLE
  };
  return buildStaffSvgMarkup(data, svgOptions);
}

export function prepareSvgForExport(svgMarkupOrEl, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const rawMarkup = typeof svgMarkupOrEl === 'string'
    ? svgMarkupOrEl
    : serializeSvgElement(svgMarkupOrEl);
  if (!rawMarkup || !rawMarkup.trim()) {
    return { svgMarkup: '', width: 0, height: 0 };
  }

  const trimmed = rawMarkup.trim();
  const range = getOpenTagRange(trimmed);
  if (!range) {
    return { svgMarkup: '', width: 0, height: 0 };
  }

  const originalOpenTag = trimmed.slice(range.start, range.end);
  const dims = parseSvgDimensions(
    originalOpenTag,
    toPositive(opts.fallbackWidth, 760),
    toPositive(opts.fallbackHeight, 220)
  );
  const width = Math.ceil(dims.width);
  const height = Math.ceil(dims.height);
  const background = typeof opts.background === 'string' && opts.background
    ? opts.background
    : DEFAULT_BACKGROUND_COLOR;
  const includeBackground = opts.includeBackground !== false;
  const extraStyle = typeof opts.extraStyle === 'string' ? opts.extraStyle.trim() : '';
  const combinedStyle = extraStyle ? `${EXPORT_SVG_PRINT_STYLE}${extraStyle}` : EXPORT_SVG_PRINT_STYLE;

  let nextOpenTag = originalOpenTag;
  if (!readTagAttr(nextOpenTag, 'xmlns')) {
    nextOpenTag = setOpenTagAttr(nextOpenTag, 'xmlns', SVG_NS);
  }
  nextOpenTag = setOpenTagAttr(nextOpenTag, 'viewBox', dims.viewBox);
  nextOpenTag = setOpenTagAttr(nextOpenTag, 'width', String(width));
  nextOpenTag = setOpenTagAttr(nextOpenTag, 'height', String(height));

  const styleBlock = `<style type="text/css">${combinedStyle}</style>`;
  const bgRect = includeBackground
    ? `<rect x="0" y="0" width="${width}" height="${height}" fill="${escXml(background)}"/>`
    : '';
  const innerAndClose = trimmed.slice(range.end);

  return {
    svgMarkup: `${trimmed.slice(0, range.start)}${nextOpenTag}${styleBlock}${bgRect}${innerAndClose}`,
    width,
    height
  };
}

export function svgToDataUrl(svgMarkup) {
  if (typeof svgMarkup !== 'string' || !svgMarkup.trim()) {
    return '';
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
}

const loadImageFromSrc = (src, ImageCtor, width, height) => new Promise((resolve, reject) => {
  const img = new ImageCtor();
  let settled = false;

  const done = () => {
    if (settled) return;
    settled = true;
    img.onload = null;
    img.onerror = null;
    resolve(img);
  };

  const fail = (err) => {
    if (settled) return;
    settled = true;
    img.onload = null;
    img.onerror = null;
    reject(err instanceof Error ? err : new Error('Failed to load SVG image.'));
  };

  img.decoding = 'async';
  img.crossOrigin = 'anonymous';
  if (width > 0) img.width = width;
  if (height > 0) img.height = height;

  img.onload = () => {
    if (typeof img.decode === 'function') {
      img.decode().then(done, done);
    } else {
      done();
    }
  };
  img.onerror = () => fail(new Error('SVG image decoding failed.'));
  img.src = src;
});

export async function loadSvgImage(svgMarkup, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const win = resolveWindow(opts.window);
  const ImageCtor = opts.Image || (typeof Image === 'function' ? Image : (win && win.Image));
  if (typeof ImageCtor !== 'function') {
    throw new Error('Image constructor is not available.');
  }

  const width = Math.ceil(toPositive(opts.width, 0));
  const height = Math.ceil(toPositive(opts.height, 0));
  const urlApi = resolveUrlApi(opts.URL);
  const canUseBlobUrl = Boolean(
    opts.useBlobUrl !== false &&
    typeof Blob === 'function' &&
    urlApi &&
    typeof urlApi.createObjectURL === 'function' &&
    typeof urlApi.revokeObjectURL === 'function'
  );

  if (canUseBlobUrl) {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = urlApi.createObjectURL(blob);
    try {
      return await loadImageFromSrc(objectUrl, ImageCtor, width, height);
    } catch {
      const dataUrl = svgToDataUrl(svgMarkup);
      return await loadImageFromSrc(dataUrl, ImageCtor, width, height);
    } finally {
      try {
        urlApi.revokeObjectURL(objectUrl);
      } catch {}
    }
  }

  const dataUrl = svgToDataUrl(svgMarkup);
  return loadImageFromSrc(dataUrl, ImageCtor, width, height);
}

const dataUrlToBlob = (dataUrl, fallbackType = 'image/jpeg') => {
  if (typeof dataUrl !== 'string' || !dataUrl.includes(',') || typeof Blob !== 'function') {
    return null;
  }
  const commaIdx = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mimeType = mimeMatch ? mimeMatch[1] : fallbackType;
  const decodeBase64 = typeof atob === 'function' ? atob : null;
  if (!decodeBase64) return null;
  const binary = decodeBase64(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
};

export function canvasToBlob(canvas, mimeType = 'image/jpeg', quality = DEFAULT_JPG_QUALITY) {
  if (!canvas) {
    return Promise.reject(new Error('Canvas is required.'));
  }
  const safeMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim() : 'image/jpeg';
  const safeQuality = safeMime === 'image/png'
    ? undefined
    : clampNumber(Number.isFinite(Number(quality)) ? Number(quality) : DEFAULT_JPG_QUALITY, 0.1, 1);

  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(blob);
            return;
          }
          if (typeof canvas.toDataURL === 'function') {
            try {
              const fallbackBlob = dataUrlToBlob(canvas.toDataURL(safeMime, safeQuality), safeMime);
              if (fallbackBlob) {
                resolve(fallbackBlob);
                return;
              }
            } catch {}
          }
          reject(new Error('Failed to encode canvas to Blob.'));
        }, safeMime, safeQuality);
        return;
      } catch {}
    }

    if (typeof canvas.toDataURL === 'function') {
      try {
        const fallbackBlob = dataUrlToBlob(canvas.toDataURL(safeMime, safeQuality), safeMime);
        if (fallbackBlob) {
          resolve(fallbackBlob);
          return;
        }
      } catch (error) {
        reject(error);
        return;
      }
    }

    reject(new Error('Canvas export API is not available.'));
  });
}

const truncateCanvasText = (ctx, text, maxWidth) => {
  const safeText = String(text ?? '');
  if (!safeText || maxWidth <= 0 || typeof ctx.measureText !== 'function') {
    return safeText;
  }
  if (ctx.measureText(safeText).width <= maxWidth) {
    return safeText;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = safeText.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) * 0.5);
    const candidate = `${safeText.slice(0, mid)}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${safeText.slice(0, lo)}${ellipsis}` : ellipsis;
};

const drawHeaderAndFooter = (ctx, layout) => {
  const {
    meta,
    pageWidth,
    canvasHeight,
    padX,
    padTop,
    padBottom,
    includeHeader,
    includeFooter
  } = layout;
  const centerX = pageWidth * 0.5;
  const usableW = Math.max(120, pageWidth - padX * 2);

  if (includeHeader) {
    let cursorY = padTop;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.fillStyle = '#0f172a';
    ctx.font = `900 44px ${FONT_FAMILY}`;
    ctx.fillText(truncateCanvasText(ctx, meta.title, usableW), centerX, cursorY);
    cursorY += 56;

    if (meta.composer) {
      ctx.fillStyle = '#475569';
      ctx.font = `600 21px ${FONT_FAMILY}`;
      ctx.fillText(truncateCanvasText(ctx, meta.composer, usableW), centerX, cursorY);
      cursorY += 32;
    }

    ctx.fillStyle = '#334155';
    ctx.font = `700 18px ${FONT_FAMILY}`;
    ctx.fillText(truncateCanvasText(ctx, meta.metaLine, usableW), centerX, cursorY);
    cursorY += 32;

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, cursorY);
    ctx.lineTo(pageWidth - padX, cursorY);
    ctx.stroke();
  }

  if (includeFooter) {
    const lineY = canvasHeight - padBottom + 10;
    const textY = canvasHeight - padBottom + 24;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, lineY);
    ctx.lineTo(pageWidth - padX, lineY);
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(truncateCanvasText(ctx, meta.footerLeft, usableW * 0.65), padX, textY);

    if (meta.footerRight) {
      ctx.textAlign = 'right';
      ctx.fillText(truncateCanvasText(ctx, meta.footerRight, usableW * 0.35), pageWidth - padX, textY);
    }
  }
};

const computeHeaderHeight = (meta, includeHeader) => {
  if (!includeHeader) return 0;
  return 56 + (meta.composer ? 32 : 0) + 32 + HEADER_GAP_PX;
};

const computeSafeRenderScale = (logicalW, logicalH, requestedScale) => {
  let scale = clampNumber(toPositive(requestedScale, 1), 0.5, 3);
  if (logicalW * scale > MAX_CANVAS_DIM) {
    scale = MAX_CANVAS_DIM / logicalW;
  }
  if (logicalH * scale > MAX_CANVAS_DIM) {
    scale = Math.min(scale, MAX_CANVAS_DIM / logicalH);
  }
  if (logicalW * logicalH * scale * scale > MAX_CANVAS_AREA) {
    scale = Math.min(scale, Math.sqrt(MAX_CANVAS_AREA / (logicalW * logicalH)));
  }
  return Math.max(0.25, scale);
};

export async function renderScoreToCanvas(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const doc = resolveDocument(opts.document);
  if (!doc || typeof doc.createElement !== 'function') {
    throw new Error('Document canvas API is not available.');
  }

  const data = resolveScoreData(scoreInput, opts);
  const meta = getScoreHeaderMeta(data, opts);
  const background = typeof opts.background === 'string' && opts.background
    ? opts.background
    : DEFAULT_BACKGROUND_COLOR;
  const pageWidth = Math.round(toPositive(opts.width, A4_WIDTH_PX));
  const minPageHeight = Math.round(toPositive(opts.height, A4_HEIGHT_PX));
  const padX = Math.round(toNonNegative(opts.paddingX, A4_PAGE_PADDING_X));
  const padTop = Math.round(toNonNegative(opts.paddingTop, A4_PAGE_PADDING_TOP));
  const padBottom = Math.round(toNonNegative(opts.paddingBottom, A4_PAGE_PADDING_BOTTOM));
  const includeHeader = opts.includeHeader !== false;
  const includeFooter = opts.includeFooter !== false;
  const fitToSinglePage = Boolean(opts.fitToSinglePage);

  const rawSvg = opts.svgElement
    ? opts.svgElement
    : (typeof opts.svgMarkup === 'string' && opts.svgMarkup.trim()
      ? opts.svgMarkup
      : buildA4StaffSvgMarkup(data, opts));
  const prepared = prepareSvgForExport(rawSvg, {
    background,
    includeBackground: true,
    extraStyle: opts.extraStyle
  });
  if (!prepared.svgMarkup || prepared.width <= 0 || prepared.height <= 0) {
    throw new Error('Failed to prepare staff SVG for export.');
  }

  const headerH = computeHeaderHeight(meta, includeHeader);
  const footerReserve = includeFooter ? FOOTER_RESERVE_PX : 0;
  const usableW = Math.max(120, pageWidth - padX * 2);
  const headerBottomY = padTop + headerH;
  const availableSingleH = Math.max(200, minPageHeight - headerBottomY - padBottom - footerReserve);

  const widthScale = usableW / prepared.width;
  const naturalDrawH = prepared.height * widthScale;

  let logicalHeight = minPageHeight;
  let drawW = usableW;
  let drawH = naturalDrawH;
  let drawX = padX;
  const drawY = headerBottomY;

  if (naturalDrawH > availableSingleH) {
    if (fitToSinglePage) {
      const fitScale = Math.min(widthScale, availableSingleH / prepared.height);
      drawW = prepared.width * fitScale;
      drawH = prepared.height * fitScale;
      drawX = (pageWidth - drawW) * 0.5;
    } else {
      logicalHeight = Math.ceil(headerBottomY + naturalDrawH + padBottom + footerReserve);
    }
  }

  const scale = computeSafeRenderScale(pageWidth, logicalHeight, opts.pixelRatio ?? opts.scale ?? 1);
  const canvasWidth = Math.max(1, Math.round(pageWidth * scale));
  const canvasHeight = Math.max(1, Math.round(logicalHeight * scale));

  const img = await loadSvgImage(prepared.svgMarkup, {
    width: Math.max(1, Math.round(drawW * scale)),
    height: Math.max(1, Math.round(drawH * scale)),
    window: opts.window,
    URL: opts.URL,
    Image: opts.Image,
    useBlobUrl: opts.useBlobUrl
  });

  const canvas = doc.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context is not available.');
  }

  if (typeof ctx.save === 'function') {
    ctx.save();
  }
  ctx.scale(scale, scale);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, pageWidth, logicalHeight);

  drawHeaderAndFooter(ctx, {
    meta,
    pageWidth,
    canvasHeight: logicalHeight,
    padX,
    padTop,
    padBottom,
    includeHeader,
    includeFooter
  });

  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  if (typeof ctx.restore === 'function') {
    ctx.restore();
  }

  return {
    canvas,
    width: canvasWidth,
    height: canvasHeight,
    logicalWidth: pageWidth,
    logicalHeight,
    scale,
    svgWidth: prepared.width,
    svgHeight: prepared.height,
    svgMarkup: prepared.svgMarkup,
    meta
  };
}

export async function renderScoreToBlob(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const mimeType = opts.format === 'png' || opts.mimeType === 'image/png'
    ? 'image/png'
    : 'image/jpeg';
  const quality = opts.quality !== undefined
    ? Number(opts.quality)
    : (mimeType === 'image/png' ? DEFAULT_PNG_QUALITY : DEFAULT_JPG_QUALITY);
  const rendered = await renderScoreToCanvas(scoreInput, opts);
  return canvasToBlob(rendered.canvas, mimeType, quality);
}

export function renderScoreToJpgBlob(scoreInput = undefined, options = {}) {
  return renderScoreToBlob(scoreInput, {
    ...(options && typeof options === 'object' ? options : {}),
    mimeType: 'image/jpeg',
    format: 'jpg'
  });
}

export function renderScoreToPngBlob(scoreInput = undefined, options = {}) {
  return renderScoreToBlob(scoreInput, {
    ...(options && typeof options === 'object' ? options : {}),
    mimeType: 'image/png',
    format: 'png'
  });
}

export async function renderScoreToDataUrl(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const mimeType = opts.format === 'png' || opts.mimeType === 'image/png'
    ? 'image/png'
    : 'image/jpeg';
  const quality = mimeType === 'image/png'
    ? undefined
    : clampNumber(Number.isFinite(Number(opts.quality)) ? Number(opts.quality) : DEFAULT_JPG_QUALITY, 0.1, 1);
  const rendered = await renderScoreToCanvas(scoreInput, opts);
  return rendered.canvas.toDataURL(mimeType, quality);
}

export function triggerBlobDownload(blob, filename = 'humnote-score.jpg', options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const doc = resolveDocument(opts.document);
  const urlApi = resolveUrlApi(opts.URL);
  if (!blob || !doc || typeof doc.createElement !== 'function' || !urlApi || typeof urlApi.createObjectURL !== 'function') {
    return { ok: false, reason: 'download_unavailable' };
  }

  let objectUrl = '';
  let link = null;
  try {
    objectUrl = urlApi.createObjectURL(blob);
    link = doc.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    if (link.style) {
      link.style.display = 'none';
    }
    const parent = doc.body || doc.documentElement;
    if (parent && typeof parent.appendChild === 'function') {
      parent.appendChild(link);
    }
    if (typeof link.click === 'function') {
      link.click();
    }
    return { ok: true, filename, size: blob.size || 0, mimeType: blob.type || '' };
  } catch (error) {
    return { ok: false, reason: 'download_failed', error };
  } finally {
    if (link && typeof link.remove === 'function') {
      try {
        link.remove();
      } catch {}
    }
    if (objectUrl && typeof urlApi.revokeObjectURL === 'function') {
      setTimeout(() => {
        try {
          urlApi.revokeObjectURL(objectUrl);
        } catch {}
      }, 1500);
    }
  }
}

export async function downloadScoreAsJpg(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  try {
    const rendered = await renderScoreToCanvas(scoreInput, opts);
    const quality = opts.quality !== undefined ? Number(opts.quality) : DEFAULT_JPG_QUALITY;
    const blob = await canvasToBlob(rendered.canvas, 'image/jpeg', quality);
    const filename = opts.filename || buildExportFilename(rendered.meta.rawTitle, 'jpg');
    const dl = triggerBlobDownload(blob, filename, opts);
    if (!dl.ok) {
      return { ...dl, filename, width: rendered.width, height: rendered.height, meta: rendered.meta };
    }
    return {
      ok: true,
      filename,
      mimeType: 'image/jpeg',
      size: blob.size,
      width: rendered.width,
      height: rendered.height,
      meta: rendered.meta
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export async function downloadScoreAsPng(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  try {
    const rendered = await renderScoreToCanvas(scoreInput, opts);
    const blob = await canvasToBlob(rendered.canvas, 'image/png', 1);
    const filename = opts.filename || buildExportFilename(rendered.meta.rawTitle, 'png');
    const dl = triggerBlobDownload(blob, filename, opts);
    if (!dl.ok) {
      return { ...dl, filename, width: rendered.width, height: rendered.height, meta: rendered.meta };
    }
    return {
      ok: true,
      filename,
      mimeType: 'image/png',
      size: blob.size,
      width: rendered.width,
      height: rendered.height,
      meta: rendered.meta
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function downloadScoreAsSvg(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof Blob !== 'function') {
    return { ok: false, reason: 'download_unavailable' };
  }
  try {
    const data = resolveScoreData(scoreInput, opts);
    const meta = getScoreHeaderMeta(data, opts);
    const rawSvg = opts.svgElement
      ? opts.svgElement
      : (typeof opts.svgMarkup === 'string' && opts.svgMarkup.trim()
        ? opts.svgMarkup
        : buildA4StaffSvgMarkup(data, opts));
    const prepared = prepareSvgForExport(rawSvg, {
      background: opts.background || DEFAULT_BACKGROUND_COLOR,
      includeBackground: opts.includeBackground !== false,
      extraStyle: opts.extraStyle
    });
    if (!prepared.svgMarkup) {
      return { ok: false, reason: 'svg_prepare_failed' };
    }
    const blob = new Blob([prepared.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const filename = opts.filename || buildExportFilename(meta.rawTitle, 'svg');
    const dl = triggerBlobDownload(blob, filename, opts);
    if (!dl.ok) {
      return { ...dl, filename, width: prepared.width, height: prepared.height, meta };
    }
    return {
      ok: true,
      filename,
      mimeType: 'image/svg+xml',
      size: blob.size,
      width: prepared.width,
      height: prepared.height,
      meta
    };
  } catch (error) {
    return { ok: false, reason: 'export_failed', error };
  }
}

export function canShareFile(file, navigatorOverride = undefined) {
  const nav = resolveNavigator(navigatorOverride);
  if (!file || !nav || typeof nav.share !== 'function') {
    return false;
  }
  if (typeof nav.canShare !== 'function') {
    return true;
  }
  try {
    return Boolean(nav.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export async function shareScoreImage(scoreInput = undefined, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nav = resolveNavigator(opts.navigator);
  const isPng = opts.format === 'png' || opts.mimeType === 'image/png';
  const ext = isPng ? 'png' : 'jpg';
  const mimeType = isPng ? 'image/png' : 'image/jpeg';
  const quality = opts.quality !== undefined ? Number(opts.quality) : (isPng ? 1 : DEFAULT_JPG_QUALITY);
  const fallbackToDownload = opts.fallbackToDownload !== false;

  let rendered = null;
  let blob = null;
  let filename = '';

  try {
    rendered = await renderScoreToCanvas(scoreInput, opts);
    blob = await canvasToBlob(rendered.canvas, mimeType, quality);
    filename = opts.filename || buildExportFilename(rendered.meta.rawTitle, ext);
  } catch (error) {
    return {
      ok: false,
      cancelled: false,
      fallbackUsed: false,
      reason: 'export_failed',
      error
    };
  }

  const file = typeof File === 'function'
    ? new File([blob], filename, { type: mimeType })
    : null;

  if (file && canShareFile(file, nav)) {
    try {
      const sharePayload = {
        files: [file],
        title: opts.shareTitle || rendered.meta.title
      };
      if (typeof opts.shareText === 'string' && opts.shareText.trim()) {
        sharePayload.text = opts.shareText.trim();
      }
      await nav.share(sharePayload);
      return {
        ok: true,
        method: 'share',
        cancelled: false,
        fallbackUsed: false,
        filename,
        mimeType,
        size: blob.size,
        width: rendered.width,
        height: rendered.height,
        meta: rendered.meta
      };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return {
          ok: false,
          method: 'share',
          cancelled: true,
          fallbackUsed: false,
          reason: 'cancelled',
          filename,
          meta: rendered.meta
        };
      }
      if (!fallbackToDownload) {
        return {
          ok: false,
          method: 'share',
          cancelled: false,
          fallbackUsed: false,
          reason: 'share_failed',
          filename,
          error,
          meta: rendered.meta
        };
      }
      const dl = triggerBlobDownload(blob, filename, opts);
      return {
        ok: Boolean(dl.ok),
        method: 'download',
        cancelled: false,
        fallbackUsed: true,
        reason: dl.ok ? undefined : dl.reason,
        shareError: error,
        filename,
        mimeType,
        size: blob.size,
        width: rendered.width,
        height: rendered.height,
        meta: rendered.meta
      };
    }
  }

  if (!fallbackToDownload) {
    return {
      ok: false,
      method: 'share',
      cancelled: false,
      fallbackUsed: false,
      reason: 'share_unsupported',
      filename,
      meta: rendered.meta
    };
  }

  const dl = triggerBlobDownload(blob, filename, opts);
  return {
    ok: Boolean(dl.ok),
    method: 'download',
    cancelled: false,
    fallbackUsed: true,
    reason: dl.ok ? undefined : dl.reason,
    filename,
    mimeType,
    size: blob.size,
    width: rendered.width,
    height: rendered.height,
    meta: rendered.meta
  };
}

export function printA4Sheet(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const win = resolveWindow(opts.window);
  const doc = resolveDocument(opts.document);
  if (!win || typeof win.print !== 'function') {
    return { ok: false, reason: 'print_unavailable' };
  }

  const modalId = typeof opts.modalId === 'string' && opts.modalId.trim()
    ? opts.modalId.trim()
    : DEFAULT_PRINT_MODAL_ID;
  const modalEl = doc && typeof doc.getElementById === 'function'
    ? doc.getElementById(modalId)
    : null;
  const shouldTemporarilyShow = Boolean(
    opts.openModalIfHidden !== false &&
    modalEl &&
    modalEl.classList &&
    modalEl.classList.contains('hidden')
  );

  let restored = false;
  const restoreModal = () => {
    if (restored || !shouldTemporarilyShow || !modalEl || !modalEl.classList) return;
    restored = true;
    modalEl.classList.add('hidden');
  };

  if (shouldTemporarilyShow) {
    modalEl.classList.remove('hidden');
    if (typeof win.addEventListener === 'function') {
      win.addEventListener('afterprint', restoreModal, { once: true });
    }
  }

  try {
    win.print();
    if (shouldTemporarilyShow) {
      setTimeout(restoreModal, 1000);
    }
    return { ok: true };
  } catch (error) {
    restoreModal();
    return { ok: false, reason: 'print_failed', error };
  }
}

export const imageExport = Object.freeze({
  A4_WIDTH_PX,
  A4_HEIGHT_PX,
  DEFAULT_JPG_QUALITY,
  sanitizeFilename,
  buildExportFilename,
  getScoreHeaderMeta,
  buildA4StaffSvgMarkup,
  prepareSvgForExport,
  svgToDataUrl,
  loadSvgImage,
  canvasToBlob,
  renderScoreToCanvas,
  renderScoreToBlob,
  renderScoreToJpgBlob,
  renderScoreToPngBlob,
  renderScoreToDataUrl,
  triggerBlobDownload,
  downloadScoreAsJpg,
  downloadScoreAsPng,
  downloadScoreAsSvg,
  canShareFile,
  shareScoreImage,
  printA4Sheet
});

export default imageExport;
