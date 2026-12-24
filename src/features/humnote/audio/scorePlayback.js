import {
  DEFAULT_A4_FREQ,
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE,
  TICKS_PER_QUARTER
} from '../../../shared/core/constants.js';
import { getA4Freq as defaultGetA4Freq } from '../../../shared/core/appConfig.js';
import {
  getTimeSignature,
  midiToFreq
} from '../../../shared/core/musicTheory.js';
import {
  ensureAudioContext as defaultEnsureAudioContext,
  releaseWakeLock as defaultReleaseWakeLock,
  requestWakeLock as defaultRequestWakeLock,
  resumeAudioContext as defaultResumeAudioContext
} from '../../../shared/audio/audioContext.js';
import {
  playChord as defaultPlayChord,
  playTone as defaultPlayTone
} from '../../../shared/audio/synth.js';
import { humnoteStore as defaultStore } from '../state/store.js';
import { noteToTicks } from '../score/noteModel.js';
import { parseChordSymbolToMidis } from '../score/chordChecker.js';
import { normalizeMeasureChords } from '../score/measureUtils.js';

const WAKE_LOCK_REASON = 'score-playback';
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;
const INITIAL_START_DELAY_SEC = 0.04;
const LATE_RECOVERY_THRESHOLD_SEC = 0.18;
const LATE_RECOVERY_OFFSET_SEC = 0.02;

const DEFAULT_VOLUME = 1;
const MIN_VOLUME = 0;
const MAX_VOLUME = 2;
const DEFAULT_MELODY_GAIN = 0.22;
const DEFAULT_MELODY_WAVE = 'triangle';
const DEFAULT_MELODY_ARTICULATION = 0.92;
const DEFAULT_CHORD_WAVE = 'sine';
const DEFAULT_CHORD_MAX_VOICE_GAIN = 0.075;
const DEFAULT_CHORD_MAX_TOTAL_GAIN = 0.2;
const DEFAULT_CHORD_STRUM_SEC = 0.012;
const DEFAULT_CHORD_ARTICULATION = 0.94;
const MIN_VOICE_DURATION_SEC = 0.06;
const MAX_VOICE_DURATION_SEC = 12;
const MAX_EXPANDED_STEPS = 4000;

const VALID_WAVE_TYPES = Object.freeze(['sine', 'triangle', 'square', 'sawtooth']);

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

const toPositiveNumber = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
};

const clampVolume = (value, fallback = DEFAULT_VOLUME) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return clampNumber(numeric, MIN_VOLUME, MAX_VOLUME);
};

const clampBpm = (value, fallback = DEFAULT_BPM) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return clampNumber(Math.round(numeric), 30, 260);
};

const normalizeWaveType = (wave, fallback) => (
  VALID_WAVE_TYPES.includes(wave) ? wave : fallback
);

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {}
};

const stopVoiceSafe = (voice) => {
  if (!voice || typeof voice.stop !== 'function') return;
  try {
    voice.stop();
  } catch {}
};

const computeSecPerTick = (bpm) => (60 / clampBpm(bpm, DEFAULT_BPM)) / TICKS_PER_QUARTER;

const findCarriedChordAt = (normalizedChords, barIdx, slotIdx, slotCount) => {
  for (let b = barIdx; b >= 0; b -= 1) {
    const entry = normalizedChords[b];
    if (!entry || !Array.isArray(entry.slots)) continue;
    const startSlot = b === barIdx ? slotIdx : slotCount - 1;
    for (let s = startSlot; s >= 0; s -= 1) {
      const symbol = entry.slots[s];
      if (symbol) {
        return {
          symbol,
          originBarIdx: b,
          originSlotIdx: s
        };
      }
    }
  }
  return null;
};

export function expandRepeatSequence(notes, options = {}) {
  if (!Array.isArray(notes) || notes.length === 0) return [];
  const opts = options && typeof options === 'object' ? options : {};
  const repeatEnabled = opts.repeatEnabled !== false;
  const maxSteps = Math.max(notes.length, Math.min(MAX_EXPANDED_STEPS, Math.round(toPositiveNumber(opts.maxSteps, MAX_EXPANDED_STEPS))));
  const rawStart = Number(opts.startNoteIdx ?? opts.startIndex ?? 0);
  const startIdx = Number.isInteger(rawStart)
    ? clampNumber(rawStart, 0, notes.length - 1)
    : 0;

  let activeRepeatStart = 0;
  if (repeatEnabled) {
    for (let i = 0; i < startIdx; i += 1) {
      const note = notes[i];
      if (!note) continue;
      if (note.repeatStart) activeRepeatStart = i;
      if (note.repeatEnd) activeRepeatStart = i + 1;
    }
  }

  const completedRepeats = new Set();
  const visitCounts = new Map();
  const expanded = [];
  let idx = startIdx;

  while (idx < notes.length && expanded.length < maxSteps) {
    const note = notes[idx];
    if (repeatEnabled && note && note.repeatStart) {
      activeRepeatStart = idx;
    }

    const pass = (visitCounts.get(idx) || 0) + 1;
    visitCounts.set(idx, pass);
    expanded.push({ noteIdx: idx, pass });

    if (repeatEnabled && note && note.repeatEnd) {
      if (!completedRepeats.has(idx)) {
        completedRepeats.add(idx);
        idx = clampNumber(activeRepeatStart, 0, idx);
        continue;
      }
      if (activeRepeatStart <= idx) {
        activeRepeatStart = idx + 1;
      }
    }

    idx += 1;
  }

  return expanded;
}

export function buildPlaybackTimeline(scoreInput = {}, options = {}) {
  const src = scoreInput && typeof scoreInput === 'object' ? scoreInput : {};
  const opts = options && typeof options === 'object' ? options : {};
  const notes = Array.isArray(src.scoreNotes)
    ? src.scoreNotes
    : (Array.isArray(src.notes) ? src.notes : []);
  const ts = getTimeSignature(src.timeSignature || opts.timeSignature || DEFAULT_TIME_SIGNATURE);
  const slotTicks = ts.ticksPerBar / ts.beats;
  const normalizedChords = normalizeMeasureChords(src.measureChords, ts.beats);

  if (notes.length === 0) {
    return {
      ts,
      totalTicks: 0,
      startNoteIdx: -1,
      noteSteps: [],
      melodyEvents: [],
      chordEvents: [],
      schedule: []
    };
  }

  const rawStart = Number(opts.startNoteIdx ?? opts.startIndex ?? 0);
  const startNoteIdx = Number.isInteger(rawStart)
    ? clampNumber(rawStart, 0, notes.length - 1)
    : 0;
  const repeatEnabled = opts.repeatEnabled !== false;
  const includeChords = opts.includeChords !== false;

  const noteSpans = [];
  let scoreCursor = 0;
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i] && typeof notes[i] === 'object'
      ? notes[i]
      : { isRest: true, baseBeats: 1, ticks: TICKS_PER_QUARTER };
    const ticks = noteToTicks(note);
    const barIdx = Math.floor(scoreCursor / ts.ticksPerBar);
    const tickInBar = scoreCursor % ts.ticksPerBar;
    const slotIdx = Math.min(ts.beats - 1, Math.floor(tickInBar / slotTicks));
    noteSpans.push({
      noteIdx: i,
      note,
      ticks,
      startTick: scoreCursor,
      endTick: scoreCursor + ticks,
      barIdx,
      slotIdx
    });
    scoreCursor += ticks;
  }

  const expanded = expandRepeatSequence(notes, {
    startNoteIdx,
    repeatEnabled,
    maxSteps: opts.maxSteps
  });

  const noteSteps = [];
  let playbackCursor = 0;
  for (let i = 0; i < expanded.length; i += 1) {
    const item = expanded[i];
    const span = noteSpans[item.noteIdx];
    if (!span) continue;
    noteSteps.push({
      stepIdx: i,
      noteIdx: item.noteIdx,
      pass: item.pass,
      note: span.note,
      ticks: span.ticks,
      scoreStartTick: span.startTick,
      scoreEndTick: span.endTick,
      playbackStartTick: playbackCursor,
      playbackEndTick: playbackCursor + span.ticks,
      barIdx: span.barIdx,
      slotIdx: span.slotIdx
    });
    playbackCursor += span.ticks;
  }

  const totalTicks = playbackCursor;
  const isTieLinked = (prevStep, nextStep) => Boolean(
    prevStep &&
    nextStep &&
    !prevStep.note.isRest &&
    !nextStep.note.isRest &&
    prevStep.note.tieToNext &&
    nextStep.noteIdx === prevStep.noteIdx + 1 &&
    nextStep.note.midi === prevStep.note.midi
  );

  const melodyEvents = [];
  for (let i = 0; i < noteSteps.length; i += 1) {
    const step = noteSteps[i];
    const isTieContinuation = i > 0 && isTieLinked(noteSteps[i - 1], step);
    let soundTicks = step.ticks;
    let tiedOut = false;

    if (!step.note.isRest && !isTieContinuation) {
      let scan = i;
      while (scan + 1 < noteSteps.length && isTieLinked(noteSteps[scan], noteSteps[scan + 1])) {
        soundTicks += noteSteps[scan + 1].ticks;
        tiedOut = true;
        scan += 1;
      }
    } else if (!step.note.isRest && i + 1 < noteSteps.length && isTieLinked(step, noteSteps[i + 1])) {
      tiedOut = true;
    }

    melodyEvents.push({
      kind: 'note',
      stepIdx: step.stepIdx,
      noteIdx: step.noteIdx,
      pass: step.pass,
      midi: step.note.isRest ? -1 : step.note.midi,
      isRest: Boolean(step.note.isRest),
      playbackTick: step.playbackStartTick,
      durationTicks: step.ticks,
      soundTicks,
      barIdx: step.barIdx,
      slotIdx: step.slotIdx,
      tieToNext: tiedOut,
      isTieContinuation,
      shouldTriggerTone: !step.note.isRest && !isTieContinuation
    });
  }

  const chordEvents = [];
  if (includeChords && Object.keys(normalizedChords).length > 0 && noteSteps.length > 0) {
    const emittedTicks = new Set();

    const firstStep = noteSteps[0];
    const firstBarStart = firstStep.barIdx * ts.ticksPerBar;
    const firstSlotStart = firstBarStart + firstStep.slotIdx * slotTicks;
    const carried = findCarriedChordAt(normalizedChords, firstStep.barIdx, firstStep.slotIdx, ts.beats);
    const hasExactFirstChord = Boolean(
      firstStep.scoreStartTick === firstSlotStart &&
      normalizedChords[firstStep.barIdx] &&
      normalizedChords[firstStep.barIdx].slots[firstStep.slotIdx]
    );
    if (carried && !hasExactFirstChord) {
      const midis = parseChordSymbolToMidis(carried.symbol);
      if (midis.length > 0) {
        chordEvents.push({
          kind: 'chord',
          playbackTick: 0,
          durationTicks: slotTicks,
          barIdx: carried.originBarIdx,
          slotIdx: carried.originSlotIdx,
          displayBarIdx: firstStep.barIdx,
          displaySlotIdx: firstStep.slotIdx,
          symbol: carried.symbol,
          midis
        });
        emittedTicks.add(0);
      }
    }

    for (let i = 0; i < noteSteps.length; i += 1) {
      const step = noteSteps[i];
      const firstBar = Math.floor(step.scoreStartTick / ts.ticksPerBar);
      const lastBar = Math.floor(Math.max(step.scoreStartTick, step.scoreEndTick - 1) / ts.ticksPerBar);

      for (let barIdx = firstBar; barIdx <= lastBar; barIdx += 1) {
        const entry = normalizedChords[barIdx];
        if (!entry || !Array.isArray(entry.slots)) continue;
        const barStartTick = barIdx * ts.ticksPerBar;

        for (let slotIdx = 0; slotIdx < ts.beats; slotIdx += 1) {
          const symbol = entry.slots[slotIdx];
          if (!symbol) continue;
          const slotStartTick = barStartTick + slotIdx * slotTicks;
          if (slotStartTick < step.scoreStartTick || slotStartTick >= step.scoreEndTick) continue;

          const playbackTick = step.playbackStartTick + (slotStartTick - step.scoreStartTick);
          const tickKey = Math.round(playbackTick * 100);
          if (emittedTicks.has(tickKey)) continue;

          const midis = parseChordSymbolToMidis(symbol);
          if (midis.length === 0) continue;

          emittedTicks.add(tickKey);
          chordEvents.push({
            kind: 'chord',
            playbackTick,
            durationTicks: slotTicks,
            barIdx,
            slotIdx,
            displayBarIdx: barIdx,
            displaySlotIdx: slotIdx,
            symbol,
            midis
          });
        }
      }
    }

    chordEvents.sort((a, b) => a.playbackTick - b.playbackTick);
    for (let i = 0; i < chordEvents.length; i += 1) {
      const nextTick = i + 1 < chordEvents.length ? chordEvents[i + 1].playbackTick : totalTicks;
      const span = nextTick - chordEvents[i].playbackTick;
      chordEvents[i].durationTicks = span > 0 ? span : slotTicks;
    }
  }

  const schedule = [];
  for (let i = 0; i < chordEvents.length; i += 1) {
    schedule.push(chordEvents[i]);
  }
  for (let i = 0; i < melodyEvents.length; i += 1) {
    schedule.push(melodyEvents[i]);
  }
  schedule.sort((a, b) => {
    if (a.playbackTick !== b.playbackTick) return a.playbackTick - b.playbackTick;
    if (a.kind === b.kind) return 0;
    return a.kind === 'chord' ? -1 : 1;
  });
  schedule.push({
    kind: 'end',
    playbackTick: totalTicks,
    durationTicks: 0
  });

  return {
    ts,
    totalTicks,
    startNoteIdx,
    noteSteps,
    melodyEvents,
    chordEvents,
    schedule
  };
}

export function clearScoreHighlights(mountEl) {
  if (!mountEl || typeof mountEl.querySelectorAll !== 'function') return;
  mountEl.querySelectorAll('.score-note-group.is-playing').forEach((el) => {
    el.classList.remove('is-playing');
  });
  mountEl.querySelectorAll('.staff-tie-path.is-playing').forEach((el) => {
    el.classList.remove('is-playing');
  });
  mountEl.querySelectorAll('.staff-chord-label.is-playing').forEach((el) => {
    el.classList.remove('is-playing');
  });
  mountEl.querySelectorAll('.staff-bar-highlight.is-active').forEach((el) => {
    el.classList.remove('is-active');
  });
}

export function highlightScoreElements(mountEl, current = {}, prev = null, options = {}) {
  if (!mountEl || typeof mountEl.querySelectorAll !== 'function') return;
  const opts = options && typeof options === 'object' ? options : {};
  const nextNoteIdx = Number.isInteger(current.noteIdx) ? current.noteIdx : -1;
  const prevNoteIdx = prev && Number.isInteger(prev.noteIdx) ? prev.noteIdx : -1;
  const nextBarIdx = Number.isInteger(current.barIdx) ? current.barIdx : -1;
  const prevBarIdx = prev && Number.isInteger(prev.barIdx) ? prev.barIdx : -1;
  const nextChordBar = Number.isInteger(current.chordBarIdx) ? current.chordBarIdx : -1;
  const nextChordSlot = Number.isInteger(current.chordSlotIdx) ? current.chordSlotIdx : -1;
  const prevChordBar = prev && Number.isInteger(prev.chordBarIdx) ? prev.chordBarIdx : -1;
  const prevChordSlot = prev && Number.isInteger(prev.chordSlotIdx) ? prev.chordSlotIdx : -1;

  if (prevNoteIdx !== nextNoteIdx) {
    if (prevNoteIdx >= 0) {
      mountEl.querySelectorAll(`.score-note-group[data-note-idx="${prevNoteIdx}"]`).forEach((el) => {
        el.classList.remove('is-playing');
      });
      mountEl.querySelectorAll(`.staff-tie-path[data-note-idx="${prevNoteIdx}"], .staff-tie-path[data-tie-from="${prevNoteIdx}"]`).forEach((el) => {
        el.classList.remove('is-playing');
      });
    } else {
      mountEl.querySelectorAll('.score-note-group.is-playing, .staff-tie-path.is-playing').forEach((el) => {
        el.classList.remove('is-playing');
      });
    }

    if (nextNoteIdx >= 0) {
      const targets = mountEl.querySelectorAll(`.score-note-group[data-note-idx="${nextNoteIdx}"]`);
      targets.forEach((el) => {
        el.classList.add('is-playing');
      });
      if (current.tieToNext || current.isTieContinuation) {
        mountEl.querySelectorAll(`.staff-tie-path[data-note-idx="${nextNoteIdx}"], .staff-tie-path[data-tie-from="${nextNoteIdx}"]`).forEach((el) => {
          el.classList.add('is-playing');
        });
      }
      if (opts.autoScroll !== false && targets.length > 0 && typeof targets[0].scrollIntoView === 'function') {
        try {
          targets[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        } catch {
          try {
            targets[0].scrollIntoView(false);
          } catch {}
        }
      }
    }
  }

  if (prevBarIdx !== nextBarIdx) {
    if (prevBarIdx >= 0) {
      mountEl.querySelectorAll(`.staff-bar-highlight[data-bar-idx="${prevBarIdx}"]`).forEach((el) => {
        el.classList.remove('is-active');
      });
    } else {
      mountEl.querySelectorAll('.staff-bar-highlight.is-active').forEach((el) => {
        el.classList.remove('is-active');
      });
    }
    if (nextBarIdx >= 0) {
      mountEl.querySelectorAll(`.staff-bar-highlight[data-bar-idx="${nextBarIdx}"]`).forEach((el) => {
        el.classList.add('is-active');
      });
    }
  }

  if (prevChordBar !== nextChordBar || prevChordSlot !== nextChordSlot) {
    if (prevChordBar >= 0 && prevChordSlot >= 0) {
      mountEl.querySelectorAll(`.staff-chord-label[data-bar-idx="${prevChordBar}"][data-slot-idx="${prevChordSlot}"]`).forEach((el) => {
        el.classList.remove('is-playing');
      });
    } else {
      mountEl.querySelectorAll('.staff-chord-label.is-playing').forEach((el) => {
        el.classList.remove('is-playing');
      });
    }
    if (nextChordBar >= 0 && nextChordSlot >= 0) {
      mountEl.querySelectorAll(`.staff-chord-label[data-bar-idx="${nextChordBar}"][data-slot-idx="${nextChordSlot}"]`).forEach((el) => {
        el.classList.add('is-playing');
      });
    }
  }
}

export function createScorePlayback(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const resumeCtx = typeof opts.resumeAudioContext === 'function'
    ? opts.resumeAudioContext
    : defaultResumeAudioContext;
  const acquireWakeLock = typeof opts.requestWakeLock === 'function'
    ? opts.requestWakeLock
    : defaultRequestWakeLock;
  const freeWakeLock = typeof opts.releaseWakeLock === 'function'
    ? opts.releaseWakeLock
    : defaultReleaseWakeLock;
  const triggerTone = typeof opts.playTone === 'function'
    ? opts.playTone
    : defaultPlayTone;
  const triggerChord = typeof opts.playChord === 'function'
    ? opts.playChord
    : defaultPlayChord;
  const resolveConfiguredA4 = typeof opts.getA4Freq === 'function'
    ? opts.getA4Freq
    : defaultGetA4Freq;
  const setIntervalFn = typeof opts.setInterval === 'function'
    ? opts.setInterval
    : (...args) => setInterval(...args);
  const clearIntervalFn = typeof opts.clearInterval === 'function'
    ? opts.clearInterval
    : (id) => clearInterval(id);
  const setTimeoutFn = typeof opts.setTimeout === 'function'
    ? opts.setTimeout
    : (...args) => setTimeout(...args);
  const clearTimeoutFn = typeof opts.clearTimeout === 'function'
    ? opts.clearTimeout
    : (id) => clearTimeout(id);

  const lookaheadMs = Math.max(10, Math.round(toPositiveNumber(opts.lookaheadMs, LOOKAHEAD_MS)));
  const scheduleAheadSec = Math.max(0.04, toPositiveNumber(opts.scheduleAheadSec, SCHEDULE_AHEAD_SEC));

  let svgMountEl = opts.svgMountEl || null;
  let volume = clampVolume(opts.volume, DEFAULT_VOLUME);
  let melodyWave = normalizeWaveType(opts.melodyWave, DEFAULT_MELODY_WAVE);
  let chordWave = normalizeWaveType(opts.chordWave, DEFAULT_CHORD_WAVE);
  let repeatEnabled = opts.repeatEnabled !== undefined ? Boolean(opts.repeatEnabled) : true;
  let loopEnabled = Boolean(opts.loop);
  let autoScroll = opts.autoScroll !== false;
  let bpmOverride = opts.bpm !== undefined ? clampBpm(opts.bpm, DEFAULT_BPM) : null;
  let accompanimentOverride = typeof opts.accompanimentEnabled === 'boolean'
    ? opts.accompanimentEnabled
    : null;

  let playing = false;
  let paused = false;
  let pausedNoteIdx = -1;
  let sessionId = 0;
  let schedulerTimerId = null;
  let activeTimeline = null;
  let scheduleCursor = 0;
  let lastScheduledTick = 0;
  let nextEventTime = 0;
  let activeLoopPass = 0;
  let currentNoteIdx = -1;
  let currentBarIdx = -1;
  let currentSlotIdx = -1;
  let currentChordSymbol = null;
  let lastHighlightState = null;

  const pendingUiTimers = new Set();
  const activeMelodyVoices = new Set();
  const activeChordVoices = new Set();

  let onStateChangeHandler = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
  let onNoteHandler = typeof opts.onNote === 'function' ? opts.onNote : null;
  let onChordHandler = typeof opts.onChord === 'function' ? opts.onChord : null;
  let onEndedHandler = typeof opts.onEnded === 'function' ? opts.onEnded : null;
  let playEndedHandler = null;
  let playNoteHandler = null;
  let playChordHandler = null;

  const readStoreState = () => (
    store && typeof store.getState === 'function' ? store.getState() : null
  );

  const resolveA4 = (overrideA4) => {
    const direct = Number(overrideA4);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const configured = Number(resolveConfiguredA4());
    if (Number.isFinite(configured) && configured > 0) return configured;
    return DEFAULT_A4_FREQ;
  };

  const resolveBpm = (overrideBpm) => {
    if (overrideBpm !== undefined && overrideBpm !== null) {
      return clampBpm(overrideBpm, DEFAULT_BPM);
    }
    if (bpmOverride !== null) return bpmOverride;
    const st = readStoreState();
    return clampBpm(st && st.bpm, DEFAULT_BPM);
  };

  const resolveAccompaniment = () => {
    if (accompanimentOverride !== null) return accompanimentOverride;
    const st = readStoreState();
    if (st && typeof st.accompanimentEnabled === 'boolean') {
      return st.accompanimentEnabled;
    }
    return true;
  };

  const syncStore = (patch) => {
    if (!store || typeof store.setState !== 'function') return;
    try {
      store.setState(patch, { markDirty: false });
    } catch {}
  };

  const getState = () => ({
    isPlaying: playing,
    isPaused: !playing && paused,
    pausedNoteIdx,
    playingNoteIdx: currentNoteIdx,
    playingBarIdx: currentBarIdx,
    playingSlotIdx: currentSlotIdx,
    playingChord: currentChordSymbol,
    bpm: resolveBpm(),
    volume,
    accompanimentEnabled: resolveAccompaniment(),
    repeatEnabled,
    loop: loopEnabled,
    autoScroll,
    loopPass: activeLoopPass,
    totalTicks: activeTimeline ? activeTimeline.totalTicks : 0,
    startNoteIdx: activeTimeline ? activeTimeline.startNoteIdx : -1
  });

  const emitState = (reason = 'update') => {
    syncStore({
      isPlaying: playing,
      playingNoteIdx: playing ? currentNoteIdx : -1,
      playingBarIdx: playing ? currentBarIdx : -1,
      playingSlotIdx: playing ? currentSlotIdx : -1
    });
    safeInvoke(onStateChangeHandler, { ...getState(), reason });
  };

  const clearSchedulerTimer = () => {
    if (schedulerTimerId === null) return;
    clearIntervalFn(schedulerTimerId);
    schedulerTimerId = null;
  };

  const clearPendingUiTimers = () => {
    pendingUiTimers.forEach((id) => clearTimeoutFn(id));
    pendingUiTimers.clear();
  };

  const pruneVoiceSet = (set, now) => {
    Array.from(set).forEach((entry) => {
      if (entry.endTime <= now) {
        set.delete(entry);
      }
    });
  };

  const stopVoiceSet = (set) => {
    Array.from(set).forEach((entry) => {
      set.delete(entry);
      stopVoiceSafe(entry.voice);
    });
  };

  const clearHighlightsInternal = () => {
    clearScoreHighlights(svgMountEl);
    lastHighlightState = null;
  };

  const applyHighlight = (next) => {
    if (!svgMountEl) return;
    highlightScoreElements(svgMountEl, next, lastHighlightState, { autoScroll });
    lastHighlightState = { ...next };
  };

  const scheduleUiTask = (delayMs, task, expectedSessionId) => {
    const safeDelay = Math.max(0, Math.round(Number(delayMs) || 0));
    const timerId = setTimeoutFn(() => {
      pendingUiTimers.delete(timerId);
      if (expectedSessionId !== sessionId) return;
      task();
    }, safeDelay);
    pendingUiTimers.add(timerId);
    return timerId;
  };

  const finishPlayback = (reason, completed = false) => {
    const endedCb = playEndedHandler;
    clearSchedulerTimer();
    clearPendingUiTimers();
    stopVoiceSet(activeMelodyVoices);
    stopVoiceSet(activeChordVoices);
    clearHighlightsInternal();

    playing = false;
    paused = false;
    pausedNoteIdx = -1;
    currentNoteIdx = -1;
    currentBarIdx = -1;
    currentSlotIdx = -1;
    currentChordSymbol = null;
    activeTimeline = null;
    scheduleCursor = 0;
    lastScheduledTick = 0;
    nextEventTime = 0;
    activeLoopPass = 0;
    playEndedHandler = null;
    playNoteHandler = null;
    playChordHandler = null;

    freeWakeLock(WAKE_LOCK_REASON);
    emitState(reason);

    if (completed) {
      const info = { reason, completed: true };
      safeInvoke(endedCb, info);
      safeInvoke(onEndedHandler, info);
    }
  };

  const stop = (reason = 'stop') => {
    const hadActivity = playing || paused || schedulerTimerId !== null || pendingUiTimers.size > 0 || activeMelodyVoices.size > 0 || activeChordVoices.size > 0;
    sessionId += 1;
    if (!hadActivity) {
      clearHighlightsInternal();
      return false;
    }
    finishPlayback(reason, false);
    return true;
  };

  const pause = () => {
    if (!playing) return false;
    const resumeIdx = currentNoteIdx >= 0
      ? currentNoteIdx
      : (activeTimeline && activeTimeline.startNoteIdx >= 0 ? activeTimeline.startNoteIdx : 0);
    sessionId += 1;
    clearSchedulerTimer();
    clearPendingUiTimers();
    stopVoiceSet(activeMelodyVoices);
    stopVoiceSet(activeChordVoices);

    playing = false;
    paused = true;
    pausedNoteIdx = resumeIdx;
    freeWakeLock(WAKE_LOCK_REASON);
    emitState('pause');
    return true;
  };

  const scheduleSingleEvent = (ctx, entry, scheduledTime, secPerTick, activeSessionId, activeA4) => {
    const delayMs = Math.max(0, (scheduledTime - ctx.currentTime) * 1000);

    if (entry.kind === 'chord') {
      if (resolveAccompaniment() && entry.midis.length > 0 && volume > 0) {
        const rawDur = entry.durationTicks * secPerTick * DEFAULT_CHORD_ARTICULATION;
        const durationSec = clampNumber(rawDur, MIN_VOICE_DURATION_SEC, MAX_VOICE_DURATION_SEC);
        pruneVoiceSet(activeChordVoices, ctx.currentTime);
        const voices = triggerChord(entry.midis, durationSec, {
          startTime: scheduledTime,
          type: chordWave,
          a4Freq: activeA4,
          maxVoiceGain: clampNumber(DEFAULT_CHORD_MAX_VOICE_GAIN * volume, 0.001, 0.25),
          maxTotalGain: clampNumber(DEFAULT_CHORD_MAX_TOTAL_GAIN * volume, 0.001, 0.5),
          strumSec: DEFAULT_CHORD_STRUM_SEC
        });
        if (Array.isArray(voices)) {
          voices.forEach((voice) => {
            if (voice && typeof voice.stop === 'function') {
              activeChordVoices.add({ voice, endTime: scheduledTime + durationSec + 0.05 });
            }
          });
        }
      }

      scheduleUiTask(delayMs, () => {
        if (!playing) return;
        currentChordSymbol = entry.symbol;
        applyHighlight({
          noteIdx: currentNoteIdx,
          barIdx: currentBarIdx >= 0 ? currentBarIdx : entry.displayBarIdx,
          chordBarIdx: entry.barIdx,
          chordSlotIdx: entry.slotIdx
        });
        const payload = {
          barIdx: entry.barIdx,
          slotIdx: entry.slotIdx,
          symbol: entry.symbol,
          midis: entry.midis.slice(),
          scheduledTime
        };
        safeInvoke(playChordHandler, payload);
        safeInvoke(onChordHandler, payload);
      }, activeSessionId);
      return;
    }

    if (entry.kind === 'note') {
      if (entry.shouldTriggerTone && entry.midi >= 0 && volume > 0) {
        const freq = midiToFreq(entry.midi, activeA4);
        if (freq > 0) {
          const rawDur = entry.soundTicks * secPerTick * DEFAULT_MELODY_ARTICULATION;
          const durationSec = clampNumber(rawDur, MIN_VOICE_DURATION_SEC, MAX_VOICE_DURATION_SEC);
          pruneVoiceSet(activeMelodyVoices, ctx.currentTime);
          const voice = triggerTone(freq, {
            startTime: scheduledTime,
            durationSec,
            gainPeak: clampNumber(DEFAULT_MELODY_GAIN * volume, 0.001, 0.6),
            type: melodyWave
          });
          if (voice && typeof voice.stop === 'function') {
            activeMelodyVoices.add({ voice, endTime: scheduledTime + durationSec + 0.05 });
          }
        }
      }

      scheduleUiTask(delayMs, () => {
        if (!playing) return;
        currentNoteIdx = entry.noteIdx;
        currentBarIdx = entry.barIdx;
        currentSlotIdx = entry.slotIdx;
        syncStore({
          isPlaying: true,
          playingNoteIdx: currentNoteIdx,
          playingBarIdx: currentBarIdx,
          playingSlotIdx: currentSlotIdx
        });
        applyHighlight({
          noteIdx: entry.noteIdx,
          barIdx: entry.barIdx,
          tieToNext: entry.tieToNext,
          isTieContinuation: entry.isTieContinuation,
          chordBarIdx: lastHighlightState ? lastHighlightState.chordBarIdx : -1,
          chordSlotIdx: lastHighlightState ? lastHighlightState.chordSlotIdx : -1
        });
        const payload = {
          noteIdx: entry.noteIdx,
          stepIdx: entry.stepIdx,
          pass: entry.pass,
          midi: entry.midi,
          isRest: entry.isRest,
          barIdx: entry.barIdx,
          slotIdx: entry.slotIdx,
          durationTicks: entry.durationTicks,
          soundTicks: entry.soundTicks,
          isTieContinuation: entry.isTieContinuation,
          scheduledTime
        };
        safeInvoke(playNoteHandler, payload);
        safeInvoke(onNoteHandler, payload);
      }, activeSessionId);
      return;
    }

    if (entry.kind === 'end') {
      scheduleUiTask(delayMs, () => {
        if (!playing) return;
        finishPlayback('ended', true);
      }, activeSessionId);
    }
  };

  const runScheduler = (activeSessionId, activeA4) => {
    if (activeSessionId !== sessionId || !playing || !activeTimeline) return;
    const ctx = ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) return;

    if (nextEventTime < ctx.currentTime - LATE_RECOVERY_THRESHOLD_SEC) {
      nextEventTime = ctx.currentTime + LATE_RECOVERY_OFFSET_SEC;
    }

    const schedule = activeTimeline.schedule;
    while (scheduleCursor < schedule.length && nextEventTime < ctx.currentTime + scheduleAheadSec) {
      const entry = schedule[scheduleCursor];
      const secPerTick = computeSecPerTick(resolveBpm());
      const tickDelta = Math.max(0, entry.playbackTick - lastScheduledTick);
      const eventTime = nextEventTime + tickDelta * secPerTick;

      if (eventTime > ctx.currentTime + scheduleAheadSec && tickDelta > 0) {
        break;
      }

      nextEventTime = eventTime;
      lastScheduledTick = entry.playbackTick;

      if (entry.kind === 'end' && loopEnabled && activeTimeline.totalTicks > 0) {
        scheduleCursor = 0;
        lastScheduledTick = 0;
        activeLoopPass += 1;
        continue;
      }

      scheduleSingleEvent(ctx, entry, eventTime, secPerTick, activeSessionId, activeA4);
      scheduleCursor += 1;

      if (entry.kind === 'end') {
        clearSchedulerTimer();
        break;
      }
    }
  };

  const resolveScoreInput = (playOptions) => {
    const st = readStoreState();
    const notes = Array.isArray(playOptions.notes)
      ? playOptions.notes
      : (Array.isArray(playOptions.scoreNotes)
        ? playOptions.scoreNotes
        : (st && Array.isArray(st.scoreNotes) ? st.scoreNotes : []));
    const measureChords = playOptions.measureChords !== undefined
      ? playOptions.measureChords
      : (st && st.measureChords ? st.measureChords : {});
    const timeSignature = playOptions.timeSignature || (st && st.timeSignature) || DEFAULT_TIME_SIGNATURE;
    const selectedNoteIdx = st && Number.isInteger(st.selectedNoteIdx) ? st.selectedNoteIdx : -1;
    return {
      notes,
      measureChords,
      timeSignature,
      selectedNoteIdx
    };
  };

  const play = async (playOptions = {}) => {
    const cfg = playOptions && typeof playOptions === 'object' ? playOptions : {};
    const score = resolveScoreInput(cfg);
    if (score.notes.length === 0) {
      return { ok: false, reason: 'no_notes' };
    }

    if (cfg.svgMountEl !== undefined) {
      svgMountEl = cfg.svgMountEl;
    }
    if (Object.prototype.hasOwnProperty.call(cfg, 'volume')) {
      volume = clampVolume(cfg.volume, volume);
    }
    if (Object.prototype.hasOwnProperty.call(cfg, 'loop')) {
      loopEnabled = Boolean(cfg.loop);
    }
    if (Object.prototype.hasOwnProperty.call(cfg, 'repeatEnabled')) {
      repeatEnabled = Boolean(cfg.repeatEnabled);
    }
    if (Object.prototype.hasOwnProperty.call(cfg, 'accompanimentEnabled')) {
      accompanimentOverride = typeof cfg.accompanimentEnabled === 'boolean'
        ? cfg.accompanimentEnabled
        : null;
    }

    const explicitStart = cfg.startNoteIdx ?? cfg.startIndex;
    let startNoteIdx = 0;
    if (explicitStart !== undefined && explicitStart !== null && Number.isInteger(Number(explicitStart))) {
      startNoteIdx = clampNumber(Number(explicitStart), 0, score.notes.length - 1);
    } else if (cfg.fromStart === true) {
      startNoteIdx = 0;
    } else if (paused && pausedNoteIdx >= 0 && pausedNoteIdx < score.notes.length) {
      startNoteIdx = pausedNoteIdx;
    } else if (score.selectedNoteIdx >= 0 && score.selectedNoteIdx < score.notes.length) {
      startNoteIdx = score.selectedNoteIdx;
    }

    sessionId += 1;
    const activeSessionId = sessionId;
    clearSchedulerTimer();
    clearPendingUiTimers();
    stopVoiceSet(activeMelodyVoices);
    stopVoiceSet(activeChordVoices);
    clearHighlightsInternal();

    const ctx = ensureCtx();
    if (!ctx || !Number.isFinite(ctx.currentTime)) {
      playing = false;
      paused = false;
      emitState('error');
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    try {
      await resumeCtx();
    } catch {}

    if (activeSessionId !== sessionId) {
      return { ok: false, reason: 'cancelled' };
    }

    const timeline = buildPlaybackTimeline(score, {
      startNoteIdx,
      repeatEnabled,
      includeChords: true
    });

    if (timeline.totalTicks <= 0 || timeline.noteSteps.length === 0) {
      return { ok: false, reason: 'no_notes' };
    }

    const activeA4 = resolveA4(cfg.a4Freq);
    activeTimeline = timeline;
    scheduleCursor = 0;
    lastScheduledTick = 0;
    activeLoopPass = 0;
    nextEventTime = ctx.currentTime + INITIAL_START_DELAY_SEC;
    playing = true;
    paused = false;
    pausedNoteIdx = -1;
    currentNoteIdx = startNoteIdx;
    currentBarIdx = timeline.noteSteps[0].barIdx;
    currentSlotIdx = timeline.noteSteps[0].slotIdx;
    currentChordSymbol = null;
    playEndedHandler = typeof cfg.onEnded === 'function' ? cfg.onEnded : null;
    playNoteHandler = typeof cfg.onNote === 'function' ? cfg.onNote : null;
    playChordHandler = typeof cfg.onChord === 'function' ? cfg.onChord : null;

    acquireWakeLock(WAKE_LOCK_REASON);
    emitState('play');
    runScheduler(activeSessionId, activeA4);

    if (activeSessionId === sessionId && playing && scheduleCursor < timeline.schedule.length) {
      schedulerTimerId = setIntervalFn(() => runScheduler(activeSessionId, activeA4), lookaheadMs);
    }

    return {
      ok: true,
      startNoteIdx,
      totalTicks: timeline.totalTicks,
      noteCount: timeline.melodyEvents.length,
      chordCount: timeline.chordEvents.length
    };
  };

  const start = (playOptions = {}) => play(playOptions);

  const toggle = async (playOptions = {}) => {
    const cfg = playOptions && typeof playOptions === 'object' ? playOptions : {};
    if (playing) {
      if (cfg.pauseOnToggle) {
        pause();
      } else {
        stop('user_stop');
      }
      return { ok: true, isPlaying: false };
    }
    const result = await play(cfg);
    return { ...result, isPlaying: Boolean(result && result.ok) };
  };

  const playNotePreview = (midi, durationSec = 0.4, previewOptions = {}) => {
    const numericMidi = Number(midi);
    if (!Number.isFinite(numericMidi) || numericMidi <= 0) return null;
    const cfg = previewOptions && typeof previewOptions === 'object' ? previewOptions : {};
    const freq = midiToFreq(numericMidi, resolveA4(cfg.a4Freq));
    if (freq <= 0) return null;
    return triggerTone(freq, {
      durationSec: clampNumber(toPositiveNumber(durationSec, 0.4), MIN_VOICE_DURATION_SEC, 4),
      gainPeak: clampNumber((Number.isFinite(Number(cfg.gainPeak)) ? Number(cfg.gainPeak) : DEFAULT_MELODY_GAIN) * volume, 0.001, 0.6),
      type: normalizeWaveType(cfg.waveType, melodyWave)
    });
  };

  const playChordPreview = (symbol, durationSec = 0.65, previewOptions = {}) => {
    const midis = Array.isArray(symbol) ? symbol : parseChordSymbolToMidis(symbol);
    if (!Array.isArray(midis) || midis.length === 0) return [];
    const cfg = previewOptions && typeof previewOptions === 'object' ? previewOptions : {};
    return triggerChord(midis, clampNumber(toPositiveNumber(durationSec, 0.65), MIN_VOICE_DURATION_SEC, 4), {
      type: normalizeWaveType(cfg.waveType, chordWave),
      a4Freq: resolveA4(cfg.a4Freq),
      maxVoiceGain: clampNumber(DEFAULT_CHORD_MAX_VOICE_GAIN * volume, 0.001, 0.25),
      maxTotalGain: clampNumber(DEFAULT_CHORD_MAX_TOTAL_GAIN * volume, 0.001, 0.5),
      strumSec: DEFAULT_CHORD_STRUM_SEC
    });
  };

  const setSvgMount = (el) => {
    if (svgMountEl && svgMountEl !== el) {
      clearScoreHighlights(svgMountEl);
    }
    svgMountEl = el || null;
    if (playing && svgMountEl && lastHighlightState) {
      highlightScoreElements(svgMountEl, lastHighlightState, null, { autoScroll: false });
    }
  };

  const setAccompanimentEnabled = (enabled) => {
    accompanimentOverride = typeof enabled === 'boolean' ? enabled : null;
    if (!resolveAccompaniment()) {
      stopVoiceSet(activeChordVoices);
      if (svgMountEl) {
        svgMountEl.querySelectorAll('.staff-chord-label.is-playing').forEach((el) => {
          el.classList.remove('is-playing');
        });
      }
      currentChordSymbol = null;
    }
    return resolveAccompaniment();
  };

  const setRepeatEnabled = (enabled) => {
    repeatEnabled = Boolean(enabled);
    return repeatEnabled;
  };

  const setLoop = (enabled) => {
    loopEnabled = Boolean(enabled);
    return loopEnabled;
  };

  const setBpm = (bpm) => {
    bpmOverride = bpm === null || bpm === undefined ? null : clampBpm(bpm, DEFAULT_BPM);
    return resolveBpm();
  };

  const setVolume = (nextVolume) => {
    volume = clampVolume(nextVolume, volume);
    return volume;
  };

  const setWaveTypes = (waves = {}) => {
    if (!waves || typeof waves !== 'object') return;
    if (waves.melody) melodyWave = normalizeWaveType(waves.melody, melodyWave);
    if (waves.chord) chordWave = normalizeWaveType(waves.chord, chordWave);
  };

  const setAutoScroll = (enabled) => {
    autoScroll = Boolean(enabled);
    return autoScroll;
  };

  const setCallbacks = (callbacks = {}) => {
    if (!callbacks || typeof callbacks !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onStateChange')) {
      onStateChangeHandler = typeof callbacks.onStateChange === 'function' ? callbacks.onStateChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onNote')) {
      onNoteHandler = typeof callbacks.onNote === 'function' ? callbacks.onNote : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onChord')) {
      onChordHandler = typeof callbacks.onChord === 'function' ? callbacks.onChord : null;
    }
    if (Object.prototype.hasOwnProperty.call(callbacks, 'onEnded')) {
      onEndedHandler = typeof callbacks.onEnded === 'function' ? callbacks.onEnded : null;
    }
  };

  const clearHighlights = () => {
    clearHighlightsInternal();
  };

  const dispose = () => {
    stop('dispose');
    svgMountEl = null;
    onStateChangeHandler = null;
    onNoteHandler = null;
    onChordHandler = null;
    onEndedHandler = null;
  };

  return Object.freeze({
    play,
    start,
    pause,
    stop,
    toggle,
    playNotePreview,
    playChordPreview,
    setSvgMount,
    setAccompanimentEnabled,
    setRepeatEnabled,
    setLoop,
    setBpm,
    setVolume,
    setWaveTypes,
    setAutoScroll,
    setCallbacks,
    clearHighlights,
    isPlaying: () => playing,
    getState,
    dispose
  });
}

export const scorePlayback = createScorePlayback();

export const {
  play,
  start,
  pause,
  stop,
  toggle,
  playNotePreview,
  playChordPreview,
  setSvgMount,
  setAccompanimentEnabled,
  setRepeatEnabled,
  setLoop,
  setBpm,
  setVolume,
  setWaveTypes,
  setAutoScroll,
  setCallbacks,
  clearHighlights,
  isPlaying,
  getState,
  dispose
} = scorePlayback;

export default scorePlayback;
