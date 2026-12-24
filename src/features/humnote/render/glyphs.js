import {
  FLAT_KEY_SIG_STEPS,
  KEY_SIGNATURES,
  SHARP_KEY_SIG_STEPS,
  getKeySignature
} from '../../../shared/core/musicTheory.js';
import {
  baseBeatsToXmlType,
  getStemAndFlagSpec,
  ticksToGlyphSpec
} from '../score/noteModel.js';

export const DEFAULT_INK_COLOR = '#0f172a';
export const DEFAULT_HOLLOW_FILL = '#ffffff';
export const DEFAULT_LINE_SPACING = 10;
export const BOTTOM_STAFF_STEP = 0;
export const MIDDLE_STAFF_STEP = 4;
export const TOP_STAFF_STEP = 8;
export const NOTE_HEAD_RX = 5.4;
export const NOTE_HEAD_RY = 4.0;
export const WHOLE_HEAD_RX = 6.2;
export const WHOLE_HEAD_RY = 4.2;
export const STEM_HEIGHT = 31;
export const STEM_EXTENDED_HEIGHT = 34;

export const ACCIDENTAL_GLYPHS = Object.freeze({
  sharp: '♯',
  flat: '♭',
  natural: '♮'
});

const fmt = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.round(num * 100) / 100);
};

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const toPositive = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const normalizeAccidentalType = (type) => {
  if (type === 1 || type === 'sharp' || type === '#' || type === '♯') return 'sharp';
  if (type === -1 || type === 'flat' || type === 'b' || type === '♭') return 'flat';
  if (type === 0 || type === 'natural' || type === 'n' || type === '♮') return 'natural';
  return null;
};

const resolveKeySig = (keySigOrSemitones) => {
  if (keySigOrSemitones && typeof keySigOrSemitones === 'object') {
    if (Array.isArray(keySigOrSemitones.alteredSteps) && typeof keySigOrSemitones.type === 'string') {
      return keySigOrSemitones;
    }
    if (Number.isFinite(Number(keySigOrSemitones.index))) {
      return KEY_SIGNATURES[keySigOrSemitones.index] || getKeySignature(keySigOrSemitones.index);
    }
  }
  const num = Number(keySigOrSemitones);
  if (Number.isFinite(num)) {
    return getKeySignature(num);
  }
  return KEY_SIGNATURES[0];
};

export function staffStepToY(step, staffBottomY, lineSpacing = DEFAULT_LINE_SPACING) {
  const safeStep = Number.isFinite(Number(step)) ? Number(step) : 0;
  const baseBottom = Number.isFinite(Number(staffBottomY)) ? Number(staffBottomY) : 0;
  const spacing = toPositive(lineSpacing, DEFAULT_LINE_SPACING);
  return baseBottom - safeStep * (spacing * 0.5);
}

export function getLedgerSteps(step) {
  const safeStep = Math.round(Number(step));
  if (!Number.isFinite(safeStep)) return [];
  const steps = [];
  if (safeStep <= BOTTOM_STAFF_STEP - 2) {
    for (let s = BOTTOM_STAFF_STEP - 2; s >= safeStep; s -= 2) {
      steps.push(s);
    }
  } else if (safeStep >= TOP_STAFF_STEP + 2) {
    for (let s = TOP_STAFF_STEP + 2; s <= safeStep; s += 2) {
      steps.push(s);
    }
  }
  return steps;
}

export function shouldStemPointDown(step) {
  const numeric = Number(step);
  return Number.isFinite(numeric) && numeric >= MIDDLE_STAFF_STEP;
}

export function getDotOffsetY(step, lineSpacing = DEFAULT_LINE_SPACING) {
  const spacing = toPositive(lineSpacing, DEFAULT_LINE_SPACING);
  const rounded = Math.round(Number(step) || 0);
  return Math.abs(rounded) % 2 === 0 ? -(spacing * 0.5) : 0;
}

export function getNoteStemInfo(step, x, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const safeStep = Number.isFinite(Number(step)) ? Number(step) : 0;
  const noteX = Number.isFinite(Number(x)) ? Number(x) : 0;
  const noteY = staffStepToY(safeStep, staffBottomY, lineSpacing);
  const stemDown = opts.stemDown !== undefined ? Boolean(opts.stemDown) : shouldStemPointDown(safeStep);
  const flagCount = Math.max(0, Math.floor(Number(opts.flagCount) || 0));
  const stemBaseHeight = opts.stemHeight !== undefined
    ? toPositive(opts.stemHeight, STEM_HEIGHT * scale)
    : (flagCount >= 3 ? STEM_EXTENDED_HEIGHT : STEM_HEIGHT) * scale;
  const halfHeadX = 4.8 * scale;
  const stemX = stemDown ? noteX - halfHeadX : noteX + halfHeadX;
  const stemStartY = stemDown ? noteY + 0.8 * scale : noteY - 0.8 * scale;
  const stemTipY = stemDown ? noteY + stemBaseHeight : noteY - stemBaseHeight;
  const tieSide = stemDown ? -1 : 1;
  const tieAnchorY = noteY + tieSide * 6.8 * scale;
  return {
    noteX,
    noteY,
    stemDown,
    stemX,
    stemStartY,
    stemTipY,
    stemHeight: stemBaseHeight,
    tieSide,
    tieAnchorY
  };
}

export function renderTrebleClefSvg(x, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const className = typeof opts.className === 'string' && opts.className.trim()
    ? ` class="${esc(opts.className.trim())}"`
    : '';
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const gLineY = staffStepToY(2, staffBottomY, lineSpacing);
  const path = 'M 1.5 2.0 C -2.0 1.2 -3.2 -2.6 0.2 -5.0 C 3.8 -7.4 8.2 -4.6 8.2 1.0 C 8.2 6.8 4.2 10.5 -1.2 10.5 C -7.4 10.5 -10.4 5.2 -10.0 -1.4 C -9.6 -8.8 -2.5 -14.2 3.2 -20.5 C 7.5 -25.2 7.8 -33.2 4.8 -38.8 C 3.2 -41.8 0.4 -41.4 -0.8 -37.2 C -2.4 -31.6 -0.8 -20.5 1.2 -4.5 C 2.2 3.5 3.1 11.2 3.1 15.8 C 3.1 20.6 0.2 22.8 -3.6 21.8 C -5.8 21.2 -6.6 19.2 -5.8 17.5';
  return `<g${className} transform="translate(${fmt(cx)} ${fmt(gLineY)}) scale(${fmt(scale)})" aria-hidden="true">`
    + `<path d="${path}" fill="none" stroke="${esc(color)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<circle cx="-4.6" cy="18.6" r="2.5" fill="${esc(color)}"/>`
    + `</g>`;
}

export function renderAccidentalSvg(type, x, y, options = {}) {
  const kind = normalizeAccidentalType(type);
  if (!kind) return '';
  const opts = options && typeof options === 'object' ? options : {};
  const scale = toPositive(opts.scale, 1);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const className = typeof opts.className === 'string' && opts.className.trim()
    ? ` class="${esc(opts.className.trim())}"`
    : '';
  const tx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const ty = Number.isFinite(Number(y)) ? Number(y) : 0;

  let inner = '';
  if (kind === 'sharp') {
    inner = `<line x1="-2.2" y1="-7.6" x2="-2.2" y2="7.6" stroke="${esc(color)}" stroke-width="1.3" stroke-linecap="round"/>`
      + `<line x1="2.2" y1="-8.2" x2="2.2" y2="7.0" stroke="${esc(color)}" stroke-width="1.3" stroke-linecap="round"/>`
      + `<line x1="-4.8" y1="-1.5" x2="4.8" y2="-3.6" stroke="${esc(color)}" stroke-width="2.2" stroke-linecap="square"/>`
      + `<line x1="-4.8" y1="3.6" x2="4.8" y2="1.5" stroke="${esc(color)}" stroke-width="2.2" stroke-linecap="square"/>`;
  } else if (kind === 'flat') {
    inner = `<line x1="-2.8" y1="-10.5" x2="-2.8" y2="4.6" stroke="${esc(color)}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<path d="M -2.8 0.1 C 0.2 -3.6 4.4 -2.8 4.1 0.3 C 3.8 3.0 0.7 4.4 -2.8 4.6" fill="none" stroke="${esc(color)}" stroke-width="1.9" stroke-linejoin="round"/>`;
  } else {
    inner = `<line x1="-2.6" y1="-8.8" x2="-2.6" y2="3.5" stroke="${esc(color)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<line x1="2.6" y1="-3.5" x2="2.6" y2="8.8" stroke="${esc(color)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<line x1="-2.6" y1="-1.9" x2="2.6" y2="-3.5" stroke="${esc(color)}" stroke-width="2.1" stroke-linecap="square"/>`
      + `<line x1="-2.6" y1="3.5" x2="2.6" y2="1.9" stroke="${esc(color)}" stroke-width="2.1" stroke-linecap="square"/>`;
  }

  return `<g${className} transform="translate(${fmt(tx)} ${fmt(ty)}) scale(${fmt(scale)})" aria-hidden="true">${inner}</g>`;
}

export function getKeySignatureWidth(keySigOrSemitones, options = {}) {
  const ks = resolveKeySig(keySigOrSemitones);
  const count = Math.max(0, Math.min(7, Number(ks.count) || 0));
  if (count === 0 || (ks.type !== 'sharp' && ks.type !== 'flat')) return 0;
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const spacing = toPositive(opts.spacing, 8.8 * scale);
  return count * spacing + 4 * scale;
}

export function renderKeySignatureSvg(keySigOrSemitones, startX, staffBottomY, options = {}) {
  const ks = resolveKeySig(keySigOrSemitones);
  const count = Math.max(0, Math.min(7, Number(ks.count) || 0));
  if (count === 0 || (ks.type !== 'sharp' && ks.type !== 'flat')) return '';
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const spacing = toPositive(opts.spacing, 8.8 * scale);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const baseX = Number.isFinite(Number(startX)) ? Number(startX) : 0;
  const stepTable = ks.type === 'sharp' ? SHARP_KEY_SIG_STEPS : FLAT_KEY_SIG_STEPS;
  const accScale = (ks.type === 'flat' ? 0.96 : 0.9) * scale;

  let items = '';
  for (let i = 0; i < count; i += 1) {
    const step = stepTable[i];
    const ax = baseX + i * spacing + 4 * scale;
    const ay = staffStepToY(step, staffBottomY, lineSpacing);
    items += renderAccidentalSvg(ks.type, ax, ay, { scale: accScale, color });
  }
  return `<g class="staff-key-signature" aria-hidden="true">${items}</g>`;
}

export function renderTimeSignatureSvg(timeSigOrObj, x, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;

  let beats = 4;
  let beatUnit = 4;
  if (typeof timeSigOrObj === 'string') {
    const parts = timeSigOrObj.split('/');
    if (parts.length === 2) {
      beats = Math.max(1, Math.round(Number(parts[0]) || 4));
      beatUnit = Math.max(1, Math.round(Number(parts[1]) || 4));
    }
  } else if (timeSigOrObj && typeof timeSigOrObj === 'object') {
    beats = Math.max(1, Math.round(Number(timeSigOrObj.beats) || 4));
    beatUnit = Math.max(1, Math.round(Number(timeSigOrObj.beatUnit) || 4));
  }

  if (opts.useCommonSymbol && beats === 4 && beatUnit === 4) {
    const midY = staffStepToY(4, staffBottomY, lineSpacing);
    return `<g class="staff-time-signature" transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})" aria-hidden="true">`
      + `<path d="M 6.2 -7.2 C 3.4 -11.0 -5.6 -10.8 -6.6 -2.2 C -7.4 5.8 -0.8 11.4 6.2 7.2" fill="none" stroke="${esc(color)}" stroke-width="2.8" stroke-linecap="round"/>`
      + `<circle cx="5.2" cy="-5.8" r="2.2" fill="${esc(color)}"/>`
      + `</g>`;
  }

  if (opts.useCommonSymbol && beats === 2 && beatUnit === 2) {
    const midY = staffStepToY(4, staffBottomY, lineSpacing);
    return `<g class="staff-time-signature" transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})" aria-hidden="true">`
      + `<path d="M 6.2 -7.2 C 3.4 -11.0 -5.6 -10.8 -6.6 -2.2 C -7.4 5.8 -0.8 11.4 6.2 7.2" fill="none" stroke="${esc(color)}" stroke-width="2.8" stroke-linecap="round"/>`
      + `<circle cx="5.2" cy="-5.8" r="2.2" fill="${esc(color)}"/>`
      + `<line x1="0" y1="-13.5" x2="0" y2="13.5" stroke="${esc(color)}" stroke-width="1.8" stroke-linecap="round"/>`
      + `</g>`;
  }

  const topY = staffStepToY(6, staffBottomY, lineSpacing);
  const botY = staffStepToY(2, staffBottomY, lineSpacing);
  const fontSize = fmt(21 * scale);
  const fontFamily = "'Inter', 'Georgia', serif";
  return `<g class="staff-time-signature" aria-hidden="true">`
    + `<text x="${fmt(cx)}" y="${fmt(topY)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamily}" font-size="${fontSize}" font-weight="900" fill="${esc(color)}">${beats}</text>`
    + `<text x="${fmt(cx)}" y="${fmt(botY)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamily}" font-size="${fontSize}" font-weight="900" fill="${esc(color)}">${beatUnit}</text>`
    + `</g>`;
}

export function renderLedgerLinesSvg(step, x, staffBottomY, options = {}) {
  const steps = getLedgerSteps(step);
  if (steps.length === 0) return '';
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const halfWidth = toPositive(opts.halfWidth, 9.5 * scale);
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const strokeAttr = typeof opts.color === 'string' && opts.color
    ? ` stroke="${esc(opts.color)}"`
    : '';
  return steps.map((s) => {
    const ly = staffStepToY(s, staffBottomY, lineSpacing);
    return `<line class="staff-ledger-line" x1="${fmt(cx - halfWidth)}" y1="${fmt(ly)}" x2="${fmt(cx + halfWidth)}" y2="${fmt(ly)}"${strokeAttr}/>`;
  }).join('');
}

export function renderNoteHeadSvg(x, y, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const scale = toPositive(opts.scale, 1);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const hollowFill = typeof opts.hollowFill === 'string' && opts.hollowFill ? opts.hollowFill : DEFAULT_HOLLOW_FILL;
  const isWhole = Boolean(opts.isWhole);
  const isHollow = isWhole || Boolean(opts.isHollow);
  const className = typeof opts.className === 'string' && opts.className.trim()
    ? ` class="${esc(opts.className.trim())}"`
    : '';
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const cy = Number.isFinite(Number(y)) ? Number(y) : 0;

  if (isWhole) {
    return `<ellipse${className} cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(WHOLE_HEAD_RX * scale)}" ry="${fmt(WHOLE_HEAD_RY * scale)}" fill="${esc(hollowFill)}" stroke="${esc(color)}" stroke-width="${fmt(2.2 * scale)}"/>`;
  }

  if (isHollow) {
    return `<ellipse${className} cx="0" cy="0" rx="${fmt(NOTE_HEAD_RX * scale)}" ry="${fmt(NOTE_HEAD_RY * scale)}" transform="translate(${fmt(cx)} ${fmt(cy)}) rotate(-18)" fill="${esc(hollowFill)}" stroke="${esc(color)}" stroke-width="${fmt(1.9 * scale)}"/>`;
  }

  return `<ellipse${className} cx="0" cy="0" rx="${fmt(NOTE_HEAD_RX * scale)}" ry="${fmt(NOTE_HEAD_RY * scale)}" transform="translate(${fmt(cx)} ${fmt(cy)}) rotate(-18)" fill="${esc(color)}"/>`;
}

export function renderNoteFlagSvg(flagCount, stemX, stemTipY, stemDown = false, options = {}) {
  const count = Math.max(0, Math.min(4, Math.floor(Number(flagCount) || 0)));
  if (count === 0) return '';
  const opts = options && typeof options === 'object' ? options : {};
  const scale = toPositive(opts.scale, 1);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const sx = Number.isFinite(Number(stemX)) ? Number(stemX) : 0;
  const sy = Number.isFinite(Number(stemTipY)) ? Number(stemTipY) : 0;
  const flagGap = 5.6 * scale;
  const strokeWidth = fmt(2.1 * scale);

  let markup = '';
  for (let i = 0; i < count; i += 1) {
    if (stemDown) {
      const y0 = sy - i * flagGap;
      const d = `M ${fmt(sx)} ${fmt(y0)} C ${fmt(sx + 3.8 * scale)} ${fmt(y0 - 2.4 * scale)} ${fmt(sx + 8.0 * scale)} ${fmt(y0 - 5.6 * scale)} ${fmt(sx + 5.2 * scale)} ${fmt(y0 - 11.4 * scale)}`;
      markup += `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`;
    } else {
      const y0 = sy + i * flagGap;
      const d = `M ${fmt(sx)} ${fmt(y0)} C ${fmt(sx + 3.8 * scale)} ${fmt(y0 + 2.4 * scale)} ${fmt(sx + 8.0 * scale)} ${fmt(y0 + 5.6 * scale)} ${fmt(sx + 5.2 * scale)} ${fmt(y0 + 11.4 * scale)}`;
      markup += `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`;
    }
  }
  return markup;
}

export function renderDotSvg(x, y, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const scale = toPositive(opts.scale, 1);
  const r = toPositive(opts.radius, 1.85 * scale);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const cy = Number.isFinite(Number(y)) ? Number(y) : 0;
  return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${esc(color)}"/>`;
}

export function renderRestSvg(baseBeats, x, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const midY = staffStepToY(4, staffBottomY, lineSpacing);
  const xmlType = typeof baseBeats === 'string' ? baseBeats : baseBeatsToXmlType(baseBeats);

  let inner = '';
  let dotY = staffStepToY(5, staffBottomY, lineSpacing);
  let dotOffsetX = 9.5 * scale;

  if (xmlType === 'whole') {
    const fourthLineY = staffStepToY(6, staffBottomY, lineSpacing);
    inner = `<rect x="${fmt(cx - 5.6 * scale)}" y="${fmt(fourthLineY)}" width="${fmt(11.2 * scale)}" height="${fmt(4.8 * scale)}" rx="0.6" fill="${esc(color)}"/>`;
    dotY = staffStepToY(5, staffBottomY, lineSpacing);
    dotOffsetX = 9.5 * scale;
  } else if (xmlType === 'half') {
    inner = `<rect x="${fmt(cx - 5.6 * scale)}" y="${fmt(midY - 4.8 * scale)}" width="${fmt(11.2 * scale)}" height="${fmt(4.8 * scale)}" rx="0.6" fill="${esc(color)}"/>`;
    dotY = staffStepToY(5, staffBottomY, lineSpacing);
    dotOffsetX = 9.5 * scale;
  } else if (xmlType === 'quarter') {
    const d = `M -2.8 -12.5 L 3.4 -4.6 L -2.6 1.4 L 3.6 8.4 C 0.2 6.8 -2.8 8.0 -2.2 10.8 C -1.8 12.6 -0.2 13.4 1.0 13.8`;
    inner = `<g transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})">`
      + `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
      + `</g>`;
    dotOffsetX = 8.2 * scale;
  } else if (xmlType === 'eighth') {
    inner = `<g transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})">`
      + `<line x1="3.2" y1="-7.2" x2="-1.5" y2="9.4" stroke="${esc(color)}" stroke-width="1.8" stroke-linecap="round"/>`
      + `<path d="M 3.2 -7.2 C 1.2 -3.8 -1.2 -2.8 -3.0 -3.2" fill="none" stroke="${esc(color)}" stroke-width="1.6" stroke-linecap="round"/>`
      + `<circle cx="-3.0" cy="-4.6" r="2.3" fill="${esc(color)}"/>`
      + `</g>`;
    dotOffsetX = 7.6 * scale;
  } else if (xmlType === '16th') {
    inner = `<g transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})">`
      + `<line x1="3.8" y1="-9.2" x2="-2.2" y2="12.2" stroke="${esc(color)}" stroke-width="1.8" stroke-linecap="round"/>`
      + `<path d="M 3.8 -9.2 C 1.8 -5.8 -0.6 -4.8 -2.4 -5.2" fill="none" stroke="${esc(color)}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<circle cx="-2.4" cy="-6.6" r="2.1" fill="${esc(color)}"/>`
      + `<path d="M 1.9 -2.5 C -0.1 0.9 -2.5 1.9 -4.3 1.5" fill="none" stroke="${esc(color)}" stroke-width="1.5" stroke-linecap="round"/>`
      + `<circle cx="-4.3" cy="0.1" r="2.1" fill="${esc(color)}"/>`
      + `</g>`;
    dotOffsetX = 8.4 * scale;
  } else {
    inner = `<g transform="translate(${fmt(cx)} ${fmt(midY)}) scale(${fmt(scale)})">`
      + `<line x1="4.4" y1="-12.2" x2="-3.0" y2="14.2" stroke="${esc(color)}" stroke-width="1.7" stroke-linecap="round"/>`
      + `<path d="M 4.4 -12.2 C 2.4 -8.8 0.0 -7.8 -1.8 -8.2" fill="none" stroke="${esc(color)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<circle cx="-1.8" cy="-9.6" r="1.95" fill="${esc(color)}"/>`
      + `<path d="M 2.6 -5.8 C 0.6 -2.4 -1.8 -1.4 -3.6 -1.8" fill="none" stroke="${esc(color)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<circle cx="-3.6" cy="-3.2" r="1.95" fill="${esc(color)}"/>`
      + `<path d="M 0.8 0.6 C -1.2 4.0 -3.6 5.0 -5.4 4.6" fill="none" stroke="${esc(color)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<circle cx="-5.4" cy="3.2" r="1.95" fill="${esc(color)}"/>`
      + `</g>`;
    dotOffsetX = 9.0 * scale;
  }

  if (opts.dotted) {
    inner += renderDotSvg(cx + dotOffsetX, dotY, { scale, color });
  }
  return inner;
}

export function renderNoteGlyphSvg(specOrDuration, x, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const color = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;
  const hollowFill = typeof opts.hollowFill === 'string' && opts.hollowFill ? opts.hollowFill : DEFAULT_HOLLOW_FILL;

  let spec = null;
  if (specOrDuration && typeof specOrDuration === 'object') {
    if (Number.isFinite(Number(specOrDuration.baseBeats))) {
      const stemSpec = getStemAndFlagSpec(specOrDuration.baseBeats);
      spec = {
        ...stemSpec,
        baseBeats: Number(specOrDuration.baseBeats),
        dotted: Boolean(specOrDuration.dotted)
      };
    } else if (Number.isFinite(Number(specOrDuration.ticks))) {
      spec = ticksToGlyphSpec(specOrDuration.ticks, Boolean(specOrDuration.triplet));
    }
  }
  if (!spec) {
    const base = Number.isFinite(Number(specOrDuration)) ? Number(specOrDuration) : 1;
    const stemSpec = getStemAndFlagSpec(base);
    spec = {
      ...stemSpec,
      baseBeats: base,
      dotted: Boolean(opts.dotted)
    };
  }

  const isRest = Boolean(opts.isRest ?? (specOrDuration && specOrDuration.isRest));
  const dotted = Boolean(opts.dotted !== undefined ? opts.dotted : spec.dotted);
  const cx = Number.isFinite(Number(x)) ? Number(x) : 0;

  if (isRest) {
    return renderRestSvg(spec.baseBeats, cx, staffBottomY, {
      lineSpacing,
      scale,
      color,
      dotted
    });
  }

  const step = Number.isFinite(Number(opts.step)) ? Number(opts.step) : 0;
  const stemInfo = getNoteStemInfo(step, cx, staffBottomY, {
    lineSpacing,
    scale,
    stemDown: opts.stemDown,
    stemHeight: opts.stemHeight,
    flagCount: spec.flagCount
  });

  let markup = renderLedgerLinesSvg(step, cx, staffBottomY, {
    lineSpacing,
    scale
  });

  if (opts.accidental !== undefined && opts.accidental !== null) {
    const accX = cx - (opts.accidentalOffset !== undefined ? Number(opts.accidentalOffset) : 11.5 * scale);
    markup += renderAccidentalSvg(opts.accidental, accX, stemInfo.noteY, {
      scale: 0.9 * scale,
      color
    });
  }

  const isWhole = spec.baseBeats >= 4;
  markup += renderNoteHeadSvg(stemInfo.noteX, stemInfo.noteY, {
    scale,
    color,
    hollowFill,
    isWhole,
    isHollow: spec.isHollowHead
  });

  if (spec.hasStem) {
    markup += `<line x1="${fmt(stemInfo.stemX)}" y1="${fmt(stemInfo.stemStartY)}" x2="${fmt(stemInfo.stemX)}" y2="${fmt(stemInfo.stemTipY)}" stroke="${esc(color)}" stroke-width="${fmt(1.65 * scale)}" stroke-linecap="round"/>`;
    if (spec.flagCount > 0) {
      markup += renderNoteFlagSvg(spec.flagCount, stemInfo.stemX, stemInfo.stemTipY, stemInfo.stemDown, {
        scale,
        color
      });
    }
  }

  if (dotted) {
    const dotX = cx + (isWhole ? 10.6 : 9.4) * scale;
    const dotY = stemInfo.noteY + getDotOffsetY(step, lineSpacing);
    markup += renderDotSvg(dotX, dotY, { scale, color });
  }

  return markup;
}

export function renderTieCurveSvg(x1, y1, x2, y2, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const sx = Number.isFinite(Number(x1)) ? Number(x1) : 0;
  const sy = Number.isFinite(Number(y1)) ? Number(y1) : 0;
  const ex = Number.isFinite(Number(x2)) ? Number(x2) : sx;
  const ey = Number.isFinite(Number(y2)) ? Number(y2) : sy;
  const span = Math.max(8, Math.abs(ex - sx));
  const curveUp = opts.curveUp !== undefined
    ? Boolean(opts.curveUp)
    : (opts.stemDown !== undefined ? Boolean(opts.stemDown) : false);
  const depth = opts.depth !== undefined
    ? Math.max(4, Number(opts.depth))
    : Math.max(7, Math.min(18, span * 0.24));
  const sign = curveUp ? -1 : 1;
  const midX = (sx + ex) * 0.5;
  const midY = (sy + ey) * 0.5 + sign * depth;
  const cp1x = sx + (ex - sx) * 0.25;
  const cp2x = sx + (ex - sx) * 0.75;
  const cpY = midY + sign * depth * 0.35;
  const cls = ['staff-tie-path'];
  if (opts.isPlaying) cls.push('is-playing');
  if (typeof opts.className === 'string' && opts.className.trim()) {
    cls.push(opts.className.trim());
  }
  const attrs = [`class="${esc(cls.join(' '))}"`];
  if (opts.dataNoteIdx !== undefined && opts.dataNoteIdx !== null && Number.isInteger(Number(opts.dataNoteIdx))) {
    attrs.push(`data-note-idx="${Number(opts.dataNoteIdx)}"`);
  }
  if (opts.dataTieFrom !== undefined && opts.dataTieFrom !== null && Number.isInteger(Number(opts.dataTieFrom))) {
    attrs.push(`data-tie-from="${Number(opts.dataTieFrom)}"`);
  }
  const d = `M ${fmt(sx)} ${fmt(sy)} C ${fmt(cp1x)} ${fmt(cpY)} ${fmt(cp2x)} ${fmt(cpY)} ${fmt(ex)} ${fmt(ey)}`;
  return `<path ${attrs.join(' ')} d="${d}"/>`;
}

export function renderTripletBracketSvg(x1, x2, y, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const startX = Number.isFinite(Number(x1)) ? Number(x1) : 0;
  const endX = Number.isFinite(Number(x2)) ? Number(x2) : startX;
  const by = Number.isFinite(Number(y)) ? Number(y) : 0;
  const above = opts.above !== false;
  const tickDir = above ? 1 : -1;
  const tickH = toPositive(opts.tickHeight, 5);
  const label = opts.label !== undefined ? String(opts.label) : '3';
  const midX = (startX + endX) * 0.5;
  const gap = Math.min(11, Math.max(5, Math.abs(endX - startX) * 0.18));

  const leftPath = `M ${fmt(startX)} ${fmt(by + tickDir * tickH)} L ${fmt(startX)} ${fmt(by)} L ${fmt(midX - gap)} ${fmt(by)}`;
  const rightPath = `M ${fmt(midX + gap)} ${fmt(by)} L ${fmt(endX)} ${fmt(by)} L ${fmt(endX)} ${fmt(by + tickDir * tickH)}`;
  return `<g class="staff-triplet-group" aria-hidden="true">`
    + `<path class="staff-triplet-bracket" d="${leftPath}"/>`
    + `<path class="staff-triplet-bracket" d="${rightPath}"/>`
    + `<text class="staff-triplet-label" x="${fmt(midX)}" y="${fmt(by + 0.5)}" text-anchor="middle" dominant-baseline="central">${esc(label)}</text>`
    + `</g>`;
}

export function renderBarlineSvg(x, staffTopY, staffBottomY, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const bx = Number.isFinite(Number(x)) ? Number(x) : 0;
  const topY = Number.isFinite(Number(staffTopY)) ? Number(staffTopY) : 0;
  const botY = Number.isFinite(Number(staffBottomY)) ? Number(staffBottomY) : topY + 40;
  const height = botY - topY;
  const type = typeof opts.type === 'string' ? opts.type : 'single';
  const dotY1 = topY + height * 0.375;
  const dotY2 = topY + height * 0.625;
  const dotColor = typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR;

  if (type === 'double') {
    return `<g class="staff-barline-group" aria-hidden="true">`
      + `<line class="staff-barline" x1="${fmt(bx - 3.5)}" y1="${fmt(topY)}" x2="${fmt(bx - 3.5)}" y2="${fmt(botY)}"/>`
      + `<line class="staff-barline" x1="${fmt(bx)}" y1="${fmt(topY)}" x2="${fmt(bx)}" y2="${fmt(botY)}"/>`
      + `</g>`;
  }

  if (type === 'final') {
    return `<g class="staff-barline-group" aria-hidden="true">`
      + `<line class="staff-barline" x1="${fmt(bx - 5.5)}" y1="${fmt(topY)}" x2="${fmt(bx - 5.5)}" y2="${fmt(botY)}" stroke-width="1.3"/>`
      + `<line class="staff-repeat-barline" x1="${fmt(bx - 1.5)}" y1="${fmt(topY)}" x2="${fmt(bx - 1.5)}" y2="${fmt(botY)}" stroke-width="3.2"/>`
      + `</g>`;
  }

  if (type === 'repeat-start') {
    return `<g class="staff-barline-group" aria-hidden="true">`
      + `<line class="staff-repeat-barline" x1="${fmt(bx + 1.5)}" y1="${fmt(topY)}" x2="${fmt(bx + 1.5)}" y2="${fmt(botY)}" stroke-width="3.2"/>`
      + `<line class="staff-barline" x1="${fmt(bx + 5.8)}" y1="${fmt(topY)}" x2="${fmt(bx + 5.8)}" y2="${fmt(botY)}" stroke-width="1.3"/>`
      + `<circle cx="${fmt(bx + 10.2)}" cy="${fmt(dotY1)}" r="1.9" fill="${esc(dotColor)}"/>`
      + `<circle cx="${fmt(bx + 10.2)}" cy="${fmt(dotY2)}" r="1.9" fill="${esc(dotColor)}"/>`
      + `</g>`;
  }

  if (type === 'repeat-end') {
    return `<g class="staff-barline-group" aria-hidden="true">`
      + `<circle cx="${fmt(bx - 10.2)}" cy="${fmt(dotY1)}" r="1.9" fill="${esc(dotColor)}"/>`
      + `<circle cx="${fmt(bx - 10.2)}" cy="${fmt(dotY2)}" r="1.9" fill="${esc(dotColor)}"/>`
      + `<line class="staff-barline" x1="${fmt(bx - 5.8)}" y1="${fmt(topY)}" x2="${fmt(bx - 5.8)}" y2="${fmt(botY)}" stroke-width="1.3"/>`
      + `<line class="staff-repeat-barline" x1="${fmt(bx - 1.5)}" y1="${fmt(topY)}" x2="${fmt(bx - 1.5)}" y2="${fmt(botY)}" stroke-width="3.2"/>`
      + `</g>`;
  }

  if (type === 'repeat-both') {
    return `<g class="staff-barline-group" aria-hidden="true">`
      + `<circle cx="${fmt(bx - 9.2)}" cy="${fmt(dotY1)}" r="1.8" fill="${esc(dotColor)}"/>`
      + `<circle cx="${fmt(bx - 9.2)}" cy="${fmt(dotY2)}" r="1.8" fill="${esc(dotColor)}"/>`
      + `<line class="staff-barline" x1="${fmt(bx - 5.0)}" y1="${fmt(topY)}" x2="${fmt(bx - 5.0)}" y2="${fmt(botY)}" stroke-width="1.2"/>`
      + `<line class="staff-repeat-barline" x1="${fmt(bx)}" y1="${fmt(topY)}" x2="${fmt(bx)}" y2="${fmt(botY)}" stroke-width="3.2"/>`
      + `<line class="staff-barline" x1="${fmt(bx + 5.0)}" y1="${fmt(topY)}" x2="${fmt(bx + 5.0)}" y2="${fmt(botY)}" stroke-width="1.2"/>`
      + `<circle cx="${fmt(bx + 9.2)}" cy="${fmt(dotY1)}" r="1.8" fill="${esc(dotColor)}"/>`
      + `<circle cx="${fmt(bx + 9.2)}" cy="${fmt(dotY2)}" r="1.8" fill="${esc(dotColor)}"/>`
      + `</g>`;
  }

  return `<line class="staff-barline" x1="${fmt(bx)}" y1="${fmt(topY)}" x2="${fmt(bx)}" y2="${fmt(botY)}" aria-hidden="true"/>`;
}

const makeButtonSvg = (inner, width = 20, height = 22, viewBox = '0 0 24 26') => (
  `<svg width="${width}" height="${height}" viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`
);

export const NOTE_BUTTON_GLYPHS = Object.freeze({
  whole: makeButtonSvg('<ellipse cx="12" cy="15" rx="6.2" ry="4.1" fill="none" stroke="currentColor" stroke-width="2.1"/>'),
  half: makeButtonSvg('<ellipse cx="10.2" cy="18.6" rx="4.7" ry="3.3" transform="rotate(-18 10.2 18.6)" fill="none" stroke="currentColor" stroke-width="1.9"/><line x1="14.5" y1="18.2" x2="14.5" y2="3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
  quarter: makeButtonSvg('<ellipse cx="10.2" cy="18.6" rx="4.7" ry="3.4" transform="rotate(-18 10.2 18.6)" fill="currentColor"/><line x1="14.4" y1="18.0" x2="14.4" y2="3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
  eighth: makeButtonSvg('<ellipse cx="9.2" cy="18.6" rx="4.6" ry="3.3" transform="rotate(-18 9.2 18.6)" fill="currentColor"/><line x1="13.3" y1="18.0" x2="13.3" y2="3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M 13.3 3.5 C 16.8 5.6 20.4 8.2 18.2 13.2" fill="none" stroke="currentColor" stroke-width="2.0" stroke-linecap="round"/>'),
  '16th': makeButtonSvg('<ellipse cx="9.0" cy="19.0" rx="4.5" ry="3.2" transform="rotate(-18 9.0 19.0)" fill="currentColor"/><line x1="13.0" y1="18.4" x2="13.0" y2="3.0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M 13.0 3.0 C 16.6 5.0 20.2 7.4 18.0 11.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M 13.0 7.8 C 16.6 9.8 20.2 12.2 18.0 16.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  '32nd': makeButtonSvg('<ellipse cx="8.8" cy="19.5" rx="4.3" ry="3.0" transform="rotate(-18 8.8 19.5)" fill="currentColor"/><line x1="12.6" y1="19.0" x2="12.6" y2="2.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M 12.6 2.2 C 16.2 4.0 19.6 6.2 17.6 10.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M 12.6 6.6 C 16.2 8.4 19.6 10.6 17.6 14.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M 12.6 11.0 C 16.2 12.8 19.6 15.0 17.6 19.0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'),
  wholeRest: makeButtonSvg('<line x1="4" y1="10" x2="20" y2="10" stroke="currentColor" stroke-width="1.2" opacity="0.5"/><rect x="7" y="10" width="10" height="4.8" rx="0.6" fill="currentColor"/>'),
  halfRest: makeButtonSvg('<line x1="4" y1="15.5" x2="20" y2="15.5" stroke="currentColor" stroke-width="1.2" opacity="0.5"/><rect x="7" y="10.7" width="10" height="4.8" rx="0.6" fill="currentColor"/>'),
  quarterRest: makeButtonSvg('<path d="M 9.6 4.2 L 14.8 10.4 L 9.8 14.8 L 15.0 20.2 C 12.0 18.8 9.6 19.8 10.2 22.0 C 10.6 23.4 12.0 24.0 13.0 24.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  eighthRest: makeButtonSvg('<line x1="15.2" y1="6.4" x2="10.6" y2="21.0" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M 15.2 6.4 C 13.4 9.6 11.2 10.6 9.4 10.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="9.4" cy="9.0" r="2.2" fill="currentColor"/>'),
  '16thRest': makeButtonSvg('<line x1="15.6" y1="4.8" x2="9.8" y2="22.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M 15.6 4.8 C 13.8 8.0 11.6 9.0 9.8 8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="9.8" cy="7.4" r="2.0" fill="currentColor"/><path d="M 13.6 10.6 C 11.8 13.8 9.6 14.8 7.8 14.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="7.8" cy="13.2" r="2.0" fill="currentColor"/>'),
  rest: makeButtonSvg('<path d="M 9.6 4.2 L 14.8 10.4 L 9.8 14.8 L 15.0 20.2 C 12.0 18.8 9.6 19.8 10.2 22.0 C 10.6 23.4 12.0 24.0 13.0 24.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  dot: makeButtonSvg('<ellipse cx="9.0" cy="18.0" rx="4.4" ry="3.2" transform="rotate(-18 9.0 18.0)" fill="currentColor"/><line x1="13.0" y1="17.4" x2="13.0" y2="4.0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="18.0" cy="17.8" r="2.1" fill="currentColor"/>'),
  triplet: makeButtonSvg('<path d="M 4 10.5 L 4 7.5 L 9.2 7.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M 14.8 7.5 L 20 7.5 L 20 10.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="8.2" text-anchor="middle" dominant-baseline="central" font-size="8.5" font-weight="900" fill="currentColor">3</text><ellipse cx="5.6" cy="19.8" rx="2.6" ry="2.0" transform="rotate(-18 5.6 19.8)" fill="currentColor"/><line x1="7.9" y1="19.4" x2="7.9" y2="12.2" stroke="currentColor" stroke-width="1.3"/><ellipse cx="11.6" cy="19.8" rx="2.6" ry="2.0" transform="rotate(-18 11.6 19.8)" fill="currentColor"/><line x1="13.9" y1="19.4" x2="13.9" y2="12.2" stroke="currentColor" stroke-width="1.3"/><ellipse cx="17.6" cy="19.8" rx="2.6" ry="2.0" transform="rotate(-18 17.6 19.8)" fill="currentColor"/><line x1="19.9" y1="19.4" x2="19.9" y2="12.2" stroke="currentColor" stroke-width="1.3"/><line x1="7.9" y1="12.2" x2="19.9" y2="12.2" stroke="currentColor" stroke-width="2.0"/>'),
  tie: makeButtonSvg('<ellipse cx="6.2" cy="12.2" rx="3.5" ry="2.5" transform="rotate(-18 6.2 12.2)" fill="currentColor"/><ellipse cx="17.8" cy="12.2" rx="3.5" ry="2.5" transform="rotate(-18 17.8 12.2)" fill="currentColor"/><path d="M 6.2 16.5 C 9.0 21.8 15.0 21.8 17.8 16.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  sharp: makeButtonSvg('<line x1="9.6" y1="5.2" x2="9.6" y2="21.0" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="14.4" y1="4.6" x2="14.4" y2="20.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="6.4" y1="11.2" x2="17.6" y2="8.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/><line x1="6.4" y1="17.0" x2="17.6" y2="14.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>'),
  flat: makeButtonSvg('<line x1="9.2" y1="3.4" x2="9.2" y2="20.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M 9.2 15.2 C 12.8 10.8 17.8 11.8 17.4 15.6 C 17.0 18.8 13.4 20.6 9.2 20.8" fill="none" stroke="currentColor" stroke-width="2.0" stroke-linejoin="round"/>'),
  natural: makeButtonSvg('<line x1="9.0" y1="4.0" x2="9.0" y2="16.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="15.0" y1="9.2" x2="15.0" y2="22.0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="9.0" y1="10.8" x2="15.0" y2="9.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/><line x1="9.0" y1="16.8" x2="15.0" y2="15.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>'),
  repeatStart: makeButtonSvg('<line x1="6.8" y1="4.5" x2="6.8" y2="21.5" stroke="currentColor" stroke-width="3.2"/><line x1="11.6" y1="4.5" x2="11.6" y2="21.5" stroke="currentColor" stroke-width="1.4"/><circle cx="16.6" cy="10.4" r="2.0" fill="currentColor"/><circle cx="16.6" cy="15.6" r="2.0" fill="currentColor"/>'),
  repeatEnd: makeButtonSvg('<circle cx="7.4" cy="10.4" r="2.0" fill="currentColor"/><circle cx="7.4" cy="15.6" r="2.0" fill="currentColor"/><line x1="12.4" y1="4.5" x2="12.4" y2="21.5" stroke="currentColor" stroke-width="1.4"/><line x1="17.2" y1="4.5" x2="17.2" y2="21.5" stroke="currentColor" stroke-width="3.2"/>')
});

export function renderButtonGlyph(key, options = {}) {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(NOTE_BUTTON_GLYPHS, key)) {
    return '';
  }
  const base = NOTE_BUTTON_GLYPHS[key];
  const opts = options && typeof options === 'object' ? options : {};
  const width = opts.width ?? opts.size;
  const height = opts.height ?? opts.size;
  if (width === undefined && height === undefined) {
    return base;
  }
  let svg = base;
  if (Number.isFinite(Number(width)) && Number(width) > 0) {
    svg = svg.replace(/width="[^"]*"/, `width="${Number(width)}"`);
  }
  if (Number.isFinite(Number(height)) && Number(height) > 0) {
    svg = svg.replace(/height="[^"]*"/, `height="${Number(height)}"`);
  }
  return svg;
}

export default NOTE_BUTTON_GLYPHS;
