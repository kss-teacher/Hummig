import {
  DEFAULT_A4_FREQ,
  TUNER_IN_TUNE_CENTS
} from '../../../shared/core/constants.js';
import { escapeAttr, escapeHtml } from '../../../shared/ui/domHelpers.js';
import { getIcon } from '../../../shared/ui/icons.js';
import {
  DEFAULT_TUNER_PRESET_ID,
  TUNER_INSTRUMENT_GROUPS,
  getPresetStrings,
  getTunerPreset,
  getTunerPresetsByInstrument,
  resolveTunerPresetId
} from '../data/presets.js';
import {
  DEFAULT_DIRECTION,
  DEFAULT_WAVE_TYPE,
  VALID_DIRECTIONS,
  VALID_WAVE_TYPES
} from '../engine/arpeggiator.js';
import { ko } from '../i18n/ko.js';

const DEFAULT_MAX_DISPLAY_CENTS = 50;
const METER_MAJOR_TICKS = Object.freeze([0, 25, 50, 75, 100]);
const METER_ALL_TICKS = Object.freeze([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);

const LOCK_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const UNLOCK_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
const VOLUME_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';

const NOTE_COLOR_CLASSES = Object.freeze([
  'text-white',
  'text-slate-300',
  'text-emerald-400',
  'text-emerald-300',
  'text-amber-300',
  'text-rose-400',
  'opacity-65'
]);

const STATUS_PILL_CLASSES = Object.freeze([
  'bg-slate-900',
  'border-slate-700',
  'text-slate-300',
  'bg-sky-500/15',
  'border-sky-500/40',
  'text-sky-300',
  'bg-emerald-500/20',
  'border-emerald-400/60',
  'text-emerald-300',
  'bg-emerald-500/30',
  'border-emerald-300',
  'text-emerald-100',
  'bg-amber-500/15',
  'border-amber-500/45',
  'text-amber-300',
  'bg-rose-500/15',
  'border-rose-500/45',
  'text-rose-300'
]);

const NEEDLE_COLOR_CLASSES = Object.freeze([
  'bg-slate-400',
  'bg-emerald-400',
  'bg-emerald-300',
  'bg-amber-400',
  'bg-rose-400',
  'shadow-[0_0_12px_rgba(52,211,153,0.75)]',
  'shadow-[0_0_16px_rgba(110,231,183,0.9)]',
  'shadow-[0_0_12px_rgba(251,191,36,0.6)]',
  'shadow-[0_0_12px_rgba(251,113,133,0.6)]'
]);

const DISPLAY_RING_CLASSES = Object.freeze([
  'border-emerald-500/50',
  'border-emerald-400/80',
  'border-amber-500/40',
  'border-rose-500/40',
  'shadow-[0_0_24px_rgba(16,185,129,0.28)]'
]);

const DIRECTION_COLOR_CLASSES = Object.freeze([
  'text-slate-400',
  'text-emerald-300',
  'text-amber-300',
  'text-rose-300'
]);

const STRING_BTN_STATE_CLASSES = Object.freeze([
  'border-slate-700',
  'bg-slate-900/90',
  'text-slate-200',
  'border-emerald-400',
  'bg-emerald-500/20',
  'text-emerald-100',
  'shadow-[0_0_14px_rgba(16,185,129,0.32)]',
  'border-amber-400/80',
  'bg-amber-500/15',
  'text-amber-100',
  'border-rose-400/80',
  'bg-rose-500/15',
  'text-rose-100',
  'border-sky-400/80',
  'bg-sky-500/15',
  'text-sky-100',
  'ring-2',
  'ring-emerald-400/60'
]);

const LOCK_BTN_STATE_CLASSES = Object.freeze([
  'border-slate-700/90',
  'bg-slate-950/80',
  'text-slate-400',
  'hover:text-slate-200',
  'border-sky-400/60',
  'bg-sky-500/20',
  'text-sky-200'
]);

const toNullableInt = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.round(numeric);
};

const toPositive = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const toNonNegative = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const normalizeDirection = (value) => (
  VALID_DIRECTIONS.includes(value) ? value : DEFAULT_DIRECTION
);

const normalizeWaveType = (value) => (
  VALID_WAVE_TYPES.includes(value) ? value : DEFAULT_WAVE_TYPE
);

const normalizeDict = (dict) => {
  const source = dict && typeof dict === 'object' ? dict : {};
  return {
    ...ko,
    ...source,
    instrumentLabels: {
      ...ko.instrumentLabels,
      ...(source.instrumentLabels && typeof source.instrumentLabels === 'object' ? source.instrumentLabels : {})
    },
    presetLabels: {
      ...ko.presetLabels,
      ...(source.presetLabels && typeof source.presetLabels === 'object' ? source.presetLabels : {})
    },
    arpDirections: {
      ...ko.arpDirections,
      ...(source.arpDirections && typeof source.arpDirections === 'object' ? source.arpDirections : {})
    },
    waveTypes: {
      ...ko.waveTypes,
      ...(source.waveTypes && typeof source.waveTypes === 'object' ? source.waveTypes : {})
    },
    directionText: {
      ...ko.directionText,
      ...(source.directionText && typeof source.directionText === 'object' ? source.directionText : {})
    }
  };
};

const normalizeState = (rawState = {}) => {
  const src = rawState && typeof rawState === 'object' ? rawState : {};
  const presetId = resolveTunerPresetId(src.presetId ?? DEFAULT_TUNER_PRESET_ID);
  const preset = getTunerPreset(presetId);
  const a4Freq = toPositive(src.a4Freq, DEFAULT_A4_FREQ);
  const isChromatic = preset.mode === 'chromatic';
  const rawLocked = toNullableInt(src.lockedStringNumber);
  const validLocked = (!isChromatic && rawLocked !== null && preset.strings.some((s) => s.stringNumber === rawLocked))
    ? rawLocked
    : null;
  const isArpPlaying = Boolean(src.isArpPlaying);
  const isRefPlaying = Boolean(src.isRefPlaying);
  const activeAudioStringNumber = toNullableInt(src.activeAudioStringNumber);
  const activeAudioMidi = toNullableInt(src.activeAudioMidi);
  const activeAudioFreq = Number.isFinite(Number(src.activeAudioFreq)) ? Number(src.activeAudioFreq) : 0;
  const activeAudioLabel = typeof src.activeAudioLabel === 'string' ? src.activeAudioLabel : '';
  const arpStepIndex = toNullableInt(src.arpStepIndex);
  const arpTotalSteps = toNonNegative(src.arpTotalSteps, 0);
  const isA4RefActive = Boolean(
    src.isA4RefActive !== undefined
      ? src.isA4RefActive
      : (isRefPlaying && activeAudioStringNumber === null && activeAudioMidi === 69)
  );

  return {
    presetId,
    instrument: preset.instrument,
    mode: preset.mode,
    a4Freq,
    inTuneCents: toNonNegative(src.inTuneCents, TUNER_IN_TUNE_CENTS),
    maxDisplayCents: toPositive(src.maxDisplayCents, DEFAULT_MAX_DISPLAY_CENTS),
    isRunning: Boolean(src.isRunning),
    lockedStringNumber: validLocked,
    direction: normalizeDirection(src.direction),
    waveType: normalizeWaveType(src.waveType),
    loop: Boolean(src.loop),
    isArpPlaying,
    isRefPlaying,
    isA4RefActive,
    activeAudioStringNumber,
    activeAudioMidi,
    activeAudioFreq,
    activeAudioLabel,
    arpStepIndex,
    arpTotalSteps
  };
};

const getPresetLabel = (preset, dict) => (
  (preset && dict.presetLabels[preset.id]) || (preset && preset.label) || ''
);

const getLockedStringSpec = (state) => {
  if (state.mode === 'chromatic' || state.lockedStringNumber === null) return null;
  const strings = getPresetStrings(state.presetId, state.a4Freq);
  return strings.find((item) => item.stringNumber === state.lockedStringNumber) || null;
};

const computeToleranceZone = (inTuneCents, maxDisplayCents) => {
  const safeMax = toPositive(maxDisplayCents, DEFAULT_MAX_DISPLAY_CENTS);
  const safeTol = Math.max(0, Math.min(safeMax, toNonNegative(inTuneCents, TUNER_IN_TUNE_CENTS)));
  const width = Math.max(4, Math.min(100, (safeTol / safeMax) * 100));
  const left = (100 - width) / 2;
  return { left, width };
};

const formatTickMarkup = () => METER_ALL_TICKS.map((pct) => {
  const isCenter = pct === 50;
  const isMajor = METER_MAJOR_TICKS.includes(pct);
  const cls = isCenter
    ? 'absolute top-0 bottom-0 w-0.5 bg-emerald-400/90 -translate-x-1/2'
    : (isMajor
      ? 'absolute top-1.5 bottom-1.5 w-px bg-slate-500/80 -translate-x-1/2'
      : 'absolute top-3 bottom-3 w-px bg-slate-700/80 -translate-x-1/2');
  return `<span class="${cls}" style="left:${pct}%" aria-hidden="true"></span>`;
}).join('');

const resolveHintText = (state, dict, reading) => {
  if (state.isArpPlaying && state.arpTotalSteps > 0 && state.arpStepIndex !== null) {
    return dict.arpPlayingStep(
      state.activeAudioStringNumber,
      state.activeAudioLabel || '',
      state.arpStepIndex + 1,
      state.arpTotalSteps
    );
  }
  if (state.isRefPlaying && state.activeAudioFreq > 0) {
    const label = state.activeAudioLabel || (state.activeAudioMidi === 69 ? 'A4' : '—');
    return dict.refTonePlaying(label, state.activeAudioFreq);
  }
  if (reading && reading.hasSignal && reading.isHeld) {
    return dict.heldHint;
  }
  if (state.mode === 'chromatic') {
    return state.isRunning && (!reading || !reading.hasSignal)
      ? dict.listeningHint
      : dict.chromaticHint;
  }
  const lockedSpec = getLockedStringSpec(state);
  if (lockedSpec) {
    return dict.lockHint(lockedSpec.stringNumber, lockedSpec.label);
  }
  if (state.isRunning && (!reading || !reading.hasSignal)) {
    return dict.listeningHint;
  }
  return dict.autoHint;
};

const getStringGridClass = (count) => (
  count >= 6 ? 'grid grid-cols-3 sm:grid-cols-6 gap-2' : 'grid grid-cols-4 gap-2'
);

export function buildPresetOptionsMarkup(selectedPresetId = DEFAULT_TUNER_PRESET_ID, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeId = resolveTunerPresetId(selectedPresetId);

  return TUNER_INSTRUMENT_GROUPS.map((instrument) => {
    const presets = getTunerPresetsByInstrument(instrument);
    if (presets.length === 0) return '';
    const groupLabel = dict.instrumentLabels[instrument] || instrument;
    const options = presets.map((preset) => {
      const selectedAttr = preset.id === safeId ? ' selected' : '';
      const label = getPresetLabel(preset, dict);
      return `<option value="${escapeAttr(preset.id)}"${selectedAttr}>${escapeHtml(label)}</option>`;
    }).join('');
    return `<optgroup label="${escapeAttr(groupLabel)}">${options}</optgroup>`;
  }).join('');
}

export function buildDirectionOptionsMarkup(selectedDirection = DEFAULT_DIRECTION, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeDirection = normalizeDirection(selectedDirection);
  return VALID_DIRECTIONS.map((dir) => {
    const selectedAttr = dir === safeDirection ? ' selected' : '';
    const label = dict.arpDirections[dir] || dir;
    return `<option value="${escapeAttr(dir)}"${selectedAttr}>${escapeHtml(label)}</option>`;
  }).join('');
}

export function buildWaveOptionsMarkup(selectedWave = DEFAULT_WAVE_TYPE, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeWave = normalizeWaveType(selectedWave);
  return VALID_WAVE_TYPES.map((wave) => {
    const selectedAttr = wave === safeWave ? ' selected' : '';
    const label = dict.waveTypes[wave] || wave;
    return `<option value="${escapeAttr(wave)}"${selectedAttr}>${escapeHtml(label)}</option>`;
  }).join('');
}

export function renderStringsMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const strings = getPresetStrings(state.presetId, state.a4Freq);
  if (strings.length === 0) return '';

  return strings.map((spec) => {
    const num = spec.stringNumber;
    const isLocked = state.lockedStringNumber === num;
    const isAudioActive = (state.isArpPlaying || state.isRefPlaying) && state.activeAudioStringNumber === num;
    const freqText = `${Number(spec.displayFreq || spec.freq).toFixed(1)}`;
    const playAria = dict.stringPlayAriaLabel(num, spec.label, spec.freq);
    const lockAria = isLocked
      ? dict.stringUnlockAriaLabel
      : dict.stringLockAriaLabel(num, spec.label);
    const cardStateCls = isAudioActive
      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100 ring-2 ring-emerald-400/60 shadow-[0_0_14px_rgba(16,185,129,0.32)]'
      : (isLocked
        ? 'border-sky-400/80 bg-sky-500/15 text-sky-100'
        : 'border-slate-700 bg-slate-900/90 text-slate-200');
    const lockStateCls = isLocked
      ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
      : 'border-slate-700/90 bg-slate-950/80 text-slate-400 hover:text-slate-200';

    return `<div class="flex flex-col gap-1" data-tuner-string-card="${num}">
      <button type="button" data-tuner-string-btn="${num}" aria-label="${escapeAttr(playAria)}" aria-pressed="${isAudioActive ? 'true' : 'false'}" class="rounded-xl border px-1.5 py-2 min-h-[60px] flex flex-col items-center justify-center gap-0.5 transition cursor-pointer select-none active:scale-95 focus-visible:outline-2 focus-visible:outline-emerald-400 ${cardStateCls}">
        <span class="text-[10px] font-black tracking-wide opacity-75 tabular-nums">${escapeHtml(dict.stringButtonShort(num))}</span>
        <span class="text-base font-black leading-none">${escapeHtml(spec.note)}<sub class="text-[10px] font-bold opacity-80 ml-0.5">${spec.octave}</sub></span>
        <span class="text-[9px] font-bold opacity-70 tabular-nums">${escapeHtml(freqText)}</span>
      </button>
      <button type="button" data-tuner-lock-btn="${num}" aria-label="${escapeAttr(lockAria)}" aria-pressed="${isLocked ? 'true' : 'false'}" class="rounded-lg border min-h-[24px] px-1 flex items-center justify-center gap-1 text-[9px] font-extrabold transition cursor-pointer select-none active:scale-95 focus-visible:outline-2 focus-visible:outline-sky-400 ${lockStateCls}">
        <span data-tuner-lock-icon="${num}">${isLocked ? LOCK_SVG : UNLOCK_SVG}</span>
        <span>${escapeHtml(isLocked ? dict.modeLock : dict.stringButtonShort(num))}</span>
      </button>
    </div>`;
  }).join('');
}

export function renderTunerMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const strings = getPresetStrings(state.presetId, state.a4Freq);
  const isChromatic = state.mode === 'chromatic' || strings.length === 0;
  const lockedSpec = getLockedStringSpec(state);
  const zone = computeToleranceZone(state.inTuneCents, state.maxDisplayCents);

  const micBtnClass = state.isRunning
    ? 'studio-btn-rose min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center gap-2'
    : 'studio-btn-primary min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center gap-2';
  const micIcon = getIcon(state.isRunning ? 'stop' : 'mic', { size: 14 });
  const micText = state.isRunning ? dict.micStop : dict.micStart;
  const micAria = state.isRunning ? dict.micStopAriaLabel : dict.micStartAriaLabel;

  const arpBtnClass = state.isArpPlaying
    ? 'studio-btn-rose min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center gap-2'
    : 'studio-btn-muted min-h-[44px] px-4 text-sm font-black text-emerald-300 border-emerald-500/40 inline-flex items-center justify-center gap-2';
  const arpIcon = getIcon(state.isArpPlaying ? 'stop' : 'play', { size: 13 });
  const arpText = state.isArpPlaying ? dict.arpStop : dict.arpPlay;
  const arpAria = state.isArpPlaying ? dict.arpStopAriaLabel : dict.arpPlayAriaLabel;

  const a4BtnClass = state.isA4RefActive
    ? 'studio-btn-rose min-h-[38px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap'
    : 'studio-btn-muted min-h-[38px] px-3 text-xs font-extrabold text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap';

  const loopBtnClass = state.loop
    ? 'studio-btn-muted min-h-[38px] px-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
    : 'studio-btn-muted min-h-[38px] px-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 text-slate-400';
  const loopDotClass = state.loop
    ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0'
    : 'w-2 h-2 rounded-full bg-slate-500 shrink-0';

  const modeBadgeText = isChromatic
    ? dict.modeChromatic
    : (lockedSpec ? dict.modeLock : dict.modeAuto);
  const modeBadgeClass = isChromatic
    ? 'px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-black tracking-wider text-slate-300 uppercase'
    : (lockedSpec
      ? 'px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-black tracking-wider text-sky-300 uppercase'
      : 'px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black tracking-wider text-emerald-300 uppercase');

  const initialNote = lockedSpec ? lockedSpec.note : '—';
  const initialOctave = lockedSpec ? String(lockedSpec.octave) : '';
  const initialTargetFreq = lockedSpec ? dict.formatTargetFreq(lockedSpec.displayFreq || lockedSpec.freq) : '—';
  const initialStringChip = lockedSpec ? dict.lockBadgeText(lockedSpec.stringNumber, lockedSpec.label) : '';
  const initialStatusText = state.isRunning ? dict.statusListening : dict.statusIdle;
  const initialHintText = resolveHintText(state, dict, null);

  return `<section class="w-full space-y-3" data-tuner-root="true" role="region" aria-label="${escapeAttr(dict.title)}">
    <div class="studio-display p-4 space-y-3 transition-colors" data-tuner-display="true">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="text-sm font-black text-white truncate" data-tuner-title="true">${escapeHtml(dict.title)}</h2>
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black tracking-wider uppercase text-emerald-300 shrink-0" data-tuner-badge="true">${escapeHtml(dict.badge)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 tabular-nums" data-tuner-a4-chip="true">${escapeHtml(dict.a4Label(state.a4Freq))}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-400 tabular-nums" data-tuner-tol-chip="true">${escapeHtml(dict.toleranceLabel(state.inTuneCents))}</span>
          <span class="px-2.5 py-0.5 rounded-full border text-[10px] font-black tracking-wider bg-slate-900 border-slate-700 text-slate-300" data-tuner-status-pill="true" aria-live="polite">${escapeHtml(initialStatusText)}</span>
        </div>
      </div>

      <div class="flex flex-col items-center justify-center py-1 gap-1.5">
        <span class="${lockedSpec ? 'px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-black text-sky-300' : 'hidden px-2.5 py-0.5 rounded-full bg-slate-800/90 border border-slate-700 text-[10px] font-black text-slate-300'}" data-tuner-string-chip="true">${escapeHtml(initialStringChip)}</span>

        <div class="flex items-baseline justify-center gap-1 min-h-[64px]">
          <span class="text-6xl font-black tracking-tight leading-none text-white tabular-nums transition-colors" data-tuner-note="true">${escapeHtml(initialNote)}</span>
          <span class="text-2xl font-extrabold text-slate-400 leading-none tabular-nums" data-tuner-octave="true">${escapeHtml(initialOctave)}</span>
        </div>

        <div class="flex items-center justify-center gap-3 text-xs font-extrabold flex-wrap">
          <span class="text-slate-400" data-tuner-direction="true">${escapeHtml(dict.directionText.none)}</span>
          <span class="text-slate-600" aria-hidden="true">·</span>
          <span class="text-slate-200 tabular-nums" data-tuner-freq="true">—</span>
          <span class="text-slate-600" aria-hidden="true">·</span>
          <span class="text-slate-300 tabular-nums" data-tuner-cents="true">${escapeHtml(dict.formatCents(0))}</span>
        </div>

        <p class="text-[11px] font-bold text-slate-400 tabular-nums" data-tuner-target-freq="true">${escapeHtml(initialTargetFreq)}</p>
      </div>

      <div class="space-y-1.5" role="meter" aria-label="${escapeAttr(dict.meterAriaLabel)}" aria-valuemin="${-state.maxDisplayCents}" aria-valuemax="${state.maxDisplayCents}" aria-valuenow="0" data-tuner-meter="true">
        <div class="relative h-10 rounded-xl bg-slate-950/90 border border-slate-800 overflow-hidden px-2.5 flex items-center">
          <div class="relative w-full h-full">
            <div class="absolute top-0 bottom-0 bg-emerald-500/12 border-x border-emerald-500/35" style="left:${zone.left}%;width:${zone.width}%" data-tuner-tol-zone="true" aria-hidden="true"></div>
            ${formatTickMarkup()}
            <div class="absolute top-1 bottom-1 w-1.5 rounded-full -translate-x-1/2 bg-slate-400 transition-[left,background-color,box-shadow] duration-75" style="left:50%" data-tuner-needle="true" aria-hidden="true"></div>
          </div>
        </div>
        <div class="flex items-center justify-between text-[10px] font-extrabold text-slate-500 px-1 tabular-nums">
          <span data-tuner-meter-flat="true">${escapeHtml(dict.meterFlatLabel)}</span>
          <span class="text-emerald-400/90" data-tuner-meter-center="true">${escapeHtml(dict.meterCenterLabel)}</span>
          <span data-tuner-meter-sharp="true">${escapeHtml(dict.meterSharpLabel)}</span>
        </div>
      </div>

      <p class="text-center text-[11px] font-semibold text-slate-400 min-h-[16px]" data-tuner-hint="true" aria-live="polite">${escapeHtml(initialHintText)}</p>
    </div>

    <div class="studio-card p-3.5 space-y-3">
      <div class="grid grid-cols-2 gap-2.5">
        <button type="button" data-tuner-mic-btn="true" class="${micBtnClass}" aria-label="${escapeAttr(micAria)}" aria-pressed="${state.isRunning ? 'true' : 'false'}">
          <span data-tuner-mic-icon="true">${micIcon}</span>
          <span data-tuner-mic-label="true">${escapeHtml(micText)}</span>
        </button>
        <button type="button" data-tuner-arp-btn="true" class="${arpBtnClass}" aria-label="${escapeAttr(arpAria)}" aria-pressed="${state.isArpPlaying ? 'true' : 'false'}"${isChromatic ? ' disabled' : ''}>
          <span data-tuner-arp-icon="true">${arpIcon}</span>
          <span data-tuner-arp-label="true">${escapeHtml(arpText)}</span>
        </button>
      </div>

      <div class="space-y-1">
        <label for="tunerPresetSelect" class="lcd-label block" data-tuner-preset-label="true">${escapeHtml(dict.presetLabel)}</label>
        <div class="grid grid-cols-[1fr_auto] gap-2">
          <select id="tunerPresetSelect" data-tuner-preset-select="true" class="studio-select w-full min-h-[38px] px-2.5 text-xs font-bold" aria-label="${escapeAttr(dict.presetAriaLabel)}">${buildPresetOptionsMarkup(state.presetId, dict)}</select>
          <button type="button" data-tuner-a4-btn="true" class="${a4BtnClass}" aria-label="${escapeAttr(dict.a4RefAriaLabel(state.a4Freq))}" aria-pressed="${state.isA4RefActive ? 'true' : 'false'}">
            <span data-tuner-a4-icon="true">${state.isA4RefActive ? getIcon('stop', { size: 12 }) : VOLUME_SVG}</span>
            <span data-tuner-a4-btn-label="true">${escapeHtml(state.isA4RefActive ? dict.refStopBtn : dict.a4RefBtn)}</span>
          </button>
        </div>
      </div>

      <div class="${isChromatic ? 'hidden space-y-2' : 'space-y-2'}" data-tuner-strings-section="true">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="${modeBadgeClass}" data-tuner-mode-badge="true">${escapeHtml(modeBadgeText)}</span>
          </div>
          <button type="button" data-tuner-unlock-btn="true" class="${lockedSpec ? 'studio-btn-muted min-h-[26px] px-2.5 text-[10px] font-extrabold text-sky-300 border-sky-500/40' : 'hidden studio-btn-muted min-h-[26px] px-2.5 text-[10px] font-extrabold text-sky-300 border-sky-500/40'}" aria-label="${escapeAttr(dict.stringUnlockAriaLabel)}">${escapeHtml(dict.stringUnlockLabel)}</button>
        </div>
        <div class="${getStringGridClass(strings.length)}" data-tuner-strings-grid="true" role="group" aria-label="${escapeAttr(dict.stringsGroupLabel)}">${renderStringsMarkup(state, dict)}</div>
      </div>

      <div class="grid grid-cols-3 gap-2 pt-0.5">
        <div class="space-y-1">
          <label for="tunerArpDirSelect" class="lcd-label block" data-tuner-dir-label="true">${escapeHtml(dict.arpDirectionLabel)}</label>
          <select id="tunerArpDirSelect" data-tuner-dir-select="true" class="studio-select w-full min-h-[38px] px-2 text-xs font-bold" aria-label="${escapeAttr(dict.arpDirectionAriaLabel)}"${isChromatic ? ' disabled' : ''}>${buildDirectionOptionsMarkup(state.direction, dict)}</select>
        </div>
        <div class="space-y-1">
          <label for="tunerWaveSelect" class="lcd-label block" data-tuner-wave-label="true">${escapeHtml(dict.waveLabel)}</label>
          <select id="tunerWaveSelect" data-tuner-wave-select="true" class="studio-select w-full min-h-[38px] px-2 text-xs font-bold" aria-label="${escapeAttr(dict.waveAriaLabel)}">${buildWaveOptionsMarkup(state.waveType, dict)}</select>
        </div>
        <div class="space-y-1">
          <span class="lcd-label block" data-tuner-loop-heading="true">${escapeHtml(dict.arpLabel)}</span>
          <button type="button" data-tuner-loop-btn="true" class="${loopBtnClass} w-full" aria-pressed="${state.loop ? 'true' : 'false'}" aria-label="${escapeAttr(dict.arpLoopAriaLabel)}"${isChromatic ? ' disabled' : ''}>
            <span class="${loopDotClass}" data-tuner-loop-dot="true" aria-hidden="true"></span>
            <span class="truncate" data-tuner-loop-label="true">${escapeHtml(state.loop ? dict.arpLoopOn : dict.arpLoopOff)}</span>
          </button>
        </div>
      </div>
    </div>
  </section>`;
}

export function createTunerView(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  let callbacks = {
    onToggleMic: typeof opts.onToggleMic === 'function' ? opts.onToggleMic : null,
    onPresetChange: typeof opts.onPresetChange === 'function' ? opts.onPresetChange : null,
    onSelectString: typeof opts.onSelectString === 'function' ? opts.onSelectString : null,
    onToggleLock: typeof opts.onToggleLock === 'function' ? opts.onToggleLock : null,
    onToggleArp: typeof opts.onToggleArp === 'function' ? opts.onToggleArp : null,
    onDirectionChange: typeof opts.onDirectionChange === 'function' ? opts.onDirectionChange : null,
    onToggleLoop: typeof opts.onToggleLoop === 'function' ? opts.onToggleLoop : null,
    onWaveChange: typeof opts.onWaveChange === 'function' ? opts.onWaveChange : null,
    onToggleA4Ref: typeof opts.onToggleA4Ref === 'function' ? opts.onToggleA4Ref : null
  };

  let containerEl = null;
  let els = null;
  let state = normalizeState(opts.initialState);
  let dict = normalizeDict(opts.initialDict);
  let lastReading = null;
  let renderedPresetId = null;
  let renderedA4Freq = null;

  const invoke = (name, ...args) => {
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {}
  };

  const replaceClasses = (el, removeList, addList) => {
    if (!el || !el.classList) return;
    removeList.forEach((cls) => el.classList.remove(cls));
    addList.forEach((cls) => el.classList.add(cls));
  };

  const queryElements = (container) => {
    const q = (selector) => (container && typeof container.querySelector === 'function'
      ? container.querySelector(selector)
      : null);
    return {
      root: q('[data-tuner-root]'),
      display: q('[data-tuner-display]'),
      titleEl: q('[data-tuner-title]'),
      badgeEl: q('[data-tuner-badge]'),
      a4Chip: q('[data-tuner-a4-chip]'),
      tolChip: q('[data-tuner-tol-chip]'),
      statusPill: q('[data-tuner-status-pill]'),
      stringChip: q('[data-tuner-string-chip]'),
      noteEl: q('[data-tuner-note]'),
      octaveEl: q('[data-tuner-octave]'),
      directionEl: q('[data-tuner-direction]'),
      freqEl: q('[data-tuner-freq]'),
      centsEl: q('[data-tuner-cents]'),
      targetFreqEl: q('[data-tuner-target-freq]'),
      meterEl: q('[data-tuner-meter]'),
      tolZone: q('[data-tuner-tol-zone]'),
      needleEl: q('[data-tuner-needle]'),
      meterFlatEl: q('[data-tuner-meter-flat]'),
      meterCenterEl: q('[data-tuner-meter-center]'),
      meterSharpEl: q('[data-tuner-meter-sharp]'),
      hintEl: q('[data-tuner-hint]'),
      micBtn: q('[data-tuner-mic-btn]'),
      micIcon: q('[data-tuner-mic-icon]'),
      micLabel: q('[data-tuner-mic-label]'),
      arpBtn: q('[data-tuner-arp-btn]'),
      arpIcon: q('[data-tuner-arp-icon]'),
      arpLabel: q('[data-tuner-arp-label]'),
      presetLabelEl: q('[data-tuner-preset-label]'),
      presetSelect: q('[data-tuner-preset-select]'),
      a4Btn: q('[data-tuner-a4-btn]'),
      a4Icon: q('[data-tuner-a4-icon]'),
      a4BtnLabel: q('[data-tuner-a4-btn-label]'),
      stringsSection: q('[data-tuner-strings-section]'),
      modeBadge: q('[data-tuner-mode-badge]'),
      unlockBtn: q('[data-tuner-unlock-btn]'),
      stringsGrid: q('[data-tuner-strings-grid]'),
      dirLabelEl: q('[data-tuner-dir-label]'),
      dirSelect: q('[data-tuner-dir-select]'),
      waveLabelEl: q('[data-tuner-wave-label]'),
      waveSelect: q('[data-tuner-wave-select]'),
      loopHeadingEl: q('[data-tuner-loop-heading]'),
      loopBtn: q('[data-tuner-loop-btn]'),
      loopDot: q('[data-tuner-loop-dot]'),
      loopLabel: q('[data-tuner-loop-label]')
    };
  };

  const refreshStringHighlights = () => {
    if (!els || !els.stringsGrid) return;
    const isAudioPlaying = state.isArpPlaying || state.isRefPlaying;
    const detectedActive = Boolean(lastReading && lastReading.hasSignal && state.mode !== 'chromatic');
    const detectedStringNum = detectedActive ? toNullableInt(lastReading.stringNumber) : null;
    const detectedStatus = detectedActive ? lastReading.status : 'idle';
    const isHeld = Boolean(detectedActive && lastReading.isHeld);
    const strings = getPresetStrings(state.presetId, state.a4Freq);

    strings.forEach((spec) => {
      const num = spec.stringNumber;
      const playBtn = els.stringsGrid.querySelector(`[data-tuner-string-btn="${num}"]`);
      const lockBtn = els.stringsGrid.querySelector(`[data-tuner-lock-btn="${num}"]`);
      const lockIcon = els.stringsGrid.querySelector(`[data-tuner-lock-icon="${num}"]`);
      const isLocked = state.lockedStringNumber === num;
      const isAudioTarget = isAudioPlaying && state.activeAudioStringNumber === num;
      const isDetectedTarget = detectedStringNum === num;

      if (playBtn) {
        let btnClasses = ['border-slate-700', 'bg-slate-900/90', 'text-slate-200'];
        if (isAudioTarget) {
          btnClasses = [
            'border-emerald-400',
            'bg-emerald-500/20',
            'text-emerald-100',
            'ring-2',
            'ring-emerald-400/60',
            'shadow-[0_0_14px_rgba(16,185,129,0.32)]'
          ];
        } else if (isDetectedTarget && !isHeld && detectedStatus === 'in_tune') {
          btnClasses = [
            'border-emerald-400',
            'bg-emerald-500/20',
            'text-emerald-100',
            'shadow-[0_0_14px_rgba(16,185,129,0.32)]'
          ];
        } else if (isDetectedTarget && !isHeld && detectedStatus === 'flat') {
          btnClasses = ['border-amber-400/80', 'bg-amber-500/15', 'text-amber-100'];
        } else if (isDetectedTarget && !isHeld && detectedStatus === 'sharp') {
          btnClasses = ['border-rose-400/80', 'bg-rose-500/15', 'text-rose-100'];
        } else if (isLocked) {
          btnClasses = ['border-sky-400/80', 'bg-sky-500/15', 'text-sky-100'];
        }
        replaceClasses(playBtn, STRING_BTN_STATE_CLASSES, btnClasses);
        playBtn.setAttribute('aria-pressed', isAudioTarget ? 'true' : 'false');
      }

      if (lockBtn) {
        const lockClasses = isLocked
          ? ['border-sky-400/60', 'bg-sky-500/20', 'text-sky-200']
          : ['border-slate-700/90', 'bg-slate-950/80', 'text-slate-400', 'hover:text-slate-200'];
        replaceClasses(lockBtn, LOCK_BTN_STATE_CLASSES, lockClasses);
        lockBtn.setAttribute('aria-pressed', isLocked ? 'true' : 'false');
        lockBtn.setAttribute(
          'aria-label',
          isLocked ? dict.stringUnlockAriaLabel : dict.stringLockAriaLabel(num, spec.label)
        );
        const textSpan = lockBtn.querySelector('span:last-child');
        if (textSpan) {
          textSpan.textContent = isLocked ? dict.modeLock : dict.stringButtonShort(num);
        }
      }
      if (lockIcon) {
        lockIcon.innerHTML = isLocked ? LOCK_SVG : UNLOCK_SVG;
      }
    });
  };

  const applyReadingToDom = (reading) => {
    if (!els) return;
    const hasSignal = Boolean(reading && reading.hasSignal);
    const isHeld = Boolean(hasSignal && reading.isHeld);
    const settled = Boolean(hasSignal && !isHeld && reading.settled);
    const status = hasSignal ? (reading.status || 'idle') : 'idle';
    const lockedSpec = getLockedStringSpec(state);

    let noteText = '—';
    let octaveText = '';
    let freqText = '—';
    let centsNum = 0;
    let targetFreqVal = 0;
    let directionKey = 'none';
    let needlePercent = 50;
    let stringChipText = '';
    let showStringChip = false;
    let statusText = state.isRunning ? dict.statusListening : dict.statusIdle;
    let noteClasses = ['text-white'];
    let pillClasses = ['bg-slate-900', 'border-slate-700', 'text-slate-300'];
    let needleClasses = ['bg-slate-400'];
    let displayClasses = [];
    let dirClasses = ['text-slate-400'];

    if (hasSignal) {
      noteText = typeof reading.note === 'string' && reading.note ? reading.note : '—';
      const oct = toNullableInt(reading.octave);
      octaveText = oct !== null ? String(oct) : '';
      const dispFreq = Number(reading.displayFreq ?? reading.freq);
      freqText = Number.isFinite(dispFreq) && dispFreq > 0 ? dict.formatFreq(dispFreq) : '—';
      centsNum = Number.isFinite(Number(reading.displayCents))
        ? Math.round(Number(reading.displayCents))
        : Math.round(Number(reading.cents) || 0);
      targetFreqVal = Number(reading.targetDisplayFreq ?? reading.targetFreq) || 0;
      directionKey = typeof reading.direction === 'string' && dict.directionText[reading.direction]
        ? reading.direction
        : 'none';
      needlePercent = Number.isFinite(Number(reading.needlePercent))
        ? Math.max(0, Math.min(100, Number(reading.needlePercent)))
        : 50;

      const sigStringNum = toNullableInt(reading.stringNumber);
      if (lockedSpec) {
        stringChipText = dict.lockBadgeText(lockedSpec.stringNumber, lockedSpec.label);
        showStringChip = true;
      } else if (sigStringNum !== null) {
        stringChipText = dict.stringButtonLabel(sigStringNum);
        showStringChip = true;
      }

      if (isHeld) {
        statusText = dict.statusHeld;
        noteClasses = ['text-slate-300', 'opacity-65'];
        pillClasses = ['bg-slate-900', 'border-slate-700', 'text-slate-300'];
        needleClasses = ['bg-slate-400'];
      } else if (settled) {
        statusText = dict.statusSettled;
        noteClasses = ['text-emerald-300'];
        pillClasses = ['bg-emerald-500/30', 'border-emerald-300', 'text-emerald-100'];
        needleClasses = ['bg-emerald-300', 'shadow-[0_0_16px_rgba(110,231,183,0.9)]'];
        displayClasses = ['border-emerald-400/80', 'shadow-[0_0_24px_rgba(16,185,129,0.28)]'];
        dirClasses = ['text-emerald-300'];
      } else if (status === 'in_tune') {
        statusText = dict.statusInTune;
        noteClasses = ['text-emerald-400'];
        pillClasses = ['bg-emerald-500/20', 'border-emerald-400/60', 'text-emerald-300'];
        needleClasses = ['bg-emerald-400', 'shadow-[0_0_12px_rgba(52,211,153,0.75)]'];
        displayClasses = ['border-emerald-500/50'];
        dirClasses = ['text-emerald-300'];
      } else if (status === 'flat') {
        statusText = dict.statusFlat;
        noteClasses = ['text-amber-300'];
        pillClasses = ['bg-amber-500/15', 'border-amber-500/45', 'text-amber-300'];
        needleClasses = ['bg-amber-400', 'shadow-[0_0_12px_rgba(251,191,36,0.6)]'];
        displayClasses = ['border-amber-500/40'];
        dirClasses = ['text-amber-300'];
      } else if (status === 'sharp') {
        statusText = dict.statusSharp;
        noteClasses = ['text-rose-400'];
        pillClasses = ['bg-rose-500/15', 'border-rose-500/45', 'text-rose-300'];
        needleClasses = ['bg-rose-400', 'shadow-[0_0_12px_rgba(251,113,133,0.6)]'];
        displayClasses = ['border-rose-500/40'];
        dirClasses = ['text-rose-300'];
      }
    } else {
      if (lockedSpec) {
        noteText = lockedSpec.note;
        octaveText = String(lockedSpec.octave);
        targetFreqVal = Number(lockedSpec.displayFreq || lockedSpec.freq) || 0;
        stringChipText = dict.lockBadgeText(lockedSpec.stringNumber, lockedSpec.label);
        showStringChip = true;
      }
      if (state.isRunning) {
        pillClasses = ['bg-sky-500/15', 'border-sky-500/40', 'text-sky-300'];
      }
    }

    if (els.noteEl) {
      els.noteEl.textContent = noteText;
      replaceClasses(els.noteEl, NOTE_COLOR_CLASSES, noteClasses);
    }
    if (els.octaveEl) {
      els.octaveEl.textContent = octaveText;
    }
    if (els.freqEl) {
      els.freqEl.textContent = freqText;
    }
    if (els.centsEl) {
      els.centsEl.textContent = dict.formatCents(centsNum);
    }
    if (els.targetFreqEl) {
      els.targetFreqEl.textContent = targetFreqVal > 0 ? dict.formatTargetFreq(targetFreqVal) : '—';
    }
    if (els.directionEl) {
      els.directionEl.textContent = dict.directionText[directionKey] || dict.directionText.none;
      replaceClasses(els.directionEl, DIRECTION_COLOR_CLASSES, dirClasses);
    }
    if (els.statusPill) {
      els.statusPill.textContent = statusText;
      replaceClasses(els.statusPill, STATUS_PILL_CLASSES, pillClasses);
    }
    if (els.stringChip) {
      els.stringChip.textContent = stringChipText;
      els.stringChip.classList.toggle('hidden', !showStringChip);
      els.stringChip.classList.toggle('bg-sky-500/15', Boolean(lockedSpec));
      els.stringChip.classList.toggle('border-sky-500/40', Boolean(lockedSpec));
      els.stringChip.classList.toggle('text-sky-300', Boolean(lockedSpec));
      els.stringChip.classList.toggle('bg-slate-800/90', !lockedSpec);
      els.stringChip.classList.toggle('border-slate-700', !lockedSpec);
      els.stringChip.classList.toggle('text-slate-300', !lockedSpec);
    }
    if (els.display) {
      replaceClasses(els.display, DISPLAY_RING_CLASSES, displayClasses);
    }
    if (els.needleEl) {
      if (els.needleEl.style) {
        els.needleEl.style.left = `${needlePercent}%`;
      }
      replaceClasses(els.needleEl, NEEDLE_COLOR_CLASSES, needleClasses);
    }
    if (els.meterEl) {
      els.meterEl.setAttribute('aria-valuenow', String(centsNum));
    }
    if (els.hintEl) {
      els.hintEl.textContent = resolveHintText(state, dict, reading);
    }

    refreshStringHighlights();
  };

  const rebuildStrings = () => {
    if (!els || !els.stringsGrid) return;
    const strings = getPresetStrings(state.presetId, state.a4Freq);
    const isChromatic = state.mode === 'chromatic' || strings.length === 0;
    if (els.stringsSection) {
      els.stringsSection.classList.toggle('hidden', isChromatic);
    }
    els.stringsGrid.className = getStringGridClass(strings.length);
    els.stringsGrid.innerHTML = renderStringsMarkup(state, dict);
    renderedPresetId = state.presetId;
    renderedA4Freq = state.a4Freq;
    refreshStringHighlights();
  };

  const syncState = (nextState = undefined) => {
    if (nextState && typeof nextState === 'object') {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els) return;

    const isChromatic = state.mode === 'chromatic';
    const lockedSpec = getLockedStringSpec(state);
    const zone = computeToleranceZone(state.inTuneCents, state.maxDisplayCents);

    if (els.a4Chip) {
      els.a4Chip.textContent = dict.a4Label(state.a4Freq);
    }
    if (els.tolChip) {
      els.tolChip.textContent = dict.toleranceLabel(state.inTuneCents);
    }
    if (els.tolZone && els.tolZone.style) {
      els.tolZone.style.left = `${zone.left}%`;
      els.tolZone.style.width = `${zone.width}%`;
    }
    if (els.meterEl) {
      els.meterEl.setAttribute('aria-valuemin', String(-state.maxDisplayCents));
      els.meterEl.setAttribute('aria-valuemax', String(state.maxDisplayCents));
    }

    if (els.micBtn) {
      els.micBtn.classList.toggle('studio-btn-primary', !state.isRunning);
      els.micBtn.classList.toggle('studio-btn-rose', state.isRunning);
      els.micBtn.setAttribute('aria-pressed', state.isRunning ? 'true' : 'false');
      els.micBtn.setAttribute('aria-label', state.isRunning ? dict.micStopAriaLabel : dict.micStartAriaLabel);
    }
    if (els.micIcon) {
      els.micIcon.innerHTML = getIcon(state.isRunning ? 'stop' : 'mic', { size: 14 });
    }
    if (els.micLabel) {
      els.micLabel.textContent = state.isRunning ? dict.micStop : dict.micStart;
    }

    if (els.arpBtn) {
      els.arpBtn.disabled = isChromatic;
      els.arpBtn.classList.toggle('studio-btn-rose', state.isArpPlaying);
      els.arpBtn.classList.toggle('studio-btn-muted', !state.isArpPlaying);
      els.arpBtn.classList.toggle('text-emerald-300', !state.isArpPlaying);
      els.arpBtn.classList.toggle('border-emerald-500/40', !state.isArpPlaying);
      els.arpBtn.setAttribute('aria-pressed', state.isArpPlaying ? 'true' : 'false');
      els.arpBtn.setAttribute('aria-label', state.isArpPlaying ? dict.arpStopAriaLabel : dict.arpPlayAriaLabel);
    }
    if (els.arpIcon) {
      els.arpIcon.innerHTML = getIcon(state.isArpPlaying ? 'stop' : 'play', { size: 13 });
    }
    if (els.arpLabel) {
      els.arpLabel.textContent = state.isArpPlaying ? dict.arpStop : dict.arpPlay;
    }

    if (els.a4Btn) {
      els.a4Btn.classList.toggle('studio-btn-rose', state.isA4RefActive);
      els.a4Btn.classList.toggle('studio-btn-muted', !state.isA4RefActive);
      els.a4Btn.classList.toggle('text-slate-200', !state.isA4RefActive);
      els.a4Btn.setAttribute('aria-pressed', state.isA4RefActive ? 'true' : 'false');
      els.a4Btn.setAttribute('aria-label', dict.a4RefAriaLabel(state.a4Freq));
    }
    if (els.a4Icon) {
      els.a4Icon.innerHTML = state.isA4RefActive ? getIcon('stop', { size: 12 }) : VOLUME_SVG;
    }
    if (els.a4BtnLabel) {
      els.a4BtnLabel.textContent = state.isA4RefActive ? dict.refStopBtn : dict.a4RefBtn;
    }

    if (els.presetSelect && els.presetSelect.value !== state.presetId) {
      els.presetSelect.value = state.presetId;
    }
    if (els.dirSelect) {
      els.dirSelect.disabled = isChromatic;
      if (els.dirSelect.value !== state.direction) {
        els.dirSelect.value = state.direction;
      }
    }
    if (els.waveSelect && els.waveSelect.value !== state.waveType) {
      els.waveSelect.value = state.waveType;
    }
    if (els.loopBtn) {
      els.loopBtn.disabled = isChromatic;
      els.loopBtn.classList.toggle('border-emerald-500/50', state.loop);
      els.loopBtn.classList.toggle('text-emerald-300', state.loop);
      els.loopBtn.classList.toggle('bg-emerald-500/10', state.loop);
      els.loopBtn.classList.toggle('text-slate-400', !state.loop);
      els.loopBtn.setAttribute('aria-pressed', state.loop ? 'true' : 'false');
    }
    if (els.loopDot) {
      els.loopDot.classList.toggle('bg-emerald-400', state.loop);
      els.loopDot.classList.toggle('bg-slate-500', !state.loop);
    }
    if (els.loopLabel) {
      els.loopLabel.textContent = state.loop ? dict.arpLoopOn : dict.arpLoopOff;
    }

    if (els.modeBadge) {
      els.modeBadge.textContent = isChromatic
        ? dict.modeChromatic
        : (lockedSpec ? dict.modeLock : dict.modeAuto);
      els.modeBadge.className = isChromatic
        ? 'px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-black tracking-wider text-slate-300 uppercase'
        : (lockedSpec
          ? 'px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-black tracking-wider text-sky-300 uppercase'
          : 'px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black tracking-wider text-emerald-300 uppercase');
    }
    if (els.unlockBtn) {
      els.unlockBtn.classList.toggle('hidden', !lockedSpec);
      els.unlockBtn.textContent = dict.stringUnlockLabel;
      els.unlockBtn.setAttribute('aria-label', dict.stringUnlockAriaLabel);
    }

    if (renderedPresetId !== state.presetId || renderedA4Freq !== state.a4Freq) {
      rebuildStrings();
    }

    applyReadingToDom(lastReading);
  };

  const syncPlaybackState = (playbackState = {}) => {
    if (!playbackState || typeof playbackState !== 'object') return;
    const isArpPlaying = playbackState.isArpPlaying !== undefined
      ? Boolean(playbackState.isArpPlaying)
      : (playbackState.isPlaying !== undefined ? Boolean(playbackState.isPlaying) : state.isArpPlaying);
    const isRefPlaying = playbackState.isRefPlaying !== undefined
      ? Boolean(playbackState.isRefPlaying)
      : state.isRefPlaying;
    const activeAudioStringNumber = Object.prototype.hasOwnProperty.call(playbackState, 'activeStringNumber')
      ? toNullableInt(playbackState.activeStringNumber)
      : (Object.prototype.hasOwnProperty.call(playbackState, 'activeAudioStringNumber')
        ? toNullableInt(playbackState.activeAudioStringNumber)
        : state.activeAudioStringNumber);
    const activeAudioMidi = Object.prototype.hasOwnProperty.call(playbackState, 'activeMidi')
      ? toNullableInt(playbackState.activeMidi)
      : (Object.prototype.hasOwnProperty.call(playbackState, 'activeAudioMidi')
        ? toNullableInt(playbackState.activeAudioMidi)
        : state.activeAudioMidi);
    const activeNote = playbackState.activeNote && typeof playbackState.activeNote === 'object'
      ? playbackState.activeNote
      : null;
    const activeAudioFreq = activeNote
      ? (Number(activeNote.displayFreq ?? activeNote.freq) || 0)
      : (Object.prototype.hasOwnProperty.call(playbackState, 'activeAudioFreq')
        ? (Number(playbackState.activeAudioFreq) || 0)
        : state.activeAudioFreq);
    const activeAudioLabel = activeNote && typeof activeNote.label === 'string'
      ? activeNote.label
      : (Object.prototype.hasOwnProperty.call(playbackState, 'activeAudioLabel')
        ? String(playbackState.activeAudioLabel || '')
        : state.activeAudioLabel);
    const arpStepIndex = Object.prototype.hasOwnProperty.call(playbackState, 'currentStepIndex')
      ? toNullableInt(playbackState.currentStepIndex)
      : (Object.prototype.hasOwnProperty.call(playbackState, 'arpStepIndex')
        ? toNullableInt(playbackState.arpStepIndex)
        : state.arpStepIndex);
    const arpTotalSteps = Object.prototype.hasOwnProperty.call(playbackState, 'sequenceLength')
      ? toNonNegative(playbackState.sequenceLength, 0)
      : (Object.prototype.hasOwnProperty.call(playbackState, 'arpTotalSteps')
        ? toNonNegative(playbackState.arpTotalSteps, 0)
        : state.arpTotalSteps);
    const isA4RefActive = Boolean(isRefPlaying && activeAudioStringNumber === null && activeAudioMidi === 69);

    syncState({
      isArpPlaying,
      isRefPlaying,
      isA4RefActive,
      activeAudioStringNumber: (isArpPlaying || isRefPlaying) ? activeAudioStringNumber : null,
      activeAudioMidi: (isArpPlaying || isRefPlaying) ? activeAudioMidi : null,
      activeAudioFreq: (isArpPlaying || isRefPlaying) ? activeAudioFreq : 0,
      activeAudioLabel: (isArpPlaying || isRefPlaying) ? activeAudioLabel : '',
      arpStepIndex: isArpPlaying ? arpStepIndex : null,
      arpTotalSteps: isArpPlaying ? arpTotalSteps : 0,
      direction: playbackState.direction !== undefined ? playbackState.direction : state.direction,
      waveType: playbackState.waveType !== undefined ? playbackState.waveType : state.waveType,
      loop: playbackState.loop !== undefined ? playbackState.loop : state.loop
    });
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
    if (els.titleEl) els.titleEl.textContent = dict.title;
    if (els.badgeEl) els.badgeEl.textContent = dict.badge;
    if (els.meterEl) els.meterEl.setAttribute('aria-label', dict.meterAriaLabel);
    if (els.meterFlatEl) els.meterFlatEl.textContent = dict.meterFlatLabel;
    if (els.meterCenterEl) els.meterCenterEl.textContent = dict.meterCenterLabel;
    if (els.meterSharpEl) els.meterSharpEl.textContent = dict.meterSharpLabel;
    if (els.presetLabelEl) els.presetLabelEl.textContent = dict.presetLabel;
    if (els.presetSelect) {
      els.presetSelect.setAttribute('aria-label', dict.presetAriaLabel);
      els.presetSelect.innerHTML = buildPresetOptionsMarkup(state.presetId, dict);
      els.presetSelect.value = state.presetId;
    }
    if (els.stringsGrid) {
      els.stringsGrid.setAttribute('aria-label', dict.stringsGroupLabel);
    }
    if (els.dirLabelEl) els.dirLabelEl.textContent = dict.arpDirectionLabel;
    if (els.dirSelect) {
      els.dirSelect.setAttribute('aria-label', dict.arpDirectionAriaLabel);
      els.dirSelect.innerHTML = buildDirectionOptionsMarkup(state.direction, dict);
      els.dirSelect.value = state.direction;
    }
    if (els.waveLabelEl) els.waveLabelEl.textContent = dict.waveLabel;
    if (els.waveSelect) {
      els.waveSelect.setAttribute('aria-label', dict.waveAriaLabel);
      els.waveSelect.innerHTML = buildWaveOptionsMarkup(state.waveType, dict);
      els.waveSelect.value = state.waveType;
    }
    if (els.loopHeadingEl) els.loopHeadingEl.textContent = dict.arpLabel;
    if (els.loopBtn) els.loopBtn.setAttribute('aria-label', dict.arpLoopAriaLabel);

    rebuildStrings();
    syncState();
  };

  const updateReading = (reading) => {
    lastReading = reading && typeof reading === 'object' ? { ...reading } : null;
    applyReadingToDom(lastReading);
  };

  const clearReading = () => {
    lastReading = null;
    applyReadingToDom(null);
  };

  const handleMicClick = () => {
    invoke('onToggleMic');
  };

  const handleArpClick = () => {
    invoke('onToggleArp');
  };

  const handleA4Click = () => {
    invoke('onToggleA4Ref');
  };

  const handleUnlockClick = () => {
    invoke('onToggleLock', null);
  };

  const handleLoopClick = () => {
    invoke('onToggleLoop');
  };

  const handlePresetChange = (event) => {
    const raw = event && event.target ? event.target.value : DEFAULT_TUNER_PRESET_ID;
    invoke('onPresetChange', resolveTunerPresetId(raw));
  };

  const handleDirChange = (event) => {
    const raw = event && event.target ? event.target.value : DEFAULT_DIRECTION;
    invoke('onDirectionChange', normalizeDirection(raw));
  };

  const handleWaveChange = (event) => {
    const raw = event && event.target ? event.target.value : DEFAULT_WAVE_TYPE;
    invoke('onWaveChange', normalizeWaveType(raw));
  };

  const handleStringsGridClick = (event) => {
    const target = event && event.target ? event.target : null;
    if (!target || typeof target.closest !== 'function') return;

    const lockBtn = target.closest('[data-tuner-lock-btn]');
    if (lockBtn) {
      const num = toNullableInt(lockBtn.getAttribute('data-tuner-lock-btn'));
      if (num !== null) {
        invoke('onToggleLock', num);
      }
      return;
    }

    const playBtn = target.closest('[data-tuner-string-btn]');
    if (playBtn) {
      const num = toNullableInt(playBtn.getAttribute('data-tuner-string-btn'));
      if (num !== null) {
        invoke('onSelectString', num);
      }
    }
  };

  const bindListeners = () => {
    if (!els) return;
    if (els.micBtn) els.micBtn.addEventListener('click', handleMicClick);
    if (els.arpBtn) els.arpBtn.addEventListener('click', handleArpClick);
    if (els.a4Btn) els.a4Btn.addEventListener('click', handleA4Click);
    if (els.unlockBtn) els.unlockBtn.addEventListener('click', handleUnlockClick);
    if (els.loopBtn) els.loopBtn.addEventListener('click', handleLoopClick);
    if (els.presetSelect) els.presetSelect.addEventListener('change', handlePresetChange);
    if (els.dirSelect) els.dirSelect.addEventListener('change', handleDirChange);
    if (els.waveSelect) els.waveSelect.addEventListener('change', handleWaveChange);
    if (els.stringsGrid) els.stringsGrid.addEventListener('click', handleStringsGridClick);
  };

  const unbindListeners = () => {
    if (!els) return;
    if (els.micBtn) els.micBtn.removeEventListener('click', handleMicClick);
    if (els.arpBtn) els.arpBtn.removeEventListener('click', handleArpClick);
    if (els.a4Btn) els.a4Btn.removeEventListener('click', handleA4Click);
    if (els.unlockBtn) els.unlockBtn.removeEventListener('click', handleUnlockClick);
    if (els.loopBtn) els.loopBtn.removeEventListener('click', handleLoopClick);
    if (els.presetSelect) els.presetSelect.removeEventListener('change', handlePresetChange);
    if (els.dirSelect) els.dirSelect.removeEventListener('change', handleDirChange);
    if (els.waveSelect) els.waveSelect.removeEventListener('change', handleWaveChange);
    if (els.stringsGrid) els.stringsGrid.removeEventListener('click', handleStringsGridClick);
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
    renderedPresetId = null;
    renderedA4Freq = null;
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
    containerEl.innerHTML = renderTunerMarkup(state, dict);
    els = queryElements(containerEl);
    renderedPresetId = state.presetId;
    renderedA4Freq = state.a4Freq;
    bindListeners();
    syncState();
    return true;
  };

  const getElements = () => (els ? { ...els } : null);
  const isMounted = () => Boolean(containerEl && els);

  const dispose = () => {
    unmount();
    lastReading = null;
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    mount,
    unmount,
    syncState,
    syncDict,
    syncPlaybackState,
    updateReading,
    clearReading,
    setCallbacks,
    getElements,
    isMounted,
    dispose
  });
}

export default createTunerView;
