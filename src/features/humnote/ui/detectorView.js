import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_NOISE_GATE_DB,
  DEFAULT_SCALE_MODE,
  DEFAULT_TIME_SIGNATURE,
  MAX_RECORDING_SECONDS,
  MAX_TITLE_LENGTH,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB
} from '../../../shared/core/constants.js';
import {
  TIME_SIGNATURES,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { escapeAttr, escapeHtml } from '../../../shared/ui/domHelpers.js';
import { getIcon } from '../../../shared/ui/icons.js';
import { getChordCatalogForPicker } from '../data/chordCatalog.js';
import { renderButtonGlyph } from '../render/glyphs.js';
import {
  DURATION_TYPE_MAP,
  SELECTABLE_BASE_DURATIONS
} from '../score/noteModel.js';
import { ko } from '../i18n/ko.js';

const METER_MIN_DB = -72;
const METER_MAX_DB = 0;

const CAPTURE_OPTION_KEYS = Object.freeze([
  'useCountIn',
  'useFixedMetronome',
  'autoRestEnabled',
  'autoDetectKey',
  'autoSuggestChords'
]);

const DISPLAY_OPTION_KEYS = Object.freeze([
  'showSolfege',
  'showChords',
  'chordCheckEnabled',
  'accompanimentEnabled',
  'repeatEnabled'
]);

const EXPORT_ACTIONS = Object.freeze([
  Object.freeze({ id: 'a4', labelKey: 'exportA4Btn', icon: 'expand' }),
  Object.freeze({ id: 'jpg', labelKey: 'exportJpgBtn', icon: 'download' }),
  Object.freeze({ id: 'png', labelKey: 'exportPngBtn', icon: 'download' }),
  Object.freeze({ id: 'svg', labelKey: 'exportSvgBtn', icon: 'download' }),
  Object.freeze({ id: 'midi', labelKey: 'exportMidiBtn', icon: 'play' }),
  Object.freeze({ id: 'musicxml', labelKey: 'exportMusicXmlBtn', icon: 'xml' }),
  Object.freeze({ id: 'json', labelKey: 'exportJsonBtn', icon: 'save' }),
  Object.freeze({ id: 'share', labelKey: 'shareBtn', icon: 'share' }),
  Object.freeze({ id: 'print', labelKey: 'printBtn', icon: 'expand' })
]);

const LCD_STATE_CLASSES = Object.freeze([
  'is-recording',
  'is-count-in',
  'is-analyzing',
  'is-locked'
]);

const STATUS_PILL_CLASSES = Object.freeze([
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

const SLOT_GRID_CLASSES = Object.freeze({
  1: 'grid grid-cols-1 gap-1.5',
  2: 'grid grid-cols-2 gap-1.5',
  3: 'grid grid-cols-3 gap-1.5',
  4: 'grid grid-cols-4 gap-1.5',
  5: 'grid grid-cols-5 gap-1.5',
  6: 'grid grid-cols-3 sm:grid-cols-6 gap-1.5',
  7: 'grid grid-cols-4 sm:grid-cols-7 gap-1.5',
  9: 'grid grid-cols-3 gap-1.5',
  12: 'grid grid-cols-3 sm:grid-cols-4 gap-1.5'
});

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const clampInt = (value, min, max, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return clampNumber(Math.round(numeric), min, max);
};

const toNonNegativeInt = (value, fallback = 0) => {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const toDbPercent = (db) => {
  const numeric = Number(db);
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(
    clampNumber(((numeric - METER_MIN_DB) / (METER_MAX_DB - METER_MIN_DB)) * 100, 0, 100) * 10
  ) / 10;
};

const normalizeDict = (dict) => {
  const src = dict && typeof dict === 'object' ? dict : {};
  return {
    ...ko,
    ...src,
    status: { ...ko.status, ...(src.status && typeof src.status === 'object' ? src.status : {}) },
    lcd: { ...ko.lcd, ...(src.lcd && typeof src.lcd === 'object' ? src.lcd : {}) },
    transport: { ...ko.transport, ...(src.transport && typeof src.transport === 'object' ? src.transport : {}) },
    scoreHeader: { ...ko.scoreHeader, ...(src.scoreHeader && typeof src.scoreHeader === 'object' ? src.scoreHeader : {}) },
    scaleModes: { ...ko.scaleModes, ...(src.scaleModes && typeof src.scaleModes === 'object' ? src.scaleModes : {}) },
    staff: { ...ko.staff, ...(src.staff && typeof src.staff === 'object' ? src.staff : {}) },
    editDeck: {
      ...ko.editDeck,
      ...(src.editDeck && typeof src.editDeck === 'object' ? src.editDeck : {}),
      durations: {
        ...ko.editDeck.durations,
        ...(src.editDeck && src.editDeck.durations && typeof src.editDeck.durations === 'object' ? src.editDeck.durations : {})
      },
      durationShort: {
        ...ko.editDeck.durationShort,
        ...(src.editDeck && src.editDeck.durationShort && typeof src.editDeck.durationShort === 'object' ? src.editDeck.durationShort : {})
      }
    },
    chordEditor: {
      ...ko.chordEditor,
      ...(src.chordEditor && typeof src.chordEditor === 'object' ? src.chordEditor : {}),
      categories: {
        ...ko.chordEditor.categories,
        ...(src.chordEditor && src.chordEditor.categories && typeof src.chordEditor.categories === 'object' ? src.chordEditor.categories : {})
      },
      qualities: {
        ...ko.chordEditor.qualities,
        ...(src.chordEditor && src.chordEditor.qualities && typeof src.chordEditor.qualities === 'object' ? src.chordEditor.qualities : {})
      },
      clashReasons: {
        ...ko.chordEditor.clashReasons,
        ...(src.chordEditor && src.chordEditor.clashReasons && typeof src.chordEditor.clashReasons === 'object' ? src.chordEditor.clashReasons : {})
      }
    },
    tools: { ...ko.tools, ...(src.tools && typeof src.tools === 'object' ? src.tools : {}) },
    analysisStages: { ...ko.analysisStages, ...(src.analysisStages && typeof src.analysisStages === 'object' ? src.analysisStages : {}) }
  };
};

const countChordsInMap = (measureChords) => {
  if (!measureChords || typeof measureChords !== 'object') return 0;
  let total = 0;
  Object.keys(measureChords).forEach((key) => {
    const entry = measureChords[key];
    if (entry && Array.isArray(entry.slots)) {
      entry.slots.forEach((slot) => {
        if (slot) total += 1;
      });
    }
  });
  return total;
};

const normalizeState = (rawState = {}) => {
  const src = rawState && typeof rawState === 'object' ? rawState : {};
  const ts = getTimeSignature(src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(src.transposeSemitones || 0);
  const ks = getKeySignature(transposeSemitones);
  const scoreNotes = Array.isArray(src.scoreNotes)
    ? src.scoreNotes
    : (Array.isArray(src.notes) ? src.notes : []);
  const measureChords = src.measureChords && typeof src.measureChords === 'object' ? src.measureChords : {};
  const selectedNoteIdx = Number.isInteger(Number(src.selectedNoteIdx)) ? Number(src.selectedNoteIdx) : -1;
  const chordEditorBarIdx = toNonNegativeInt(src.chordEditorBarIdx, 0);
  const chordEditorSlotIdx = clampInt(src.chordEditorSlotIdx, 0, Math.max(0, ts.beats - 1), 0);
  const activeDuration = Number.isFinite(Number(src.activeDuration)) && Number(src.activeDuration) > 0
    ? Number(src.activeDuration)
    : 1;
  const noteCount = scoreNotes.filter((n) => n && !n.isRest).length;
  const chordCount = countChordsInMap(measureChords);

  return {
    scoreTitle: typeof src.scoreTitle === 'string' ? src.scoreTitle : (typeof src.title === 'string' ? src.title : ''),
    composer: typeof src.composer === 'string' ? src.composer : '',
    isDemo: Boolean(src.isDemo),
    isDirty: Boolean(src.isDirty),
    bpm: clampInt(src.bpm, BPM_MIN, BPM_MAX, DEFAULT_BPM),
    timeSignature: ts.id,
    beats: ts.beats,
    transposeSemitones,
    keyName: ks.name,
    preferFlat: typeof src.preferFlat === 'boolean' ? src.preferFlat : ks.type === 'flat',
    scaleMode: src.scaleMode === 'diatonic' ? 'diatonic' : DEFAULT_SCALE_MODE,
    emptyBars: clampInt(src.emptyBars, 1, 64, 4),
    noteCount,
    chordCount,
    barCount: Math.max(1, toNonNegativeInt(src.barCount, 0) || clampInt(src.emptyBars, 1, 64, 4)),
    hasNotes: scoreNotes.length > 0,
    scoreNotes,
    measureChords,
    selectedNoteIdx: selectedNoteIdx >= 0 && selectedNoteIdx < scoreNotes.length ? selectedNoteIdx : -1,
    activeDuration,
    activeDotted: Boolean(src.activeDotted),
    activeTriplet: Boolean(src.activeTriplet),
    activeRestMode: Boolean(src.activeRestMode),
    showSolfege: Boolean(src.showSolfege),
    showChords: src.showChords !== undefined ? Boolean(src.showChords) : true,
    chordCheckEnabled: src.chordCheckEnabled !== undefined ? Boolean(src.chordCheckEnabled) : true,
    accompanimentEnabled: src.accompanimentEnabled !== undefined ? Boolean(src.accompanimentEnabled) : true,
    repeatEnabled: src.repeatEnabled !== undefined ? Boolean(src.repeatEnabled) : true,
    chordEditorOpen: Boolean(src.chordEditorOpen),
    chordEditorBarIdx,
    chordEditorSlotIdx,
    chordPickerRootPc: src.chordPickerRootPc === null || src.chordPickerRootPc === undefined || src.chordPickerRootPc === ''
      ? null
      : normalizePitchClass(src.chordPickerRootPc),
    chordPickerExpanded: Boolean(src.chordPickerExpanded),
    toolsDrawerOpen: Boolean(src.toolsDrawerOpen),
    isPlaying: Boolean(src.isPlaying),
    hasRawHum: Boolean(src.hasRawHum),
    isRawHumPlaying: Boolean(src.isRawHumPlaying),
    isRecording: Boolean(src.isRecording),
    isCountIn: Boolean(src.isCountIn),
    countInBeat: toNonNegativeInt(src.countInBeat, 0),
    recElapsedSec: Math.max(0, Number(src.recElapsedSec) || 0),
    isAnalyzing: Boolean(src.isAnalyzing),
    analysisProgressPct: clampInt(src.analysisProgressPct, 0, 100, 0),
    analysisStage: typeof src.analysisStage === 'string' ? src.analysisStage : '',
    noiseGateDb: clampInt(src.noiseGateDb, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, DEFAULT_NOISE_GATE_DB),
    useCountIn: src.useCountIn !== undefined ? Boolean(src.useCountIn) : true,
    useFixedMetronome: Boolean(src.useFixedMetronome),
    autoRestEnabled: src.autoRestEnabled !== undefined ? Boolean(src.autoRestEnabled) : true,
    autoDetectKey: src.autoDetectKey !== undefined ? Boolean(src.autoDetectKey) : true,
    autoSuggestChords: src.autoSuggestChords !== undefined ? Boolean(src.autoSuggestChords) : true,
    isCalibrating: Boolean(src.isCalibrating),
    lastTranscribeMeta: src.lastTranscribeMeta && typeof src.lastTranscribeMeta === 'object'
      ? { ...src.lastTranscribeMeta }
      : null,
    canUndo: Boolean(src.canUndo),
    canRedo: Boolean(src.canRedo)
  };
};

const replaceClasses = (el, removeList, addList) => {
  if (!el || !el.classList) return;
  removeList.forEach((cls) => el.classList.remove(cls));
  addList.forEach((cls) => el.classList.add(cls));
};

const resolveHintText = (state, dict, reading) => {
  if (state.isAnalyzing) {
    const stageLabel = dict.analysisStages[state.analysisStage] || dict.analysisStages.preprocess;
    return dict.lcd.analyzingHint(stageLabel, state.analysisProgressPct);
  }
  if (state.isCalibrating) {
    return dict.lcd.calibratingHint;
  }
  if (state.isCountIn) {
    return dict.lcd.countInHint(Math.max(1, state.countInBeat), state.beats);
  }
  if (state.isRecording) {
    return dict.lcd.recordingHint;
  }
  if (state.lastTranscribeMeta && typeof dict.formatTranscribeMeta === 'function') {
    const metaText = dict.formatTranscribeMeta(state.lastTranscribeMeta);
    if (metaText) return metaText;
  }
  if (reading && reading.hasSignal) {
    return `${dict.lcd.livePitchLabel}: ${reading.name || '—'}`;
  }
  return dict.lcd.listeningHint;
};

const resolveStatusMeta = (state, dict, reading) => {
  if (state.isAnalyzing) {
    return {
      text: dict.status.analyzing,
      pill: ['bg-sky-500/20', 'border-sky-400/60', 'text-sky-200'],
      lcd: ['is-analyzing']
    };
  }
  if (state.isCalibrating) {
    return {
      text: dict.status.calibrating,
      pill: ['bg-sky-500/20', 'border-sky-400/60', 'text-sky-200'],
      lcd: ['is-analyzing']
    };
  }
  if (state.isCountIn) {
    return {
      text: dict.status.countIn,
      pill: ['bg-amber-500/20', 'border-amber-400/70', 'text-amber-200'],
      lcd: ['is-count-in']
    };
  }
  if (state.isRecording) {
    return {
      text: dict.status.rec,
      pill: ['bg-rose-500/20', 'border-rose-400/70', 'text-rose-200'],
      lcd: ['is-recording']
    };
  }
  if (state.isPlaying) {
    return {
      text: dict.status.playing,
      pill: ['bg-emerald-500/15', 'border-emerald-500/40', 'text-emerald-300'],
      lcd: ['is-locked']
    };
  }
  if (reading && reading.hasSignal) {
    return {
      text: dict.status.locked,
      pill: ['bg-emerald-500/15', 'border-emerald-500/40', 'text-emerald-300'],
      lcd: ['is-locked']
    };
  }
  if (reading && reading.gateOpen) {
    return {
      text: dict.status.listen,
      pill: ['bg-sky-500/20', 'border-sky-400/60', 'text-sky-200'],
      lcd: []
    };
  }
  return {
    text: dict.status.ready,
    pill: ['bg-slate-900', 'border-slate-700', 'text-slate-300'],
    lcd: []
  };
};

const getSelectedNoteObject = (state) => (
  state.selectedNoteIdx >= 0 && state.selectedNoteIdx < state.scoreNotes.length
    ? state.scoreNotes[state.selectedNoteIdx]
    : null
);

export function buildTimeSigOptionsMarkup(selectedTimeSig = DEFAULT_TIME_SIGNATURE) {
  return Object.values(TIME_SIGNATURES).map((ts) => {
    const selectedAttr = ts.id === selectedTimeSig ? ' selected' : '';
    return `<option value="${escapeAttr(ts.id)}"${selectedAttr}>${escapeHtml(ts.label)}</option>`;
  }).join('');
}

export function buildScaleModeOptionsMarkup(selectedScaleMode = DEFAULT_SCALE_MODE, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeMode = selectedScaleMode === 'diatonic' ? 'diatonic' : 'chromatic';
  return [
    `<option value="chromatic"${safeMode === 'chromatic' ? ' selected' : ''}>${escapeHtml(dict.scaleModes.chromatic)}</option>`,
    `<option value="diatonic"${safeMode === 'diatonic' ? ' selected' : ''}>${escapeHtml(dict.scaleModes.diatonic)}</option>`
  ].join('');
}

export function renderChordSlotsMarkup(
  slots = [],
  activeSlotIdx = 0,
  clashSlotKeys = null,
  barIdx = 0,
  rawDict = ko
) {
  const dict = normalizeDict(rawDict);
  const list = Array.isArray(slots) ? slots : [];
  const clashSet = clashSlotKeys instanceof Set ? clashSlotKeys : new Set();

  return list.map((symbol, slotIdx) => {
    const hasChord = typeof symbol === 'string' && symbol.trim().length > 0;
    const isActive = slotIdx === activeSlotIdx;
    const isClash = clashSet.has(`${barIdx}:${slotIdx}`);
    const cls = ['chord-slot-btn'];
    if (hasChord) cls.push('has-chord');
    if (isActive) cls.push('is-active');
    if (isClash) cls.push('is-clash');
    const slotText = hasChord ? symbol.trim() : dict.chordEditor.emptySlot;
    return `<button type="button" data-hn-chord-slot="${slotIdx}" class="${cls.join(' ')}" aria-pressed="${isActive ? 'true' : 'false'}" aria-label="${escapeAttr(`${dict.chordEditor.slotLabel(slotIdx + 1)} ${hasChord ? slotText : ''}`.trim())}">`
      + `<span class="text-[9px] font-bold opacity-70 leading-none">${escapeHtml(dict.chordEditor.slotLabel(slotIdx + 1))}</span>`
      + `<span class="text-xs font-black leading-tight mt-0.5 truncate max-w-full">${escapeHtml(slotText)}</span>`
      + `</button>`;
  }).join('');
}

export function renderChordPickerMarkup(pickerState = {}, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const src = pickerState && typeof pickerState === 'object' ? pickerState : {};
  const keySemitones = normalizePitchClass(src.keySemitones || 0);
  const preferFlat = typeof src.preferFlat === 'boolean'
    ? src.preferFlat
    : getKeySignature(keySemitones).type === 'flat';
  const expanded = Boolean(src.expanded);
  const selectedRootPc = src.rootPc === null || src.rootPc === undefined || src.rootPc === ''
    ? null
    : normalizePitchClass(src.rootPc);
  const selectedQualityId = typeof src.qualityId === 'string' && src.qualityId
    ? src.qualityId
    : 'maj';
  const selectedBassPc = src.bassPc === null || src.bassPc === undefined || src.bassPc === ''
    ? null
    : normalizePitchClass(src.bassPc);

  const catalog = getChordCatalogForPicker(keySemitones, {
    preferFlat,
    includeSeventh: true
  });

  const diatonicMarkup = catalog.diatonicChords.map((item) => {
    const isSelected = Boolean(src.currentSymbol && src.currentSymbol === item.symbol);
    const cls = isSelected ? 'chord-picker-btn is-selected' : 'chord-picker-btn is-recommended';
    return `<button type="button" data-hn-chord-diatonic-btn="${escapeAttr(item.symbol)}" class="${cls}" title="${escapeAttr(item.roman)}">`
      + `<span>${escapeHtml(item.symbol)}</span>`
      + `</button>`;
  }).join('');

  const rootsMarkup = catalog.roots.map((root) => {
    const cls = ['chord-picker-btn'];
    if (selectedRootPc !== null && root.pc === selectedRootPc) {
      cls.push('is-selected');
    } else if (root.isDiatonic) {
      cls.push('is-recommended');
    }
    return `<button type="button" data-hn-chord-root="${root.pc}" class="${cls.join(' ')}">${escapeHtml(root.label)}</button>`;
  }).join('');

  const qualitiesList = expanded
    ? catalog.basicQualities.concat(catalog.extendedQualities)
    : catalog.basicQualities;
  const qualitiesMarkup = qualitiesList.map((q) => {
    const cls = ['chord-picker-btn'];
    if (selectedQualityId === q.id) cls.push('is-selected');
    const title = dict.chordEditor.qualities[q.id] || q.label;
    return `<button type="button" data-hn-chord-quality="${escapeAttr(q.id)}" class="${cls.join(' ')}" title="${escapeAttr(title)}">${escapeHtml(q.display)}</button>`;
  }).join('');

  const bassMarkup = catalog.bassOptions.map((opt) => {
    const isNone = opt.pc === null;
    const isSelected = isNone
      ? selectedBassPc === null
      : (selectedBassPc !== null && selectedBassPc === opt.pc);
    const cls = ['chord-picker-btn'];
    if (isSelected) cls.push('is-selected');
    const valueAttr = isNone ? 'none' : String(opt.pc);
    const label = isNone ? dict.chordEditor.bassNone : opt.label;
    return `<button type="button" data-hn-chord-bass="${valueAttr}" class="${cls.join(' ')}">${escapeHtml(label)}</button>`;
  }).join('');

  return `<div class="space-y-2">
    <div class="space-y-1">
      <div class="flex items-center justify-between">
        <span class="lcd-label">${escapeHtml(dict.chordEditor.diatonicLabel)}</span>
      </div>
      <div class="flex flex-wrap gap-1.5" data-hn-chord-diatonic="true">${diatonicMarkup}</div>
    </div>
    <div class="space-y-1">
      <span class="lcd-label block">${escapeHtml(dict.chordEditor.rootStepLabel)}</span>
      <div class="grid grid-cols-6 gap-1.5">${rootsMarkup}</div>
    </div>
    <div class="space-y-1">
      <div class="flex items-center justify-between gap-2">
        <span class="lcd-label">${escapeHtml(dict.chordEditor.qualityStepLabel)}</span>
        <button type="button" data-hn-chord-expand="true" class="text-[10px] font-extrabold text-emerald-300 hover:text-emerald-200 cursor-pointer">${escapeHtml(expanded ? dict.chordEditor.showLessQualities : dict.chordEditor.showMoreQualities)}</button>
      </div>
      <div class="flex flex-wrap gap-1.5">${qualitiesMarkup}</div>
    </div>
    ${expanded ? `<div class="space-y-1">
      <span class="lcd-label block">${escapeHtml(dict.chordEditor.bassStepLabel)}</span>
      <div class="flex flex-wrap gap-1.5">${bassMarkup}</div>
    </div>` : ''}
  </div>`;
}

const renderOptionTogglesMarkup = (keys, state, dict) => keys.map((key) => {
  const active = Boolean(state[key]);
  const cls = active ? 'edit-deck-btn is-active w-full justify-between px-2.5' : 'edit-deck-btn w-full justify-between px-2.5';
  const dotCls = active ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0' : 'w-2 h-2 rounded-full bg-slate-600 shrink-0';
  return `<button type="button" data-hn-option-toggle="${escapeAttr(key)}" class="${cls}" aria-pressed="${active ? 'true' : 'false'}">`
    + `<span class="truncate text-left">${escapeHtml(dict.tools[key] || key)}</span>`
    + `<span class="${dotCls}" aria-hidden="true"></span>`
    + `</button>`;
}).join('');

const renderExportButtonsMarkup = (dict) => EXPORT_ACTIONS.map((item) => (
  `<button type="button" data-hn-export="${escapeAttr(item.id)}" class="edit-deck-btn min-h-[36px] px-2.5 justify-center">`
  + `<span>${getIcon(item.icon, { size: 12 })}</span>`
  + `<span class="truncate">${escapeHtml(dict.tools[item.labelKey] || item.id)}</span>`
  + `</button>`
)).join('');

const renderDurationButtonsMarkup = (state, dict) => SELECTABLE_BASE_DURATIONS.map((beats) => {
  const typeKey = DURATION_TYPE_MAP[beats] || 'quarter';
  const isActive = Math.abs(state.activeDuration - beats) < 0.01;
  const cls = isActive ? 'edit-deck-btn glyph-btn is-active min-w-[38px]' : 'edit-deck-btn glyph-btn min-w-[38px]';
  const title = dict.editDeck.durations[typeKey] || typeKey;
  return `<button type="button" data-hn-dur="${beats}" class="${cls}" title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}" aria-pressed="${isActive ? 'true' : 'false'}">${renderButtonGlyph(typeKey, { width: 18, height: 20 })}</button>`;
}).join('');

export function renderDetectorMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const statusMeta = resolveStatusMeta(state, dict, null);
  const gatePct = toDbPercent(state.noiseGateDb);
  const isRecBusy = state.isRecording || state.isCountIn;
  const recBtnClass = isRecBusy
    ? 'studio-btn-rose min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5'
    : 'studio-btn-primary min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5';
  const playBtnClass = state.isPlaying
    ? 'studio-btn-rose min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5'
    : 'studio-btn-muted min-h-[42px] px-3 text-xs font-black text-emerald-300 border-emerald-500/40 inline-flex items-center justify-center gap-1.5';
  const toolsBtnClass = state.toolsDrawerOpen
    ? 'studio-btn-muted min-h-[36px] px-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
    : 'studio-btn-muted min-h-[36px] px-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5';
  const chordToggleBtnClass = state.chordEditorOpen
    ? 'edit-deck-btn is-active ml-auto'
    : 'edit-deck-btn ml-auto';
  const selectedNote = getSelectedNoteObject(state);
  const hasSelectedNote = Boolean(selectedNote);
  const hasTieActive = Boolean(selectedNote && selectedNote.tieToNext);
  const hasRepeatStart = Boolean(selectedNote && selectedNote.repeatStart);
  const hasRepeatEnd = Boolean(selectedNote && selectedNote.repeatEnd);
  const restActive = state.activeRestMode || Boolean(selectedNote && selectedNote.isRest);
  const barEntry = state.measureChords[state.chordEditorBarIdx];
  const currentSlots = barEntry && Array.isArray(barEntry.slots)
    ? barEntry.slots
    : new Array(state.beats).fill(null);
  const slotGridClass = SLOT_GRID_CLASSES[state.beats] || 'grid grid-cols-4 gap-1.5';
  const saveStateText = state.isDemo
    ? dict.status.demo
    : (state.isDirty ? dict.status.unsaved : dict.status.saved);
  const saveStateClass = state.isDemo
    ? 'px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-[10px] font-black text-sky-300'
    : (state.isDirty
      ? 'px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-black text-amber-300'
      : 'px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black text-emerald-300');

  return `<section class="humnote-panel space-y-3" data-hn-root="true" role="region" aria-label="${escapeAttr(dict.title)}">
    <div class="studio-display humnote-lcd p-3.5 sm:p-4 space-y-2.5 ${statusMeta.lcd.join(' ')}" data-hn-lcd="true">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="text-sm font-black text-white truncate" data-hn-lcd-title="true">${escapeHtml(dict.lcd.title)}</h2>
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black tracking-wider uppercase text-emerald-300 shrink-0" data-hn-badge="true">${escapeHtml(dict.badge)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" data-hn-raw-hum-btn="true" class="studio-btn-muted min-h-[26px] px-2 text-[10px] font-extrabold inline-flex items-center gap-1 ${state.isRawHumPlaying ? 'border-rose-400/60 text-rose-200 bg-rose-500/15' : 'text-slate-300'}" aria-label="${escapeAttr(dict.lcd.rawHumAriaLabel)}" aria-pressed="${state.isRawHumPlaying ? 'true' : 'false'}"${state.hasRawHum ? '' : ' disabled'}>
            <span data-hn-raw-hum-icon="true">${getIcon(state.isRawHumPlaying ? 'stop' : 'wave', { size: 11 })}</span>
            <span data-hn-raw-hum-label="true">${escapeHtml(state.hasRawHum ? (state.isRawHumPlaying ? dict.lcd.rawHumStop : dict.lcd.rawHumPlay) : dict.lcd.rawHumNone)}</span>
          </button>
          <span class="px-2.5 py-0.5 rounded-full border text-[10px] font-black tracking-wider ${statusMeta.pill.join(' ')}" data-hn-status-pill="true" aria-live="polite">${escapeHtml(statusMeta.text)}</span>
        </div>
      </div>

      <div class="flex items-center justify-between gap-3">
        <div class="flex items-baseline gap-1.5 min-w-0">
          <span class="humnote-note-readout text-4xl sm:text-5xl font-black tracking-tight text-white" data-hn-live-note="true">—</span>
          <span class="text-lg font-extrabold text-slate-400 tabular-nums" data-hn-live-octave="true"></span>
          <span class="ml-1 px-2 py-0.5 rounded-full bg-slate-900/90 border border-slate-700 text-[11px] font-black text-emerald-300 hidden" data-hn-live-solfege="true"></span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-right shrink-0">
          <div>
            <div class="lcd-label text-[9px]" data-hn-freq-label="true">${escapeHtml(dict.lcd.freqLabel)}</div>
            <div class="text-xs font-extrabold text-slate-200 tabular-nums" data-hn-live-freq="true">—</div>
          </div>
          <div>
            <div class="lcd-label text-[9px]" data-hn-cents-label="true">${escapeHtml(dict.lcd.centsLabel)}</div>
            <div class="text-xs font-extrabold text-slate-200 tabular-nums" data-hn-live-cents="true">${escapeHtml(dict.lcd.formatCents(0))}</div>
          </div>
          <div>
            <div class="lcd-label text-[9px]" data-hn-clarity-label="true">${escapeHtml(dict.lcd.clarityLabel)}</div>
            <div class="text-xs font-extrabold text-slate-200 tabular-nums" data-hn-live-clarity="true">${escapeHtml(dict.lcd.formatClarity(0))}</div>
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 text-[10px] font-extrabold ${isRecBusy ? '' : 'hidden'}" data-hn-elapsed-row="true">
        <span class="inline-flex items-center gap-1.5 text-rose-300 tabular-nums">
          <span class="humnote-rec-dot" aria-hidden="true"></span>
          <span data-hn-elapsed-label="true">${escapeHtml(dict.lcd.elapsedLabel)}</span>
          <span data-hn-elapsed="true">${escapeHtml(dict.lcd.formatElapsed(state.recElapsedSec))}</span>
        </span>
        <span class="text-slate-400 tabular-nums" data-hn-max-dur="true">${escapeHtml(dict.lcd.maxDurationHint(MAX_RECORDING_SECONDS))}</span>
      </div>

      <div class="space-y-1">
        <div class="humnote-meter-track" aria-hidden="true">
          <div class="humnote-meter-fill" style="width:0%" data-hn-meter-fill="true"></div>
          <div class="humnote-meter-gate" style="left:${gatePct}%" data-hn-meter-gate="true"></div>
        </div>
        <div class="flex items-center justify-between text-[10px] font-bold text-slate-400 tabular-nums">
          <span><span data-hn-level-label="true">${escapeHtml(dict.lcd.levelLabel)}</span> <span class="text-slate-200" data-hn-level-db="true">${escapeHtml(dict.lcd.formatDb(-100))}</span></span>
          <span><span data-hn-gate-label="true">${escapeHtml(dict.lcd.gateLabel)}</span> <span class="text-emerald-300" data-hn-gate-readout="true">${escapeHtml(dict.lcd.formatDb(state.noiseGateDb))}</span></span>
        </div>
      </div>

      <div class="space-y-1.5 ${state.isAnalyzing ? '' : 'hidden'}" data-hn-analysis-box="true">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-extrabold text-sky-200 truncate" data-hn-analysis-text="true">${escapeHtml(resolveHintText(state, dict, null))}</span>
          <button type="button" data-hn-cancel-analysis-btn="true" class="studio-btn-muted min-h-[26px] px-2.5 text-[10px] font-extrabold text-rose-300 border-rose-500/40 shrink-0" aria-label="${escapeAttr(dict.transport.cancelAnalysisAriaLabel)}">${escapeHtml(dict.transport.cancelAnalysis)}</button>
        </div>
        <div class="humnote-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${state.analysisProgressPct}" data-hn-progress-bar="true">
          <div class="humnote-progress-fill" style="width:${state.analysisProgressPct}%" data-hn-progress-fill="true"></div>
        </div>
      </div>

      <p class="text-[11px] font-semibold text-slate-300 min-h-[16px] truncate" data-hn-hint="true" aria-live="polite">${escapeHtml(resolveHintText(state, dict, null))}</p>
    </div>

    <div class="studio-card p-2.5 space-y-2">
      <div class="grid grid-cols-4 gap-2">
        <button type="button" data-hn-rec-btn="true" class="${recBtnClass}" aria-label="${escapeAttr(dict.transport.recAriaLabel)}" aria-pressed="${isRecBusy ? 'true' : 'false'}"${state.isAnalyzing ? ' disabled' : ''}>
          <span data-hn-rec-icon="true">${getIcon(isRecBusy ? 'stop' : 'mic', { size: 13 })}</span>
          <span data-hn-rec-label="true">${escapeHtml(isRecBusy ? dict.transport.stop : dict.transport.rec)}</span>
        </button>
        <button type="button" data-hn-play-btn="true" class="${playBtnClass}" aria-label="${escapeAttr(dict.transport.playAriaLabel)}" aria-pressed="${state.isPlaying ? 'true' : 'false'}"${!state.hasNotes && !state.isPlaying ? ' disabled' : ''}>
          <span data-hn-play-icon="true">${getIcon(state.isPlaying ? 'stop' : 'play', { size: 12 })}</span>
          <span data-hn-play-label="true">${escapeHtml(state.isPlaying ? dict.transport.stop : dict.transport.play)}</span>
        </button>
        <button type="button" data-hn-test-btn="true" class="studio-btn-muted min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.transport.testAriaLabel)}"${isRecBusy || state.isAnalyzing ? ' disabled' : ''}>
          <span>${getIcon('wave', { size: 13 })}</span>
          <span data-hn-test-label="true">${escapeHtml(dict.transport.test)}</span>
        </button>
        <button type="button" data-hn-file-btn="true" class="studio-btn-muted min-h-[42px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.transport.fileAriaLabel)}"${isRecBusy || state.isAnalyzing ? ' disabled' : ''}>
          <span>${getIcon('upload', { size: 13 })}</span>
          <span data-hn-file-label="true">${escapeHtml(dict.transport.file)}</span>
        </button>
      </div>
      <input type="file" accept="audio/*" class="hidden" data-hn-file-input="true" />
      <div class="grid grid-cols-4 gap-2">
        <button type="button" data-hn-save-btn="true" class="studio-btn-muted min-h-[36px] px-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.transport.saveAriaLabel)}">
          <span>${getIcon('save', { size: 12 })}</span>
          <span data-hn-save-label="true">${escapeHtml(dict.transport.save)}</span>
        </button>
        <button type="button" data-hn-new-btn="true" class="studio-btn-muted min-h-[36px] px-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.transport.newAriaLabel)}">
          <span data-hn-new-label="true">${escapeHtml(dict.transport.newBtn)}</span>
        </button>
        <button type="button" data-hn-tools-btn="true" class="${toolsBtnClass}" aria-label="${escapeAttr(dict.transport.toolsAriaLabel)}" aria-expanded="${state.toolsDrawerOpen ? 'true' : 'false'}">
          <span>${getIcon('sliders', { size: 12 })}</span>
          <span data-hn-tools-label="true">${escapeHtml(dict.transport.tools)}</span>
        </button>
        <button type="button" data-hn-a4-btn="true" class="studio-btn-muted min-h-[36px] px-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5" aria-label="${escapeAttr(dict.transport.a4AriaLabel)}">
          <span>${getIcon('expand', { size: 12 })}</span>
          <span data-hn-a4-label="true">${escapeHtml(dict.transport.a4Preview)}</span>
        </button>
      </div>
    </div>

    <div class="studio-card p-3 space-y-3 ${state.toolsDrawerOpen ? '' : 'hidden'}" data-hn-tools-drawer="true">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-black text-white" data-hn-tools-title="true">${escapeHtml(dict.tools.title)}</h3>
        <button type="button" data-hn-tools-close="true" class="studio-btn-muted w-7 h-7 inline-flex items-center justify-center" aria-label="${escapeAttr(dict.chordEditor.close)}">${getIcon('close', { size: 13 })}</button>
      </div>

      <div class="space-y-2">
        <div class="lcd-label" data-hn-tools-sec-capture="true">${escapeHtml(dict.tools.sectionCapture)}</div>
        <div class="flex items-center gap-2">
          <span class="text-[11px] font-bold text-slate-300 shrink-0" data-hn-gate-title="true">${escapeHtml(dict.tools.noiseGateLabel)}</span>
          <input type="range" min="${NOISE_GATE_MIN_DB}" max="${NOISE_GATE_MAX_DB}" step="1" value="${state.noiseGateDb}" class="humnote-gate-slider flex-1" data-hn-gate-slider="true" aria-label="${escapeAttr(dict.tools.noiseGateAriaLabel)}" />
          <span class="text-[11px] font-black text-emerald-300 tabular-nums w-12 text-right" data-hn-gate-value="true">${state.noiseGateDb} dB</span>
          <button type="button" data-hn-calibrate-btn="true" class="edit-deck-btn shrink-0" aria-label="${escapeAttr(dict.tools.calibrateAriaLabel)}"${state.isCalibrating ? ' disabled' : ''}>${escapeHtml(dict.tools.calibrateBtn)}</button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5" data-hn-capture-options="true">${renderOptionTogglesMarkup(CAPTURE_OPTION_KEYS, state, dict)}</div>
      </div>

      <div class="space-y-2">
        <div class="lcd-label" data-hn-tools-sec-display="true">${escapeHtml(dict.tools.sectionDisplay)}</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5" data-hn-display-options="true">${renderOptionTogglesMarkup(DISPLAY_OPTION_KEYS, state, dict)}</div>
      </div>

      <div class="space-y-2">
        <div class="lcd-label" data-hn-tools-sec-transform="true">${escapeHtml(dict.tools.sectionTransform)}</div>
        <div class="grid grid-cols-2 gap-2">
          <div class="space-y-1">
            <span class="text-[10px] font-bold text-slate-400 block" data-hn-transpose-label="true">${escapeHtml(dict.tools.transposeLabel)}</span>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" data-hn-transpose-btn="-1" class="edit-deck-btn justify-center">${escapeHtml(dict.tools.transposeDown)}</button>
              <button type="button" data-hn-transpose-btn="1" class="edit-deck-btn justify-center">${escapeHtml(dict.tools.transposeUp)}</button>
            </div>
          </div>
          <div class="space-y-1">
            <span class="text-[10px] font-bold text-slate-400 block" data-hn-octave-label="true">${escapeHtml(dict.tools.octaveLabel)}</span>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" data-hn-octave-btn="-1" class="edit-deck-btn justify-center">${escapeHtml(dict.tools.octaveDown)}</button>
              <button type="button" data-hn-octave-btn="1" class="edit-deck-btn justify-center">${escapeHtml(dict.tools.octaveUp)}</button>
            </div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" data-hn-cleanup-btn="true" class="edit-deck-btn justify-center" aria-label="${escapeAttr(dict.tools.cleanupAriaLabel)}">${escapeHtml(dict.tools.cleanupBtn)}</button>
          <button type="button" data-hn-clear-score-btn="true" class="edit-deck-btn is-danger justify-center" aria-label="${escapeAttr(dict.tools.clearScoreAriaLabel)}">${getIcon('trash', { size: 12 })}<span>${escapeHtml(dict.tools.clearScoreBtn)}</span></button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="lcd-label" data-hn-tools-sec-export="true">${escapeHtml(dict.tools.sectionExport)}</div>
        <div class="grid grid-cols-3 gap-1.5" data-hn-export-grid="true">${renderExportButtonsMarkup(dict)}</div>
      </div>
    </div>

    <div class="studio-card p-3 space-y-2.5">
      <div class="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2">
        <div class="space-y-1">
          <label for="hnTitleInput" class="lcd-label block" data-hn-title-label="true">${escapeHtml(dict.scoreHeader.titleLabel)}</label>
          <input id="hnTitleInput" type="text" maxlength="${MAX_TITLE_LENGTH}" value="${escapeAttr(state.scoreTitle)}" placeholder="${escapeAttr(dict.scoreHeader.titlePlaceholder)}" aria-label="${escapeAttr(dict.scoreHeader.titleAriaLabel)}" class="studio-select w-full min-h-[34px] px-2.5 text-xs font-bold" data-hn-title-input="true" />
        </div>
        <div class="space-y-1">
          <label for="hnComposerInput" class="lcd-label block" data-hn-composer-label="true">${escapeHtml(dict.scoreHeader.composerLabel)}</label>
          <input id="hnComposerInput" type="text" maxlength="60" value="${escapeAttr(state.composer)}" placeholder="${escapeAttr(dict.scoreHeader.composerPlaceholder)}" class="studio-select w-full min-h-[34px] px-2.5 text-xs font-bold" data-hn-composer-input="true" />
        </div>
      </div>

      <div class="grid grid-cols-[auto_1fr_74px_1fr] gap-2 items-end">
        <div class="space-y-1">
          <span class="lcd-label block" data-hn-key-label="true">${escapeHtml(dict.scoreHeader.keyLabel)}</span>
          <span class="inline-flex items-center justify-center min-h-[34px] px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-black text-emerald-300 whitespace-nowrap" data-hn-key-badge="true">${escapeHtml(dict.scoreHeader.keyBadge(state.keyName))}</span>
        </div>
        <div class="space-y-1">
          <label for="hnTimeSigSelect" class="lcd-label block" data-hn-time-sig-label="true">${escapeHtml(dict.scoreHeader.timeSigLabel)}</label>
          <select id="hnTimeSigSelect" data-hn-time-sig="true" class="studio-select w-full min-h-[34px] px-2 text-xs font-bold" aria-label="${escapeAttr(dict.scoreHeader.timeSigAriaLabel)}">${buildTimeSigOptionsMarkup(state.timeSignature)}</select>
        </div>
        <div class="space-y-1">
          <label for="hnBpmInput" class="lcd-label block" data-hn-bpm-label="true">${escapeHtml(dict.scoreHeader.bpmLabel)}</label>
          <input id="hnBpmInput" type="number" min="${BPM_MIN}" max="${BPM_MAX}" value="${state.bpm}" class="studio-select w-full min-h-[34px] px-2 text-xs font-bold tabular-nums text-center" data-hn-bpm-input="true" aria-label="${escapeAttr(dict.scoreHeader.bpmAriaLabel)}" />
        </div>
        <div class="space-y-1">
          <label for="hnScaleModeSelect" class="lcd-label block" data-hn-scale-label="true">${escapeHtml(dict.scoreHeader.scaleModeLabel)}</label>
          <select id="hnScaleModeSelect" data-hn-scale-mode="true" class="studio-select w-full min-h-[34px] px-2 text-xs font-bold" aria-label="${escapeAttr(dict.scoreHeader.scaleModeAriaLabel)}">${buildScaleModeOptionsMarkup(state.scaleMode, dict)}</select>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 flex-wrap pt-0.5">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="${saveStateClass}" data-hn-save-state-badge="true">${escapeHtml(saveStateText)}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 tabular-nums" data-hn-bar-count="true">${escapeHtml(dict.scoreHeader.barCount(state.barCount))}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 tabular-nums" data-hn-note-count="true">${escapeHtml(dict.scoreHeader.noteCount(state.noteCount))}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 tabular-nums" data-hn-chord-count="true">${escapeHtml(dict.scoreHeader.chordCount(state.chordCount))}</span>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-black text-sky-300 hidden" data-hn-selected-badge="true"></span>
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/35 text-[10px] font-black text-emerald-300 hidden" data-hn-clash-badge="true"></span>
        </div>
      </div>
    </div>

    <div class="studio-card p-2.5 space-y-2">
      <div class="staff-viewport">
        <div class="staff-scroll-container" data-hn-staff-scroll="true" role="application" aria-label="${escapeAttr(dict.staff.ariaLabel)}">
          <div data-hn-staff-mount="true"></div>
        </div>
      </div>
      <div class="rounded-xl bg-slate-950/70 border border-dashed border-slate-700 px-3 py-2 text-center space-y-0.5 ${state.hasNotes ? 'hidden' : ''}" data-hn-staff-empty="true">
        <p class="text-xs font-extrabold text-slate-200" data-hn-staff-empty-title="true">${escapeHtml(dict.staff.emptyTitle)}</p>
        <p class="text-[11px] font-semibold text-slate-400" data-hn-staff-empty-hint="true">${escapeHtml(dict.staff.emptyHint)}</p>
      </div>
      <div class="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-400 flex-wrap px-0.5">
        <span data-hn-staff-tap-hint="true">${escapeHtml(dict.staff.tapHint)}</span>
        <span class="text-slate-500" data-hn-staff-scroll-hint="true">${escapeHtml(dict.staff.scrollHint)}</span>
      </div>
    </div>

    <div class="studio-card p-2.5 sm:p-3 space-y-2.5">
      <div class="edit-deck" data-hn-edit-deck="true" role="toolbar" aria-label="${escapeAttr(dict.editDeck.label)}">
        <div class="edit-deck-row" role="group" aria-label="${escapeAttr(dict.editDeck.rowRhythmLabel)}" data-hn-deck-row-rhythm="true">
          ${renderDurationButtonsMarkup(state, dict)}
          <button type="button" data-hn-dot-btn="true" class="edit-deck-btn glyph-btn ${state.activeDotted ? 'is-active' : ''}" title="${escapeAttr(dict.editDeck.dot)}" aria-label="${escapeAttr(dict.editDeck.dotAriaLabel)}" aria-pressed="${state.activeDotted ? 'true' : 'false'}">${renderButtonGlyph('dot', { width: 17, height: 19 })}</button>
          <button type="button" data-hn-triplet-btn="true" class="edit-deck-btn glyph-btn ${state.activeTriplet ? 'is-active' : ''}" title="${escapeAttr(dict.editDeck.triplet)}" aria-label="${escapeAttr(dict.editDeck.tripletAriaLabel)}" aria-pressed="${state.activeTriplet ? 'true' : 'false'}">${renderButtonGlyph('triplet', { width: 19, height: 19 })}</button>
          <button type="button" data-hn-rest-btn="true" class="edit-deck-btn glyph-btn ${restActive ? 'is-warning' : ''}" title="${escapeAttr(dict.editDeck.rest)}" aria-label="${escapeAttr(dict.editDeck.restAriaLabel)}" aria-pressed="${restActive ? 'true' : 'false'}">${renderButtonGlyph('rest', { width: 16, height: 19 })}</button>
          <button type="button" data-hn-tie-btn="true" class="edit-deck-btn glyph-btn ${hasTieActive ? 'is-active' : ''}" title="${escapeAttr(dict.editDeck.tie)}" aria-label="${escapeAttr(dict.editDeck.tieAriaLabel)}" aria-pressed="${hasTieActive ? 'true' : 'false'}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${renderButtonGlyph('tie', { width: 18, height: 18 })}</button>
        </div>

        <div class="edit-deck-row" role="group" aria-label="${escapeAttr(dict.editDeck.rowPitchLabel)}" data-hn-deck-row-pitch="true">
          <button type="button" data-hn-acc-btn="sharp" class="edit-deck-btn glyph-btn" title="${escapeAttr(dict.editDeck.sharp)}" aria-label="${escapeAttr(dict.editDeck.sharpAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${renderButtonGlyph('sharp', { width: 15, height: 18 })}</button>
          <button type="button" data-hn-acc-btn="flat" class="edit-deck-btn glyph-btn" title="${escapeAttr(dict.editDeck.flat)}" aria-label="${escapeAttr(dict.editDeck.flatAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${renderButtonGlyph('flat', { width: 15, height: 18 })}</button>
          <button type="button" data-hn-acc-btn="natural" class="edit-deck-btn glyph-btn" title="${escapeAttr(dict.editDeck.natural)}" aria-label="${escapeAttr(dict.editDeck.naturalAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${renderButtonGlyph('natural', { width: 15, height: 18 })}</button>
          <button type="button" data-hn-pitch-step="-1" class="edit-deck-btn" aria-label="${escapeAttr(dict.editDeck.pitchDownAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${escapeHtml(dict.editDeck.pitchDown)}</button>
          <button type="button" data-hn-pitch-step="1" class="edit-deck-btn" aria-label="${escapeAttr(dict.editDeck.pitchUpAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${escapeHtml(dict.editDeck.pitchUp)}</button>
          <button type="button" data-hn-octave-step="-1" class="edit-deck-btn" aria-label="${escapeAttr(dict.editDeck.octaveDownAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${escapeHtml(dict.editDeck.octaveDown)}</button>
          <button type="button" data-hn-octave-step="1" class="edit-deck-btn" aria-label="${escapeAttr(dict.editDeck.octaveUpAriaLabel)}"${hasSelectedNote && !selectedNote.isRest ? '' : ' disabled'}>${escapeHtml(dict.editDeck.octaveUp)}</button>
          <button type="button" data-hn-repeat-start-btn="true" class="edit-deck-btn glyph-btn ${hasRepeatStart ? 'is-active' : ''}" title="${escapeAttr(dict.editDeck.repeatStart)}" aria-label="${escapeAttr(dict.editDeck.repeatStart)}" aria-pressed="${hasRepeatStart ? 'true' : 'false'}"${hasSelectedNote ? '' : ' disabled'}>${renderButtonGlyph('repeatStart', { width: 16, height: 18 })}</button>
          <button type="button" data-hn-repeat-end-btn="true" class="edit-deck-btn glyph-btn ${hasRepeatEnd ? 'is-active' : ''}" title="${escapeAttr(dict.editDeck.repeatEnd)}" aria-label="${escapeAttr(dict.editDeck.repeatEnd)}" aria-pressed="${hasRepeatEnd ? 'true' : 'false'}"${hasSelectedNote ? '' : ' disabled'}>${renderButtonGlyph('repeatEnd', { width: 16, height: 18 })}</button>
        </div>

        <div class="edit-deck-row" role="group" aria-label="${escapeAttr(dict.editDeck.rowActionLabel)}" data-hn-deck-row-action="true">
          <button type="button" data-hn-insert-before-btn="true" class="edit-deck-btn"${hasSelectedNote ? '' : ' disabled'}>${escapeHtml(dict.editDeck.insertBefore)}</button>
          <button type="button" data-hn-insert-after-btn="true" class="edit-deck-btn"${hasSelectedNote ? '' : ' disabled'}>${escapeHtml(dict.editDeck.insertAfter)}</button>
          <button type="button" data-hn-append-btn="true" class="edit-deck-btn">${escapeHtml(dict.editDeck.appendNote)}</button>
          <button type="button" data-hn-delete-btn="true" class="edit-deck-btn is-danger"${hasSelectedNote ? '' : ' disabled'}>${getIcon('trash', { size: 12 })}<span>${escapeHtml(dict.editDeck.deleteNote)}</span></button>
          <button type="button" data-hn-undo-btn="true" class="edit-deck-btn" title="${escapeAttr(dict.editDeck.undo)}" aria-label="${escapeAttr(dict.editDeck.undoAriaLabel)}"${state.canUndo ? '' : ' disabled'}>${getIcon('undo', { size: 13 })}</button>
          <button type="button" data-hn-redo-btn="true" class="edit-deck-btn" title="${escapeAttr(dict.editDeck.redo)}" aria-label="${escapeAttr(dict.editDeck.redoAriaLabel)}"${state.canRedo ? '' : ' disabled'}>${getIcon('redo', { size: 13 })}</button>
          <button type="button" data-hn-chord-toggle-btn="true" class="${chordToggleBtnClass}" aria-label="${escapeAttr(dict.editDeck.chordAriaLabel)}" aria-expanded="${state.chordEditorOpen ? 'true' : 'false'}">${escapeHtml(dict.editDeck.chordBtn)}</button>
        </div>
      </div>

      <div class="chord-editor-panel space-y-2.5 ${state.chordEditorOpen ? '' : 'hidden'}" data-hn-chord-editor="true">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-black text-white" data-hn-chord-title="true">${escapeHtml(dict.chordEditor.title)}</span>
          <div class="flex items-center gap-1.5">
            <button type="button" data-hn-chord-prev-bar="true" class="edit-deck-btn min-h-[28px] px-2" aria-label="${escapeAttr(dict.chordEditor.prevBarAriaLabel)}">‹</button>
            <span class="text-[11px] font-black text-emerald-300 tabular-nums min-w-[74px] text-center" data-hn-chord-bar-label="true">${escapeHtml(dict.chordEditor.barLabel(state.chordEditorBarIdx + 1, Math.max(state.barCount, state.chordEditorBarIdx + 1)))}</span>
            <button type="button" data-hn-chord-next-bar="true" class="edit-deck-btn min-h-[28px] px-2" aria-label="${escapeAttr(dict.chordEditor.nextBarAriaLabel)}">›</button>
            <button type="button" data-hn-chord-close="true" class="studio-btn-muted w-7 h-7 inline-flex items-center justify-center" aria-label="${escapeAttr(dict.chordEditor.close)}">${getIcon('close', { size: 12 })}</button>
          </div>
        </div>

        <div class="${slotGridClass}" data-hn-chord-slots="true">${renderChordSlotsMarkup(currentSlots, state.chordEditorSlotIdx, null, state.chordEditorBarIdx, dict)}</div>

        <div data-hn-chord-picker="true">${renderChordPickerMarkup({
          keySemitones: state.transposeSemitones,
          preferFlat: state.preferFlat,
          rootPc: state.chordPickerRootPc,
          qualityId: 'maj',
          bassPc: null,
          expanded: state.chordPickerExpanded,
          currentSymbol: currentSlots[state.chordEditorSlotIdx] || ''
        }, dict)}</div>

        <p class="text-[11px] font-bold text-rose-300 hidden" data-hn-chord-clash-hint="true"></p>

        <div class="flex items-center justify-between gap-1.5 flex-wrap pt-0.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-hn-chord-preview="true" class="edit-deck-btn">${getIcon('play', { size: 11 })}<span>${escapeHtml(dict.chordEditor.previewChord)}</span></button>
            <button type="button" data-hn-chord-suggest="true" class="edit-deck-btn is-active">${escapeHtml(dict.chordEditor.autoSuggest)}</button>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-hn-chord-clear-slot="true" class="edit-deck-btn">${escapeHtml(dict.chordEditor.clearSlot)}</button>
            <button type="button" data-hn-chord-clear-bar="true" class="edit-deck-btn is-danger">${escapeHtml(dict.chordEditor.clearBar)}</button>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

export function createDetectorView(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const callbacks = {
    onToggleRec: typeof opts.onToggleRec === 'function' ? opts.onToggleRec : null,
    onTogglePlay: typeof opts.onTogglePlay === 'function' ? opts.onTogglePlay : null,
    onTestDemo: typeof opts.onTestDemo === 'function' ? opts.onTestDemo : null,
    onFileSelect: typeof opts.onFileSelect === 'function' ? opts.onFileSelect : null,
    onSave: typeof opts.onSave === 'function' ? opts.onSave : null,
    onNew: typeof opts.onNew === 'function' ? opts.onNew : null,
    onToggleTools: typeof opts.onToggleTools === 'function' ? opts.onToggleTools : null,
    onOpenA4: typeof opts.onOpenA4 === 'function' ? opts.onOpenA4 : null,
    onCancelAnalysis: typeof opts.onCancelAnalysis === 'function' ? opts.onCancelAnalysis : null,
    onToggleRawHum: typeof opts.onToggleRawHum === 'function' ? opts.onToggleRawHum : null,
    onNoiseGateChange: typeof opts.onNoiseGateChange === 'function' ? opts.onNoiseGateChange : null,
    onCalibrate: typeof opts.onCalibrate === 'function' ? opts.onCalibrate : null,
    onToggleOption: typeof opts.onToggleOption === 'function' ? opts.onToggleOption : null,
    onTranspose: typeof opts.onTranspose === 'function' ? opts.onTranspose : null,
    onShiftOctave: typeof opts.onShiftOctave === 'function' ? opts.onShiftOctave : null,
    onCleanup: typeof opts.onCleanup === 'function' ? opts.onCleanup : null,
    onClearScore: typeof opts.onClearScore === 'function' ? opts.onClearScore : null,
    onExport: typeof opts.onExport === 'function' ? opts.onExport : null,
    onTitleChange: typeof opts.onTitleChange === 'function' ? opts.onTitleChange : null,
    onComposerChange: typeof opts.onComposerChange === 'function' ? opts.onComposerChange : null,
    onTimeSigChange: typeof opts.onTimeSigChange === 'function' ? opts.onTimeSigChange : null,
    onBpmChange: typeof opts.onBpmChange === 'function' ? opts.onBpmChange : null,
    onScaleModeChange: typeof opts.onScaleModeChange === 'function' ? opts.onScaleModeChange : null,
    onSelectDuration: typeof opts.onSelectDuration === 'function' ? opts.onSelectDuration : null,
    onToggleDot: typeof opts.onToggleDot === 'function' ? opts.onToggleDot : null,
    onToggleTriplet: typeof opts.onToggleTriplet === 'function' ? opts.onToggleTriplet : null,
    onToggleRest: typeof opts.onToggleRest === 'function' ? opts.onToggleRest : null,
    onToggleTie: typeof opts.onToggleTie === 'function' ? opts.onToggleTie : null,
    onAccidental: typeof opts.onAccidental === 'function' ? opts.onAccidental : null,
    onPitchStep: typeof opts.onPitchStep === 'function' ? opts.onPitchStep : null,
    onOctaveStep: typeof opts.onOctaveStep === 'function' ? opts.onOctaveStep : null,
    onInsertBefore: typeof opts.onInsertBefore === 'function' ? opts.onInsertBefore : null,
    onInsertAfter: typeof opts.onInsertAfter === 'function' ? opts.onInsertAfter : null,
    onAppendNote: typeof opts.onAppendNote === 'function' ? opts.onAppendNote : null,
    onDeleteNote: typeof opts.onDeleteNote === 'function' ? opts.onDeleteNote : null,
    onToggleRepeatStart: typeof opts.onToggleRepeatStart === 'function' ? opts.onToggleRepeatStart : null,
    onToggleRepeatEnd: typeof opts.onToggleRepeatEnd === 'function' ? opts.onToggleRepeatEnd : null,
    onUndo: typeof opts.onUndo === 'function' ? opts.onUndo : null,
    onRedo: typeof opts.onRedo === 'function' ? opts.onRedo : null,
    onToggleChordEditor: typeof opts.onToggleChordEditor === 'function' ? opts.onToggleChordEditor : null,
    onChordPrevBar: typeof opts.onChordPrevBar === 'function' ? opts.onChordPrevBar : null,
    onChordNextBar: typeof opts.onChordNextBar === 'function' ? opts.onChordNextBar : null,
    onChordSelectSlot: typeof opts.onChordSelectSlot === 'function' ? opts.onChordSelectSlot : null,
    onChordSelectRoot: typeof opts.onChordSelectRoot === 'function' ? opts.onChordSelectRoot : null,
    onChordSelectQuality: typeof opts.onChordSelectQuality === 'function' ? opts.onChordSelectQuality : null,
    onChordSelectBass: typeof opts.onChordSelectBass === 'function' ? opts.onChordSelectBass : null,
    onChordSelectDiatonic: typeof opts.onChordSelectDiatonic === 'function' ? opts.onChordSelectDiatonic : null,
    onChordToggleExpanded: typeof opts.onChordToggleExpanded === 'function' ? opts.onChordToggleExpanded : null,
    onChordPreview: typeof opts.onChordPreview === 'function' ? opts.onChordPreview : null,
    onChordAutoSuggest: typeof opts.onChordAutoSuggest === 'function' ? opts.onChordAutoSuggest : null,
    onChordClearSlot: typeof opts.onChordClearSlot === 'function' ? opts.onChordClearSlot : null,
    onChordClearBar: typeof opts.onChordClearBar === 'function' ? opts.onChordClearBar : null,
    onChordClose: typeof opts.onChordClose === 'function' ? opts.onChordClose : null
  };

  let containerEl = null;
  let els = null;
  let state = normalizeState(opts.initialState);
  let dict = normalizeDict(opts.initialDict);
  let lastReading = null;
  let lastChordView = null;
  let lastStaffMeta = null;

  const invoke = (name, ...args) => {
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {}
  };

  const queryElements = (container) => {
    const q = (sel) => (container && typeof container.querySelector === 'function' ? container.querySelector(sel) : null);
    const qa = (sel) => (container && typeof container.querySelectorAll === 'function' ? Array.from(container.querySelectorAll(sel)) : []);
    return {
      root: q('[data-hn-root]'),
      lcd: q('[data-hn-lcd]'),
      lcdTitle: q('[data-hn-lcd-title]'),
      badge: q('[data-hn-badge]'),
      rawHumBtn: q('[data-hn-raw-hum-btn]'),
      rawHumIcon: q('[data-hn-raw-hum-icon]'),
      rawHumLabel: q('[data-hn-raw-hum-label]'),
      statusPill: q('[data-hn-status-pill]'),
      liveNote: q('[data-hn-live-note]'),
      liveOctave: q('[data-hn-live-octave]'),
      liveSolfege: q('[data-hn-live-solfege]'),
      freqLabel: q('[data-hn-freq-label]'),
      liveFreq: q('[data-hn-live-freq]'),
      centsLabel: q('[data-hn-cents-label]'),
      liveCents: q('[data-hn-live-cents]'),
      clarityLabel: q('[data-hn-clarity-label]'),
      liveClarity: q('[data-hn-live-clarity]'),
      elapsedRow: q('[data-hn-elapsed-row]'),
      elapsedLabel: q('[data-hn-elapsed-label]'),
      elapsed: q('[data-hn-elapsed]'),
      maxDur: q('[data-hn-max-dur]'),
      meterFill: q('[data-hn-meter-fill]'),
      meterGate: q('[data-hn-meter-gate]'),
      levelLabel: q('[data-hn-level-label]'),
      levelDb: q('[data-hn-level-db]'),
      gateLabel: q('[data-hn-gate-label]'),
      gateReadout: q('[data-hn-gate-readout]'),
      analysisBox: q('[data-hn-analysis-box]'),
      analysisText: q('[data-hn-analysis-text]'),
      cancelAnalysisBtn: q('[data-hn-cancel-analysis-btn]'),
      progressBar: q('[data-hn-progress-bar]'),
      progressFill: q('[data-hn-progress-fill]'),
      hint: q('[data-hn-hint]'),
      recBtn: q('[data-hn-rec-btn]'),
      recIcon: q('[data-hn-rec-icon]'),
      recLabel: q('[data-hn-rec-label]'),
      playBtn: q('[data-hn-play-btn]'),
      playIcon: q('[data-hn-play-icon]'),
      playLabel: q('[data-hn-play-label]'),
      testBtn: q('[data-hn-test-btn]'),
      testLabel: q('[data-hn-test-label]'),
      fileBtn: q('[data-hn-file-btn]'),
      fileLabel: q('[data-hn-file-label]'),
      fileInput: q('[data-hn-file-input]'),
      saveBtn: q('[data-hn-save-btn]'),
      saveLabel: q('[data-hn-save-label]'),
      newBtn: q('[data-hn-new-btn]'),
      newLabel: q('[data-hn-new-label]'),
      toolsBtn: q('[data-hn-tools-btn]'),
      toolsLabel: q('[data-hn-tools-label]'),
      a4Btn: q('[data-hn-a4-btn]'),
      a4Label: q('[data-hn-a4-label]'),
      toolsDrawer: q('[data-hn-tools-drawer]'),
      toolsTitle: q('[data-hn-tools-title]'),
      toolsClose: q('[data-hn-tools-close]'),
      toolsSecCapture: q('[data-hn-tools-sec-capture]'),
      toolsSecDisplay: q('[data-hn-tools-sec-display]'),
      toolsSecTransform: q('[data-hn-tools-sec-transform]'),
      toolsSecExport: q('[data-hn-tools-sec-export]'),
      gateTitle: q('[data-hn-gate-title]'),
      gateSlider: q('[data-hn-gate-slider]'),
      gateValue: q('[data-hn-gate-value]'),
      calibrateBtn: q('[data-hn-calibrate-btn]'),
      captureOptions: q('[data-hn-capture-options]'),
      displayOptions: q('[data-hn-display-options]'),
      transposeLabel: q('[data-hn-transpose-label]'),
      octaveLabel: q('[data-hn-octave-label]'),
      cleanupBtn: q('[data-hn-cleanup-btn]'),
      clearScoreBtn: q('[data-hn-clear-score-btn]'),
      exportGrid: q('[data-hn-export-grid]'),
      titleLabel: q('[data-hn-title-label]'),
      titleInput: q('[data-hn-title-input]'),
      composerLabel: q('[data-hn-composer-label]'),
      composerInput: q('[data-hn-composer-input]'),
      keyLabel: q('[data-hn-key-label]'),
      keyBadge: q('[data-hn-key-badge]'),
      timeSigLabel: q('[data-hn-time-sig-label]'),
      timeSigSelect: q('[data-hn-time-sig]'),
      bpmLabel: q('[data-hn-bpm-label]'),
      bpmInput: q('[data-hn-bpm-input]'),
      scaleLabel: q('[data-hn-scale-label]'),
      scaleModeSelect: q('[data-hn-scale-mode]'),
      saveStateBadge: q('[data-hn-save-state-badge]'),
      barCount: q('[data-hn-bar-count]'),
      noteCount: q('[data-hn-note-count]'),
      chordCount: q('[data-hn-chord-count]'),
      selectedBadge: q('[data-hn-selected-badge]'),
      clashBadge: q('[data-hn-clash-badge]'),
      staffScroll: q('[data-hn-staff-scroll]'),
      staffMount: q('[data-hn-staff-mount]'),
      staffEmpty: q('[data-hn-staff-empty]'),
      staffEmptyTitle: q('[data-hn-staff-empty-title]'),
      staffEmptyHint: q('[data-hn-staff-empty-hint]'),
      staffTapHint: q('[data-hn-staff-tap-hint]'),
      staffScrollHint: q('[data-hn-staff-scroll-hint]'),
      editDeck: q('[data-hn-edit-deck]'),
      deckRowRhythm: q('[data-hn-deck-row-rhythm]'),
      deckRowPitch: q('[data-hn-deck-row-pitch]'),
      deckRowAction: q('[data-hn-deck-row-action]'),
      durBtns: qa('[data-hn-dur]'),
      dotBtn: q('[data-hn-dot-btn]'),
      tripletBtn: q('[data-hn-triplet-btn]'),
      restBtn: q('[data-hn-rest-btn]'),
      tieBtn: q('[data-hn-tie-btn]'),
      accBtns: qa('[data-hn-acc-btn]'),
      pitchStepBtns: qa('[data-hn-pitch-step]'),
      octaveStepBtns: qa('[data-hn-octave-step]'),
      repeatStartBtn: q('[data-hn-repeat-start-btn]'),
      repeatEndBtn: q('[data-hn-repeat-end-btn]'),
      insertBeforeBtn: q('[data-hn-insert-before-btn]'),
      insertAfterBtn: q('[data-hn-insert-after-btn]'),
      appendBtn: q('[data-hn-append-btn]'),
      deleteBtn: q('[data-hn-delete-btn]'),
      undoBtn: q('[data-hn-undo-btn]'),
      redoBtn: q('[data-hn-redo-btn]'),
      chordToggleBtn: q('[data-hn-chord-toggle-btn]'),
      chordEditor: q('[data-hn-chord-editor]'),
      chordTitle: q('[data-hn-chord-title]'),
      chordPrevBar: q('[data-hn-chord-prev-bar]'),
      chordBarLabel: q('[data-hn-chord-bar-label]'),
      chordNextBar: q('[data-hn-chord-next-bar]'),
      chordClose: q('[data-hn-chord-close]'),
      chordSlots: q('[data-hn-chord-slots]'),
      chordPicker: q('[data-hn-chord-picker]'),
      chordClashHint: q('[data-hn-chord-clash-hint]'),
      chordPreviewBtn: q('[data-hn-chord-preview]'),
      chordSuggestBtn: q('[data-hn-chord-suggest]'),
      chordClearSlotBtn: q('[data-hn-chord-clear-slot]'),
      chordClearBarBtn: q('[data-hn-chord-clear-bar]'),
      transposeBtns: qa('[data-hn-transpose-btn]'),
      octaveBtns: qa('[data-hn-octave-btn]')
    };
  };

  const applyStatusAndHint = () => {
    if (!els) return;
    const statusMeta = resolveStatusMeta(state, dict, lastReading);
    if (els.lcd) {
      replaceClasses(els.lcd, LCD_STATE_CLASSES, statusMeta.lcd);
    }
    if (els.statusPill) {
      els.statusPill.textContent = statusMeta.text;
      replaceClasses(els.statusPill, STATUS_PILL_CLASSES, statusMeta.pill);
    }
    if (els.hint) {
      els.hint.textContent = resolveHintText(state, dict, lastReading);
    }
  };

  const applyReadingToDom = (reading) => {
    if (!els) return;
    const hasSignal = Boolean(reading && reading.hasSignal);
    const dbVal = reading && Number.isFinite(Number(reading.db)) ? Number(reading.db) : -100;
    const freqVal = reading && Number.isFinite(Number(reading.freq)) ? Number(reading.freq) : 0;
    const centsVal = reading && Number.isFinite(Number(reading.cents)) ? Number(reading.cents) : 0;
    const clarityVal = reading && Number.isFinite(Number(reading.clarity)) ? Number(reading.clarity) : 0;

    if (els.liveNote) {
      els.liveNote.textContent = hasSignal && reading.noteName ? reading.noteName : '—';
      els.liveNote.classList.toggle('text-emerald-300', hasSignal);
      els.liveNote.classList.toggle('text-white', !hasSignal);
    }
    if (els.liveOctave) {
      els.liveOctave.textContent = hasSignal && reading.oct !== null && reading.oct !== undefined
        ? String(reading.oct)
        : '';
    }
    if (els.liveSolfege) {
      const sol = hasSignal && typeof reading.solfege === 'string' ? reading.solfege : '';
      els.liveSolfege.textContent = sol;
      els.liveSolfege.classList.toggle('hidden', !sol);
    }
    if (els.liveFreq) {
      els.liveFreq.textContent = hasSignal && freqVal > 0 ? dict.lcd.formatFreq(freqVal) : '—';
    }
    if (els.liveCents) {
      els.liveCents.textContent = hasSignal ? dict.lcd.formatCents(centsVal) : dict.lcd.formatCents(0);
    }
    if (els.liveClarity) {
      els.liveClarity.textContent = dict.lcd.formatClarity(hasSignal ? clarityVal : 0);
    }
    if (els.meterFill && els.meterFill.style) {
      els.meterFill.style.width = `${toDbPercent(dbVal)}%`;
    }
    if (els.levelDb) {
      els.levelDb.textContent = dict.lcd.formatDb(dbVal);
    }

    applyStatusAndHint();
  };

  const applyStaffMetaToDom = (meta = null) => {
    if (!els) return;
    const barCount = meta && Number.isFinite(Number(meta.barCount))
      ? Math.max(1, Math.round(Number(meta.barCount)))
      : state.barCount;
    const noteCount = meta && Number.isFinite(Number(meta.noteCount))
      ? Math.max(0, Math.round(Number(meta.noteCount)))
      : state.noteCount;
    const chordCount = meta && Number.isFinite(Number(meta.chordCount))
      ? Math.max(0, Math.round(Number(meta.chordCount)))
      : state.chordCount;
    const hasNotes = meta && typeof meta.hasNotes === 'boolean' ? meta.hasNotes : state.hasNotes;

    if (els.barCount) els.barCount.textContent = dict.scoreHeader.barCount(barCount);
    if (els.noteCount) els.noteCount.textContent = dict.scoreHeader.noteCount(noteCount);
    if (els.chordCount) els.chordCount.textContent = dict.scoreHeader.chordCount(chordCount);
    if (els.staffEmpty) els.staffEmpty.classList.toggle('hidden', hasNotes);

    if (els.selectedBadge) {
      const selIdx = meta && Number.isInteger(meta.selectedNoteIdx)
        ? meta.selectedNoteIdx
        : state.selectedNoteIdx;
      const selLabel = meta && typeof meta.selectedLabel === 'string' ? meta.selectedLabel : '';
      if (selIdx >= 0 && selLabel) {
        els.selectedBadge.textContent = dict.staff.selectedBadge(selIdx, selLabel);
        els.selectedBadge.classList.remove('hidden');
      } else {
        els.selectedBadge.classList.add('hidden');
      }
    }

    if (els.clashBadge) {
      const showCheck = state.chordCheckEnabled && chordCount > 0 && hasNotes;
      const clashCount = meta && Number.isFinite(Number(meta.clashCount))
        ? Math.max(0, Math.round(Number(meta.clashCount)))
        : 0;
      if (!showCheck) {
        els.clashBadge.classList.add('hidden');
      } else {
        els.clashBadge.classList.remove('hidden');
        if (clashCount > 0) {
          els.clashBadge.textContent = dict.staff.clashBadge(clashCount);
          els.clashBadge.className = 'px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/45 text-[10px] font-black text-rose-300';
        } else {
          els.clashBadge.textContent = dict.staff.noClashBadge;
          els.clashBadge.className = 'px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/35 text-[10px] font-black text-emerald-300';
        }
      }
    }
  };

  const applyChordEditorToDom = (chordData = null) => {
    if (!els) return;
    const data = chordData && typeof chordData === 'object' ? chordData : lastChordView;
    const barIdx = data && Number.isInteger(data.barIdx) ? data.barIdx : state.chordEditorBarIdx;
    const totalBars = data && Number.isInteger(data.totalBars) && data.totalBars > 0
      ? data.totalBars
      : Math.max(state.barCount, barIdx + 1);
    const slotIdx = data && Number.isInteger(data.slotIdx) ? data.slotIdx : state.chordEditorSlotIdx;
    const beats = data && Number.isInteger(data.beats) && data.beats > 0 ? data.beats : state.beats;
    const barEntry = state.measureChords[barIdx];
    const slots = data && Array.isArray(data.slots)
      ? data.slots
      : (barEntry && Array.isArray(barEntry.slots) ? barEntry.slots : new Array(beats).fill(null));
    const clashSlotKeys = data && data.clashSlotKeys instanceof Set ? data.clashSlotKeys : null;
    const pickerState = {
      keySemitones: data && data.keySemitones !== undefined ? data.keySemitones : state.transposeSemitones,
      preferFlat: data && typeof data.preferFlat === 'boolean' ? data.preferFlat : state.preferFlat,
      rootPc: data && data.rootPc !== undefined ? data.rootPc : state.chordPickerRootPc,
      qualityId: data && typeof data.qualityId === 'string' ? data.qualityId : 'maj',
      bassPc: data && data.bassPc !== undefined ? data.bassPc : null,
      expanded: data && typeof data.expanded === 'boolean' ? data.expanded : state.chordPickerExpanded,
      currentSymbol: slots[slotIdx] || ''
    };

    if (els.chordBarLabel) {
      els.chordBarLabel.textContent = dict.chordEditor.barLabel(barIdx + 1, totalBars);
    }
    if (els.chordPrevBar) {
      els.chordPrevBar.disabled = barIdx <= 0;
    }
    if (els.chordSlots) {
      els.chordSlots.className = SLOT_GRID_CLASSES[slots.length] || 'grid grid-cols-4 gap-1.5';
      els.chordSlots.innerHTML = renderChordSlotsMarkup(slots, slotIdx, clashSlotKeys, barIdx, dict);
    }
    if (els.chordPicker) {
      els.chordPicker.innerHTML = renderChordPickerMarkup(pickerState, dict);
    }
    if (els.chordClashHint) {
      const clashReason = data && typeof data.clashReason === 'string' ? data.clashReason : '';
      if (clashReason) {
        const label = dict.chordEditor.clashReasons[clashReason] || clashReason;
        els.chordClashHint.textContent = dict.chordEditor.clashHint(label);
        els.chordClashHint.classList.remove('hidden');
      } else {
        els.chordClashHint.textContent = '';
        els.chordClashHint.classList.add('hidden');
      }
    }
  };

  const syncOptionButtons = () => {
    if (!els) return;
    const syncContainer = (container) => {
      if (!container) return;
      container.querySelectorAll('[data-hn-option-toggle]').forEach((btn) => {
        const key = btn.getAttribute('data-hn-option-toggle');
        const active = Boolean(state[key]);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        const dot = btn.querySelector('span:last-child');
        if (dot && dot.classList) {
          dot.classList.toggle('bg-emerald-400', active);
          dot.classList.toggle('bg-slate-600', !active);
        }
        const label = btn.querySelector('span:first-child');
        if (label) {
          label.textContent = dict.tools[key] || key;
        }
      });
    };
    syncContainer(els.captureOptions);
    syncContainer(els.displayOptions);
  };

  const syncState = (nextState = undefined, meta = undefined) => {
    if (nextState && typeof nextState === 'object') {
      state = normalizeState({ ...state, ...nextState });
    }
    if (meta && typeof meta === 'object') {
      lastStaffMeta = { ...(lastStaffMeta || {}), ...meta };
    }
    if (!els) return;

    const isRecBusy = state.isRecording || state.isCountIn;
    const selectedNote = getSelectedNoteObject(state);
    const hasSelectedNote = Boolean(selectedNote);
    const isPitchedSelected = Boolean(selectedNote && !selectedNote.isRest);
    const hasTieActive = Boolean(isPitchedSelected && selectedNote.tieToNext);
    const hasRepeatStart = Boolean(selectedNote && selectedNote.repeatStart);
    const hasRepeatEnd = Boolean(selectedNote && selectedNote.repeatEnd);
    const restActive = state.activeRestMode || Boolean(selectedNote && selectedNote.isRest);

    if (els.rawHumBtn) {
      els.rawHumBtn.disabled = !state.hasRawHum;
      els.rawHumBtn.setAttribute('aria-pressed', state.isRawHumPlaying ? 'true' : 'false');
      els.rawHumBtn.classList.toggle('border-rose-400/60', state.isRawHumPlaying);
      els.rawHumBtn.classList.toggle('text-rose-200', state.isRawHumPlaying);
      els.rawHumBtn.classList.toggle('bg-rose-500/15', state.isRawHumPlaying);
      els.rawHumBtn.classList.toggle('text-slate-300', !state.isRawHumPlaying);
    }
    if (els.rawHumIcon) {
      els.rawHumIcon.innerHTML = getIcon(state.isRawHumPlaying ? 'stop' : 'wave', { size: 11 });
    }
    if (els.rawHumLabel) {
      els.rawHumLabel.textContent = state.hasRawHum
        ? (state.isRawHumPlaying ? dict.lcd.rawHumStop : dict.lcd.rawHumPlay)
        : dict.lcd.rawHumNone;
    }

    if (els.elapsedRow) {
      els.elapsedRow.classList.toggle('hidden', !isRecBusy);
    }
    if (els.elapsed) {
      els.elapsed.textContent = dict.lcd.formatElapsed(state.recElapsedSec);
    }

    const gatePct = toDbPercent(state.noiseGateDb);
    if (els.meterGate && els.meterGate.style) {
      els.meterGate.style.left = `${gatePct}%`;
    }
    if (els.gateReadout) {
      els.gateReadout.textContent = dict.lcd.formatDb(state.noiseGateDb);
    }
    if (els.gateSlider && Number(els.gateSlider.value) !== state.noiseGateDb) {
      els.gateSlider.value = String(state.noiseGateDb);
    }
    if (els.gateValue) {
      els.gateValue.textContent = `${state.noiseGateDb} dB`;
    }
    if (els.calibrateBtn) {
      els.calibrateBtn.disabled = state.isCalibrating;
    }

    if (els.analysisBox) {
      els.analysisBox.classList.toggle('hidden', !state.isAnalyzing);
    }
    if (els.analysisText && state.isAnalyzing) {
      const stageLabel = dict.analysisStages[state.analysisStage] || dict.analysisStages.preprocess;
      els.analysisText.textContent = dict.lcd.analyzingHint(stageLabel, state.analysisProgressPct);
    }
    if (els.progressBar) {
      els.progressBar.setAttribute('aria-valuenow', String(state.analysisProgressPct));
    }
    if (els.progressFill && els.progressFill.style) {
      els.progressFill.style.width = `${state.analysisProgressPct}%`;
    }

    if (els.recBtn) {
      els.recBtn.disabled = state.isAnalyzing;
      els.recBtn.classList.toggle('studio-btn-primary', !isRecBusy);
      els.recBtn.classList.toggle('studio-btn-rose', isRecBusy);
      els.recBtn.setAttribute('aria-pressed', isRecBusy ? 'true' : 'false');
    }
    if (els.recIcon) {
      els.recIcon.innerHTML = getIcon(isRecBusy ? 'stop' : 'mic', { size: 13 });
    }
    if (els.recLabel) {
      els.recLabel.textContent = isRecBusy ? dict.transport.stop : dict.transport.rec;
    }

    if (els.playBtn) {
      els.playBtn.disabled = !state.hasNotes && !state.isPlaying;
      els.playBtn.classList.toggle('studio-btn-rose', state.isPlaying);
      els.playBtn.classList.toggle('studio-btn-muted', !state.isPlaying);
      els.playBtn.classList.toggle('text-emerald-300', !state.isPlaying);
      els.playBtn.classList.toggle('border-emerald-500/40', !state.isPlaying);
      els.playBtn.setAttribute('aria-pressed', state.isPlaying ? 'true' : 'false');
    }
    if (els.playIcon) {
      els.playIcon.innerHTML = getIcon(state.isPlaying ? 'stop' : 'play', { size: 12 });
    }
    if (els.playLabel) {
      els.playLabel.textContent = state.isPlaying ? dict.transport.stop : dict.transport.play;
    }

    if (els.testBtn) els.testBtn.disabled = isRecBusy || state.isAnalyzing;
    if (els.fileBtn) els.fileBtn.disabled = isRecBusy || state.isAnalyzing;

    if (els.toolsBtn) {
      els.toolsBtn.setAttribute('aria-expanded', state.toolsDrawerOpen ? 'true' : 'false');
      els.toolsBtn.classList.toggle('border-emerald-500/50', state.toolsDrawerOpen);
      els.toolsBtn.classList.toggle('text-emerald-300', state.toolsDrawerOpen);
      els.toolsBtn.classList.toggle('bg-emerald-500/10', state.toolsDrawerOpen);
    }
    if (els.toolsDrawer) {
      els.toolsDrawer.classList.toggle('hidden', !state.toolsDrawerOpen);
    }

    syncOptionButtons();

    const doc = typeof document !== 'undefined' ? document : null;
    const activeEl = doc ? doc.activeElement : null;
    if (els.titleInput && activeEl !== els.titleInput && els.titleInput.value !== state.scoreTitle) {
      els.titleInput.value = state.scoreTitle;
    }
    if (els.composerInput && activeEl !== els.composerInput && els.composerInput.value !== state.composer) {
      els.composerInput.value = state.composer;
    }
    if (els.bpmInput && activeEl !== els.bpmInput && Number(els.bpmInput.value) !== state.bpm) {
      els.bpmInput.value = String(state.bpm);
    }
    if (els.keyBadge) {
      els.keyBadge.textContent = dict.scoreHeader.keyBadge(state.keyName);
    }
    if (els.timeSigSelect && els.timeSigSelect.value !== state.timeSignature) {
      els.timeSigSelect.value = state.timeSignature;
    }
    if (els.scaleModeSelect && els.scaleModeSelect.value !== state.scaleMode) {
      els.scaleModeSelect.value = state.scaleMode;
    }
    if (els.saveStateBadge) {
      els.saveStateBadge.textContent = state.isDemo
        ? dict.status.demo
        : (state.isDirty ? dict.status.unsaved : dict.status.saved);
      els.saveStateBadge.className = state.isDemo
        ? 'px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-[10px] font-black text-sky-300'
        : (state.isDirty
          ? 'px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-black text-amber-300'
          : 'px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black text-emerald-300');
    }

    els.durBtns.forEach((btn) => {
      const val = Number(btn.getAttribute('data-hn-dur'));
      const active = Math.abs(state.activeDuration - val) < 0.01;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (els.dotBtn) {
      els.dotBtn.classList.toggle('is-active', state.activeDotted);
      els.dotBtn.setAttribute('aria-pressed', state.activeDotted ? 'true' : 'false');
    }
    if (els.tripletBtn) {
      els.tripletBtn.classList.toggle('is-active', state.activeTriplet);
      els.tripletBtn.setAttribute('aria-pressed', state.activeTriplet ? 'true' : 'false');
    }
    if (els.restBtn) {
      els.restBtn.classList.toggle('is-warning', restActive);
      els.restBtn.setAttribute('aria-pressed', restActive ? 'true' : 'false');
    }
    if (els.tieBtn) {
      els.tieBtn.disabled = !isPitchedSelected;
      els.tieBtn.classList.toggle('is-active', hasTieActive);
      els.tieBtn.setAttribute('aria-pressed', hasTieActive ? 'true' : 'false');
    }

    els.accBtns.forEach((btn) => { btn.disabled = !isPitchedSelected; });
    els.pitchStepBtns.forEach((btn) => { btn.disabled = !isPitchedSelected; });
    els.octaveStepBtns.forEach((btn) => { btn.disabled = !isPitchedSelected; });

    if (els.repeatStartBtn) {
      els.repeatStartBtn.disabled = !hasSelectedNote;
      els.repeatStartBtn.classList.toggle('is-active', hasRepeatStart);
      els.repeatStartBtn.setAttribute('aria-pressed', hasRepeatStart ? 'true' : 'false');
    }
    if (els.repeatEndBtn) {
      els.repeatEndBtn.disabled = !hasSelectedNote;
      els.repeatEndBtn.classList.toggle('is-active', hasRepeatEnd);
      els.repeatEndBtn.setAttribute('aria-pressed', hasRepeatEnd ? 'true' : 'false');
    }
    if (els.insertBeforeBtn) els.insertBeforeBtn.disabled = !hasSelectedNote;
    if (els.insertAfterBtn) els.insertAfterBtn.disabled = !hasSelectedNote;
    if (els.deleteBtn) els.deleteBtn.disabled = !hasSelectedNote;
    if (els.undoBtn) els.undoBtn.disabled = !state.canUndo;
    if (els.redoBtn) els.redoBtn.disabled = !state.canRedo;
    if (els.chordToggleBtn) {
      els.chordToggleBtn.classList.toggle('is-active', state.chordEditorOpen);
      els.chordToggleBtn.setAttribute('aria-expanded', state.chordEditorOpen ? 'true' : 'false');
    }
    if (els.chordEditor) {
      els.chordEditor.classList.toggle('hidden', !state.chordEditorOpen);
    }

    applyStaffMetaToDom(lastStaffMeta);
    if (state.chordEditorOpen) {
      applyChordEditorToDom(lastChordView);
    }
    applyStatusAndHint();
  };

  const syncDict = (nextDict = undefined, nextState = undefined) => {
    if (nextDict && typeof nextDict === 'object') {
      dict = normalizeDict(nextDict);
    }
    if (nextState && typeof nextState === 'object') {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els) return;

    if (els.root) els.root.setAttribute('aria-label', dict.title);
    if (els.lcdTitle) els.lcdTitle.textContent = dict.lcd.title;
    if (els.badge) els.badge.textContent = dict.badge;
    if (els.rawHumBtn) els.rawHumBtn.setAttribute('aria-label', dict.lcd.rawHumAriaLabel);
    if (els.freqLabel) els.freqLabel.textContent = dict.lcd.freqLabel;
    if (els.centsLabel) els.centsLabel.textContent = dict.lcd.centsLabel;
    if (els.clarityLabel) els.clarityLabel.textContent = dict.lcd.clarityLabel;
    if (els.elapsedLabel) els.elapsedLabel.textContent = dict.lcd.elapsedLabel;
    if (els.maxDur) els.maxDur.textContent = dict.lcd.maxDurationHint(MAX_RECORDING_SECONDS);
    if (els.levelLabel) els.levelLabel.textContent = dict.lcd.levelLabel;
    if (els.gateLabel) els.gateLabel.textContent = dict.lcd.gateLabel;
    if (els.cancelAnalysisBtn) {
      els.cancelAnalysisBtn.textContent = dict.transport.cancelAnalysis;
      els.cancelAnalysisBtn.setAttribute('aria-label', dict.transport.cancelAnalysisAriaLabel);
    }
    if (els.recBtn) els.recBtn.setAttribute('aria-label', dict.transport.recAriaLabel);
    if (els.playBtn) els.playBtn.setAttribute('aria-label', dict.transport.playAriaLabel);
    if (els.testBtn) els.testBtn.setAttribute('aria-label', dict.transport.testAriaLabel);
    if (els.testLabel) els.testLabel.textContent = dict.transport.test;
    if (els.fileBtn) els.fileBtn.setAttribute('aria-label', dict.transport.fileAriaLabel);
    if (els.fileLabel) els.fileLabel.textContent = dict.transport.file;
    if (els.saveBtn) els.saveBtn.setAttribute('aria-label', dict.transport.saveAriaLabel);
    if (els.saveLabel) els.saveLabel.textContent = dict.transport.save;
    if (els.newBtn) els.newBtn.setAttribute('aria-label', dict.transport.newAriaLabel);
    if (els.newLabel) els.newLabel.textContent = dict.transport.newBtn;
    if (els.toolsBtn) els.toolsBtn.setAttribute('aria-label', dict.transport.toolsAriaLabel);
    if (els.toolsLabel) els.toolsLabel.textContent = dict.transport.tools;
    if (els.a4Btn) els.a4Btn.setAttribute('aria-label', dict.transport.a4AriaLabel);
    if (els.a4Label) els.a4Label.textContent = dict.transport.a4Preview;

    if (els.toolsTitle) els.toolsTitle.textContent = dict.tools.title;
    if (els.toolsClose) els.toolsClose.setAttribute('aria-label', dict.chordEditor.close);
    if (els.toolsSecCapture) els.toolsSecCapture.textContent = dict.tools.sectionCapture;
    if (els.toolsSecDisplay) els.toolsSecDisplay.textContent = dict.tools.sectionDisplay;
    if (els.toolsSecTransform) els.toolsSecTransform.textContent = dict.tools.sectionTransform;
    if (els.toolsSecExport) els.toolsSecExport.textContent = dict.tools.sectionExport;
    if (els.gateTitle) els.gateTitle.textContent = dict.tools.noiseGateLabel;
    if (els.gateSlider) els.gateSlider.setAttribute('aria-label', dict.tools.noiseGateAriaLabel);
    if (els.calibrateBtn) {
      els.calibrateBtn.textContent = dict.tools.calibrateBtn;
      els.calibrateBtn.setAttribute('aria-label', dict.tools.calibrateAriaLabel);
    }
    if (els.transposeLabel) els.transposeLabel.textContent = dict.tools.transposeLabel;
    if (els.octaveLabel) els.octaveLabel.textContent = dict.tools.octaveLabel;
    els.transposeBtns.forEach((btn) => {
      btn.textContent = Number(btn.getAttribute('data-hn-transpose-btn')) < 0
        ? dict.tools.transposeDown
        : dict.tools.transposeUp;
    });
    els.octaveBtns.forEach((btn) => {
      btn.textContent = Number(btn.getAttribute('data-hn-octave-btn')) < 0
        ? dict.tools.octaveDown
        : dict.tools.octaveUp;
    });
    if (els.cleanupBtn) {
      els.cleanupBtn.textContent = dict.tools.cleanupBtn;
      els.cleanupBtn.setAttribute('aria-label', dict.tools.cleanupAriaLabel);
    }
    if (els.clearScoreBtn) {
      els.clearScoreBtn.setAttribute('aria-label', dict.tools.clearScoreAriaLabel);
      const span = els.clearScoreBtn.querySelector('span');
      if (span) span.textContent = dict.tools.clearScoreBtn;
    }
    if (els.exportGrid) {
      els.exportGrid.innerHTML = renderExportButtonsMarkup(dict);
    }

    if (els.titleLabel) els.titleLabel.textContent = dict.scoreHeader.titleLabel;
    if (els.titleInput) {
      els.titleInput.setAttribute('placeholder', dict.scoreHeader.titlePlaceholder);
      els.titleInput.setAttribute('aria-label', dict.scoreHeader.titleAriaLabel);
    }
    if (els.composerLabel) els.composerLabel.textContent = dict.scoreHeader.composerLabel;
    if (els.composerInput) els.composerInput.setAttribute('placeholder', dict.scoreHeader.composerPlaceholder);
    if (els.keyLabel) els.keyLabel.textContent = dict.scoreHeader.keyLabel;
    if (els.timeSigLabel) els.timeSigLabel.textContent = dict.scoreHeader.timeSigLabel;
    if (els.timeSigSelect) els.timeSigSelect.setAttribute('aria-label', dict.scoreHeader.timeSigAriaLabel);
    if (els.bpmLabel) els.bpmLabel.textContent = dict.scoreHeader.bpmLabel;
    if (els.bpmInput) els.bpmInput.setAttribute('aria-label', dict.scoreHeader.bpmAriaLabel);
    if (els.scaleLabel) els.scaleLabel.textContent = dict.scoreHeader.scaleModeLabel;
    if (els.scaleModeSelect) {
      els.scaleModeSelect.setAttribute('aria-label', dict.scoreHeader.scaleModeAriaLabel);
      els.scaleModeSelect.innerHTML = buildScaleModeOptionsMarkup(state.scaleMode, dict);
      els.scaleModeSelect.value = state.scaleMode;
    }

    if (els.staffScroll) els.staffScroll.setAttribute('aria-label', dict.staff.ariaLabel);
    if (els.staffEmptyTitle) els.staffEmptyTitle.textContent = dict.staff.emptyTitle;
    if (els.staffEmptyHint) els.staffEmptyHint.textContent = dict.staff.emptyHint;
    if (els.staffTapHint) els.staffTapHint.textContent = dict.staff.tapHint;
    if (els.staffScrollHint) els.staffScrollHint.textContent = dict.staff.scrollHint;

    if (els.editDeck) els.editDeck.setAttribute('aria-label', dict.editDeck.label);
    if (els.deckRowRhythm) els.deckRowRhythm.setAttribute('aria-label', dict.editDeck.rowRhythmLabel);
    if (els.deckRowPitch) els.deckRowPitch.setAttribute('aria-label', dict.editDeck.rowPitchLabel);
    if (els.deckRowAction) els.deckRowAction.setAttribute('aria-label', dict.editDeck.rowActionLabel);
    els.durBtns.forEach((btn) => {
      const beats = Number(btn.getAttribute('data-hn-dur'));
      const typeKey = DURATION_TYPE_MAP[beats] || 'quarter';
      const label = dict.editDeck.durations[typeKey] || typeKey;
      btn.title = label;
      btn.setAttribute('aria-label', label);
    });
    if (els.dotBtn) {
      els.dotBtn.title = dict.editDeck.dot;
      els.dotBtn.setAttribute('aria-label', dict.editDeck.dotAriaLabel);
    }
    if (els.tripletBtn) {
      els.tripletBtn.title = dict.editDeck.triplet;
      els.tripletBtn.setAttribute('aria-label', dict.editDeck.tripletAriaLabel);
    }
    if (els.restBtn) {
      els.restBtn.title = dict.editDeck.rest;
      els.restBtn.setAttribute('aria-label', dict.editDeck.restAriaLabel);
    }
    if (els.tieBtn) {
      els.tieBtn.title = dict.editDeck.tie;
      els.tieBtn.setAttribute('aria-label', dict.editDeck.tieAriaLabel);
    }
    els.accBtns.forEach((btn) => {
      const kind = btn.getAttribute('data-hn-acc-btn');
      if (kind === 'sharp') {
        btn.title = dict.editDeck.sharp;
        btn.setAttribute('aria-label', dict.editDeck.sharpAriaLabel);
      } else if (kind === 'flat') {
        btn.title = dict.editDeck.flat;
        btn.setAttribute('aria-label', dict.editDeck.flatAriaLabel);
      } else {
        btn.title = dict.editDeck.natural;
        btn.setAttribute('aria-label', dict.editDeck.naturalAriaLabel);
      }
    });
    els.pitchStepBtns.forEach((btn) => {
      const isDown = Number(btn.getAttribute('data-hn-pitch-step')) < 0;
      btn.textContent = isDown ? dict.editDeck.pitchDown : dict.editDeck.pitchUp;
      btn.setAttribute('aria-label', isDown ? dict.editDeck.pitchDownAriaLabel : dict.editDeck.pitchUpAriaLabel);
    });
    els.octaveStepBtns.forEach((btn) => {
      const isDown = Number(btn.getAttribute('data-hn-octave-step')) < 0;
      btn.textContent = isDown ? dict.editDeck.octaveDown : dict.editDeck.octaveUp;
      btn.setAttribute('aria-label', isDown ? dict.editDeck.octaveDownAriaLabel : dict.editDeck.octaveUpAriaLabel);
    });
    if (els.repeatStartBtn) {
      els.repeatStartBtn.title = dict.editDeck.repeatStart;
      els.repeatStartBtn.setAttribute('aria-label', dict.editDeck.repeatStart);
    }
    if (els.repeatEndBtn) {
      els.repeatEndBtn.title = dict.editDeck.repeatEnd;
      els.repeatEndBtn.setAttribute('aria-label', dict.editDeck.repeatEnd);
    }
    if (els.insertBeforeBtn) els.insertBeforeBtn.textContent = dict.editDeck.insertBefore;
    if (els.insertAfterBtn) els.insertAfterBtn.textContent = dict.editDeck.insertAfter;
    if (els.appendBtn) els.appendBtn.textContent = dict.editDeck.appendNote;
    if (els.deleteBtn) {
      const span = els.deleteBtn.querySelector('span');
      if (span) span.textContent = dict.editDeck.deleteNote;
    }
    if (els.undoBtn) {
      els.undoBtn.title = dict.editDeck.undo;
      els.undoBtn.setAttribute('aria-label', dict.editDeck.undoAriaLabel);
    }
    if (els.redoBtn) {
      els.redoBtn.title = dict.editDeck.redo;
      els.redoBtn.setAttribute('aria-label', dict.editDeck.redoAriaLabel);
    }
    if (els.chordToggleBtn) {
      els.chordToggleBtn.textContent = dict.editDeck.chordBtn;
      els.chordToggleBtn.setAttribute('aria-label', dict.editDeck.chordAriaLabel);
    }
    if (els.chordTitle) els.chordTitle.textContent = dict.chordEditor.title;
    if (els.chordPrevBar) els.chordPrevBar.setAttribute('aria-label', dict.chordEditor.prevBarAriaLabel);
    if (els.chordNextBar) els.chordNextBar.setAttribute('aria-label', dict.chordEditor.nextBarAriaLabel);
    if (els.chordClose) els.chordClose.setAttribute('aria-label', dict.chordEditor.close);
    if (els.chordPreviewBtn) {
      const span = els.chordPreviewBtn.querySelector('span');
      if (span) span.textContent = dict.chordEditor.previewChord;
    }
    if (els.chordSuggestBtn) els.chordSuggestBtn.textContent = dict.chordEditor.autoSuggest;
    if (els.chordClearSlotBtn) els.chordClearSlotBtn.textContent = dict.chordEditor.clearSlot;
    if (els.chordClearBarBtn) els.chordClearBarBtn.textContent = dict.chordEditor.clearBar;

    syncState();
    applyReadingToDom(lastReading);
  };

  const handleRootClick = (event) => {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;

    const btn = target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.hasAttribute('data-hn-rec-btn')) return invoke('onToggleRec');
    if (btn.hasAttribute('data-hn-play-btn')) return invoke('onTogglePlay');
    if (btn.hasAttribute('data-hn-test-btn')) return invoke('onTestDemo');
    if (btn.hasAttribute('data-hn-file-btn')) {
      if (els && els.fileInput) {
        els.fileInput.value = '';
        els.fileInput.click();
      }
      return;
    }
    if (btn.hasAttribute('data-hn-save-btn')) return invoke('onSave');
    if (btn.hasAttribute('data-hn-new-btn')) return invoke('onNew');
    if (btn.hasAttribute('data-hn-tools-btn')) return invoke('onToggleTools');
    if (btn.hasAttribute('data-hn-tools-close')) return invoke('onToggleTools', false);
    if (btn.hasAttribute('data-hn-a4-btn')) return invoke('onOpenA4');
    if (btn.hasAttribute('data-hn-cancel-analysis-btn')) return invoke('onCancelAnalysis');
    if (btn.hasAttribute('data-hn-raw-hum-btn')) return invoke('onToggleRawHum');
    if (btn.hasAttribute('data-hn-calibrate-btn')) return invoke('onCalibrate');
    if (btn.hasAttribute('data-hn-cleanup-btn')) return invoke('onCleanup');
    if (btn.hasAttribute('data-hn-clear-score-btn')) return invoke('onClearScore');

    if (btn.hasAttribute('data-hn-option-toggle')) {
      const key = btn.getAttribute('data-hn-option-toggle');
      return invoke('onToggleOption', key);
    }
    if (btn.hasAttribute('data-hn-transpose-btn')) {
      return invoke('onTranspose', Number(btn.getAttribute('data-hn-transpose-btn')));
    }
    if (btn.hasAttribute('data-hn-octave-btn')) {
      return invoke('onShiftOctave', Number(btn.getAttribute('data-hn-octave-btn')));
    }
    if (btn.hasAttribute('data-hn-export')) {
      return invoke('onExport', btn.getAttribute('data-hn-export'));
    }

    if (btn.hasAttribute('data-hn-dur')) {
      return invoke('onSelectDuration', Number(btn.getAttribute('data-hn-dur')));
    }
    if (btn.hasAttribute('data-hn-dot-btn')) return invoke('onToggleDot');
    if (btn.hasAttribute('data-hn-triplet-btn')) return invoke('onToggleTriplet');
    if (btn.hasAttribute('data-hn-rest-btn')) return invoke('onToggleRest');
    if (btn.hasAttribute('data-hn-tie-btn')) return invoke('onToggleTie');
    if (btn.hasAttribute('data-hn-acc-btn')) {
      return invoke('onAccidental', btn.getAttribute('data-hn-acc-btn'));
    }
    if (btn.hasAttribute('data-hn-pitch-step')) {
      return invoke('onPitchStep', Number(btn.getAttribute('data-hn-pitch-step')));
    }
    if (btn.hasAttribute('data-hn-octave-step')) {
      return invoke('onOctaveStep', Number(btn.getAttribute('data-hn-octave-step')));
    }
    if (btn.hasAttribute('data-hn-repeat-start-btn')) return invoke('onToggleRepeatStart');
    if (btn.hasAttribute('data-hn-repeat-end-btn')) return invoke('onToggleRepeatEnd');
    if (btn.hasAttribute('data-hn-insert-before-btn')) return invoke('onInsertBefore');
    if (btn.hasAttribute('data-hn-insert-after-btn')) return invoke('onInsertAfter');
    if (btn.hasAttribute('data-hn-append-btn')) return invoke('onAppendNote');
    if (btn.hasAttribute('data-hn-delete-btn')) return invoke('onDeleteNote');
    if (btn.hasAttribute('data-hn-undo-btn')) return invoke('onUndo');
    if (btn.hasAttribute('data-hn-redo-btn')) return invoke('onRedo');
    if (btn.hasAttribute('data-hn-chord-toggle-btn')) return invoke('onToggleChordEditor');

    if (btn.hasAttribute('data-hn-chord-prev-bar')) return invoke('onChordPrevBar');
    if (btn.hasAttribute('data-hn-chord-next-bar')) return invoke('onChordNextBar');
    if (btn.hasAttribute('data-hn-chord-close')) return invoke('onChordClose');
    if (btn.hasAttribute('data-hn-chord-slot')) {
      return invoke('onChordSelectSlot', Number(btn.getAttribute('data-hn-chord-slot')));
    }
    if (btn.hasAttribute('data-hn-chord-diatonic-btn')) {
      return invoke('onChordSelectDiatonic', btn.getAttribute('data-hn-chord-diatonic-btn'));
    }
    if (btn.hasAttribute('data-hn-chord-root')) {
      return invoke('onChordSelectRoot', Number(btn.getAttribute('data-hn-chord-root')));
    }
    if (btn.hasAttribute('data-hn-chord-quality')) {
      return invoke('onChordSelectQuality', btn.getAttribute('data-hn-chord-quality'));
    }
    if (btn.hasAttribute('data-hn-chord-bass')) {
      const raw = btn.getAttribute('data-hn-chord-bass');
      return invoke('onChordSelectBass', raw === 'none' ? null : Number(raw));
    }
    if (btn.hasAttribute('data-hn-chord-expand')) return invoke('onChordToggleExpanded');
    if (btn.hasAttribute('data-hn-chord-preview')) return invoke('onChordPreview');
    if (btn.hasAttribute('data-hn-chord-suggest')) return invoke('onChordAutoSuggest');
    if (btn.hasAttribute('data-hn-chord-clear-slot')) return invoke('onChordClearSlot');
    if (btn.hasAttribute('data-hn-chord-clear-bar')) return invoke('onChordClearBar');
  };

  const handleRootInput = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;

    if (target.hasAttribute('data-hn-gate-slider')) {
      const db = clampInt(target.value, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, state.noiseGateDb);
      state.noiseGateDb = db;
      if (els && els.gateValue) els.gateValue.textContent = `${db} dB`;
      if (els && els.gateReadout) els.gateReadout.textContent = dict.lcd.formatDb(db);
      if (els && els.meterGate && els.meterGate.style) els.meterGate.style.left = `${toDbPercent(db)}%`;
      invoke('onNoiseGateChange', db, { commit: false });
      return;
    }

    if (target.hasAttribute('data-hn-title-input')) {
      invoke('onTitleChange', String(target.value || ''), { commit: false });
      return;
    }

    if (target.hasAttribute('data-hn-composer-input')) {
      invoke('onComposerChange', String(target.value || ''), { commit: false });
      return;
    }

    if (target.hasAttribute('data-hn-bpm-input')) {
      const num = Math.round(Number(target.value));
      if (Number.isFinite(num) && num >= BPM_MIN && num <= BPM_MAX) {
        invoke('onBpmChange', num, { commit: false });
      }
    }
  };

  const handleRootChange = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;

    if (target.hasAttribute('data-hn-file-input')) {
      const file = target.files && target.files[0] ? target.files[0] : null;
      if (file) {
        invoke('onFileSelect', file);
      }
      target.value = '';
      return;
    }

    if (target.hasAttribute('data-hn-gate-slider')) {
      const db = clampInt(target.value, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, state.noiseGateDb);
      invoke('onNoiseGateChange', db, { commit: true });
      return;
    }

    if (target.hasAttribute('data-hn-title-input')) {
      invoke('onTitleChange', String(target.value || ''), { commit: true });
      return;
    }

    if (target.hasAttribute('data-hn-composer-input')) {
      invoke('onComposerChange', String(target.value || ''), { commit: true });
      return;
    }

    if (target.hasAttribute('data-hn-time-sig')) {
      invoke('onTimeSigChange', getTimeSignature(target.value).id);
      return;
    }

    if (target.hasAttribute('data-hn-bpm-input')) {
      const clamped = clampInt(target.value, BPM_MIN, BPM_MAX, state.bpm);
      target.value = String(clamped);
      invoke('onBpmChange', clamped, { commit: true });
      return;
    }

    if (target.hasAttribute('data-hn-scale-mode')) {
      invoke('onScaleModeChange', target.value === 'diatonic' ? 'diatonic' : 'chromatic');
    }
  };

  const bindListeners = () => {
    if (!els || !els.root) return;
    els.root.addEventListener('click', handleRootClick);
    els.root.addEventListener('input', handleRootInput);
    els.root.addEventListener('change', handleRootChange);
  };

  const unbindListeners = () => {
    if (!els || !els.root) return;
    els.root.removeEventListener('click', handleRootClick);
    els.root.removeEventListener('input', handleRootInput);
    els.root.removeEventListener('change', handleRootChange);
  };

  const updateLivePitch = (reading) => {
    lastReading = reading && typeof reading === 'object' ? { ...reading } : null;
    applyReadingToDom(lastReading);
  };

  const clearLivePitch = () => {
    lastReading = null;
    applyReadingToDom(null);
  };

  const updateAnalysisProgress = (pct, stage = '') => {
    state.analysisProgressPct = clampInt(pct, 0, 100, 0);
    if (typeof stage === 'string') {
      state.analysisStage = stage;
    }
    if (!els) return;
    if (els.analysisText) {
      const stageLabel = dict.analysisStages[state.analysisStage] || dict.analysisStages.preprocess;
      els.analysisText.textContent = dict.lcd.analyzingHint(stageLabel, state.analysisProgressPct);
    }
    if (els.progressBar) {
      els.progressBar.setAttribute('aria-valuenow', String(state.analysisProgressPct));
    }
    if (els.progressFill && els.progressFill.style) {
      els.progressFill.style.width = `${state.analysisProgressPct}%`;
    }
    applyStatusAndHint();
  };

  const syncChordEditor = (chordData) => {
    lastChordView = chordData && typeof chordData === 'object' ? { ...chordData } : null;
    applyChordEditorToDom(lastChordView);
  };

  const syncStaffMeta = (meta) => {
    lastStaffMeta = meta && typeof meta === 'object' ? { ...meta } : null;
    applyStaffMetaToDom(lastStaffMeta);
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!nextCallbacks || typeof nextCallbacks !== 'object') return;
    Object.keys(callbacks).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(nextCallbacks, key)) {
        callbacks[key] = typeof nextCallbacks[key] === 'function' ? nextCallbacks[key] : null;
      }
    });
  };

  const unmount = () => {
    unbindListeners();
    if (containerEl) {
      containerEl.innerHTML = '';
    }
    containerEl = null;
    els = null;
  };

  const mount = (container, initialState = undefined, initialDict = undefined) => {
    if (!container) return false;
    unmount();
    if (initialState && typeof initialState === 'object') {
      state = normalizeState({ ...state, ...initialState });
    }
    if (initialDict && typeof initialDict === 'object') {
      dict = normalizeDict(initialDict);
    }
    containerEl = container;
    containerEl.innerHTML = renderDetectorMarkup(state, dict);
    els = queryElements(containerEl);
    bindListeners();
    syncState();
    applyReadingToDom(lastReading);
    return true;
  };

  const getStaffMountEl = () => (els ? els.staffMount : null);
  const getScrollContainerEl = () => (els ? els.staffScroll : null);
  const getElements = () => (els ? { ...els } : null);
  const isMounted = () => Boolean(containerEl && els);

  const dispose = () => {
    unmount();
    lastReading = null;
    lastChordView = null;
    lastStaffMeta = null;
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    mount,
    unmount,
    syncState,
    syncDict,
    updateLivePitch,
    clearLivePitch,
    updateAnalysisProgress,
    syncChordEditor,
    syncStaffMeta,
    getStaffMountEl,
    getScrollContainerEl,
    setCallbacks,
    getElements,
    isMounted,
    dispose
  });
}

export default createDetectorView;
