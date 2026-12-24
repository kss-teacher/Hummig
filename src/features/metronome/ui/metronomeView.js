import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE
} from '../../../shared/core/constants.js';
import {
  TIME_SIGNATURES,
  getTempoMarking,
  getTimeSignature
} from '../../../shared/core/musicTheory.js';
import { escapeAttr, escapeHtml } from '../../../shared/ui/domHelpers.js';
import { getIcon } from '../../../shared/ui/icons.js';
import { ko } from '../i18n/ko.js';

const BPM_STEP_BUTTONS = Object.freeze([-5, -1, 1, 5]);
const SUBDIV_VALUES = Object.freeze([1, 2, 3, 4]);
const PULSE_RING_DURATION_MS = 110;
const SUB_HIGHLIGHT_DURATION_MS = 90;
const TAP_FLASH_DURATION_MS = 140;

const PAD_ACTIVE_CLASSES = Object.freeze([
  'is-active',
  'is-accent',
  'is-sub',
  'is-count-in'
]);

const DISPLAY_PULSE_CLASSES = Object.freeze([
  'metro-pulse-ring',
  'metro-pulse-ring-accent',
  'metro-pulse-ring-count-in'
]);

const BPM_PULSE_CLASSES = Object.freeze([
  'is-beat',
  'is-accent'
]);

const SPEAKER_ON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const SPEAKER_OFF_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';

const clampBpm = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_BPM;
  return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(numeric)));
};

const clampSubdiv = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.max(1, Math.min(4, Math.round(numeric)));
};

const normalizeDict = (dict) => {
  const source = dict && typeof dict === 'object' ? dict : {};
  return {
    ...ko,
    ...source,
    subdivOptions: {
      ...ko.subdivOptions,
      ...(source.subdivOptions && typeof source.subdivOptions === 'object' ? source.subdivOptions : {})
    },
    subdivShort: {
      ...ko.subdivShort,
      ...(source.subdivShort && typeof source.subdivShort === 'object' ? source.subdivShort : {})
    },
    tempoMarkings: {
      ...ko.tempoMarkings,
      ...(source.tempoMarkings && typeof source.tempoMarkings === 'object' ? source.tempoMarkings : {})
    }
  };
};

export function isCompoundTimeSig(tsOrBeats, beatUnit = 4) {
  const beats = typeof tsOrBeats === 'object' && tsOrBeats !== null
    ? Number(tsOrBeats.beats)
    : Number(tsOrBeats);
  const unit = typeof tsOrBeats === 'object' && tsOrBeats !== null
    ? Number(tsOrBeats.beatUnit)
    : Number(beatUnit);
  return unit === 8 && beats >= 6 && beats % 3 === 0;
}

export function getBeatGridColumns(beats, beatUnit = 4) {
  const safeBeats = Math.max(1, Math.round(Number(beats) || 4));
  if (isCompoundTimeSig(safeBeats, beatUnit)) return 3;
  if (safeBeats === 2 || safeBeats === 3 || safeBeats === 4 || safeBeats === 5 || safeBeats === 7) {
    return safeBeats;
  }
  return Math.min(4, safeBeats);
}

const normalizeState = (rawState = {}) => {
  const src = rawState && typeof rawState === 'object' ? rawState : {};
  const ts = getTimeSignature(src.timeSignature || DEFAULT_TIME_SIGNATURE);
  const beats = Number.isInteger(Number(src.beats)) && Number(src.beats) > 0
    ? Number(src.beats)
    : ts.beats;
  const beatUnit = Number.isInteger(Number(src.beatUnit)) && Number(src.beatUnit) > 0
    ? Number(src.beatUnit)
    : ts.beatUnit;
  const bpm = clampBpm(src.bpm ?? DEFAULT_BPM);
  const isCountIn = Boolean(src.isCountIn);
  const isRunning = Boolean(src.isRunning);
  const mode = typeof src.mode === 'string' && src.mode
    ? src.mode
    : (isCountIn ? 'count-in' : (isRunning ? 'running' : 'idle'));
  return {
    mode,
    isRunning,
    isCountIn,
    bpm,
    tempoMarking: typeof src.tempoMarking === 'string' && src.tempoMarking
      ? src.tempoMarking
      : getTempoMarking(bpm),
    timeSignature: ts.id,
    beats,
    beatUnit,
    subdiv: clampSubdiv(src.subdiv ?? 1),
    muted: Boolean(src.muted),
    countInEnabled: src.countInEnabled !== undefined ? Boolean(src.countInEnabled) : true,
    currentBeat: Number.isInteger(Number(src.currentBeat)) ? Number(src.currentBeat) : -1,
    isCompoundMeter: isCompoundTimeSig(beats, beatUnit)
  };
};

const formatStepLabel = (step, dict) => {
  if (step === -5) return dict.bpmDecrease5;
  if (step === -1) return dict.bpmDecrease1;
  if (step === 1) return dict.bpmIncrease1;
  if (step === 5) return dict.bpmIncrease5;
  return step > 0 ? `+${step}` : String(step);
};

const formatStepAria = (step, dict) => (
  step < 0
    ? dict.bpmDecreaseAria(Math.abs(step))
    : dict.bpmIncreaseAria(Math.abs(step))
);

const formatTempoText = (markingKey, dict) => (
  dict.tempoMarkings[markingKey] || dict.tempoMarkings.Andante || markingKey
);

const formatTapFeedbackText = (feedback, dict) => {
  if (typeof feedback === 'string') return feedback;
  if (!feedback || typeof feedback !== 'object') return dict.tapHint;
  if (feedback.type === 'first') return dict.tapFirst;
  if (feedback.type === 'reset') return dict.tapReset;
  if (feedback.type === 'result' && Number.isFinite(Number(feedback.bpm))) {
    return dict.tapResult(Math.round(Number(feedback.bpm)), Number(feedback.count) || 2);
  }
  return dict.tapHint;
};

const formatBeatStatusText = (state, dict) => {
  if (state.isCountIn && state.currentBeat >= 0) {
    return dict.beatStatusCountIn(state.currentBeat + 1, state.beats);
  }
  if (state.isRunning && state.currentBeat >= 0) {
    return dict.beatStatusRunning(state.currentBeat + 1, state.beats);
  }
  return dict.beatStatusIdle;
};

const getKnownPresetCols = new Set([2, 3, 4, 5, 6, 7, 9, 12]);

export function buildTimeSigOptionsMarkup(selectedTimeSig = DEFAULT_TIME_SIGNATURE, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const allEntries = Object.values(TIME_SIGNATURES);
  const simpleEntries = allEntries.filter((ts) => !isCompoundTimeSig(ts));
  const compoundEntries = allEntries.filter((ts) => isCompoundTimeSig(ts));

  const renderOptions = (entries) => entries.map((ts) => {
    const selectedAttr = ts.id === selectedTimeSig ? ' selected' : '';
    return `<option value="${escapeAttr(ts.id)}"${selectedAttr}>${escapeHtml(ts.label)}</option>`;
  }).join('');

  return `<optgroup label="${escapeAttr(dict.simpleMeterLabel)}">${renderOptions(simpleEntries)}</optgroup><optgroup label="${escapeAttr(dict.compoundMeterLabel)}">${renderOptions(compoundEntries)}</optgroup>`;
}

export function buildSubdivOptionsMarkup(selectedSubdiv = 1, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeSubdiv = clampSubdiv(selectedSubdiv);
  return SUBDIV_VALUES.map((value) => {
    const selectedAttr = value === safeSubdiv ? ' selected' : '';
    const label = dict.subdivOptions[value] || `${value}×`;
    return `<option value="${value}"${selectedAttr}>${escapeHtml(label)}</option>`;
  }).join('');
}

export function renderBeatPadsMarkup(beats = 4, beatUnit = 4, rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeBeats = Math.max(1, Math.round(Number(beats) || 4));
  const compound = isCompoundTimeSig(safeBeats, beatUnit);
  const items = [];

  for (let i = 0; i < safeBeats; i += 1) {
    const isGroupHead = compound ? i % 3 === 0 : i === 0;
    const cls = isGroupHead ? 'metro-beat-pad is-group-head' : 'metro-beat-pad';
    const groupAttr = compound ? ` data-group="${Math.floor(i / 3) + 1}"` : '';
    const ariaLabel = dict.beatPadAriaLabel(i + 1);
    items.push(
      `<div class="${cls}" data-beat-pad="${i}"${groupAttr} role="status" aria-label="${escapeAttr(ariaLabel)}">${i + 1}</div>`
    );
  }

  return items.join('');
}

export function renderMetronomeMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const isActive = state.isRunning || state.isCountIn;
  const cols = getBeatGridColumns(state.beats, state.beatUnit);
  const gridStyleAttr = getKnownPresetCols.has(state.beats)
    ? ''
    : ` style="grid-template-columns: repeat(${cols}, minmax(0, 1fr));"`;

  const startBtnClass = isActive
    ? 'studio-btn-rose min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center gap-2'
    : 'studio-btn-primary min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center gap-2';
  const startIcon = getIcon(isActive ? 'stop' : 'play', { size: 14 });
  const startText = isActive ? dict.stop : dict.start;
  const startAria = isActive ? dict.stopAriaLabel : dict.startAriaLabel;

  const countInClass = state.countInEnabled
    ? 'studio-btn-muted metro-count-in-btn is-active min-h-[40px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-2'
    : 'studio-btn-muted metro-count-in-btn min-h-[40px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-2';
  const countInDotClass = state.countInEnabled
    ? 'w-2 h-2 rounded-full bg-emerald-400 shrink-0'
    : 'w-2 h-2 rounded-full bg-slate-500 shrink-0';

  const muteBtnClass = state.muted
    ? 'studio-btn-muted min-h-[40px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-2 border-amber-500/45 text-amber-300 bg-amber-500/10'
    : 'studio-btn-muted min-h-[40px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-2 text-slate-200';

  const stepButtonsMarkup = BPM_STEP_BUTTONS.map((step) => (
    `<button type="button" data-metro-bpm-step="${step}" aria-label="${escapeAttr(formatStepAria(step, dict))}" class="studio-btn-muted min-h-[36px] text-xs font-black tabular-nums">${escapeHtml(formatStepLabel(step, dict))}</button>`
  )).join('');

  const subdivChipText = dict.subdivShort[state.subdiv] || `${state.subdiv}×`;
  const subdivChipClass = state.subdiv > 1
    ? 'px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-black text-emerald-300 tabular-nums'
    : 'hidden px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-black text-emerald-300 tabular-nums';

  return `<section class="metro-panel space-y-3" data-metro-root="true" role="region" aria-label="${escapeAttr(dict.title)}">
    <div class="studio-display metro-display p-4 space-y-3" data-metro-display="true">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="text-sm font-black text-white truncate" data-metro-title="true">${escapeHtml(dict.title)}</h2>
          <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black tracking-wider uppercase text-emerald-300 shrink-0" data-metro-badge="true">${escapeHtml(dict.badge)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="${subdivChipClass}" data-metro-subdiv-chip="true">${escapeHtml(subdivChipText)}</span>
          <span class="px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-black tracking-wider text-slate-300 tabular-nums" data-metro-beat-status="true">${escapeHtml(formatBeatStatusText(state, dict))}</span>
        </div>
      </div>

      <div class="flex flex-col items-center justify-center py-1 gap-1">
        <div class="flex items-baseline justify-center gap-2">
          <span class="metro-bpm-display text-5xl sm:text-6xl font-black tracking-tight text-white tabular-nums" data-metro-bpm-value="true">${state.bpm}</span>
          <span class="lcd-label" data-metro-bpm-unit="true">${escapeHtml(dict.bpmUnit)}</span>
        </div>
        <p class="text-xs font-bold text-emerald-300/90" data-metro-tempo-marking="true">${escapeHtml(formatTempoText(state.tempoMarking, dict))}</p>
      </div>

      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <label for="metroBpmSlider" class="lcd-label" data-metro-bpm-label="true">${escapeHtml(dict.bpmLabel)}</label>
          <span class="text-[10px] font-bold text-slate-500 tabular-nums">${BPM_MIN}–${BPM_MAX}</span>
        </div>
        <input id="metroBpmSlider" type="range" min="${BPM_MIN}" max="${BPM_MAX}" step="1" value="${state.bpm}" class="metro-bpm-slider" data-metro-bpm-slider="true" aria-label="${escapeAttr(dict.bpmAriaLabel)}" />
        <div class="grid grid-cols-4 gap-2">${stepButtonsMarkup}</div>
      </div>

      <div class="metro-beat-pads" data-metro-beat-pads="true" data-beats="${state.beats}" data-compound="${state.isCompoundMeter ? 'true' : 'false'}" data-cols="${cols}"${gridStyleAttr} role="group" aria-label="${escapeAttr(dict.beatPadsGroupLabel)}">${renderBeatPadsMarkup(state.beats, state.beatUnit, dict)}</div>

      <p class="text-center text-[11px] font-semibold text-slate-400 min-h-[16px]" data-metro-tap-status="true" aria-live="polite">${escapeHtml(dict.tapHint)}</p>
    </div>

    <div class="studio-card p-3.5 space-y-3">
      <div class="grid grid-cols-2 gap-2.5">
        <button type="button" data-metro-start-btn="true" class="${startBtnClass}" aria-label="${escapeAttr(startAria)}" aria-pressed="${isActive ? 'true' : 'false'}">
          <span data-metro-start-icon="true">${startIcon}</span>
          <span data-metro-start-label="true">${escapeHtml(startText)}</span>
        </button>
        <button type="button" data-metro-tap-btn="true" class="studio-btn-muted metro-tap-btn min-h-[44px] px-4 text-sm font-black inline-flex items-center justify-center" aria-label="${escapeAttr(dict.tapAriaLabel)}">
          <span data-metro-tap-label="true">${escapeHtml(dict.tap)}</span>
        </button>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <div class="space-y-1">
          <label for="metroTimeSigSelect" class="lcd-label block" data-metro-time-sig-label="true">${escapeHtml(dict.timeSigLabel)}</label>
          <select id="metroTimeSigSelect" data-metro-time-sig="true" class="studio-select w-full min-h-[38px] px-2.5 text-xs font-bold" aria-label="${escapeAttr(dict.timeSigAriaLabel)}">${buildTimeSigOptionsMarkup(state.timeSignature, dict)}</select>
        </div>
        <div class="space-y-1">
          <label for="metroSubdivSelect" class="lcd-label block" data-metro-subdiv-label="true">${escapeHtml(dict.subdivLabel)}</label>
          <select id="metroSubdivSelect" data-metro-subdiv="true" class="studio-select w-full min-h-[38px] px-2.5 text-xs font-bold" aria-label="${escapeAttr(dict.subdivAriaLabel)}">${buildSubdivOptionsMarkup(state.subdiv, dict)}</select>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <button type="button" data-metro-count-in-btn="true" class="${countInClass}" aria-pressed="${state.countInEnabled ? 'true' : 'false'}" aria-label="${escapeAttr(dict.countInAriaLabel)}">
          <span class="${countInDotClass}" data-metro-count-in-dot="true" aria-hidden="true"></span>
          <span data-metro-count-in-label="true">${escapeHtml(state.countInEnabled ? dict.countInOn : dict.countInOff)}</span>
        </button>
        <button type="button" data-metro-mute-btn="true" class="${muteBtnClass}" aria-pressed="${state.muted ? 'true' : 'false'}" aria-label="${escapeAttr(dict.muteAriaLabel)}">
          <span data-metro-mute-icon="true">${state.muted ? SPEAKER_OFF_SVG : SPEAKER_ON_SVG}</span>
          <span data-metro-mute-label="true">${escapeHtml(state.muted ? dict.muteOn : dict.muteOff)}</span>
        </button>
      </div>
    </div>
  </section>`;
}

export function createMetronomeView(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  let callbacks = {
    onToggleStart: typeof opts.onToggleStart === 'function' ? opts.onToggleStart : null,
    onBpmChange: typeof opts.onBpmChange === 'function' ? opts.onBpmChange : null,
    onBpmStep: typeof opts.onBpmStep === 'function' ? opts.onBpmStep : null,
    onTimeSigChange: typeof opts.onTimeSigChange === 'function' ? opts.onTimeSigChange : null,
    onSubdivChange: typeof opts.onSubdivChange === 'function' ? opts.onSubdivChange : null,
    onTap: typeof opts.onTap === 'function' ? opts.onTap : null,
    onToggleCountIn: typeof opts.onToggleCountIn === 'function' ? opts.onToggleCountIn : null,
    onToggleMute: typeof opts.onToggleMute === 'function' ? opts.onToggleMute : null
  };

  let containerEl = null;
  let els = null;
  let state = normalizeState(opts.initialState);
  let dict = normalizeDict(opts.initialDict);
  let renderedBeats = -1;
  let renderedBeatUnit = -1;
  let lastTapFeedback = { type: 'hint' };
  let pulseTimerId = null;
  let subTimerId = null;
  let tapFlashTimerId = null;
  let activeSubPadEl = null;

  const invoke = (name, ...args) => {
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {}
  };

  const clearTimer = (id) => {
    if (id !== null) {
      clearTimeout(id);
    }
    return null;
  };

  const clearSubHighlight = () => {
    subTimerId = clearTimer(subTimerId);
    if (activeSubPadEl && activeSubPadEl.classList) {
      activeSubPadEl.classList.remove('is-sub');
    }
    activeSubPadEl = null;
  };

  const clearPulseClasses = () => {
    pulseTimerId = clearTimer(pulseTimerId);
    if (!els) return;
    if (els.display && els.display.classList) {
      DISPLAY_PULSE_CLASSES.forEach((cls) => els.display.classList.remove(cls));
    }
    if (els.bpmValue && els.bpmValue.classList) {
      BPM_PULSE_CLASSES.forEach((cls) => els.bpmValue.classList.remove(cls));
    }
  };

  const clearBeatHighlights = () => {
    clearPulseClasses();
    clearSubHighlight();
    if (!els || !els.beatPads) return;
    const pads = els.beatPads.querySelectorAll('[data-beat-pad]');
    pads.forEach((pad) => {
      if (pad && pad.classList) {
        PAD_ACTIVE_CLASSES.forEach((cls) => pad.classList.remove(cls));
      }
    });
  };

  const queryElements = (container) => {
    const q = (selector) => (container && typeof container.querySelector === 'function'
      ? container.querySelector(selector)
      : null);
    return {
      root: q('[data-metro-root]'),
      display: q('[data-metro-display]'),
      titleEl: q('[data-metro-title]'),
      badgeEl: q('[data-metro-badge]'),
      subdivChip: q('[data-metro-subdiv-chip]'),
      beatStatus: q('[data-metro-beat-status]'),
      bpmValue: q('[data-metro-bpm-value]'),
      bpmUnitEl: q('[data-metro-bpm-unit]'),
      bpmLabelEl: q('[data-metro-bpm-label]'),
      tempoMarking: q('[data-metro-tempo-marking]'),
      bpmSlider: q('[data-metro-bpm-slider]'),
      beatPads: q('[data-metro-beat-pads]'),
      tapStatus: q('[data-metro-tap-status]'),
      startBtn: q('[data-metro-start-btn]'),
      startIcon: q('[data-metro-start-icon]'),
      startLabel: q('[data-metro-start-label]'),
      tapBtn: q('[data-metro-tap-btn]'),
      tapLabel: q('[data-metro-tap-label]'),
      timeSigLabelEl: q('[data-metro-time-sig-label]'),
      timeSigSelect: q('[data-metro-time-sig]'),
      subdivLabelEl: q('[data-metro-subdiv-label]'),
      subdivSelect: q('[data-metro-subdiv]'),
      countInBtn: q('[data-metro-count-in-btn]'),
      countInDot: q('[data-metro-count-in-dot]'),
      countInLabel: q('[data-metro-count-in-label]'),
      muteBtn: q('[data-metro-mute-btn]'),
      muteIcon: q('[data-metro-mute-icon]'),
      muteLabel: q('[data-metro-mute-label]'),
      stepBtns: container && typeof container.querySelectorAll === 'function'
        ? Array.from(container.querySelectorAll('[data-metro-bpm-step]'))
        : []
    };
  };

  const handleStartClick = () => {
    invoke('onToggleStart');
  };

  const handleTapClick = () => {
    invoke('onTap');
  };

  const handleCountInClick = () => {
    invoke('onToggleCountIn');
  };

  const handleMuteClick = () => {
    invoke('onToggleMute');
  };

  const handleBpmInput = (event) => {
    const raw = event && event.target ? event.target.value : state.bpm;
    const nextBpm = clampBpm(raw);
    if (els && els.bpmValue) {
      els.bpmValue.textContent = String(nextBpm);
    }
    if (els && els.tempoMarking) {
      els.tempoMarking.textContent = formatTempoText(getTempoMarking(nextBpm), dict);
    }
    invoke('onBpmChange', nextBpm);
  };

  const handleTimeSigChange = (event) => {
    const raw = event && event.target ? event.target.value : DEFAULT_TIME_SIGNATURE;
    invoke('onTimeSigChange', getTimeSignature(raw).id);
  };

  const handleSubdivChange = (event) => {
    const raw = event && event.target ? event.target.value : 1;
    invoke('onSubdivChange', clampSubdiv(raw));
  };

  const handleStepClick = (event) => {
    const btn = event && event.currentTarget ? event.currentTarget : null;
    const step = btn ? Number(btn.getAttribute('data-metro-bpm-step')) : 0;
    if (Number.isFinite(step) && step !== 0) {
      invoke('onBpmStep', step);
    }
  };

  const bindListeners = () => {
    if (!els) return;
    if (els.startBtn) els.startBtn.addEventListener('click', handleStartClick);
    if (els.tapBtn) els.tapBtn.addEventListener('click', handleTapClick);
    if (els.countInBtn) els.countInBtn.addEventListener('click', handleCountInClick);
    if (els.muteBtn) els.muteBtn.addEventListener('click', handleMuteClick);
    if (els.bpmSlider) els.bpmSlider.addEventListener('input', handleBpmInput);
    if (els.timeSigSelect) els.timeSigSelect.addEventListener('change', handleTimeSigChange);
    if (els.subdivSelect) els.subdivSelect.addEventListener('change', handleSubdivChange);
    els.stepBtns.forEach((btn) => btn.addEventListener('click', handleStepClick));
  };

  const unbindListeners = () => {
    if (!els) return;
    if (els.startBtn) els.startBtn.removeEventListener('click', handleStartClick);
    if (els.tapBtn) els.tapBtn.removeEventListener('click', handleTapClick);
    if (els.countInBtn) els.countInBtn.removeEventListener('click', handleCountInClick);
    if (els.muteBtn) els.muteBtn.removeEventListener('click', handleMuteClick);
    if (els.bpmSlider) els.bpmSlider.removeEventListener('input', handleBpmInput);
    if (els.timeSigSelect) els.timeSigSelect.removeEventListener('change', handleTimeSigChange);
    if (els.subdivSelect) els.subdivSelect.removeEventListener('change', handleSubdivChange);
    els.stepBtns.forEach((btn) => btn.removeEventListener('click', handleStepClick));
  };

  const rebuildBeatPads = () => {
    if (!els || !els.beatPads) return;
    clearSubHighlight();
    const cols = getBeatGridColumns(state.beats, state.beatUnit);
    els.beatPads.setAttribute('data-beats', String(state.beats));
    els.beatPads.setAttribute('data-compound', state.isCompoundMeter ? 'true' : 'false');
    els.beatPads.setAttribute('data-cols', String(cols));
    if (els.beatPads.style) {
      els.beatPads.style.gridTemplateColumns = getKnownPresetCols.has(state.beats)
        ? ''
        : `repeat(${cols}, minmax(0, 1fr))`;
    }
    els.beatPads.innerHTML = renderBeatPadsMarkup(state.beats, state.beatUnit, dict);
    renderedBeats = state.beats;
    renderedBeatUnit = state.beatUnit;
  };

  const syncState = (nextState = undefined) => {
    if (nextState && typeof nextState === 'object') {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els) return;

    const isActive = state.isRunning || state.isCountIn;

    if (els.bpmValue) {
      els.bpmValue.textContent = String(state.bpm);
    }
    if (els.bpmSlider) {
      els.bpmSlider.value = String(state.bpm);
    }
    if (els.tempoMarking) {
      els.tempoMarking.textContent = formatTempoText(state.tempoMarking, dict);
    }

    if (els.subdivChip) {
      els.subdivChip.textContent = dict.subdivShort[state.subdiv] || `${state.subdiv}×`;
      els.subdivChip.classList.toggle('hidden', state.subdiv <= 1);
    }

    if (els.beatPads && (renderedBeats !== state.beats || renderedBeatUnit !== state.beatUnit)) {
      rebuildBeatPads();
    }

    if (els.timeSigSelect && els.timeSigSelect.value !== state.timeSignature) {
      els.timeSigSelect.value = state.timeSignature;
    }
    if (els.subdivSelect && Number(els.subdivSelect.value) !== state.subdiv) {
      els.subdivSelect.value = String(state.subdiv);
    }

    if (els.startBtn) {
      els.startBtn.classList.toggle('studio-btn-primary', !isActive);
      els.startBtn.classList.toggle('studio-btn-rose', isActive);
      els.startBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      els.startBtn.setAttribute('aria-label', isActive ? dict.stopAriaLabel : dict.startAriaLabel);
    }
    if (els.startIcon) {
      els.startIcon.innerHTML = getIcon(isActive ? 'stop' : 'play', { size: 14 });
    }
    if (els.startLabel) {
      els.startLabel.textContent = isActive ? dict.stop : dict.start;
    }

    if (els.countInBtn) {
      els.countInBtn.classList.toggle('is-active', state.countInEnabled);
      els.countInBtn.setAttribute('aria-pressed', state.countInEnabled ? 'true' : 'false');
      els.countInBtn.setAttribute('aria-label', dict.countInAriaLabel);
    }
    if (els.countInDot) {
      els.countInDot.classList.toggle('bg-emerald-400', state.countInEnabled);
      els.countInDot.classList.toggle('bg-slate-500', !state.countInEnabled);
    }
    if (els.countInLabel) {
      els.countInLabel.textContent = state.countInEnabled ? dict.countInOn : dict.countInOff;
    }

    if (els.muteBtn) {
      els.muteBtn.classList.toggle('border-amber-500/45', state.muted);
      els.muteBtn.classList.toggle('text-amber-300', state.muted);
      els.muteBtn.classList.toggle('bg-amber-500/10', state.muted);
      els.muteBtn.classList.toggle('text-slate-200', !state.muted);
      els.muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
      els.muteBtn.setAttribute('aria-label', dict.muteAriaLabel);
    }
    if (els.muteIcon) {
      els.muteIcon.innerHTML = state.muted ? SPEAKER_OFF_SVG : SPEAKER_ON_SVG;
    }
    if (els.muteLabel) {
      els.muteLabel.textContent = state.muted ? dict.muteOn : dict.muteOff;
    }

    if (!isActive) {
      clearBeatHighlights();
      if (els.beatStatus) {
        els.beatStatus.textContent = dict.beatStatusIdle;
      }
    } else if (els.beatStatus && state.currentBeat >= 0) {
      els.beatStatus.textContent = formatBeatStatusText(state, dict);
    }
  };

  const syncDict = (nextDict = undefined, nextState = undefined) => {
    if (nextDict && typeof nextDict === 'object') {
      dict = normalizeDict(nextDict);
    }
    if (nextState && typeof nextState === 'object') {
      state = normalizeState({ ...state, ...nextState });
    }
    if (!els) return;

    if (els.root) {
      els.root.setAttribute('aria-label', dict.title);
    }
    if (els.titleEl) {
      els.titleEl.textContent = dict.title;
    }
    if (els.badgeEl) {
      els.badgeEl.textContent = dict.badge;
    }
    if (els.bpmLabelEl) {
      els.bpmLabelEl.textContent = dict.bpmLabel;
    }
    if (els.bpmUnitEl) {
      els.bpmUnitEl.textContent = dict.bpmUnit;
    }
    if (els.bpmSlider) {
      els.bpmSlider.setAttribute('aria-label', dict.bpmAriaLabel);
    }
    els.stepBtns.forEach((btn) => {
      const step = Number(btn.getAttribute('data-metro-bpm-step'));
      btn.textContent = formatStepLabel(step, dict);
      btn.setAttribute('aria-label', formatStepAria(step, dict));
    });
    if (els.beatPads) {
      els.beatPads.setAttribute('aria-label', dict.beatPadsGroupLabel);
      rebuildBeatPads();
    }
    if (els.tapLabel) {
      els.tapLabel.textContent = dict.tap;
    }
    if (els.tapBtn) {
      els.tapBtn.setAttribute('aria-label', dict.tapAriaLabel);
    }
    if (els.tapStatus) {
      els.tapStatus.textContent = formatTapFeedbackText(lastTapFeedback, dict);
    }
    if (els.timeSigLabelEl) {
      els.timeSigLabelEl.textContent = dict.timeSigLabel;
    }
    if (els.timeSigSelect) {
      els.timeSigSelect.setAttribute('aria-label', dict.timeSigAriaLabel);
      els.timeSigSelect.innerHTML = buildTimeSigOptionsMarkup(state.timeSignature, dict);
      els.timeSigSelect.value = state.timeSignature;
    }
    if (els.subdivLabelEl) {
      els.subdivLabelEl.textContent = dict.subdivLabel;
    }
    if (els.subdivSelect) {
      els.subdivSelect.setAttribute('aria-label', dict.subdivAriaLabel);
      els.subdivSelect.innerHTML = buildSubdivOptionsMarkup(state.subdiv, dict);
      els.subdivSelect.value = String(state.subdiv);
    }

    syncState();
  };

  const pulseBeat = (payload = {}) => {
    if (!els || !payload || typeof payload !== 'object') return;
    const totalBeats = Number.isInteger(Number(payload.totalBeats)) && Number(payload.totalBeats) > 0
      ? Number(payload.totalBeats)
      : state.beats;
    const beatIdx = Number.isInteger(Number(payload.beatIdx)) ? Number(payload.beatIdx) : -1;
    const beatNumber = Number.isInteger(Number(payload.beatNumber)) && Number(payload.beatNumber) > 0
      ? Number(payload.beatNumber)
      : (beatIdx >= 0 ? beatIdx + 1 : 1);
    const isSub = Boolean(payload.isSub);
    const isAccent = Boolean(payload.isAccent);
    const isCountIn = Boolean(payload.isCountIn);

    state.currentBeat = beatIdx;
    state.isCountIn = isCountIn;
    if (!isCountIn) {
      state.isRunning = true;
    }

    const padEl = els.beatPads && beatIdx >= 0
      ? els.beatPads.querySelector(`[data-beat-pad="${beatIdx}"]`)
      : null;

    if (isSub) {
      clearSubHighlight();
      if (padEl && padEl.classList) {
        padEl.classList.add('is-sub');
        activeSubPadEl = padEl;
        subTimerId = setTimeout(() => {
          subTimerId = null;
          if (activeSubPadEl && activeSubPadEl.classList) {
            activeSubPadEl.classList.remove('is-sub');
          }
          activeSubPadEl = null;
        }, SUB_HIGHLIGHT_DURATION_MS);
      }
      return;
    }

    clearBeatHighlights();

    if (padEl && padEl.classList) {
      if (isCountIn) {
        padEl.classList.add('is-count-in');
      } else if (isAccent) {
        padEl.classList.add('is-accent');
      } else {
        padEl.classList.add('is-active');
      }
    }

    if (els.beatStatus) {
      els.beatStatus.textContent = isCountIn
        ? dict.beatStatusCountIn(beatNumber, totalBeats)
        : dict.beatStatusRunning(beatNumber, totalBeats);
    }

    if (els.display && els.display.classList) {
      if (isCountIn) {
        els.display.classList.add('metro-pulse-ring-count-in');
      } else if (isAccent) {
        els.display.classList.add('metro-pulse-ring-accent');
      } else {
        els.display.classList.add('metro-pulse-ring');
      }
    }

    if (els.bpmValue && els.bpmValue.classList) {
      els.bpmValue.classList.add(isAccent && !isCountIn ? 'is-accent' : 'is-beat');
    }

    pulseTimerId = setTimeout(() => {
      pulseTimerId = null;
      clearPulseClasses();
    }, PULSE_RING_DURATION_MS);
  };

  const setTapFeedback = (feedback = { type: 'hint' }) => {
    lastTapFeedback = feedback && typeof feedback === 'object'
      ? { ...feedback }
      : (typeof feedback === 'string' ? feedback : { type: 'hint' });

    if (els && els.tapStatus) {
      els.tapStatus.textContent = formatTapFeedbackText(lastTapFeedback, dict);
    }

    const shouldFlash = typeof feedback === 'object' && feedback !== null && feedback.flash !== false
      ? (feedback.type === 'first' || feedback.type === 'result' || feedback.type === 'reset')
      : false;

    if (shouldFlash && els && els.tapBtn && els.tapBtn.classList) {
      tapFlashTimerId = clearTimer(tapFlashTimerId);
      els.tapBtn.classList.add('is-tapped');
      tapFlashTimerId = setTimeout(() => {
        tapFlashTimerId = null;
        if (els && els.tapBtn && els.tapBtn.classList) {
          els.tapBtn.classList.remove('is-tapped');
        }
      }, TAP_FLASH_DURATION_MS);
    }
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
    clearBeatHighlights();
    tapFlashTimerId = clearTimer(tapFlashTimerId);
    unbindListeners();
    if (containerEl) {
      containerEl.innerHTML = '';
    }
    containerEl = null;
    els = null;
    renderedBeats = -1;
    renderedBeatUnit = -1;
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
    containerEl.innerHTML = renderMetronomeMarkup(state, dict);
    els = queryElements(containerEl);
    renderedBeats = state.beats;
    renderedBeatUnit = state.beatUnit;
    bindListeners();
    syncState();
    setTapFeedback(lastTapFeedback);
    return true;
  };

  const getElements = () => (els ? { ...els } : null);
  const isMounted = () => Boolean(containerEl && els);

  const dispose = () => {
    unmount();
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    mount,
    unmount,
    syncState,
    syncDict,
    pulseBeat,
    clearBeatHighlights,
    setTapFeedback,
    setCallbacks,
    getElements,
    isMounted,
    dispose
  });
}

export default createMetronomeView;
