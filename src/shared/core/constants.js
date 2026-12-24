export const APP_NAME = 'HumNote';
export const APP_VERSION = '7.1.0';

export const TICKS_PER_QUARTER = 24;
export const MIDI_MIN = 48;
export const MIDI_MAX = 84;
export const DEFAULT_NOTE_MIDI = 60;

export const DEFAULT_A4_FREQ = 440;
export const A4_FREQ_OPTIONS = Object.freeze([432, 440, 442, 444]);

export const DEFAULT_BPM = 100;
export const BPM_MIN = 30;
export const BPM_MAX = 260;

export const DEFAULT_TIME_SIGNATURE = '4/4';
export const DEFAULT_SCALE_MODE = 'chromatic';
export const DEFAULT_EMPTY_BARS = 4;

export const DEFAULT_LANG = 'ko';
export const SUPPORTED_LANGS = Object.freeze(['ko', 'en', 'es', 'ja', 'zh-CN', 'zh-TW']);

export const MAX_TITLE_LENGTH = 36;
export const MAX_CHORD_LENGTH = 12;
export const MAX_UNDO_STEPS = 30;

export const DEFAULT_NOISE_GATE_DB = -40;
export const NOISE_GATE_MIN_DB = -58;
export const NOISE_GATE_MAX_DB = -18;
export const NOISE_GATE_HYSTERESIS_DB = 8;
export const CALIBRATION_DURATION_MS = 1100;

export const VOCAL_MIN_FREQ = 80;
export const VOCAL_MAX_FREQ = 750;
export const TUNER_MIN_FREQ = 38;
export const TUNER_MAX_FREQ = 1200;

export const VOCAL_FFT_SIZE = 4096;
export const TUNER_FFT_SIZE = 8192;
export const MAX_RECORDING_SECONDS = 90;
export const TARGET_ANALYSIS_SR = 16000;

export const TUNER_IN_TUNE_CENTS = 5;
export const TUNER_SILENCE_RESET_MS = 800;

export const METRONOME_LOOKAHEAD_MS = 25;
export const METRONOME_SCHEDULE_AHEAD_SEC = 0.1;
export const TAP_TEMPO_WINDOW_MS = 2500;
export const TAP_TEMPO_MIN_INTERVAL_MS = 150;

export const TOAST_DURATION_MS = 2400;
export const DRAFT_SAVE_DEBOUNCE_MS = 250;
export const STAFF_DRAG_THRESHOLD_PX = 6;

export const TABS = Object.freeze({
  DETECTOR: 'detector',
  SCORES: 'scores',
  TUNER: 'tuner',
  METRONOME: 'metronome'
});

export const FEATURES = Object.freeze({
  HUMNOTE: 'humnote',
  TUNER: 'tuner',
  METRONOME: 'metronome'
});

export const TAB_TO_FEATURE = Object.freeze({
  detector: FEATURES.HUMNOTE,
  scores: FEATURES.HUMNOTE,
  tuner: FEATURES.TUNER,
  metronome: FEATURES.METRONOME
});

export const MIC_PROFILES = Object.freeze({
  VOCAL: 'vocal',
  TUNER: 'tuner'
});

export const STORAGE_KEYS = Object.freeze({
  APP_CONFIG: 'humnote_app_config_v1',
  ACTIVE_DRAFT: 'humnote_active_draft_v1',
  SAVED_SCORES: 'humnote_saved_scores_v1',
  LEGACY_SAVED_SCORES: 'humscore_saved_scores_v1'
});

export const IDB_CONFIG = Object.freeze({
  NAME: 'humnote_library_db',
  VERSION: 1,
  SCORES_STORE: 'scores',
  AUDIO_STORE: 'audio_blobs'
});

export const EVENTS = Object.freeze({
  APP_TAB_CHANGE: 'app:tab-change',
  APP_LANG_CHANGE: 'app:lang-change',
  APP_A4_CHANGE: 'app:a4-change',
  APP_STATUS_CHANGE: 'app:status-change',
  APP_TRANSPORT_REC: 'app:transport-rec',
  APP_TRANSPORT_TEST: 'app:transport-test',
  APP_TRANSPORT_FILE: 'app:transport-file',
  APP_TOAST: 'app:toast',
  MIC_STATE_CHANGE: 'mic:state-change',
  MIC_FRAME: 'mic:frame',
  MIC_OWNER_CHANGE: 'mic:owner-change',
  METRO_STATE_CHANGE: 'metro:state-change',
  METRO_BEAT: 'metro:beat',
  METRO_BPM_CHANGE: 'metro:bpm-change',
  METRO_TIME_SIG_CHANGE: 'metro:time-sig-change',
  METRO_SET_BPM: 'metro:set-bpm',
  METRO_SET_TIME_SIG: 'metro:set-time-sig',
  METRO_SET_MUTED: 'metro:set-muted',
  METRO_REQUEST_COUNT_IN: 'metro:request-count-in',
  METRO_CANCEL_COUNT_IN: 'metro:cancel-count-in',
  METRO_COUNT_IN_TICK: 'metro:count-in-tick',
  SCORE_TIME_SIG_CHANGE: 'score:time-sig-change',
  SCORE_DIRTY_CHANGE: 'score:dirty-change'
});
