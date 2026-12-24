import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_A4_FREQ,
  DEFAULT_BPM,
  DEFAULT_NOISE_GATE_DB,
  EVENTS,
  MIC_PROFILES,
  NOISE_GATE_MAX_DB,
  NOISE_GATE_MIN_DB,
  VOCAL_FFT_SIZE
} from '../../../shared/core/constants.js';
import { getA4Freq as defaultGetA4Freq } from '../../../shared/core/appConfig.js';
import { eventBus as defaultEventBus } from '../../../shared/core/eventBus.js';
import {
  formatNoteDisplay,
  freqToCents,
  freqToMidiFloat,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import {
  ensureAudioContext as defaultEnsureAudioContext,
  resumeAudioContext as defaultResumeAudioContext
} from '../../../shared/audio/audioContext.js';
import { micEngine as defaultMicEngine } from '../../../shared/audio/micEngine.js';
import { confirmDialog as defaultConfirmDialog } from '../../../shared/ui/domHelpers.js';
import {
  humnoteStore as defaultStore,
  normalizeTitle
} from '../state/store.js';
import { historyManager as defaultHistory } from '../state/history.js';
import { captureBridge as defaultCapture } from '../audio/captureBridge.js';
import { rawHumPlayer as defaultHumPlayer } from '../audio/rawHumPlayer.js';
import { scorePlayback as defaultPlayback } from '../audio/scorePlayback.js';
import { renderStaffSvg as defaultRenderStaffSvg } from '../render/staffSvg.js';
import { createStaffInteraction } from '../render/staffInteraction.js';
import {
  getBarCount,
  shiftScoreOctave,
  transposeScoreData
} from '../score/measureUtils.js';
import { cleanupScore } from '../score/cleanup.js';
import { updateNoteEvent } from '../score/noteModel.js';
import {
  downloadScoreAsJpg,
  downloadScoreAsPng,
  downloadScoreAsSvg,
  printA4Sheet,
  shareScoreImage
} from '../export/imageExport.js';
import { downloadScoreAsMidi } from '../export/midiExport.js';
import { downloadScoreAsMusicXml } from '../export/musicXmlExport.js';
import { downloadScoreBackup } from '../export/jsonBackup.js';
import { ko } from '../i18n/ko.js';

const MIC_OWNER = 'humnote';
const CAPTURE_OPTION_KEYS = new Set([
  'useCountIn',
  'useFixedMetronome',
  'autoRestEnabled',
  'autoDetectKey',
  'autoSuggestChords'
]);
const DISPLAY_STORE_OPTION_KEYS = new Set([
  'showSolfege',
  'showChords',
  'chordCheckEnabled',
  'accompanimentEnabled'
]);
const WATCHED_RENDER_KEYS = Object.freeze([
  'scoreNotes',
  'measureChords',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'emptyBars',
  'showSolfege',
  'showChords',
  'chordCheckEnabled',
  'chordEditorOpen',
  'chordEditorBarIdx',
  'chordEditorSlotIdx'
]);
const WATCHED_SYNC_KEYS = Object.freeze([
  'scoreTitle',
  'composer',
  'isDemo',
  'isDirty',
  'bpm',
  'timeSignature',
  'transposeSemitones',
  'preferFlat',
  'scaleMode',
  'emptyBars',
  'scoreNotes',
  'measureChords',
  'selectedNoteIdx',
  'activeDuration',
  'activeDotted',
  'activeTriplet',
  'activeRestMode',
  'showSolfege',
  'showChords',
  'chordCheckEnabled',
  'accompanimentEnabled',
  'chordEditorOpen',
  'chordEditorBarIdx',
  'chordEditorSlotIdx',
  'chordPickerRootPc',
  'chordPickerExpanded',
  'toolsDrawerOpen',
  'isPlaying',
  'hasRawHum',
  'isRawHumPlaying',
  'isRecording',
  'isCountIn',
  'countInBeat',
  'isAnalyzing',
  'analysisProgressPct',
  'noiseGateDb',
  'useCountIn',
  'useFixedMetronome',
  'autoRestEnabled',
  'autoDetectKey',
  'autoSuggestChords',
  'isCalibrating',
  'lastTranscribeMeta',
  'canUndo',
  'canRedo'
]);
const ALL_WATCHED_KEYS = Object.freeze(
  Array.from(new Set(WATCHED_RENDER_KEYS.concat(WATCHED_SYNC_KEYS).concat(['recElapsedSec'])))
);
const WATCHED_RENDER_SET = new Set(WATCHED_RENDER_KEYS);
const WATCHED_SYNC_SET = new Set(WATCHED_SYNC_KEYS);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const clampInt = (value, min, max, fallback) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.round(numeric)));
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch {
    return undefined;
  }
};

const isViewMounted = (view) => {
  if (!view) return false;
  if (typeof view.isMounted === 'function') {
    return Boolean(view.isMounted());
  }
  return true;
};

const isEditableTarget = (target) => {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

const normalizeDict = (rawDict) => {
  const src = isPlainObject(rawDict) ? rawDict : {};
  return {
    ...ko,
    ...src,
    status: { ...ko.status, ...(isPlainObject(src.status) ? src.status : {}) },
    lcd: { ...ko.lcd, ...(isPlainObject(src.lcd) ? src.lcd : {}) },
    staff: { ...ko.staff, ...(isPlainObject(src.staff) ? src.staff : {}) },
    a4Modal: {
      ...ko.a4Modal,
      ...(isPlainObject(src.a4Modal) ? src.a4Modal : {}),
      headerLabels: {
        ...ko.a4Modal.headerLabels,
        ...(isPlainObject(src.a4Modal && src.a4Modal.headerLabels) ? src.a4Modal.headerLabels : {})
      }
    },
    dialogs: { ...ko.dialogs, ...(isPlainObject(src.dialogs) ? src.dialogs : {}) },
    toasts: { ...ko.toasts, ...(isPlainObject(src.toasts) ? src.toasts : {}) },
    errors: { ...ko.errors, ...(isPlainObject(src.errors) ? src.errors : {}) },
    analysisStages: {
      ...ko.analysisStages,
      ...(isPlainObject(src.analysisStages) ? src.analysisStages : {})
    }
  };
};

const getErrorMessage = (reason, dict, fallbackKey = 'start_failed') => {
  if (typeof reason === 'string' && dict.errors && Object.prototype.hasOwnProperty.call(dict.errors, reason)) {
    return dict.errors[reason];
  }
  return (dict.errors && dict.errors[fallbackKey]) || 'Error';
};

const extractFileBaseTitle = (fileName) => {
  if (typeof fileName !== 'string' || !fileName.trim()) return '';
  const stripped = fileName.trim().replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  return normalizeTitle(stripped, '');
};

const audioBufferToMonoFloat32 = (audioBuffer) => {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    return new Float32Array(0);
  }
  const len = audioBuffer.length || 0;
  const chCount = audioBuffer.numberOfChannels || 0;
  if (len <= 0 || chCount <= 0) return new Float32Array(0);
  if (chCount === 1) {
    return new Float32Array(audioBuffer.getChannelData(0));
  }
  const channels = [];
  for (let c = 0; c < chCount; c += 1) {
    channels.push(audioBuffer.getChannelData(c));
  }
  const out = new Float32Array(len);
  const inv = 1 / chCount;
  for (let i = 0; i < len; i += 1) {
    let sum = 0;
    for (let c = 0; c < chCount; c += 1) {
      const sample = channels[c][i];
      sum += Number.isFinite(sample) ? sample : 0;
    }
    out[i] = sum * inv;
  }
  return out;
};

const decodeAudioBufferSafe = (ctx, arrayBuffer) => new Promise((resolve, reject) => {
  if (!ctx || typeof ctx.decodeAudioData !== 'function') {
    reject(new Error('decodeAudioData is unavailable.'));
    return;
  }
  try {
    const copy = arrayBuffer.slice(0);
    let settled = false;
    const done = (buffer) => {
      if (settled) return;
      settled = true;
      resolve(buffer);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error || new Error('Audio decode failed.'));
    };
    const result = ctx.decodeAudioData(copy, done, fail);
    if (result && typeof result.then === 'function') {
      result.then(done, fail);
    }
  } catch (error) {
    reject(error);
  }
});

const sanitizeAdjacentTies = (notes, startIdx = 0, endIdx = notes.length - 1) => {
  if (!Array.isArray(notes) || notes.length === 0) return notes;
  const lo = Math.max(0, startIdx);
  const hi = Math.min(notes.length - 1, endIdx);
  for (let i = lo; i <= hi; i += 1) {
    const cur = notes[i];
    if (!cur || !cur.tieToNext) continue;
    const next = i + 1 < notes.length ? notes[i + 1] : null;
    const valid = Boolean(!cur.isRest && next && !next.isRest && next.midi === cur.midi);
    if (!valid) {
      notes[i] = updateNoteEvent(cur, { tieToNext: false });
    }
  }
  return notes;
};

const createDefaultPyinWorker = () => {
  if (typeof Worker !== 'function') return null;
  return new Worker(new URL('../workers/pyin.worker.js', import.meta.url), { type: 'module' });
};

const countChordsInMap = (measureChords) => {
  if (!isPlainObject(measureChords)) return 0;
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

export function createDetectorController(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const store = opts.store || defaultStore;
  const history = opts.history || defaultHistory;
  const bus = opts.bus !== undefined ? opts.bus : defaultEventBus;
  const mic = opts.micEngine || defaultMicEngine;
  const capture = opts.capture !== undefined ? opts.capture : defaultCapture;
  const humPlayer = opts.humPlayer !== undefined ? opts.humPlayer : defaultHumPlayer;
  const playback = opts.playback !== undefined ? opts.playback : defaultPlayback;
  const editDeck = opts.editDeck || null;
  const renderStaffFn = typeof opts.renderStaffSvg === 'function' ? opts.renderStaffSvg : defaultRenderStaffSvg;
  const ensureCtx = typeof opts.ensureAudioContext === 'function'
    ? opts.ensureAudioContext
    : defaultEnsureAudioContext;
  const resumeCtx = typeof opts.resumeAudioContext === 'function'
    ? opts.resumeAudioContext
    : defaultResumeAudioContext;
  const confirmFn = typeof opts.confirm === 'function' ? opts.confirm : defaultConfirmDialog;
  const resolveConfiguredA4 = typeof opts.getA4Freq === 'function' ? opts.getA4Freq : defaultGetA4Freq;
  const workerFactory = typeof opts.workerFactory === 'function'
    ? opts.workerFactory
    : createDefaultPyinWorker;
  const interaction = opts.staffInteraction || createStaffInteraction({ store });
  const ownsInteraction = !opts.staffInteraction;

  let view = opts.view || null;
  let dict = normalizeDict(opts.dict || opts.initialDict);
  let notifyToast = typeof opts.showToast === 'function' ? opts.showToast : null;
  let onOpenA4 = typeof opts.onOpenA4 === 'function' ? opts.onOpenA4 : null;
  let onTestDemo = typeof opts.onTestDemo === 'function' ? opts.onTestDemo : null;
  let onNewScore = typeof opts.onNewScore === 'function' ? opts.onNewScore : null;
  let onSaveScore = typeof opts.onSaveScore === 'function' ? opts.onSaveScore : null;
  let onHasPendingAudio = typeof opts.onHasPendingAudio === 'function' ? opts.onHasPendingAudio : null;
  let onConfirmDiscard = typeof opts.onConfirmDiscard === 'function' ? opts.onConfirmDiscard : null;
  let onScoreChange = typeof opts.onScoreChange === 'function' ? opts.onScoreChange : null;
  let onTranscribeDone = typeof opts.onTranscribeDone === 'function' ? opts.onTranscribeDone : null;

  let repeatEnabled = playback && typeof playback.getState === 'function'
    ? Boolean(playback.getState().repeatEnabled)
    : true;
  let isAnalyzing = false;
  let isExporting = false;
  let isCalibratingLocal = false;
  let analysisStage = '';
  let analysisProgressPct = 0;
  let activeJobId = null;
  let jobSeq = 0;
  let activeWorker = null;
  let resolveActiveAnalysis = null;
  let currentLayout = null;
  let suppressRenderDuringDrag = false;
  let titleTxActive = false;
  let composerTxActive = false;
  let bpmTxActive = false;
  let unsubStore = null;
  let busUnsubscribers = [];
  let disposed = false;

  const readState = () => (
    store && typeof store.getState === 'function' ? store.getState() : {}
  );

  const resolveA4Freq = () => {
    const configured = Number(safeInvoke(resolveConfiguredA4));
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_A4_FREQ;
  };

  const toast = (message, variant = 'info') => {
    if (!message || typeof notifyToast !== 'function') return;
    safeInvoke(notifyToast, message, { variant });
  };

  const buildViewState = (rawState = undefined) => {
    const st = rawState || readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    const barCount = Math.max(1, getBarCount(notes, st.measureChords, st.timeSignature, st.emptyBars));
    return {
      ...st,
      barCount,
      repeatEnabled,
      isAnalyzing: Boolean(isAnalyzing || st.isAnalyzing),
      analysisProgressPct: isAnalyzing ? analysisProgressPct : (Number(st.analysisProgressPct) || 0),
      analysisStage: isAnalyzing ? analysisStage : ''
    };
  };

  const syncView = (rawState = undefined) => {
    if (disposed || !isViewMounted(view)) return;
    if (typeof view.syncState === 'function') {
      view.syncState(buildViewState(rawState));
    }
  };

  const getStaffMountEl = () => (
    view && typeof view.getStaffMountEl === 'function' ? view.getStaffMountEl() : null
  );

  const renderStaff = (rawState = undefined) => {
    if (disposed || suppressRenderDuringDrag || !isViewMounted(view)) return null;
    const mountEl = getStaffMountEl();
    if (!mountEl) return null;
    const st = rawState || readState();
    const rendered = renderStaffFn(mountEl, st, {
      notes: Array.isArray(st.scoreNotes) ? st.scoreNotes : [],
      measureChords: isPlainObject(st.measureChords) ? st.measureChords : {},
      timeSignature: st.timeSignature,
      transposeSemitones: st.transposeSemitones,
      preferFlat: st.preferFlat,
      emptyBars: st.emptyBars,
      showSolfege: Boolean(st.showSolfege),
      showChords: st.showChords !== false,
      chordCheckEnabled: st.chordCheckEnabled !== false,
      selectedNoteIdx: st.selectedNoteIdx,
      playingNoteIdx: st.isPlaying ? st.playingNoteIdx : -1,
      playingBarIdx: st.isPlaying ? st.playingBarIdx : -1,
      playingSlotIdx: st.isPlaying ? st.playingSlotIdx : -1,
      draggingNoteIdx: -1,
      activeChordBarIdx: st.chordEditorOpen ? st.chordEditorBarIdx : -1,
      activeChordSlotIdx: st.chordEditorOpen ? st.chordEditorSlotIdx : -1,
      solfegeLabels: {
        solfege: dict.solfege,
        solfegeFlat: dict.solfegeFlat
      },
      ariaLabel: dict.staff.ariaLabel
    });

    currentLayout = rendered && rendered.layout ? rendered.layout : null;
    if (interaction && typeof interaction.setLayout === 'function') {
      interaction.setLayout(currentLayout);
    }
    if (playback && typeof playback.setSvgMount === 'function') {
      playback.setSvgMount(mountEl);
    }
    if (editDeck && typeof editDeck.syncView === 'function') {
      editDeck.syncView(st);
    }
    return rendered;
  };

  const stopPlaybackSilently = (reason = 'detector_action') => {
    if (playback && typeof playback.stop === 'function') {
      safeInvoke(() => playback.stop(reason));
    }
  };

  const stopRawHumSilently = (reason = 'detector_action') => {
    if (humPlayer && typeof humPlayer.stop === 'function') {
      safeInvoke(() => humPlayer.stop(reason));
    }
  };

  const updateElapsedDom = (elapsedSec) => {
    if (disposed || !isViewMounted(view) || typeof view.getElements !== 'function') return;
    const els = view.getElements();
    if (els && els.elapsed) {
      els.elapsed.textContent = dict.lcd.formatElapsed(elapsedSec);
    }
  };

  const handleLiveMicFrame = (frame) => {
    if (disposed || !frame || !isViewMounted(view) || typeof view.updateLivePitch !== 'function') {
      return;
    }
    const st = readState();
    const reading = {
      hasSignal: false,
      db: Number.isFinite(Number(frame.db)) ? Number(frame.db) : -100,
      gateOpen: Boolean(frame.gateOpen),
      freq: 0,
      cents: 0,
      clarity: Number.isFinite(Number(frame.clarity)) ? Number(frame.clarity) : 0,
      name: '',
      noteName: '',
      oct: null,
      solfege: ''
    };

    if (frame.valid && Number(frame.freq) > 0) {
      const a4 = resolveA4Freq();
      const midiFloat = freqToMidiFloat(frame.freq, a4);
      if (midiFloat >= 0) {
        const midi = Math.round(midiFloat);
        const display = formatNoteDisplay(midi, Boolean(st.preferFlat), {
          solfege: dict.solfege,
          solfegeFlat: dict.solfegeFlat
        });
        reading.hasSignal = true;
        reading.freq = frame.freq;
        reading.cents = freqToCents(frame.freq, midi, a4);
        reading.name = display.name;
        reading.noteName = display.noteName;
        reading.oct = display.oct;
        reading.solfege = display.solfege;
      }
    }

    view.updateLivePitch(reading);
  };

  const clearLivePitchUi = () => {
    if (!disposed && isViewMounted(view) && typeof view.clearLivePitch === 'function') {
      view.clearLivePitch();
    }
  };

  const terminateActiveWorker = () => {
    const worker = activeWorker;
    activeWorker = null;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    if (typeof worker.terminate === 'function') {
      try {
        worker.terminate();
      } catch {}
    }
  };

  const finishAnalysisState = (pct = 0, stage = '') => {
    isAnalyzing = false;
    activeJobId = null;
    analysisProgressPct = pct;
    analysisStage = stage;
    store.setState({
      isAnalyzing: false,
      analysisProgressPct: pct
    }, { markDirty: false });
    syncView();
  };

  const settlePendingAnalysis = (payload) => {
    const resolver = resolveActiveAnalysis;
    resolveActiveAnalysis = null;
    if (resolver) {
      resolver(payload);
    }
  };

  const cancelAnalysis = (reason = 'cancelled', silent = false) => {
    if (!isAnalyzing && !activeWorker) return false;
    const jobId = activeJobId;
    if (activeWorker && jobId !== null && typeof activeWorker.postMessage === 'function') {
      try {
        activeWorker.postMessage({ type: 'cancel', jobId });
      } catch {}
    }
    terminateActiveWorker();
    finishAnalysisState(0, '');
    settlePendingAnalysis({ ok: false, cancelled: true, reason });
    if (!silent) {
      toast(dict.toasts.analysisCancelled, 'info');
    }
    return true;
  };

  const applyTranscriptionResult = (result, sourceOptions = {}) => {
    const st = readState();
    const truncated = Boolean(result && (result.truncated || sourceOptions.truncated));
    const notes = result && Array.isArray(result.notes) ? result.notes : [];
    const pitchedCount = notes.filter((note) => note && !note.isRest).length;

    if (truncated) {
      toast(dict.toasts.recordingTruncated, 'warning');
    }

    if (notes.length === 0 || pitchedCount === 0) {
      store.setState({
        lastTranscribeMeta: {
          count: 0,
          cents: Math.round(Number(result && result.cents) || 0),
          keyShift: 0,
          keyShiftLabel: '',
          bpm: Math.round(Number((result && result.estimatedBpm) || st.bpm) || DEFAULT_BPM),
          truncated
        }
      }, { markDirty: false });
      toast(dict.toasts.noNotesDetected, 'warning');
      return { ok: false, reason: 'no_notes', truncated, result };
    }

    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: sourceOptions.source === 'file' ? 'transcribe_file' : 'transcribe_mic' });
    }

    const nextKeySemitones = st.autoDetectKey
      ? normalizePitchClass(result.keySemitones ?? st.transposeSemitones)
      : normalizePitchClass(st.transposeSemitones);
    const nextKs = getKeySignature(nextKeySemitones);
    const nextPreferFlat = st.autoDetectKey && typeof result.preferFlat === 'boolean'
      ? result.preferFlat
      : (st.autoDetectKey ? nextKs.type === 'flat' : Boolean(st.preferFlat));
    const nextBpm = clampInt(result.estimatedBpm ?? result.bpm, BPM_MIN, BPM_MAX, st.bpm);
    const nextChords = st.autoSuggestChords && isPlainObject(result.measureChords)
      ? result.measureChords
      : {};
    const keyName = (result.keyName && st.autoDetectKey) ? result.keyName : nextKs.name;

    const meta = {
      count: pitchedCount,
      cents: Math.round(Number(result.cents) || 0),
      keyShift: Math.round(Number(result.keyShift) || 0),
      keyShiftLabel: typeof result.keyShiftLabel === 'string' ? result.keyShiftLabel : '',
      keyName,
      bpm: nextBpm,
      truncated
    };

    const patch = {
      scoreNotes: notes,
      measureChords: nextChords,
      bpm: nextBpm,
      transposeSemitones: nextKeySemitones,
      preferFlat: nextPreferFlat,
      selectedNoteIdx: -1,
      chordEditorBarIdx: 0,
      chordEditorSlotIdx: 0,
      chordPickerRootPc: null,
      isDemo: false,
      lastTranscribeMeta: meta,
      isDirty: true
    };

    if (sourceOptions.source === 'file' && !st.scoreTitle && sourceOptions.defaultTitle) {
      patch.scoreTitle = normalizeTitle(sourceOptions.defaultTitle, '');
    }

    const updated = store.setState(patch);
    renderStaff(updated);
    syncView(updated);

    const metaText = typeof dict.formatTranscribeMeta === 'function'
      ? dict.formatTranscribeMeta(meta)
      : '';
    toast(dict.toasts.transcribed(metaText), truncated ? 'warning' : 'success');
    safeInvoke(onScoreChange, { reason: 'transcribe', source: sourceOptions.source || 'mic' });
    safeInvoke(onTranscribeDone, { ok: true, result, meta, source: sourceOptions.source || 'mic', truncated });
    return { ok: true, result, meta, truncated };
  };

  const transcribePcm = (pcm, sampleRate, sourceOptions = {}) => {
    if (disposed) {
      return Promise.resolve({ ok: false, reason: 'disposed' });
    }
    if (isAnalyzing) {
      toast(dict.toasts.analysisBusy, 'warning');
      return Promise.resolve({ ok: false, reason: 'already_analyzing' });
    }
    if (!pcm || typeof pcm.length !== 'number' || pcm.length <= 0) {
      toast(dict.toasts.noNotesDetected, 'warning');
      return Promise.resolve({ ok: false, reason: 'no_notes' });
    }

    let worker = activeWorker;
    if (!worker) {
      try {
        worker = workerFactory();
      } catch {
        worker = null;
      }
      if (!worker) {
        toast(dict.errors.worker_unavailable, 'error');
        return Promise.resolve({ ok: false, reason: 'worker_unavailable' });
      }
      activeWorker = worker;
    }

    const st = readState();
    const jobId = `pyin_${Date.now()}_${++jobSeq}`;
    activeJobId = jobId;
    isAnalyzing = true;
    analysisStage = 'preprocess';
    analysisProgressPct = 0;

    store.setState({
      isAnalyzing: true,
      analysisProgressPct: 0
    }, { markDirty: false });
    syncView();

    const pcmCopy = pcm instanceof Float32Array ? new Float32Array(pcm) : Float32Array.from(pcm);

    return new Promise((resolve) => {
      resolveActiveAnalysis = resolve;

      const handleWorkerFail = (reason, error = null) => {
        if (activeJobId !== jobId) return;
        terminateActiveWorker();
        finishAnalysisState(0, '');
        toast(getErrorMessage(reason, dict, 'transcribe_failed'), 'error');
        settlePendingAnalysis({ ok: false, reason, error });
      };

      worker.onmessage = (event) => {
        const msg = event && event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.jobId !== undefined && msg.jobId !== jobId) return;

        if (msg.type === 'progress') {
          const pct = clampInt(msg.pct, 0, 100, analysisProgressPct);
          analysisProgressPct = pct;
          analysisStage = typeof msg.stage === 'string' ? msg.stage : analysisStage;
          if (isViewMounted(view) && typeof view.updateAnalysisProgress === 'function') {
            view.updateAnalysisProgress(pct, analysisStage);
          }
          store.setState({ analysisProgressPct: pct }, { markDirty: false });
          return;
        }

        if (msg.type === 'cancelled') {
          if (activeJobId !== jobId) return;
          finishAnalysisState(0, '');
          settlePendingAnalysis({ ok: false, cancelled: true, reason: 'cancelled' });
          return;
        }

        if (msg.type === 'error') {
          handleWorkerFail(msg.code || 'transcribe_failed', msg.message);
          return;
        }

        if (msg.type === 'done') {
          if (activeJobId !== jobId) return;
          finishAnalysisState(100, 'done');
          const applied = applyTranscriptionResult(msg, sourceOptions);
          settlePendingAnalysis(applied);
        }
      };

      worker.onerror = (error) => {
        handleWorkerFail('transcribe_failed', error);
      };

      try {
        worker.postMessage({
          type: 'transcribe',
          jobId,
          pcm: pcmCopy,
          sampleRate,
          metroBpm: st.bpm,
          useFixedMetronome: Boolean(st.useFixedMetronome),
          autoRestEnabled: st.autoRestEnabled !== false,
          autoDetectKey: st.autoDetectKey !== false,
          autoSuggestChords: st.autoSuggestChords !== false,
          a4Freq: resolveA4Freq(),
          timeSignature: st.timeSignature,
          keySemitones: st.transposeSemitones,
          preferFlat: st.preferFlat,
          noiseGateDb: st.noiseGateDb,
          scaleMode: st.scaleMode
        }, [pcmCopy.buffer]);
      } catch (error) {
        handleWorkerFail('worker_unavailable', error);
      }
    });
  };

  const handleCaptureComplete = (result) => {
    clearLivePitchUi();
    if (!result || result.cancelled) {
      return;
    }
    if (!result.shouldTranscribe) {
      if (result.pcm && result.pcm.length > 0 && humPlayer && typeof humPlayer.setPcm === 'function') {
        humPlayer.setPcm(result.pcm, result.sampleRate, { durationSec: result.durationSec });
        safeInvoke(onHasPendingAudio, true);
      }
      return;
    }

    if (humPlayer && typeof humPlayer.setPcm === 'function') {
      humPlayer.setPcm(result.pcm, result.sampleRate, { durationSec: result.durationSec });
      safeInvoke(onHasPendingAudio, true);
    }

    toast(dict.toasts.recordingStopped, 'info');
    transcribePcm(result.pcm, result.sampleRate, {
      source: 'mic',
      isNewRecording: true,
      truncated: Boolean(result.truncated)
    });
  };

  const handleToggleRec = async () => {
    if (disposed) return { ok: false, reason: 'disposed' };
    if (isAnalyzing) {
      toast(dict.toasts.analysisBusy, 'warning');
      return { ok: false, reason: 'already_analyzing' };
    }
    if (!capture || typeof capture.isActive !== 'function') {
      toast(dict.errors.start_failed, 'error');
      return { ok: false, reason: 'start_failed' };
    }

    if (capture.isActive()) {
      const wasCountIn = typeof capture.isCountIn === 'function' && capture.isCountIn();
      const res = await capture.stop('user_stop');
      if (wasCountIn) {
        clearLivePitchUi();
        toast(dict.toasts.recordingCancelled, 'info');
      }
      return res;
    }

    stopPlaybackSilently('rec_start');
    stopRawHumSilently('rec_start');

    const st = readState();
    const res = await capture.start({
      useCountIn: Boolean(st.useCountIn),
      startedOnDetector: st.activeSubView === 'detector',
      timeSignature: st.timeSignature,
      bpm: st.bpm,
      onFrame: handleLiveMicFrame,
      onRecordingStart: () => {
        if (!disposed) {
          toast(dict.toasts.recordingStarted, 'success');
        }
      },
      onElapsed: (payload) => {
        if (!disposed && payload) {
          updateElapsedDom(payload.elapsedSec);
        }
      },
      onRevoke: () => {
        clearLivePitchUi();
        if (!disposed) {
          toast(dict.toasts.micPreempted, 'warning');
        }
      },
      onCaptureComplete: handleCaptureComplete
    });

    if (!res || (!res.ok && !res.cancelled)) {
      clearLivePitchUi();
      const reason = (res && res.reason) || 'start_failed';
      const variant = reason === 'busy' ? 'warning' : 'error';
      toast(getErrorMessage(reason, dict, 'start_failed'), variant);
    }
    return res;
  };

  const handleTogglePlay = async () => {
    if (disposed || !playback) return { ok: false, reason: 'unavailable' };
    if (typeof playback.isPlaying === 'function' && playback.isPlaying()) {
      playback.stop('user_stop');
      return { ok: true, isPlaying: false };
    }
    if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
      await capture.cancel('play_start');
      clearLivePitchUi();
    }
    stopRawHumSilently('play_start');

    const st = readState();
    if (!Array.isArray(st.scoreNotes) || st.scoreNotes.length === 0) {
      toast(dict.errors.no_notes, 'warning');
      return { ok: false, reason: 'no_notes' };
    }

    const mountEl = getStaffMountEl();
    playback.setSvgMount(mountEl);
    playback.setRepeatEnabled(repeatEnabled);
    playback.setAccompanimentEnabled(Boolean(st.accompanimentEnabled));

    const res = await playback.play({
      notes: st.scoreNotes,
      measureChords: st.measureChords,
      timeSignature: st.timeSignature,
      svgMountEl: mountEl
    });
    if (!res || (!res.ok && res.reason !== 'cancelled')) {
      toast(getErrorMessage(res && res.reason, dict, 'play_failed'), 'error');
    }
    return res;
  };

  const handleToggleRawHum = async () => {
    if (disposed || !humPlayer) return { ok: false, reason: 'unavailable' };
    if (typeof humPlayer.isPlaying === 'function' && humPlayer.isPlaying()) {
      humPlayer.stop('user_stop');
      return { ok: true, isPlaying: false };
    }
    if (typeof humPlayer.hasSource === 'function' && !humPlayer.hasSource()) {
      toast(dict.toasts.rawHumMissing, 'warning');
      return { ok: false, reason: 'no_source' };
    }
    if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
      await capture.cancel('raw_hum_start');
      clearLivePitchUi();
    }
    stopPlaybackSilently('raw_hum_start');

    const res = await humPlayer.play();
    if (!res || (!res.ok && res.reason !== 'cancelled')) {
      toast(getErrorMessage(res && res.reason, dict, 'audioLoadFailed'), 'error');
    }
    return res;
  };

  const confirmOverwriteIfNeeded = async () => {
    const st = readState();
    if (!st.isDirty) return true;
    if (typeof onConfirmDiscard === 'function') {
      return Boolean(await onConfirmDiscard());
    }
    try {
      return Boolean(await confirmFn(dict.dialogs.confirmUnsavedChanges, {
        title: dict.dialogs.unsavedTitle,
        okText: dict.dialogs.continueOkText,
        cancelText: dict.dialogs.cancelText
      }));
    } catch {
      return false;
    }
  };

  const transcribeAudioFile = async (file) => {
    if (disposed || !file) return { ok: false, reason: 'invalid_file' };
    if (isAnalyzing) {
      toast(dict.toasts.analysisBusy, 'warning');
      return { ok: false, reason: 'already_analyzing' };
    }

    const canProceed = await confirmOverwriteIfNeeded();
    if (!canProceed) {
      return { ok: false, cancelled: true, reason: 'cancelled' };
    }

    if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
      await capture.cancel('file_import');
      clearLivePitchUi();
    }
    stopPlaybackSilently('file_import');
    stopRawHumSilently('file_import');

    const ctx = ensureCtx();
    if (!ctx) {
      toast(dict.errors.audio_context_unavailable, 'error');
      return { ok: false, reason: 'audio_context_unavailable' };
    }

    let arrayBuffer = null;
    try {
      await resumeCtx();
      arrayBuffer = await file.arrayBuffer();
    } catch (error) {
      toast(dict.errors.file_read_failed, 'error');
      return { ok: false, reason: 'file_read_failed', error };
    }

    let audioBuffer = null;
    try {
      audioBuffer = await decodeAudioBufferSafe(ctx, arrayBuffer);
    } catch (error) {
      toast(dict.errors.decode_failed, 'error');
      return { ok: false, reason: 'decode_failed', error };
    }

    const monoPcm = audioBufferToMonoFloat32(audioBuffer);
    if (monoPcm.length <= 0) {
      toast(dict.errors.no_notes, 'warning');
      return { ok: false, reason: 'no_notes' };
    }

    if (humPlayer && typeof humPlayer.setAudioBuffer === 'function') {
      humPlayer.setAudioBuffer(audioBuffer, {
        mimeType: file.type || 'audio/wav',
        durationSec: audioBuffer.duration
      });
      safeInvoke(onHasPendingAudio, true);
    }

    return transcribePcm(monoPcm, audioBuffer.sampleRate, {
      source: 'file',
      defaultTitle: extractFileBaseTitle(file.name),
      isNewRecording: false
    });
  };

  const handleNoiseGateChange = (db) => {
    const clamped = clampInt(db, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, DEFAULT_NOISE_GATE_DB);
    if (capture && typeof capture.setNoiseGateDb === 'function') {
      capture.setNoiseGateDb(clamped);
    } else if (mic && typeof mic.setNoiseGateDb === 'function') {
      mic.setNoiseGateDb(clamped);
      store.setState({ noiseGateDb: clamped }, { markDirty: false });
    } else {
      store.setState({ noiseGateDb: clamped }, { markDirty: false });
    }
    return clamped;
  };

  const handleCalibrate = async () => {
    if (disposed || isCalibratingLocal) return { ok: false, reason: 'busy' };
    isCalibratingLocal = true;
    store.setState({ isCalibrating: true }, { markDirty: false });
    let startedTempMic = false;

    try {
      if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
        const res = await capture.calibrateNoiseGate();
        if (res && res.ok && Number.isFinite(Number(res.noiseGateDb))) {
          toast(dict.toasts.calibrated(Math.round(Number(res.noiseGateDb))), 'success');
        }
        return res;
      }

      if (!mic || typeof mic.start !== 'function' || typeof mic.calibrateNoiseGate !== 'function') {
        toast(dict.errors.start_failed, 'error');
        return { ok: false, reason: 'start_failed' };
      }

      const startRes = await mic.start({
        owner: MIC_OWNER,
        profile: MIC_PROFILES.VOCAL,
        fftSize: VOCAL_FFT_SIZE,
        emitFrames: false,
        analysisPaused: false,
        onFrame: handleLiveMicFrame
      });

      if (!startRes || !startRes.ok) {
        const reason = (startRes && startRes.reason) || 'start_failed';
        toast(getErrorMessage(reason, dict, 'start_failed'), reason === 'busy' ? 'warning' : 'error');
        return startRes || { ok: false, reason };
      }

      startedTempMic = true;
      const calRes = await mic.calibrateNoiseGate();
      if (calRes && calRes.ok && Number.isFinite(Number(calRes.noiseGateDb))) {
        const db = clampInt(calRes.noiseGateDb, NOISE_GATE_MIN_DB, NOISE_GATE_MAX_DB, DEFAULT_NOISE_GATE_DB);
        store.setState({ noiseGateDb: db }, { markDirty: false });
        toast(dict.toasts.calibrated(db), 'success');
      }
      return calRes;
    } finally {
      if (startedTempMic && mic && typeof mic.stop === 'function') {
        mic.stop(MIC_OWNER, { reason: 'calibration_done' });
      }
      clearLivePitchUi();
      isCalibratingLocal = false;
      if (!disposed) {
        store.setState({ isCalibrating: false }, { markDirty: false });
      }
    }
  };

  const handleToggleOption = (key) => {
    if (key === 'repeatEnabled') {
      repeatEnabled = !repeatEnabled;
      if (playback && typeof playback.setRepeatEnabled === 'function') {
        playback.setRepeatEnabled(repeatEnabled);
      }
      syncView();
      return repeatEnabled;
    }

    if (!CAPTURE_OPTION_KEYS.has(key) && !DISPLAY_STORE_OPTION_KEYS.has(key)) {
      return undefined;
    }

    const st = readState();
    const nextVal = !Boolean(st[key]);
    store.setState({ [key]: nextVal }, { markDirty: false });

    if (key === 'accompanimentEnabled' && playback && typeof playback.setAccompanimentEnabled === 'function') {
      playback.setAccompanimentEnabled(nextVal);
    }
    if (key === 'chordCheckEnabled') {
      toast(nextVal ? dict.toasts.chordCheckOn : dict.toasts.chordCheckOff, 'info');
    }
    return nextVal;
  };

  const handleToggleTools = (forceValue = undefined) => {
    const st = readState();
    const nextOpen = typeof forceValue === 'boolean' ? forceValue : !st.toolsDrawerOpen;
    store.setState({ toolsDrawerOpen: nextOpen }, { markDirty: false });
    return nextOpen;
  };

  const handleTranspose = (delta) => {
    const step = Math.round(Number(delta) || 0);
    if (step === 0) return false;
    const st = readState();
    const res = transposeScoreData(st, step);
    if (!res.ok) {
      toast(dict.toasts.transposeBlocked || dict.errors.range_limit, 'warning');
      return false;
    }
    if (!res.changed) return false;

    stopPlaybackSilently('transpose');
    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: 'transpose' });
    }
    store.setState({
      transposeSemitones: res.transposeSemitones,
      preferFlat: res.preferFlat,
      scoreNotes: res.notes,
      measureChords: res.measureChords
    });
    toast(dict.toasts.transposeDone(res.keySignature.name), 'success');
    safeInvoke(onScoreChange, { reason: 'transpose', delta: step });
    return true;
  };

  const handleShiftOctave = (delta) => {
    const octs = Math.round(Number(delta) || 0);
    if (octs === 0) return false;
    const st = readState();
    const res = shiftScoreOctave(st, octs);
    if (!res.ok) {
      toast(dict.toasts.transposeBlocked || dict.errors.range_limit, 'warning');
      return false;
    }
    if (!res.changed) return false;

    stopPlaybackSilently('octave_shift');
    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: 'octave_shift' });
    }
    store.setState({ scoreNotes: res.notes });
    toast(dict.toasts.octaveDone(octs), 'success');
    safeInvoke(onScoreChange, { reason: 'octave_shift', delta: octs });
    return true;
  };

  const handleCleanup = () => {
    const st = readState();
    const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes : [];
    if (notes.length === 0) {
      toast(dict.toasts.cleanupNoChange, 'info');
      return false;
    }

    const res = cleanupScore(notes, {
      timeSignature: st.timeSignature,
      cleanShortNotes: true,
      cleanShortRests: true,
      mergeRests: true,
      mergeTiedNotes: false,
      trimLeadingRests: true,
      trimTrailingRests: true,
      cleanOrphanTies: true
    });

    if (!res.changed) {
      toast(dict.toasts.cleanupNoChange, 'info');
      return false;
    }

    stopPlaybackSilently('cleanup');
    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: 'cleanup' });
    }
    store.setState({
      scoreNotes: res.notes,
      selectedNoteIdx: -1
    });
    const totalRemoved = res.removedCount + res.trimmedRestCount;
    const totalMerged = res.mergedCount + res.restMergedCount + res.tiedMergedCount;
    toast(dict.toasts.cleanupDone(totalRemoved, totalMerged), 'success');
    safeInvoke(onScoreChange, { reason: 'cleanup' });
    return true;
  };

  const handleClearScore = async () => {
    const st = readState();
    const hasNotes = Array.isArray(st.scoreNotes) && st.scoreNotes.length > 0;
    const hasChords = countChordsInMap(st.measureChords) > 0;
    if (!hasNotes && !hasChords) return false;

    let confirmed = false;
    try {
      confirmed = await confirmFn(dict.dialogs.confirmClearScore, {
        title: dict.dialogs.clearScoreTitle,
        okText: dict.dialogs.clearOkText,
        cancelText: dict.dialogs.cancelText,
        danger: true
      });
    } catch {
      return false;
    }
    if (!confirmed) return false;

    stopPlaybackSilently('clear_score');
    stopRawHumSilently('clear_score');
    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: 'clear_score' });
    }
    store.setState({
      scoreNotes: [],
      measureChords: {},
      selectedNoteIdx: -1,
      chordEditorBarIdx: 0,
      chordEditorSlotIdx: 0,
      chordPickerRootPc: null,
      lastTranscribeMeta: null
    });
    toast(dict.toasts.scoreCleared, 'info');
    safeInvoke(onScoreChange, { reason: 'clear_score' });
    return true;
  };

  const handleTitleChange = (value, meta = {}) => {
    const commit = Boolean(meta && meta.commit);
    if (!titleTxActive && history && typeof history.beginTransaction === 'function') {
      history.beginTransaction('title');
      titleTxActive = true;
    }
    store.setState({ scoreTitle: String(value ?? '') });
    if (commit) {
      titleTxActive = false;
      if (history && typeof history.commitTransaction === 'function') {
        history.commitTransaction();
      }
      safeInvoke(onScoreChange, { reason: 'title' });
    }
  };

  const handleComposerChange = (value, meta = {}) => {
    const commit = Boolean(meta && meta.commit);
    if (!composerTxActive && history && typeof history.beginTransaction === 'function') {
      history.beginTransaction('composer');
      composerTxActive = true;
    }
    store.setState({ composer: String(value ?? '') });
    if (commit) {
      composerTxActive = false;
      if (history && typeof history.commitTransaction === 'function') {
        history.commitTransaction();
      }
      safeInvoke(onScoreChange, { reason: 'composer' });
    }
  };

  const handleTimeSigChange = (timeSig) => {
    const nextTs = getTimeSignature(timeSig).id;
    const st = readState();
    if (nextTs === st.timeSignature) return nextTs;
    stopPlaybackSilently('time_sig');
    if (history && typeof history.push === 'function') {
      history.push(undefined, { label: 'time_sig' });
    }
    store.setState({ timeSignature: nextTs });
    safeInvoke(onScoreChange, { reason: 'time_sig', timeSignature: nextTs });
    return nextTs;
  };

  const handleBpmChange = (bpm, meta = {}) => {
    const clamped = clampInt(bpm, BPM_MIN, BPM_MAX, DEFAULT_BPM);
    const commit = Boolean(meta && meta.commit);
    if (!bpmTxActive && history && typeof history.beginTransaction === 'function') {
      history.beginTransaction('bpm');
      bpmTxActive = true;
    }
    store.setState({ bpm: clamped });
    if (commit) {
      bpmTxActive = false;
      if (history && typeof history.commitTransaction === 'function') {
        history.commitTransaction();
      }
      safeInvoke(onScoreChange, { reason: 'bpm', bpm: clamped });
    }
    return clamped;
  };

  const handleScaleModeChange = (mode) => {
    const nextMode = mode === 'diatonic' ? 'diatonic' : 'chromatic';
    store.setState({ scaleMode: nextMode });
    safeInvoke(onScoreChange, { reason: 'scale_mode', scaleMode: nextMode });
    return nextMode;
  };

  const handleExport = async (format) => {
    if (disposed || isExporting) return { ok: false, reason: 'busy' };
    const st = readState();
    const scoreData = store && typeof store.getScoreData === 'function' ? store.getScoreData() : st;
    const hasNotes = Array.isArray(st.scoreNotes) && st.scoreNotes.length > 0;
    const imageOpts = {
      showSolfege: Boolean(st.showSolfege),
      showChords: st.showChords !== false,
      emptyBars: st.emptyBars,
      solfegeLabels: {
        solfege: dict.solfege,
        solfegeFlat: dict.solfegeFlat
      },
      labels: {
        ...dict.a4Modal.headerLabels,
        untitled: dict.a4Modal.headerLabels.untitled || dict.untitledScore
      }
    };

    if (format === 'a4') {
      if (onOpenA4) {
        onOpenA4();
      } else {
        store.setState({ a4ModalOpen: true }, { markDirty: false });
      }
      return { ok: true };
    }

    if (format === 'print') {
      const res = printA4Sheet();
      if (!res || !res.ok) {
        toast(getErrorMessage(res && res.reason, dict, 'print_failed'), 'error');
      }
      return res;
    }

    if (format === 'midi' || format === 'musicxml') {
      if (!hasNotes) {
        toast(dict.errors.no_notes, 'warning');
        return { ok: false, reason: 'no_notes' };
      }
    }

    isExporting = true;
    try {
      if (format === 'jpg') {
        const res = await downloadScoreAsJpg(scoreData, imageOpts);
        if (res && res.ok) toast(dict.toasts.exportedJpg(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'png') {
        const res = await downloadScoreAsPng(scoreData, imageOpts);
        if (res && res.ok) toast(dict.toasts.exportedPng(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'svg') {
        const res = downloadScoreAsSvg(scoreData, imageOpts);
        if (res && res.ok) toast(dict.toasts.exportedSvg(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'midi') {
        const res = downloadScoreAsMidi(scoreData, {
          repeatEnabled,
          includeChords: st.showChords !== false,
          fallbackTitle: dict.untitledScore
        });
        if (res && res.ok) toast(dict.toasts.exportedMidi(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'musicxml') {
        const res = downloadScoreAsMusicXml(scoreData, {
          includeChords: st.showChords !== false,
          fallbackTitle: dict.untitledScore
        });
        if (res && res.ok) toast(dict.toasts.exportedMusicXml(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'json') {
        const res = downloadScoreBackup(scoreData, {
          fallbackTitle: dict.untitledScore
        });
        if (res && res.ok) toast(dict.toasts.exportedJson(res.filename), 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      if (format === 'share') {
        const res = await shareScoreImage(scoreData, imageOpts);
        if (res && res.cancelled) toast(dict.toasts.shareCancelled, 'info');
        else if (res && res.ok && res.fallbackUsed) toast(dict.toasts.shareFallbackDownload, 'info');
        else if (res && res.ok) toast(dict.toasts.sharedSuccess, 'success');
        else toast(getErrorMessage(res && res.reason, dict, 'export_failed'), 'error');
        return res;
      }
      return { ok: false, reason: 'unknown_format' };
    } finally {
      isExporting = false;
    }
  };

  const triggerFilePicker = () => {
    if (!isViewMounted(view) || typeof view.getElements !== 'function') return false;
    const els = view.getElements();
    if (!els || !els.fileInput) return false;
    els.fileInput.value = '';
    els.fileInput.click();
    return true;
  };

  const bindInteractionCallbacks = () => {
    if (!interaction || typeof interaction.setCallbacks !== 'function') return;
    interaction.setCallbacks({
      onNoteTap: ({ noteIdx, isRest }) => {
        if (editDeck && typeof editDeck.selectNote === 'function') {
          editDeck.selectNote(noteIdx, { preview: !isRest });
        } else {
          store.setState({ selectedNoteIdx: noteIdx }, { markDirty: false });
        }
      },
      onChordTap: ({ barIdx, slotIdx }) => {
        if (editDeck && typeof editDeck.setChordTarget === 'function') {
          editDeck.setChordTarget(barIdx, slotIdx, { open: true });
        } else {
          store.setState({
            chordEditorOpen: true,
            chordEditorBarIdx: barIdx,
            chordEditorSlotIdx: slotIdx
          }, { markDirty: false });
        }
      },
      onStaffTap: (tapInfo) => {
        if (editDeck && typeof editDeck.addNoteAtStaffTap === 'function') {
          editDeck.addNoteAtStaffTap(tapInfo);
        }
      },
      onDragStart: ({ noteIdx }) => {
        suppressRenderDuringDrag = true;
        if (history && typeof history.beginTransaction === 'function') {
          history.beginTransaction('drag_pitch');
        }
        const st = readState();
        if (st.selectedNoteIdx !== noteIdx) {
          store.setState({ selectedNoteIdx: noteIdx }, { markDirty: false });
        }
      },
      onDragMove: ({ midi }) => {
        if (playback && typeof playback.playNotePreview === 'function' && Number.isFinite(Number(midi))) {
          playback.playNotePreview(midi, 0.16, { gainPeak: 0.14 });
        }
      },
      onDragEnd: ({ noteIdx, midi, preferFlat, changed, cancelled }) => {
        suppressRenderDuringDrag = false;
        if (cancelled || !changed) {
          if (history && typeof history.cancelTransaction === 'function') {
            history.cancelTransaction();
          }
          return;
        }
        const st = readState();
        const notes = Array.isArray(st.scoreNotes) ? st.scoreNotes.slice() : [];
        if (noteIdx < 0 || noteIdx >= notes.length || !notes[noteIdx] || notes[noteIdx].isRest) {
          if (history && typeof history.cancelTransaction === 'function') {
            history.cancelTransaction();
          }
          return;
        }
        notes[noteIdx] = updateNoteEvent(notes[noteIdx], {
          midi,
          preferFlat: typeof preferFlat === 'boolean' ? preferFlat : notes[noteIdx].preferFlat
        });
        sanitizeAdjacentTies(notes, noteIdx - 1, noteIdx);
        const updated = store.setState({
          scoreNotes: notes,
          selectedNoteIdx: noteIdx
        });
        if (history && typeof history.commitTransaction === 'function') {
          history.commitTransaction();
        }
        renderStaff(updated);
        safeInvoke(onScoreChange, { reason: 'drag_pitch', noteIdx, midi });
      },
      onDragCancel: () => {
        suppressRenderDuringDrag = false;
        if (history && typeof history.cancelTransaction === 'function') {
          history.cancelTransaction();
        }
      }
    });
  };

  const handleStoreChange = (snapshot, changedKeys) => {
    if (disposed || !Array.isArray(changedKeys) || changedKeys.length === 0) return;
    if (changedKeys.length === 1 && changedKeys[0] === 'recElapsedSec') {
      updateElapsedDom(snapshot.recElapsedSec);
      return;
    }
    if (changedKeys.some((key) => WATCHED_SYNC_SET.has(key))) {
      syncView(snapshot);
    }
    if (changedKeys.some((key) => WATCHED_RENDER_SET.has(key))) {
      renderStaff(snapshot);
    } else if (changedKeys.includes('selectedNoteIdx') && !suppressRenderDuringDrag) {
      const mountEl = getStaffMountEl();
      if (mountEl && interaction && typeof interaction.highlightSelectedNote === 'function') {
        interaction.highlightSelectedNote(snapshot.selectedNoteIdx, { autoScroll: false });
      }
    }
  };

  const connectStore = () => {
    if (typeof unsubStore === 'function') {
      safeInvoke(unsubStore);
      unsubStore = null;
    }
    if (!store) return;
    if (typeof store.subscribeKeys === 'function') {
      unsubStore = store.subscribeKeys(ALL_WATCHED_KEYS, handleStoreChange);
    } else if (typeof store.subscribe === 'function') {
      unsubStore = store.subscribe(handleStoreChange);
    }
  };

  const unbindBus = () => {
    while (busUnsubscribers.length > 0) {
      const off = busUnsubscribers.pop();
      safeInvoke(off);
    }
  };

  const bindBus = () => {
    unbindBus();
    if (!bus || typeof bus.on !== 'function') return;
    busUnsubscribers = [
      bus.on(EVENTS.APP_TRANSPORT_REC, () => {
        handleToggleRec();
      }),
      bus.on(EVENTS.APP_TRANSPORT_TEST, () => {
        safeInvoke(onTestDemo);
      }),
      bus.on(EVENTS.APP_TRANSPORT_FILE, (payload) => {
        if (payload && typeof payload === 'object' && typeof payload.arrayBuffer === 'function') {
          transcribeAudioFile(payload);
        } else {
          triggerFilePicker();
        }
      })
    ];
  };

  const getViewCallbacks = () => {
    const deckCbs = editDeck && typeof editDeck.getViewCallbacks === 'function'
      ? editDeck.getViewCallbacks()
      : {};
    return {
      ...deckCbs,
      onToggleRec: handleToggleRec,
      onTogglePlay: handleTogglePlay,
      onTestDemo: () => safeInvoke(onTestDemo),
      onFileSelect: transcribeAudioFile,
      onSave: () => safeInvoke(onSaveScore),
      onNew: () => safeInvoke(onNewScore),
      onToggleTools: handleToggleTools,
      onOpenA4: () => handleExport('a4'),
      onCancelAnalysis: () => cancelAnalysis('user_cancel', false),
      onToggleRawHum: handleToggleRawHum,
      onNoiseGateChange: handleNoiseGateChange,
      onCalibrate: handleCalibrate,
      onToggleOption: handleToggleOption,
      onTranspose: handleTranspose,
      onShiftOctave: handleShiftOctave,
      onCleanup: handleCleanup,
      onClearScore: handleClearScore,
      onExport: handleExport,
      onTitleChange: handleTitleChange,
      onComposerChange: handleComposerChange,
      onTimeSigChange: handleTimeSigChange,
      onBpmChange: handleBpmChange,
      onScaleModeChange: handleScaleModeChange
    };
  };

  const attachView = (nextView) => {
    detachView();
    view = nextView || null;
    if (!view) return;
    if (typeof view.setCallbacks === 'function') {
      view.setCallbacks(getViewCallbacks());
    }
    if (editDeck && typeof editDeck.attachView === 'function') {
      editDeck.attachView(view);
    }
    if (typeof view.setCallbacks === 'function') {
      view.setCallbacks(getViewCallbacks());
    }
    syncView();
    const mountEl = getStaffMountEl();
    if (mountEl) {
      bindInteractionCallbacks();
      if (interaction && typeof interaction.attach === 'function') {
        interaction.attach(mountEl, { getLayout: () => currentLayout });
      }
      if (playback && typeof playback.setSvgMount === 'function') {
        playback.setSvgMount(mountEl);
      }
    }
    renderStaff();
    connectStore();
    bindBus();
  };

  const detachView = () => {
    if (typeof unsubStore === 'function') {
      safeInvoke(unsubStore);
      unsubStore = null;
    }
    unbindBus();
    if (interaction && typeof interaction.detach === 'function') {
      interaction.detach();
    }
    if (playback && typeof playback.setSvgMount === 'function') {
      playback.setSvgMount(null);
    }
    if (editDeck && typeof editDeck.detachView === 'function') {
      editDeck.detachView();
    }
    currentLayout = null;
    view = null;
  };

  const handleShortcut = (event) => {
    if (disposed || !event || event.defaultPrevented) return false;
    if (isEditableTarget(event.target)) return false;

    if (editDeck && typeof editDeck.handleShortcut === 'function' && editDeck.handleShortcut(event)) {
      return true;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const key = typeof event.key === 'string' ? event.key : '';
    const lower = key.toLowerCase();
    const prevent = () => {
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
    };

    if (key === ' ' || event.code === 'Space') {
      prevent();
      if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
        handleToggleRec();
      } else {
        handleTogglePlay();
      }
      return true;
    }
    if (lower === 'r') {
      prevent();
      handleToggleRec();
      return true;
    }
    if (key === 'Escape') {
      if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
        prevent();
        capture.cancel('escape');
        clearLivePitchUi();
        toast(dict.toasts.recordingCancelled, 'info');
        return true;
      }
      if (isAnalyzing) {
        prevent();
        cancelAnalysis('escape', false);
        return true;
      }
      if (humPlayer && typeof humPlayer.isPlaying === 'function' && humPlayer.isPlaying()) {
        prevent();
        humPlayer.stop('escape');
        return true;
      }
      if (playback && typeof playback.isPlaying === 'function' && playback.isPlaying()) {
        prevent();
        playback.stop('escape');
        return true;
      }
    }
    return false;
  };

  const setDict = (nextDict) => {
    dict = normalizeDict(nextDict);
    if (editDeck && typeof editDeck.setDict === 'function') {
      editDeck.setDict(dict);
    }
    syncView();
    renderStaff();
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'showToast')) {
      notifyToast = typeof nextCallbacks.showToast === 'function' ? nextCallbacks.showToast : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onOpenA4')) {
      onOpenA4 = typeof nextCallbacks.onOpenA4 === 'function' ? nextCallbacks.onOpenA4 : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onTestDemo')) {
      onTestDemo = typeof nextCallbacks.onTestDemo === 'function' ? nextCallbacks.onTestDemo : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onNewScore')) {
      onNewScore = typeof nextCallbacks.onNewScore === 'function' ? nextCallbacks.onNewScore : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onSaveScore')) {
      onSaveScore = typeof nextCallbacks.onSaveScore === 'function' ? nextCallbacks.onSaveScore : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onHasPendingAudio')) {
      onHasPendingAudio = typeof nextCallbacks.onHasPendingAudio === 'function' ? nextCallbacks.onHasPendingAudio : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onConfirmDiscard')) {
      onConfirmDiscard = typeof nextCallbacks.onConfirmDiscard === 'function' ? nextCallbacks.onConfirmDiscard : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onScoreChange')) {
      onScoreChange = typeof nextCallbacks.onScoreChange === 'function' ? nextCallbacks.onScoreChange : null;
    }
    if (Object.prototype.hasOwnProperty.call(nextCallbacks, 'onTranscribeDone')) {
      onTranscribeDone = typeof nextCallbacks.onTranscribeDone === 'function' ? nextCallbacks.onTranscribeDone : null;
    }
  };

  const stopAll = (reason = 'stop') => {
    cancelAnalysis(reason, true);
    if (capture && typeof capture.isActive === 'function' && capture.isActive()) {
      capture.cancel(reason);
    }
    clearLivePitchUi();
    stopPlaybackSilently(reason);
    stopRawHumSilently(reason);
    if (interaction && typeof interaction.endDrag === 'function') {
      interaction.endDrag(reason);
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopAll('dispose');
    detachView();
    if (ownsInteraction && interaction && typeof interaction.dispose === 'function') {
      interaction.dispose();
    }
    notifyToast = null;
    onOpenA4 = null;
    onTestDemo = null;
    onNewScore = null;
    onSaveScore = null;
    onHasPendingAudio = null;
    onConfirmDiscard = null;
    onScoreChange = null;
    onTranscribeDone = null;
  };

  if (humPlayer && typeof humPlayer.setCallbacks === 'function') {
    humPlayer.setCallbacks({
      onError: () => {
        if (!disposed) {
          toast(dict.toasts.audioLoadFailed, 'error');
        }
      }
    });
  }

  if (view) {
    attachView(view);
  }

  return Object.freeze({
    attachView,
    detachView,
    getViewCallbacks,
    setDict,
    setCallbacks,
    syncView,
    renderStaff,
    toggleRec: handleToggleRec,
    togglePlay: handleTogglePlay,
    toggleRawHum: handleToggleRawHum,
    transcribeAudioFile,
    transcribePcm,
    cancelAnalysis,
    calibrateNoiseGate: handleCalibrate,
    setNoiseGateDb: handleNoiseGateChange,
    toggleOption: handleToggleOption,
    toggleTools: handleToggleTools,
    transpose: handleTranspose,
    shiftOctave: handleShiftOctave,
    cleanup: handleCleanup,
    clearScore: handleClearScore,
    exportScore: handleExport,
    triggerFilePicker,
    handleShortcut,
    stopAll,
    getLayout: () => currentLayout,
    isAnalyzing: () => isAnalyzing,
    isRepeatEnabled: () => repeatEnabled,
    dispose
  });
}

export const detectorController = createDetectorController();

export default createDetectorController;
