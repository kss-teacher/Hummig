import {
  DEFAULT_EMPTY_BARS,
  DEFAULT_TIME_SIGNATURE
} from '../../../shared/core/constants.js';
import {
  KEY_SIGNATURES,
  MAJOR_SCALE_INTERVALS,
  formatNoteDisplay,
  getKeySignature,
  getTimeSignature,
  midiToStaffStep,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { checkMeasureChords } from '../score/chordChecker.js';
import {
  buildMeasures,
  findTripletGroups,
  normalizeMeasureChords
} from '../score/measureUtils.js';
import {
  DEFAULT_HOLLOW_FILL,
  DEFAULT_INK_COLOR,
  DEFAULT_LINE_SPACING,
  NOTE_HEAD_RX,
  getKeySignatureWidth,
  getNoteStemInfo,
  renderBarlineSvg,
  renderKeySignatureSvg,
  renderNoteGlyphSvg,
  renderTieCurveSvg,
  renderTimeSignatureSvg,
  renderTrebleClefSvg,
  renderTripletBracketSvg,
  staffStepToY
} from './glyphs.js';

export const DEFAULT_SYSTEM_WIDTH = 760;
export const DEFAULT_BAR_WIDTH = 168;
export const DEFAULT_MIN_BAR_WIDTH = 118;
export const DEFAULT_BARS_PER_LINE = 4;
export const DEFAULT_LEFT_MARGIN = 16;
export const DEFAULT_RIGHT_MARGIN = 16;
export const DEFAULT_TOP_PADDING = 44;
export const DEFAULT_BOTTOM_PADDING = 36;
export const DEFAULT_SYSTEM_GAP = 46;
export const DEFAULT_CLEF_WIDTH = 34;
export const DEFAULT_TIME_SIG_WIDTH = 28;
export const DEFAULT_REPEAT_START_PAD = 15;
export const DEFAULT_REPEAT_END_PAD = 15;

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

const toInt = (value, fallback = -1) => {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isInteger(num) ? num : fallback;
};

const resolveKeySignature = (input, opts) => {
  const rawSemitones = opts.keySemitones ?? opts.transposeSemitones ?? input.keySemitones ?? input.transposeSemitones ?? 0;
  if (rawSemitones && typeof rawSemitones === 'object' && Array.isArray(rawSemitones.alteredSteps)) {
    return rawSemitones;
  }
  const idx = normalizePitchClass(rawSemitones);
  return KEY_SIGNATURES[idx] || getKeySignature(idx);
};

const getStepLetterAndOctave = (step) => {
  const safeStep = Math.round(Number(step) || 0);
  const absStep = safeStep + 2;
  const octDelta = Math.floor(absStep / 7);
  const letterIdx = ((absStep % 7) + 7) % 7;
  return {
    octave: 4 + octDelta,
    letterIdx,
    key: `${4 + octDelta}_${letterIdx}`
  };
};

const getKeyAlterForLetter = (ks, letterIdx) => {
  if (!ks || !Array.isArray(ks.alteredSteps) || !ks.alteredSteps.includes(letterIdx)) {
    return 0;
  }
  if (ks.type === 'sharp') return 1;
  if (ks.type === 'flat') return -1;
  return 0;
};

const getNoteAlter = (midi, step) => {
  const { octave, letterIdx } = getStepLetterAndOctave(step);
  const naturalMidi = (octave + 1) * 12 + MAJOR_SCALE_INTERVALS[letterIdx];
  const diff = Math.round(Number(midi) - naturalMidi);
  if (diff >= 1) return 1;
  if (diff <= -1) return -1;
  return 0;
};

const alterToAccidentalName = (alter) => {
  if (alter > 0) return 'sharp';
  if (alter < 0) return 'flat';
  return 'natural';
};

const normalizeInput = (scoreInput = {}, options = {}) => {
  const src = scoreInput && typeof scoreInput === 'object' ? scoreInput : {};
  const opts = options && typeof options === 'object' ? options : {};
  const notes = Array.isArray(opts.notes)
    ? opts.notes
    : (Array.isArray(src.scoreNotes)
      ? src.scoreNotes
      : (Array.isArray(src.notes) ? src.notes : []));
  const ts = getTimeSignature(opts.timeSignature || src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const ks = resolveKeySignature(src, opts);
  const preferFlat = typeof opts.preferFlat === 'boolean'
    ? opts.preferFlat
    : (typeof src.preferFlat === 'boolean' ? src.preferFlat : ks.type === 'flat');
  const measureChords = normalizeMeasureChords(
    opts.measureChords !== undefined ? opts.measureChords : src.measureChords,
    ts.beats
  );
  const emptyBars = Math.max(
    1,
    Math.min(64, Math.round(toPositive(opts.emptyBars ?? src.emptyBars, DEFAULT_EMPTY_BARS)))
  );
  const isA4 = Boolean(opts.isA4 || opts.isPrint || opts.mode === 'a4' || opts.mode === 'print');
  const lineSpacing = toPositive(opts.lineSpacing, DEFAULT_LINE_SPACING);
  const scale = toPositive(opts.scale, lineSpacing / DEFAULT_LINE_SPACING);
  const showSolfege = opts.showSolfege !== undefined ? Boolean(opts.showSolfege) : Boolean(src.showSolfege);
  const showChords = opts.showChords !== undefined
    ? Boolean(opts.showChords)
    : (src.showChords !== undefined ? Boolean(src.showChords) : true);
  const chordCheckEnabled = opts.chordCheckEnabled !== undefined
    ? Boolean(opts.chordCheckEnabled)
    : (src.chordCheckEnabled !== undefined ? Boolean(src.chordCheckEnabled) : true);
  const labelMode = typeof opts.labelMode === 'string'
    ? opts.labelMode
    : (showSolfege ? 'solfege' : 'none');
  const showMeasureNumbers = opts.showMeasureNumbers === undefined ? 'system' : opts.showMeasureNumbers;
  const interactive = opts.interactive !== undefined ? Boolean(opts.interactive) : !isA4;
  const singleLine = Boolean(
    opts.layout === 'single' ||
    opts.singleLine === true ||
    opts.barsPerLine === 0 ||
    opts.barsPerLine === Infinity
  );
  const rawBarsPerLine = Number(opts.barsPerLine);
  const barsPerLine = singleLine
    ? Infinity
    : (Number.isInteger(rawBarsPerLine) && rawBarsPerLine > 0 ? rawBarsPerLine : DEFAULT_BARS_PER_LINE);

  return {
    notes,
    ts,
    ks,
    preferFlat,
    measureChords,
    emptyBars,
    isA4,
    lineSpacing,
    scale,
    staffHeight: lineSpacing * 4,
    systemWidth: toPositive(opts.systemWidth, DEFAULT_SYSTEM_WIDTH),
    barWidth: toPositive(opts.barWidth, DEFAULT_BAR_WIDTH) * scale,
    minBarWidth: toPositive(opts.minBarWidth, DEFAULT_MIN_BAR_WIDTH) * scale,
    leftMargin: toPositive(opts.leftMargin, DEFAULT_LEFT_MARGIN) * scale,
    rightMargin: toPositive(opts.rightMargin, DEFAULT_RIGHT_MARGIN) * scale,
    topPadding: toPositive(opts.topPadding, DEFAULT_TOP_PADDING) * scale,
    bottomPadding: toPositive(opts.bottomPadding, DEFAULT_BOTTOM_PADDING) * scale,
    systemGap: toPositive(opts.systemGap, DEFAULT_SYSTEM_GAP) * scale,
    singleLine,
    barsPerLine,
    interactive,
    showSolfege: labelMode !== 'none',
    labelMode,
    solfegeLabels: opts.solfegeLabels || null,
    showChords,
    chordCheckEnabled,
    useCommonSymbol: Boolean(opts.useCommonSymbol),
    showMeasureNumbers,
    hideFinalBarline: Boolean(opts.hideFinalBarline),
    color: typeof opts.color === 'string' && opts.color ? opts.color : DEFAULT_INK_COLOR,
    hollowFill: typeof opts.hollowFill === 'string' && opts.hollowFill ? opts.hollowFill : DEFAULT_HOLLOW_FILL,
    selectedNoteIdx: isA4 ? -1 : toInt(opts.selectedNoteIdx ?? src.selectedNoteIdx, -1),
    playingNoteIdx: isA4 ? -1 : toInt(opts.playingNoteIdx ?? src.playingNoteIdx, -1),
    playingBarIdx: isA4 ? -1 : toInt(opts.playingBarIdx ?? src.playingBarIdx, -1),
    playingSlotIdx: isA4 ? -1 : toInt(opts.playingSlotIdx ?? src.playingSlotIdx, -1),
    draggingNoteIdx: isA4 ? -1 : toInt(opts.draggingNoteIdx ?? src.draggingNoteIdx, -1),
    activeChordBarIdx: isA4
      ? -1
      : (opts.activeChordBarIdx !== undefined
        ? toInt(opts.activeChordBarIdx, -1)
        : (src.chordEditorOpen ? toInt(src.chordEditorBarIdx, -1) : -1)),
    activeChordSlotIdx: isA4
      ? -1
      : (opts.activeChordSlotIdx !== undefined
        ? toInt(opts.activeChordSlotIdx, -1)
        : (src.chordEditorOpen ? toInt(src.chordEditorSlotIdx, -1) : -1)),
    className: typeof opts.className === 'string' && opts.className.trim() ? opts.className.trim() : '',
    ariaLabel: typeof opts.ariaLabel === 'string' && opts.ariaLabel.trim() ? opts.ariaLabel.trim() : 'Musical staff'
  };
};

const annotateBarAccidentals = (bars, ks) => {
  bars.forEach((bar) => {
    const activeAlters = new Map();
    bar.slices.forEach((sl) => {
      if (sl.isRest || sl.isPaddingRest || !sl.note) {
        sl.step = 0;
        sl.accidental = null;
        return;
      }
      const preferFlat = Boolean(sl.note.preferFlat);
      const step = midiToStaffStep(sl.note.midi, preferFlat);
      const { letterIdx, key } = getStepLetterAndOctave(step);
      const alter = getNoteAlter(sl.note.midi, step);
      const prevAlter = activeAlters.has(key)
        ? activeAlters.get(key)
        : getKeyAlterForLetter(ks, letterIdx);
      const isInternalSplitContinuation = Boolean(sl.splitTieStop && !sl.isFirstSlice && sl.tickInBar > 0);
      if (alter !== prevAlter && !isInternalSplitContinuation) {
        sl.accidental = alterToAccidentalName(alter);
      } else {
        sl.accidental = null;
      }
      activeAlters.set(key, alter);
      sl.step = step;
    });
  });
};

const resolveBarlineTypes = (bars, hasNotes, hideFinalBarline) => {
  const total = bars.length;
  for (let i = 0; i < total; i += 1) {
    const bar = bars[i];
    const prev = i > 0 ? bars[i - 1] : null;
    const next = i + 1 < total ? bars[i + 1] : null;
    bar.leftRepeatPad = Boolean(bar.hasRepeatStart);
    bar.rightRepeatPad = Boolean(bar.hasRepeatEnd);
    bar.prevSharesRepeatBoth = Boolean(prev && prev.hasRepeatEnd && bar.hasRepeatStart);
    bar.nextSharesRepeatBoth = Boolean(next && bar.hasRepeatEnd && next.hasRepeatStart);
    if (bar.hasRepeatEnd) {
      bar.rightBarlineType = 'repeat-end';
    } else if (i === total - 1 && hasNotes && !hideFinalBarline) {
      bar.rightBarlineType = 'final';
    } else {
      bar.rightBarlineType = 'single';
    }
  }
};

const estimateBarMinWidth = (bar, cfg) => {
  const scale = cfg.scale;
  const basePad = 24 * scale;
  const repeatPad = (bar.leftRepeatPad ? DEFAULT_REPEAT_START_PAD * scale : 0)
    + (bar.rightRepeatPad ? DEFAULT_REPEAT_END_PAD * scale : 0);
  if (bar.slices.length === 0) {
    return Math.max(cfg.minBarWidth, basePad + repeatPad + cfg.ts.beats * 24 * scale);
  }
  let needed = 0;
  bar.slices.forEach((sl, idx) => {
    const accExtra = sl.accidental ? 11 * scale : 0;
    const dotExtra = sl.spec && sl.spec.dotted ? 7 * scale : 0;
    const flagExtra = sl.spec && sl.spec.flagCount > 0 ? 5 * scale : 0;
    const spacing = Math.max(19 * scale, (idx === 0 ? 18 : 22) * scale);
    needed += spacing + accExtra + dotExtra + flagExtra;
  });
  return Math.max(cfg.minBarWidth, basePad + repeatPad + needed);
};

const resolveLabelText = (sl, cfg) => {
  if (!cfg.showSolfege || sl.isRest || sl.isPaddingRest || !sl.note) return '';
  const info = formatNoteDisplay(sl.note.midi, Boolean(sl.note.preferFlat), cfg.solfegeLabels);
  if (cfg.labelMode === 'note') return info.name;
  if (cfg.labelMode === 'both') return `${info.solfege} (${info.noteName})`;
  return info.solfege;
};

const placeSlicesInBar = (bar, cfg) => {
  const scale = cfg.scale;
  const slices = bar.slices;
  const usableLeft = bar.contentStartX + 14 * scale;
  const usableRight = bar.contentEndX - 14 * scale;
  const usableWidth = Math.max(24 * scale, usableRight - usableLeft);
  const slotTicks = cfg.ts.ticksPerBar / cfg.ts.beats;
  const placements = [];

  if (slices.length === 0) {
    return placements;
  }

  const slotRange = Math.max(0, usableWidth - 16 * scale);
  const xPositions = slices.map((sl) => {
    const ratio = cfg.ts.ticksPerBar > 0 ? sl.tickInBar / cfg.ts.ticksPerBar : 0;
    let x = usableLeft + ratio * slotRange;
    if (sl.accidental && x < bar.contentStartX + 18 * scale) {
      x = bar.contentStartX + 18 * scale;
    }
    return x;
  });

  for (let i = 1; i < xPositions.length; i += 1) {
    const prev = slices[i - 1];
    const cur = slices[i];
    const prevExtra = (prev.spec && prev.spec.dotted ? 5 : 0) + (prev.spec && prev.spec.flagCount > 0 ? 3 : 0);
    const curExtra = cur.accidental ? 11 : 0;
    const minGap = (18 + prevExtra + curExtra) * scale;
    if (xPositions[i] < xPositions[i - 1] + minGap) {
      xPositions[i] = xPositions[i - 1] + minGap;
    }
  }

  const maxAllowedX = usableRight;
  const lastX = xPositions[xPositions.length - 1];
  if (lastX > maxAllowedX && xPositions.length > 1) {
    const firstX = Math.max(bar.contentStartX + (slices[0].accidental ? 16 : 11) * scale, Math.min(xPositions[0], maxAllowedX - 12 * scale));
    const availableSpan = Math.max(12 * scale, maxAllowedX - firstX);
    const currentSpan = Math.max(1, lastX - xPositions[0]);
    for (let i = 0; i < xPositions.length; i += 1) {
      xPositions[i] = firstX + ((xPositions[i] - xPositions[0]) / currentSpan) * availableSpan;
    }
  } else if (lastX > maxAllowedX) {
    xPositions[0] = (bar.contentStartX + bar.contentEndX) * 0.5;
  }

  slices.forEach((sl, idx) => {
    const noteX = xPositions[idx];
    const noteY = sl.isRest
      ? staffStepToY(4, bar.staffBottomY, cfg.lineSpacing)
      : staffStepToY(sl.step, bar.staffBottomY, cfg.lineSpacing);
    const stemInfo = sl.isRest
      ? null
      : getNoteStemInfo(sl.step, noteX, bar.staffBottomY, {
        lineSpacing: cfg.lineSpacing,
        scale,
        flagCount: sl.spec ? sl.spec.flagCount : 0
      });
    const slotIdx = Math.min(cfg.ts.beats - 1, Math.floor(sl.tickInBar / slotTicks));
    placements.push({
      ...sl,
      systemIdx: bar.systemIdx,
      slotIdx,
      midi: sl.isRest ? -1 : sl.note.midi,
      noteX,
      noteY,
      stemInfo,
      staffBottomY: bar.staffBottomY,
      lineSpacing: cfg.lineSpacing,
      solfegeText: resolveLabelText(sl, cfg),
      isClash: false,
      isSelected: false,
      isPlaying: false,
      isDragging: false
    });
  });

  return placements;
};

const computeBarSlotX = (bar, slotIdx, cfg) => {
  const scale = cfg.scale;
  const slotTicks = cfg.ts.ticksPerBar / cfg.ts.beats;
  const targetTick = slotIdx * slotTicks;
  const exactSlice = bar.placedSlices.find((sl) => Math.abs(sl.tickInBar - targetTick) < 0.5);
  if (exactSlice) {
    return exactSlice.noteX;
  }
  const usableLeft = bar.contentStartX + 14 * scale;
  const usableRight = bar.contentEndX - 14 * scale;
  const slotRange = Math.max(12 * scale, usableRight - usableLeft - 14 * scale);
  return usableLeft + (slotIdx / cfg.ts.beats) * slotRange;
};

const computeTies = (allPlacedSlices, barMap, systemMap, cfg) => {
  const scale = cfg.scale;
  const ties = [];
  const headInset = (NOTE_HEAD_RX + 1.2) * scale;

  for (let i = 0; i < allPlacedSlices.length; i += 1) {
    const src = allPlacedSlices[i];
    if (src.isRest || src.isPaddingRest || !src.note) continue;

    if (src.tieStart) {
      let target = null;
      for (let j = i + 1; j < allPlacedSlices.length; j += 1) {
        const candidate = allPlacedSlices[j];
        if (candidate.isRest || candidate.isPaddingRest || !candidate.note) continue;
        if (src.splitTieStart && candidate.noteIdx === src.noteIdx) {
          target = candidate;
          break;
        }
        if (src.explicitTieStart && candidate.noteIdx === src.noteIdx + 1 && candidate.midi === src.midi) {
          target = candidate;
          break;
        }
        if (candidate.noteIdx > src.noteIdx + 1) break;
      }

      if (!target) continue;

      const srcStemDown = src.stemInfo ? src.stemInfo.stemDown : src.step >= 4;
      const dstStemDown = target.stemInfo ? target.stemInfo.stemDown : target.step >= 4;
      const curveUp = srcStemDown && dstStemDown
        ? true
        : (!srcStemDown && !dstStemDown ? false : src.step >= 4);
      const yOffset = (curveUp ? -1 : 1) * 6.8 * scale;
      const y1 = src.noteY + yOffset;
      const y2 = target.noteY + yOffset;
      const isPlaying = Boolean(
        cfg.playingNoteIdx >= 0 &&
        (cfg.playingNoteIdx === src.noteIdx || cfg.playingNoteIdx === target.noteIdx)
      );

      if (src.systemIdx === target.systemIdx) {
        const x1 = src.noteX + headInset;
        const x2 = Math.max(x1 + 10 * scale, target.noteX - headInset);
        ties.push({
          noteIdx: target.noteIdx,
          dataTieFrom: src.noteIdx,
          barIdx: src.barIdx,
          targetBarIdx: target.barIdx,
          systemIdx: src.systemIdx,
          targetSystemIdx: target.systemIdx,
          crossSystem: false,
          isDangling: false,
          isPlaying,
          curveUp,
          segments: [{ systemIdx: src.systemIdx, x1, y1, x2, y2 }]
        });
      } else {
        const srcSys = systemMap.get(src.systemIdx);
        const dstBar = barMap.get(target.barIdx);
        const x1 = src.noteX + headInset;
        const x1End = srcSys ? Math.max(x1 + 14 * scale, srcSys.endX - 4 * scale) : x1 + 22 * scale;
        const x2End = target.noteX - headInset;
        const x2Start = dstBar ? Math.min(x2End - 14 * scale, dstBar.contentStartX - 6 * scale) : x2End - 22 * scale;
        ties.push({
          noteIdx: target.noteIdx,
          dataTieFrom: src.noteIdx,
          barIdx: src.barIdx,
          targetBarIdx: target.barIdx,
          systemIdx: src.systemIdx,
          targetSystemIdx: target.systemIdx,
          crossSystem: true,
          isDangling: false,
          isPlaying,
          curveUp,
          segments: [
            { systemIdx: src.systemIdx, x1, y1, x2: x1End, y2: y1 },
            { systemIdx: target.systemIdx, x1: x2Start, y1: y2, x2: x2End, y2 }
          ]
        });
      }
      continue;
    }

    if (src.isLastSlice && src.note.tieToNext && !src.tieStart) {
      const srcStemDown = src.stemInfo ? src.stemInfo.stemDown : src.step >= 4;
      const curveUp = srcStemDown;
      const y1 = src.noteY + (curveUp ? -1 : 1) * 6.8 * scale;
      const srcBar = barMap.get(src.barIdx);
      const x1 = src.noteX + headInset;
      const x2 = srcBar ? Math.min(srcBar.endX - 4 * scale, x1 + 20 * scale) : x1 + 20 * scale;
      ties.push({
        noteIdx: src.noteIdx,
        dataTieFrom: src.noteIdx,
        barIdx: src.barIdx,
        targetBarIdx: src.barIdx,
        systemIdx: src.systemIdx,
        targetSystemIdx: src.systemIdx,
        crossSystem: false,
        isDangling: true,
        isPlaying: cfg.playingNoteIdx === src.noteIdx,
        curveUp,
        segments: [{ systemIdx: src.systemIdx, x1, y1, x2: Math.max(x1 + 10 * scale, x2), y2: y1 }]
      });
    }
  }

  return ties;
};

const computeTripletBrackets = (bars, cfg) => {
  const scale = cfg.scale;
  const groups = [];
  bars.forEach((bar) => {
    if (!bar.placedSlices || bar.placedSlices.length === 0) return;
    const barGroups = findTripletGroups(bar.placedSlices, { allowMixedDurations: true });
    barGroups.forEach((group) => {
      if (!group || group.count < 2) return;
      const items = group.items.filter(Boolean);
      if (items.length < 2) return;
      const first = items[0];
      const last = items[items.length - 1];
      let highestY = bar.staffTopY;
      items.forEach((sl) => {
        const top = sl.stemInfo
          ? Math.min(sl.noteY - 6 * scale, sl.stemInfo.stemTipY)
          : sl.noteY - 12 * scale;
        if (top < highestY) highestY = top;
      });
      groups.push({
        systemIdx: bar.systemIdx,
        barIdx: bar.barIdx,
        x1: first.noteX - 6 * scale,
        x2: last.noteX + 6 * scale,
        y: Math.min(bar.staffTopY - 10 * scale, highestY - 8 * scale),
        above: true,
        count: group.count,
        isComplete: group.isComplete,
        label: '3'
      });
    });
  });
  return groups;
};

export function yToStaffStep(y, staffBottomY, lineSpacing = DEFAULT_LINE_SPACING) {
  const spacing = toPositive(lineSpacing, DEFAULT_LINE_SPACING);
  const numericY = Number(y);
  const baseBottom = Number(staffBottomY);
  if (!Number.isFinite(numericY) || !Number.isFinite(baseBottom)) return 0;
  return Math.round((baseBottom - numericY) / (spacing * 0.5));
}

export function findSlotAtStaffX(layout, barIdx, x) {
  if (!layout || !Array.isArray(layout.bars)) return null;
  const bar = layout.bars.find((item) => item.barIdx === barIdx);
  if (!bar) return null;
  const numericX = Number(x);
  const clampedX = Number.isFinite(numericX) ? numericX : bar.contentStartX;
  const ratio = bar.contentWidth > 0
    ? Math.max(0, Math.min(0.9999, (clampedX - bar.contentStartX) / bar.contentWidth))
    : 0;
  const slotIdx = Math.min(layout.ts.beats - 1, Math.floor(ratio * layout.ts.beats));
  return {
    barIdx: bar.barIdx,
    slotIdx,
    staffBottomY: bar.staffBottomY,
    lineSpacing: bar.lineSpacing
  };
}

export function computeStaffLayout(scoreInput = {}, options = {}) {
  const cfg = normalizeInput(scoreInput, options);
  const hasNotes = cfg.notes.length > 0;
  const built = buildMeasures(cfg.notes, cfg.ts.id, {
    minBars: Math.max(cfg.emptyBars, 1),
    measureChords: cfg.measureChords,
    includeChordBars: true,
    padRests: false
  });
  const bars = built.bars;
  const clashInfo = cfg.chordCheckEnabled && hasNotes
    ? checkMeasureChords(cfg.notes, cfg.measureChords, cfg.ts.id)
    : {
      hasClashes: false,
      clashCount: 0,
      clashNoteIndices: [],
      clashNoteSet: new Set(),
      clashBarIndices: [],
      clashBarSet: new Set(),
      clashSlotKeys: new Set(),
      clashByNote: {},
      clashSlots: [],
      clashes: []
    };

  annotateBarAccidentals(bars, cfg.ks);
  resolveBarlineTypes(bars, hasNotes, cfg.hideFinalBarline);

  const keySigWidth = getKeySignatureWidth(cfg.ks, {
    lineSpacing: cfg.lineSpacing,
    scale: cfg.scale
  });
  const clefWidth = DEFAULT_CLEF_WIDTH * cfg.scale;
  const timeSigWidth = DEFAULT_TIME_SIG_WIDTH * cfg.scale;

  const barMinWidths = bars.map((bar) => estimateBarMinWidth(bar, cfg));
  const systemGroups = [];
  if (cfg.singleLine) {
    systemGroups.push(bars.slice());
  } else {
    for (let i = 0; i < bars.length; i += cfg.barsPerLine) {
      systemGroups.push(bars.slice(i, i + cfg.barsPerLine));
    }
  }

  let svgWidth = cfg.systemWidth;
  if (cfg.singleLine) {
    const headerW = clefWidth + keySigWidth + timeSigWidth + 10 * cfg.scale;
    const totalBarsW = barMinWidths.reduce((sum, w) => sum + Math.max(cfg.barWidth, w), 0);
    svgWidth = Math.max(
      cfg.systemWidth * 0.65,
      cfg.leftMargin + headerW + totalBarsW + cfg.rightMargin
    );
  }

  const systems = [];
  const placedBars = [];
  const barMap = new Map();
  const systemMap = new Map();
  const allPlacedSlices = [];
  const notePositions = {};

  let cursorY = cfg.topPadding;

  systemGroups.forEach((groupBars, systemIdx) => {
    const isFirstSystem = systemIdx === 0;
    const headerWidth = clefWidth + keySigWidth + (isFirstSystem ? timeSigWidth : 0) + 10 * cfg.scale;
    const startX = cfg.leftMargin;
    const endX = svgWidth - cfg.rightMargin;
    const barsAreaWidth = Math.max(120 * cfg.scale, endX - startX - headerWidth);

    const minSum = groupBars.reduce((sum, bar) => sum + barMinWidths[bar.barIdx], 0);
    const allocatedWidths = groupBars.map((bar) => {
      const base = cfg.singleLine ? Math.max(cfg.barWidth, barMinWidths[bar.barIdx]) : barMinWidths[bar.barIdx];
      if (cfg.singleLine) return base;
      if (minSum <= 0) return barsAreaWidth / groupBars.length;
      return (base / minSum) * barsAreaWidth;
    });

    if (systemIdx > 0) {
      cursorY += cfg.systemGap;
    }

    const staffTopY = cursorY;
    const staffBottomY = staffTopY + cfg.staffHeight;
    const clefX = startX + 20 * cfg.scale;
    const keySigX = startX + clefWidth + 2 * cfg.scale;
    const timeSigX = isFirstSystem ? keySigX + keySigWidth + 14 * cfg.scale : -1;
    const contentStartX = startX + headerWidth;

    const systemObj = {
      systemIdx,
      startX,
      endX,
      staffTopY,
      staffBottomY,
      clefX,
      keySigX,
      timeSigX,
      showTimeSig: isFirstSystem,
      contentStartX,
      barIndices: groupBars.map((b) => b.barIdx),
      bars: [],
      chordY: staffTopY - 22 * cfg.scale,
      solfegeY: staffBottomY + 26 * cfg.scale,
      measureNumY: staffTopY - 8 * cfg.scale
    };

    let barX = contentStartX;
    let highestY = staffTopY - 12 * cfg.scale;
    let lowestY = staffBottomY + 14 * cfg.scale;

    groupBars.forEach((bar, posInSystem) => {
      const width = allocatedWidths[posInSystem];
      const barEndX = barX + width;
      const leftPad = (bar.leftRepeatPad ? DEFAULT_REPEAT_START_PAD * cfg.scale : 0) + 4 * cfg.scale;
      const rightPad = (bar.rightRepeatPad ? DEFAULT_REPEAT_END_PAD * cfg.scale : 0) + 4 * cfg.scale;
      const barObj = {
        ...bar,
        systemIdx,
        posInSystem,
        x: barX,
        endX: barEndX,
        width,
        contentStartX: barX + leftPad,
        contentEndX: barEndX - rightPad,
        contentWidth: Math.max(24 * cfg.scale, width - leftPad - rightPad),
        staffTopY,
        staffBottomY,
        lineSpacing: cfg.lineSpacing,
        slotTicks: cfg.ts.ticksPerBar / cfg.ts.beats,
        placedSlices: [],
        chordLabels: []
      };

      const placed = placeSlicesInBar(barObj, cfg);
      placed.forEach((sl) => {
        sl.isSelected = cfg.selectedNoteIdx >= 0 && sl.noteIdx === cfg.selectedNoteIdx;
        sl.isPlaying = cfg.playingNoteIdx >= 0 && sl.noteIdx === cfg.playingNoteIdx;
        sl.isDragging = cfg.draggingNoteIdx >= 0 && sl.noteIdx === cfg.draggingNoteIdx;
        sl.isClash = Boolean(!sl.isRest && cfg.chordCheckEnabled && clashInfo.clashNoteSet.has(sl.noteIdx));
        if (sl.noteIdx >= 0 && !notePositions[sl.noteIdx]) {
          notePositions[sl.noteIdx] = sl;
        }
        const topBound = sl.stemInfo
          ? Math.min(sl.noteY - 10 * cfg.scale, sl.stemInfo.stemTipY - 4 * cfg.scale)
          : sl.noteY - 14 * cfg.scale;
        const botBound = sl.stemInfo
          ? Math.max(sl.noteY + 10 * cfg.scale, sl.stemInfo.stemTipY + 4 * cfg.scale)
          : sl.noteY + 14 * cfg.scale;
        if (topBound < highestY) highestY = topBound;
        if (botBound > lowestY) lowestY = botBound;
        allPlacedSlices.push(sl);
      });

      barObj.placedSlices = placed;

      if (cfg.showChords && Array.isArray(barObj.chords)) {
        barObj.chords.forEach((symbol, slotIdx) => {
          if (!symbol) return;
          const x = computeBarSlotX(barObj, slotIdx, cfg);
          const isActive = cfg.activeChordBarIdx === barObj.barIdx && cfg.activeChordSlotIdx === slotIdx;
          const isPlaying = cfg.playingBarIdx === barObj.barIdx && cfg.playingSlotIdx === slotIdx;
          const isClash = cfg.chordCheckEnabled && clashInfo.clashSlotKeys.has(`${barObj.barIdx}:${slotIdx}`);
          barObj.chordLabels.push({
            barIdx: barObj.barIdx,
            slotIdx,
            symbol,
            x,
            isActive,
            isPlaying,
            isClash
          });
        });
      }

      barX = barEndX;
      placedBars.push(barObj);
      systemObj.bars.push(barObj);
      barMap.set(barObj.barIdx, barObj);
    });

    systemObj.highestY = highestY;
    systemObj.lowestY = lowestY;
    systemMap.set(systemIdx, systemObj);
    systems.push(systemObj);
    cursorY = staffBottomY + Math.max(cfg.bottomPadding, lowestY - staffBottomY + (cfg.showSolfege ? 20 * cfg.scale : 8 * cfg.scale));
  });

  const ties = computeTies(allPlacedSlices, barMap, systemMap, cfg);
  const tripletGroups = computeTripletBrackets(placedBars, cfg);

  systems.forEach((sys) => {
    let topPeak = sys.highestY;
    tripletGroups.forEach((tg) => {
      if (tg.systemIdx === sys.systemIdx && tg.y - 8 * cfg.scale < topPeak) {
        topPeak = tg.y - 8 * cfg.scale;
      }
    });
    ties.forEach((tie) => {
      tie.segments.forEach((seg) => {
        if (seg.systemIdx === sys.systemIdx && tie.curveUp) {
          const arcTop = Math.min(seg.y1, seg.y2) - 12 * cfg.scale;
          if (arcTop < topPeak) topPeak = arcTop;
        }
      });
    });
    sys.chordY = Math.min(sys.staffTopY - 22 * cfg.scale, topPeak - 10 * cfg.scale);
    sys.measureNumY = Math.min(sys.staffTopY - 8 * cfg.scale, topPeak - 2 * cfg.scale);
    sys.solfegeY = Math.max(sys.staffBottomY + 24 * cfg.scale, sys.lowestY + 13 * cfg.scale);
  });

  let minTopShift = 0;
  systems.forEach((sys) => {
    const neededTop = cfg.showChords ? sys.chordY - 14 * cfg.scale : sys.measureNumY - 10 * cfg.scale;
    if (neededTop < 6 * cfg.scale && 6 * cfg.scale - neededTop > minTopShift) {
      minTopShift = 6 * cfg.scale - neededTop;
    }
  });

  if (minTopShift > 0) {
    systems.forEach((sys) => {
      sys.staffTopY += minTopShift;
      sys.staffBottomY += minTopShift;
      sys.chordY += minTopShift;
      sys.measureNumY += minTopShift;
      sys.solfegeY += minTopShift;
      sys.highestY += minTopShift;
      sys.lowestY += minTopShift;
      sys.bars.forEach((bar) => {
        bar.staffTopY += minTopShift;
        bar.staffBottomY += minTopShift;
        bar.placedSlices.forEach((sl) => {
          sl.noteY += minTopShift;
          sl.staffBottomY += minTopShift;
          if (sl.stemInfo) {
            sl.stemInfo = {
              ...sl.stemInfo,
              noteY: sl.stemInfo.noteY + minTopShift,
              stemStartY: sl.stemInfo.stemStartY + minTopShift,
              stemTipY: sl.stemInfo.stemTipY + minTopShift,
              tieAnchorY: sl.stemInfo.tieAnchorY + minTopShift
            };
          }
        });
      });
    });
    ties.forEach((tie) => {
      tie.segments.forEach((seg) => {
        seg.y1 += minTopShift;
        seg.y2 += minTopShift;
      });
    });
    tripletGroups.forEach((tg) => {
      tg.y += minTopShift;
    });
    cursorY += minTopShift;
  }

  const svgHeight = Math.max(
    118 * cfg.scale,
    Math.ceil(cursorY + (cfg.showSolfege ? 12 * cfg.scale : 6 * cfg.scale))
  );

  return {
    cfg,
    ts: cfg.ts,
    ks: cfg.ks,
    preferFlat: cfg.preferFlat,
    width: Math.ceil(svgWidth),
    height: Math.ceil(svgHeight),
    lineSpacing: cfg.lineSpacing,
    scale: cfg.scale,
    barCount: placedBars.length,
    barsPerLine: cfg.barsPerLine,
    singleLine: cfg.singleLine,
    systems,
    bars: placedBars,
    placedSlices: allPlacedSlices,
    notePositions,
    ties,
    tripletGroups,
    clashInfo
  };
}

const renderStaffLines = (sys, lineSpacing) => {
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    const y = sys.staffTopY + i * lineSpacing;
    out += `<line class="staff-line" x1="${fmt(sys.startX)}" y1="${fmt(y)}" x2="${fmt(sys.endX)}" y2="${fmt(y)}"/>`;
  }
  return out;
};

const renderNoteGroup = (sl, cfg) => {
  const scale = cfg.scale;
  const cls = ['score-note-group'];
  if (sl.isRest) cls.push('is-rest');
  if (sl.isSelected) cls.push('is-selected');
  if (sl.isPlaying) cls.push('is-playing');
  if (sl.isDragging) cls.push('is-dragging');
  if (sl.isClash) cls.push('is-clash');

  const hitW = Math.max(24 * scale, sl.accidental ? 30 * scale : 24 * scale);
  const hitLeft = sl.noteX - (sl.accidental ? hitW * 0.62 : hitW * 0.5);
  const hitTop = Math.min(sl.staffBottomY - cfg.lineSpacing * 4 - 8 * scale, sl.noteY - 18 * scale);
  const hitBottom = Math.max(sl.staffBottomY + 8 * scale, sl.noteY + 18 * scale);
  const hitH = Math.max(36 * scale, hitBottom - hitTop);

  const boxW = 20 * scale;
  const boxTop = sl.stemInfo
    ? Math.min(sl.noteY - 8 * scale, sl.stemInfo.stemTipY - 4 * scale)
    : sl.noteY - 12 * scale;
  const boxBot = sl.stemInfo
    ? Math.max(sl.noteY + 8 * scale, sl.stemInfo.stemTipY + 4 * scale)
    : sl.noteY + 12 * scale;
  const boxH = Math.max(22 * scale, boxBot - boxTop);

  const glyph = renderNoteGlyphSvg(sl.spec, sl.noteX, sl.staffBottomY, {
    lineSpacing: cfg.lineSpacing,
    scale,
    color: cfg.color,
    hollowFill: cfg.hollowFill,
    isRest: sl.isRest,
    dotted: Boolean(sl.spec && sl.spec.dotted),
    step: sl.step,
    accidental: sl.accidental
  });

  const attrs = [
    `class="${esc(cls.join(' '))}"`,
    `data-note-idx="${sl.noteIdx}"`,
    `data-bar-idx="${sl.barIdx}"`,
    `data-slot-idx="${sl.slotIdx}"`,
    `data-slice-idx="${sl.sliceIdx}"`,
    `data-midi="${sl.isRest ? '' : sl.midi}"`,
    `data-is-rest="${sl.isRest ? 'true' : 'false'}"`,
    `data-prefer-flat="${sl.note && sl.note.preferFlat ? 'true' : 'false'}"`,
    `data-step="${sl.step}"`,
    `data-note-x="${fmt(sl.noteX)}"`,
    `data-note-y="${fmt(sl.noteY)}"`,
    `data-staff-bottom-y="${fmt(sl.staffBottomY)}"`,
    `data-line-spacing="${fmt(cfg.lineSpacing)}"`
  ];

  return `<g ${attrs.join(' ')}>`
    + `<rect class="note-hit-area" x="${fmt(hitLeft)}" y="${fmt(hitTop)}" width="${fmt(hitW)}" height="${fmt(hitH)}" rx="4"/>`
    + `<rect class="note-selection-box" x="${fmt(sl.noteX - boxW * 0.5)}" y="${fmt(boxTop)}" width="${fmt(boxW)}" height="${fmt(boxH)}" rx="5"/>`
    + glyph
    + `</g>`;
};

export function buildStaffSvgMarkup(scoreInput = {}, options = {}) {
  const layout = computeStaffLayout(scoreInput, options);
  const { cfg, width, height, systems, ties, tripletGroups } = layout;
  const scale = cfg.scale;
  const svgClasses = ['staff-svg'];
  if (cfg.isA4) svgClasses.push('staff-svg-a4');
  if (cfg.className) svgClasses.push(cfg.className);
  const sizeAttrs = cfg.isA4
    ? `viewBox="0 0 ${width} ${height}" width="100%"`
    : `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"`;

  let body = '';

  systems.forEach((sys) => {
    sys.bars.forEach((bar) => {
      if (bar.barIdx === cfg.activeChordBarIdx || bar.barIdx === cfg.playingBarIdx) {
        const hlCls = bar.barIdx === cfg.playingBarIdx
          ? 'staff-bar-highlight is-active'
          : 'staff-bar-highlight';
        body += `<rect class="${hlCls}" data-bar-idx="${bar.barIdx}" x="${fmt(bar.x)}" y="${fmt(bar.staffTopY - 4 * scale)}" width="${fmt(bar.width)}" height="${fmt(cfg.staffHeight + 8 * scale)}" rx="3"/>`;
      } else if (cfg.interactive) {
        body += `<rect class="staff-bar-highlight" data-bar-idx="${bar.barIdx}" x="${fmt(bar.x)}" y="${fmt(bar.staffTopY - 4 * scale)}" width="${fmt(bar.width)}" height="${fmt(cfg.staffHeight + 8 * scale)}" rx="3" opacity="0"/>`;
      }
      if (cfg.interactive) {
        body += `<rect class="staff-tap-zone" data-bar-idx="${bar.barIdx}" data-system-idx="${sys.systemIdx}" data-bar-start-x="${fmt(bar.contentStartX)}" data-bar-width="${fmt(bar.contentWidth)}" data-staff-bottom-y="${fmt(bar.staffBottomY)}" data-line-spacing="${fmt(cfg.lineSpacing)}" x="${fmt(bar.x)}" y="${fmt(bar.staffTopY - 22 * scale)}" width="${fmt(bar.width)}" height="${fmt(cfg.staffHeight + 44 * scale)}" fill="transparent"/>`;
      }
    });

    body += renderStaffLines(sys, cfg.lineSpacing);
    body += renderBarlineSvg(sys.startX, sys.staffTopY, sys.staffBottomY, {
      type: 'single',
      color: cfg.color
    });
    body += renderTrebleClefSvg(sys.clefX, sys.staffBottomY, {
      lineSpacing: cfg.lineSpacing,
      scale,
      color: cfg.color
    });
    body += renderKeySignatureSvg(cfg.ks, sys.keySigX, sys.staffBottomY, {
      lineSpacing: cfg.lineSpacing,
      scale,
      color: cfg.color
    });
    if (sys.showTimeSig) {
      body += renderTimeSignatureSvg(cfg.ts, sys.timeSigX, sys.staffBottomY, {
        lineSpacing: cfg.lineSpacing,
        scale,
        color: cfg.color,
        useCommonSymbol: cfg.useCommonSymbol
      });
    }

    sys.bars.forEach((bar) => {
      if (cfg.showMeasureNumbers === 'all' || (cfg.showMeasureNumbers !== false && bar.posInSystem === 0)) {
        body += `<text x="${fmt(bar.x + 3 * scale)}" y="${fmt(sys.measureNumY)}" font-family="'Inter', sans-serif" font-size="${fmt(9.5 * scale)}" font-weight="700" fill="#64748b" aria-hidden="true">${bar.barIdx + 1}</text>`;
      }

      if (bar.prevSharesRepeatBoth) {
        body += renderBarlineSvg(bar.x, bar.staffTopY, bar.staffBottomY, {
          type: 'repeat-both',
          color: cfg.color
        });
      } else if (bar.hasRepeatStart) {
        body += renderBarlineSvg(bar.x, bar.staffTopY, bar.staffBottomY, {
          type: 'repeat-start',
          color: cfg.color
        });
      }

      if (!bar.nextSharesRepeatBoth) {
        body += renderBarlineSvg(bar.endX, bar.staffTopY, bar.staffBottomY, {
          type: bar.rightBarlineType,
          color: cfg.color
        });
      }

      if (cfg.showChords && bar.chordLabels.length > 0) {
        bar.chordLabels.forEach((cl) => {
          const cCls = ['staff-chord-label'];
          if (cl.isActive) cCls.push('is-active');
          if (cl.isPlaying) cCls.push('is-playing');
          if (cl.isClash) cCls.push('is-clash');
          body += `<text class="${esc(cCls.join(' '))}" data-bar-idx="${cl.barIdx}" data-slot-idx="${cl.slotIdx}" x="${fmt(cl.x)}" y="${fmt(sys.chordY)}" text-anchor="middle" font-family="'Inter', sans-serif" font-size="${fmt(13 * scale)}" font-weight="800">${esc(cl.symbol)}</text>`;
        });
      }

      bar.placedSlices.forEach((sl) => {
        body += renderNoteGroup(sl, cfg);
        if (sl.solfegeText) {
          body += `<text x="${fmt(sl.noteX)}" y="${fmt(sys.solfegeY)}" text-anchor="middle" font-family="'Inter', sans-serif" font-size="${fmt(9.5 * scale)}" font-weight="700" fill="#475569" pointer-events="none">${esc(sl.solfegeText)}</text>`;
        }
      });
    });
  });

  ties.forEach((tie) => {
    tie.segments.forEach((seg) => {
      body += renderTieCurveSvg(seg.x1, seg.y1, seg.x2, seg.y2, {
        curveUp: tie.curveUp,
        isPlaying: tie.isPlaying,
        dataNoteIdx: tie.noteIdx,
        dataTieFrom: tie.dataTieFrom
      });
    });
  });

  tripletGroups.forEach((tg) => {
    body += renderTripletBracketSvg(tg.x1, tg.x2, tg.y, {
      above: tg.above,
      label: tg.label
    });
  });

  const svgAttrs = [
    `class="${esc(svgClasses.join(' '))}"`,
    'xmlns="http://www.w3.org/2000/svg"',
    sizeAttrs,
    `role="img"`,
    `aria-label="${esc(cfg.ariaLabel)}"`,
    `data-line-spacing="${fmt(cfg.lineSpacing)}"`,
    `data-bar-count="${layout.barCount}"`,
    `data-time-signature="${esc(cfg.ts.id)}"`,
    `data-key-semitones="${cfg.ks.index}"`,
    `data-prefer-flat="${cfg.preferFlat ? 'true' : 'false'}"`,
    `data-svg-width="${width}"`,
    `data-svg-height="${height}"`
  ];

  return `<svg ${svgAttrs.join(' ')}>${body}</svg>`;
}

export function renderStaffSvg(containerEl, scoreInput = {}, options = {}) {
  const layout = computeStaffLayout(scoreInput, options);
  const markup = buildStaffSvgMarkup(scoreInput, options);
  let svgEl = null;
  if (containerEl && typeof containerEl.innerHTML === 'string') {
    containerEl.innerHTML = markup;
    svgEl = typeof containerEl.querySelector === 'function'
      ? containerEl.querySelector('svg.staff-svg')
      : null;
  }
  return { svgEl, layout, markup };
}

export default buildStaffSvgMarkup;
