const ERRORS = Object.freeze({
  https_required: 'Microphone requires a secure connection (HTTPS).',
  permission_denied: 'Microphone permission denied. Please allow access in your browser settings.',
  not_found: 'No connected microphone was found.',
  not_readable: 'The microphone is in use by another app or cannot be accessed.',
  busy: 'Another feature is currently using the microphone.',
  audio_context_unavailable: 'Audio features are not available in this browser.',
  audio_element_unavailable: 'Audio playback is not available in this browser.',
  start_failed: 'Unable to start recording.',
  capture_unavailable: 'Lossless audio capture is not supported in this browser.',
  count_in_cancelled: 'Count-in was cancelled.',
  finalizing: 'Finalizing the previous recording. Please try again shortly.',
  already_active: 'Recording is already in progress.',
  cancelled: 'Operation cancelled.',
  transcribe_failed: 'An error occurred during pitch analysis.',
  decode_failed: 'Unable to decode the audio file. Please choose a supported format.',
  unsupported_audio: 'Unsupported audio file format.',
  no_source: 'No original humming recording is available to play.',
  no_notes: 'There are no notes to play or export.',
  play_failed: 'Unable to play audio.',
  range_limit: 'Cannot move further beyond the supported range (C3–C6).',
  invalid_delta: 'Invalid transposition value.',
  invalid_score: 'The score data is invalid.',
  invalid_title: 'Please enter a valid score title.',
  invalid_id: 'Invalid score ID.',
  invalid_audio: 'The audio data is invalid.',
  audio_too_large: 'The recording exceeds the maximum size limit (50 MB).',
  library_full: 'The library has reached its maximum score limit.',
  quota_exceeded: 'Browser storage quota exceeded.',
  draft_too_large: 'The draft is too large to auto-save.',
  write_failed: 'Failed to save data.',
  read_failed: 'Failed to load data.',
  delete_failed: 'Failed to delete data.',
  clear_failed: 'Failed to clear data.',
  score_not_found: 'The requested score could not be found in the library.',
  db_unavailable: 'Storage is currently unavailable.',
  idb_blocked: 'Storage upgrade is blocked by another tab. Close other tabs and try again.',
  idb_open_failed: 'Failed to open IndexedDB. Switched to temporary storage.',
  migration_failed: 'Failed to migrate previously saved data.',
  prune_failed: 'Failed to clean up unused audio data.',
  export_failed: 'An error occurred while exporting the file.',
  svg_prepare_failed: 'Failed to prepare the staff SVG image.',
  download_unavailable: 'File download is not supported in this environment.',
  print_unavailable: 'Printing is not supported in this environment.',
  print_failed: 'Unable to open the print dialog.',
  share_unsupported: 'Image sharing is not supported in this browser. Saving as a file instead.',
  share_failed: 'Sharing failed. Saving as an image file instead.',
  invalid_json: 'Invalid JSON format.',
  empty_input: 'The input content is empty.',
  file_too_large: 'The backup file exceeds the maximum size limit (25 MB).',
  invalid_file: 'Invalid file.',
  file_read_failed: 'Failed to read the file.',
  invalid_payload: 'Unsupported backup data structure.',
  unsupported_schema: 'Not a valid HumNote backup format.',
  empty_backup: 'The backup file contains no saved scores.',
  no_valid_scores: 'No valid scores were found to import.',
  worker_unavailable: 'Failed to start the background analysis worker.'
});

const WARNINGS = Object.freeze({
  legacy_array_format: 'Legacy array backup format was automatically converted.',
  legacy_version: 'Previous backup version was converted for compatibility.',
  newer_format_version: 'Backup uses a newer format version. Some fields may be omitted.',
  newer_version: 'Backup was created in a newer version of the app.',
  max_scores_truncated: 'Scores exceeding the maximum import limit were skipped.',
  invalid_entries_skipped: 'Corrupted or incompatible entries were skipped.'
});

const ANALYSIS_STAGES = Object.freeze({
  preprocess: 'Preprocessing audio…',
  candidates: 'Analyzing pYIN candidates…',
  register_calibration: 'Checking register and calibrating cents…',
  hmm: 'Tracking pitch with Viterbi HMM…',
  segmentation: 'Splitting onsets and estimating tempo…',
  harmony: 'Detecting key and chord progression…',
  quantize: 'Quantizing rhythm and cleaning score…',
  done: 'Analysis complete'
});

const CHORD_CATEGORIES = Object.freeze({
  triad: 'Triads',
  seventh: '7th',
  suspended: 'Sus / Power',
  extended: '6th / 9th'
});

const CHORD_QUALITIES = Object.freeze({
  maj: 'Major',
  m: 'Minor',
  7: 'Dominant 7',
  maj7: 'Major 7',
  m7: 'Minor 7',
  sus4: 'Suspended 4',
  dim: 'Diminished',
  sus2: 'Suspended 2',
  aug: 'Augmented',
  5: 'Power 5',
  dim7: 'Diminished 7',
  m7b5: 'Half-Dim 7',
  mMaj7: 'Minor Major 7',
  aug7: 'Augmented 7',
  '7sus4': 'Dom 7 Sus4',
  6: 'Major 6',
  m6: 'Minor 6',
  add9: 'Add 9',
  9: 'Dominant 9',
  maj9: 'Major 9',
  m9: 'Minor 9'
});

const CLASH_REASONS = Object.freeze({
  third_clash: '3rd clash',
  seventh_clash: '7th clash',
  sus_clash: 'Sus tone clash',
  fifth_clash: '5th clash',
  avoid_note: 'Avoid note (m9) clash',
  chord_tone: 'Chord tone',
  bass_tone: 'Bass tone',
  tension: 'Tension note'
});

const DEMO_SONGS = Object.freeze({
  twinkle: Object.freeze({
    title: 'Twinkle, Twinkle, Little Star',
    subtitle: 'Traditional · C Major · 4/4'
  }),
  ode_to_joy: Object.freeze({
    title: 'Ode to Joy',
    subtitle: 'Beethoven · C Major · 4/4'
  }),
  amazing_grace: Object.freeze({
    title: 'Amazing Grace',
    subtitle: 'Traditional · F Major · 3/4'
  }),
  greensleeves: Object.freeze({
    title: 'Greensleeves',
    subtitle: 'Traditional · E Minor · 6/8'
  })
});

export const en = Object.freeze({
  lang: 'en',
  title: 'HumNote',
  libraryTitle: 'Score Library',
  badge: 'pYIN · HMM',
  subViewDetector: 'Transcribe',
  subViewScores: 'Library',
  untitledScore: 'Untitled Score',
  defaultComposer: 'HumNote Studio',
  solfege: Object.freeze(['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si']),
  solfegeFlat: Object.freeze(['Do', 'Re♭', 'Re', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si']),
  metaZeroOffset: 'Cal',
  metaKeyShift: 'Shift',
  metaKey: 'Key',
  metaNotesUnit: 'notes',
  metaBarsUnit: 'bars',
  metaChordsUnit: 'chords',
  metaTruncated: '90s limit applied',
  confirmDeleteScore: 'Permanently delete this score from the library?',
  confirmClearScore: 'Clear all notes and chords in the current score?',
  confirmClearLibrary: 'Permanently delete all saved scores and recordings in the library?',
  confirmUnsavedChanges: 'You have unsaved changes. Continue anyway?',
  confirmDeleteAudio: 'Delete the original humming recording linked to this score?',
  confirmReplaceLibrary: 'Replace all scores in the library with the backup contents?',
  status: Object.freeze({
    ready: 'READY',
    wait: 'WAIT',
    listen: 'LISTEN',
    locked: 'LOCKED',
    rec: 'REC',
    countIn: 'COUNT',
    analyzing: 'ANALYZING',
    playing: 'PLAYING',
    calibrating: 'CAL',
    saved: 'Saved',
    unsaved: 'Unsaved',
    demo: 'Demo'
  }),
  lcd: Object.freeze({
    title: 'Hum Transcribe',
    livePitchLabel: 'Live Pitch',
    freqLabel: 'Frequency',
    centsLabel: 'Cents',
    clarityLabel: 'Clarity',
    levelLabel: 'Input Level',
    gateLabel: 'Gate',
    elapsedLabel: 'Elapsed',
    maxDurationHint: (sec) => `Max ${Math.round(Number(sec) || 90)}s`,
    listeningHint: 'Hum or sing into your microphone',
    recordingHint: 'Press STOP when finished to start transcription',
    countInHint: (beat, total) => `Count-in ${beat} / ${total}`,
    analyzingHint: (stageLabel, pct) => `${stageLabel || 'Analyzing…'} (${Math.round(Number(pct) || 0)}%)`,
    calibratingHint: 'Measuring ambient noise. Please stay quiet for a moment',
    rawHumLabel: 'My Hum',
    rawHumPlay: 'Play Raw',
    rawHumStop: 'Stop Raw',
    rawHumNone: 'No Audio',
    rawHumAriaLabel: 'Play or stop the original humming recording',
    formatFreq: (freq) => (Number(freq) > 0 ? `${Number(freq).toFixed(1)} Hz` : '—'),
    formatCents: (cents) => `${Number(cents) > 0 ? '+' : ''}${Math.round(Number(cents) || 0)} c`,
    formatDb: (db) => `${Math.round(Number(db) || -100)} dB`,
    formatClarity: (clarity) => `${Math.round(Math.max(0, Math.min(1, Number(clarity) || 0)) * 100)}%`,
    formatElapsed: (sec) => `${Number(sec || 0).toFixed(1)}s`
  }),
  transport: Object.freeze({
    rec: 'REC',
    stop: 'STOP',
    play: 'PLAY',
    pause: 'PAUSE',
    test: 'TEST',
    file: 'FILE',
    save: 'SAVE',
    newBtn: 'NEW',
    tools: 'Tools',
    a4Preview: 'A4',
    recAriaLabel: 'Start or stop humming recording',
    playAriaLabel: 'Play or stop the score',
    testAriaLabel: 'Load a demo score',
    fileAriaLabel: 'Import an audio file to transcribe',
    saveAriaLabel: 'Save the current score to the library',
    newAriaLabel: 'Create a new blank score',
    toolsAriaLabel: 'Open or close analysis, display, and export tools',
    a4AriaLabel: 'Open A4 preview, print, and export modal',
    cancelAnalysis: 'Cancel',
    cancelAnalysisAriaLabel: 'Cancel ongoing audio analysis'
  }),
  scoreHeader: Object.freeze({
    titleLabel: 'Score Title',
    titlePlaceholder: 'Enter score title…',
    titleAriaLabel: 'Enter score title',
    composerLabel: 'Composer / Source',
    composerPlaceholder: 'Composer or memo',
    keyLabel: 'Key',
    timeSigLabel: 'Time Sig',
    timeSigAriaLabel: 'Select time signature',
    bpmLabel: 'BPM',
    bpmAriaLabel: 'Adjust tempo BPM',
    scaleModeLabel: 'Scale',
    scaleModeAriaLabel: 'Select pitch snap scale mode',
    keyBadge: (name) => `Key ${name}`,
    barCount: (count) => `${count} ${Number(count) === 1 ? 'bar' : 'bars'}`,
    noteCount: (count) => `${count} ${Number(count) === 1 ? 'note' : 'notes'}`,
    chordCount: (count) => `${count} ${Number(count) === 1 ? 'chord' : 'chords'}`
  }),
  scaleModes: Object.freeze({
    chromatic: 'Chromatic',
    diatonic: 'Diatonic Snap'
  }),
  staff: Object.freeze({
    ariaLabel: 'Editable musical staff',
    emptyTitle: 'No notes yet',
    emptyHint: 'Press REC to hum, FILE to import audio, or tap the staff to enter notes directly.',
    tapHint: 'Tap note: Select · Drag up/down: Edit pitch · Tap empty bar: Add',
    selectedBadge: (idx, label) => `#${idx + 1} ${label}`,
    restLabel: 'Rest',
    clashBadge: (count) => `${count} ${Number(count) === 1 ? 'clash' : 'clashes'}`,
    noClashBadge: 'No clashes',
    scrollHint: 'Scroll horizontally to view all measures'
  }),
  editDeck: Object.freeze({
    label: 'Note Edit Deck',
    rowRhythmLabel: 'Duration & Rest',
    rowPitchLabel: 'Pitch & Symbols',
    rowActionLabel: 'Edit & Chords',
    durations: Object.freeze({
      whole: 'Whole Note',
      half: 'Half Note',
      quarter: 'Quarter Note',
      eighth: 'Eighth Note',
      '16th': '16th Note',
      '32nd': '32nd Note'
    }),
    durationShort: Object.freeze({
      whole: '1/1',
      half: '1/2',
      quarter: '1/4',
      eighth: '1/8',
      '16th': '1/16',
      '32nd': '1/32'
    }),
    dot: 'Dot',
    dotAriaLabel: 'Toggle dotted note',
    triplet: 'Triplet',
    tripletAriaLabel: 'Toggle triplet note',
    rest: 'Rest',
    restAriaLabel: 'Toggle rest mode or convert selected note to rest',
    tie: 'Tie',
    tieAriaLabel: 'Toggle tie to the next note',
    sharp: '♯',
    sharpAriaLabel: 'Respell sharp or raise pitch by a semitone',
    flat: '♭',
    flatAriaLabel: 'Respell flat or lower pitch by a semitone',
    natural: '♮',
    naturalAriaLabel: 'Toggle natural accidental',
    pitchUp: 'Pitch +',
    pitchUpAriaLabel: 'Raise selected note by a semitone',
    pitchDown: 'Pitch −',
    pitchDownAriaLabel: 'Lower selected note by a semitone',
    octaveUp: '8va↑',
    octaveUpAriaLabel: 'Raise selected note by an octave',
    octaveDown: '8vb↓',
    octaveDownAriaLabel: 'Lower selected note by an octave',
    insertBefore: 'Ins Prev',
    insertAfter: 'Ins Next',
    appendNote: 'Append',
    deleteNote: 'Delete',
    repeatStart: 'Repeat Start',
    repeatEnd: 'Repeat End',
    undo: 'Undo',
    undoAriaLabel: 'Undo',
    redo: 'Redo',
    redoAriaLabel: 'Redo',
    chordBtn: 'CHORD',
    chordAriaLabel: 'Open or close measure chord editor'
  }),
  chordEditor: Object.freeze({
    title: 'Measure Chord Editor',
    barLabel: (num, total) => `Bar ${num} / ${total}`,
    prevBarAriaLabel: 'Previous measure',
    nextBarAriaLabel: 'Next measure',
    slotLabel: (slotNum) => `Beat ${slotNum}`,
    emptySlot: '□',
    rootStepLabel: 'Root',
    qualityStepLabel: 'Quality',
    bassStepLabel: 'Bass (Slash)',
    bassNone: 'None',
    showMoreQualities: 'Show extended chords',
    showLessQualities: 'Basic chords only',
    diatonicLabel: 'Diatonic Suggestions',
    clearSlot: 'Clear Slot',
    clearBar: 'Clear Bar',
    autoSuggest: 'Auto Suggest',
    previewChord: 'Preview',
    close: 'Close',
    clashHint: (reason) => `Caution: ${reason}`,
    categories: CHORD_CATEGORIES,
    qualities: CHORD_QUALITIES,
    clashReasons: CLASH_REASONS
  }),
  tools: Object.freeze({
    title: 'Transcribe · Display · Export Tools',
    sectionCapture: 'Recording & Analysis Options',
    sectionDisplay: 'Score Display & Playback',
    sectionTransform: 'Key · Cleanup',
    sectionExport: 'Export & Print',
    noiseGateLabel: 'Noise Gate',
    noiseGateAriaLabel: 'Adjust microphone noise gate threshold',
    calibrateBtn: 'Calibrate Noise',
    calibrateAriaLabel: 'Auto-calibrate noise gate to ambient noise',
    useCountIn: 'Count-In Before Record',
    useFixedMetronome: 'Keep Fixed Tempo',
    autoRestEnabled: 'Auto Insert Rests',
    autoDetectKey: 'Auto Detect Key',
    autoSuggestChords: 'Auto Suggest Chords',
    showSolfege: 'Show Solfege',
    showChords: 'Show Chord Symbols',
    chordCheckEnabled: 'Detect Note Clashes',
    accompanimentEnabled: 'Play Chord Backing',
    repeatEnabled: 'Follow Repeat Signs',
    transposeLabel: 'Transpose Score',
    transposeDown: '−1 st',
    transposeUp: '+1 st',
    octaveLabel: 'Shift Octave',
    octaveDown: '−1 oct',
    octaveUp: '+1 oct',
    cleanupBtn: 'Cleanup',
    cleanupAriaLabel: 'Clean up tiny notes and merge consecutive rests',
    clearScoreBtn: 'Clear Score',
    clearScoreAriaLabel: 'Clear all notes and chords from the current score',
    exportA4Btn: 'A4 Preview',
    exportJpgBtn: 'Save JPG',
    exportPngBtn: 'Save PNG',
    exportSvgBtn: 'Save SVG',
    exportMidiBtn: 'MIDI (.mid)',
    exportMusicXmlBtn: 'MusicXML',
    exportJsonBtn: 'Save JSON',
    shareBtn: 'Share Image',
    printBtn: 'Print'
  }),
  library: Object.freeze({
    title: 'Score Library',
    subtitle: 'IndexedDB Local Persistent Storage',
    countBadge: (count) => `${count} ${Number(count) === 1 ? 'score' : 'scores'}`,
    audioBadge: 'Has Audio',
    demoBadge: 'Demo',
    dirtyBadge: 'Edited',
    activeBadge: 'Open',
    searchPlaceholder: 'Search title, composer, or meter…',
    searchAriaLabel: 'Search saved scores',
    sortLabel: 'Sort',
    sortAriaLabel: 'Select library sort order',
    sorts: Object.freeze({
      updated_desc: 'Recently modified',
      updated_asc: 'Oldest first',
      title_asc: 'Title (A→Z)',
      title_desc: 'Title (Z→A)'
    }),
    newScoreBtn: 'New Score',
    importJsonBtn: 'Import Backup',
    exportBackupBtn: 'Export All',
    clearLibraryBtn: 'Clear Library',
    demosTitle: 'Public Domain Demos',
    demosHint: 'Built-in scores ready to test transcription playback and editing.',
    openBtn: 'Open',
    renameBtn: 'Rename',
    duplicateBtn: 'Duplicate',
    deleteBtn: 'Delete',
    playAudioBtn: 'Play Hum',
    stopAudioBtn: 'Stop',
    deleteAudioBtn: 'Delete Audio',
    exportScoreJsonBtn: 'JSON',
    emptyTitle: 'No saved scores yet',
    emptyHint: 'Record a hum in Transcribe or open a demo song and save it here.',
    emptySearchTitle: 'No matching scores',
    emptySearchHint: 'Try searching with a different keyword.',
    loadingText: 'Loading library…',
    statsSummary: (scoreCount, audioCount, mbText) => (
      `${scoreCount} ${Number(scoreCount) === 1 ? 'score' : 'scores'} · ${audioCount} ${Number(audioCount) === 1 ? 'recording' : 'recordings'} · Audio ${mbText}`
    ),
    fallbackNotice: 'IndexedDB is unavailable in this browser. Running in temporary storage mode.',
    updatedAtLabel: (text) => `Updated ${text}`,
    metaLine: (keyName, timeSig, bpm, noteCount, chordCount) => {
      const parts = [
        `Key ${keyName}`,
        timeSig,
        `${bpm} BPM`,
        `${noteCount} ${Number(noteCount) === 1 ? 'note' : 'notes'}`
      ];
      if (chordCount > 0) {
        parts.push(`${chordCount} ${Number(chordCount) === 1 ? 'chord' : 'chords'}`);
      }
      return parts.join(' · ');
    },
    demoSongs: DEMO_SONGS
  }),
  a4Modal: Object.freeze({
    title: 'A4 Sheet Preview & Export',
    subtitle: 'Print and save high-resolution images or notation files',
    printBtn: 'Print A4',
    jpgBtn: 'JPG',
    pngBtn: 'PNG',
    svgBtn: 'SVG',
    shareBtn: 'Share',
    midiBtn: 'MIDI',
    xmlBtn: 'MusicXML',
    jsonBtn: 'JSON',
    closeBtn: 'Close',
    solfegeToggle: 'Solfege',
    chordsToggle: 'Chords',
    closeAriaLabel: 'Close A4 preview modal',
    headerLabels: Object.freeze({
      untitled: 'Untitled Score',
      key: 'Key',
      bars: 'bars',
      footerLeft: 'HumNote Studio',
      footerRight: ''
    })
  }),
  mergeModes: Object.freeze({
    merge: 'Merge',
    replace: 'Replace All',
    append: 'Append All'
  }),
  conflictStrategies: Object.freeze({
    newer: 'Keep newer version',
    overwrite: 'Overwrite with imported',
    'keep-existing': 'Keep existing score',
    duplicate: 'Add as duplicate'
  }),
  dialogs: Object.freeze({
    confirmTitle: 'Confirm',
    deleteScoreTitle: 'Delete Score',
    clearScoreTitle: 'Clear Score',
    clearLibraryTitle: 'Clear Library',
    unsavedTitle: 'Unsaved Changes',
    deleteAudioTitle: 'Delete Original Hum',
    renameTitle: 'Rename Score',
    renameMessage: 'Enter a new score title.',
    renamePlaceholder: 'Score title',
    saveAsTitle: 'Save Score',
    saveAsMessage: 'Enter a title for this score in your library.',
    saveAsPlaceholder: 'e.g., My Humming Sketch',
    demoPickerTitle: 'Choose Demo Score',
    demoPickerMessage: 'Select a demo song to load.',
    confirmDeleteScore: 'Permanently delete this score from the library?',
    confirmClearScore: 'Clear all notes and chords in the current score?',
    confirmClearLibrary: 'Permanently delete all saved scores and recordings in the library?',
    confirmUnsavedChanges: 'You have unsaved changes. Continue anyway?',
    confirmDeleteAudio: 'Delete the original humming recording linked to this score?',
    confirmReplaceLibrary: 'Replace all scores in the library with the backup contents?',
    okText: 'OK',
    cancelText: 'Cancel',
    deleteOkText: 'Delete',
    clearOkText: 'Clear',
    continueOkText: 'Continue'
  }),
  toasts: Object.freeze({
    saved: (title) => `Saved "${title}".`,
    savedNew: (title) => `Saved as new score "${title}".`,
    opened: (title) => `Opened "${title}".`,
    renamed: (title) => `Renamed to "${title}".`,
    duplicated: (title) => `Created duplicate "${title}".`,
    deleted: 'Score deleted from library.',
    audioDeleted: 'Original humming recording deleted.',
    libraryCleared: 'Library cleared.',
    scoreCleared: 'Current score cleared.',
    newScoreCreated: 'Created a new blank score.',
    demoLoaded: (title) => `Loaded demo "${title}".`,
    draftRestored: 'Restored auto-saved draft.',
    draftQuotaExceeded: 'Storage quota exceeded. Draft could not be auto-saved.',
    transcribed: (metaText) => (metaText ? `Transcribed · ${metaText}` : 'Transcription complete.'),
    noNotesDetected: 'No clear vocal pitch was detected for analysis.',
    recordingTruncated: 'Maximum recording length (90s) reached. Analyzing the first 90 seconds.',
    analysisCancelled: 'Audio analysis cancelled.',
    analysisBusy: 'Audio analysis is already running.',
    recordingStarted: 'Recording started.',
    recordingStopped: 'Recording stopped. Starting transcription.',
    recordingCancelled: 'Recording cancelled.',
    micPreempted: 'Recording stopped because another feature used the microphone.',
    calibrated: (db) => `Noise gate calibrated (${db} dB)`,
    cleanupDone: (removed, merged) => `Cleanup done (removed ${removed} · merged ${merged})`,
    cleanupNoChange: 'No tiny notes or consecutive rests to clean up.',
    transposeDone: (keyName) => `Transposed to Key ${keyName}.`,
    transposeBlocked: ERRORS.range_limit,
    octaveDone: (dir) => (dir > 0 ? 'Shifted score up one octave.' : 'Shifted score down one octave.'),
    harmonySuggested: (keyName, barCount) => `Suggested chords for ${barCount} ${Number(barCount) === 1 ? 'bar' : 'bars'} in ${keyName}.`,
    chordCleared: 'Cleared selected chord slot.',
    barChordsCleared: 'Cleared all chords in this measure.',
    chordCheckOn: 'Chord clash detection enabled.',
    chordCheckOff: 'Chord clash detection disabled.',
    exportedJpg: (filename) => `Saved JPG: ${filename}`,
    exportedPng: (filename) => `Saved PNG: ${filename}`,
    exportedSvg: (filename) => `Saved SVG: ${filename}`,
    exportedMidi: (filename) => `Saved MIDI: ${filename}`,
    exportedMusicXml: (filename) => `Saved MusicXML: ${filename}`,
    exportedJson: (filename) => `Saved JSON backup: ${filename}`,
    sharedSuccess: 'Score image shared.',
    shareFallbackDownload: 'Saved as an image file instead of sharing.',
    shareCancelled: 'Share cancelled.',
    importedBackup: (added, updated) => `Import complete (added ${added} · updated ${updated})`,
    undoDone: 'Undid last change.',
    redoDone: 'Redid last change.',
    nothingToUndo: 'Nothing to undo.',
    nothingToRedo: 'Nothing to redo.',
    rawHumMissing: 'No original humming recording is available to play.',
    audioLoadFailed: ERRORS.decode_failed
  }),
  analysisStages: ANALYSIS_STAGES,
  warnings: WARNINGS,
  errors: ERRORS,
  formatTranscribeMeta: ({ count = 0, cents = 0, keyShift = 0, keyShiftLabel = '', keyName = '', bpm = 0, truncated = false } = {}) => {
    const parts = [];
    if (Number(count) > 0) {
      const n = Math.round(Number(count));
      parts.push(`${n} ${n === 1 ? 'note' : 'notes'}`);
    }
    if (Math.abs(Number(cents) || 0) >= 5) {
      const roundedCents = Math.round(Number(cents));
      const sign = roundedCents > 0 ? '+' : '';
      parts.push(`Cal ${sign}${roundedCents}c`);
    }
    if (keyShiftLabel) {
      parts.push(String(keyShiftLabel));
    } else if (keyName) {
      parts.push(`Key ${keyName}`);
    } else if (Number(keyShift) !== 0) {
      const roundedShift = Math.round(Number(keyShift));
      const sign = roundedShift > 0 ? '+' : '';
      parts.push(`Shift ${sign}${roundedShift}`);
    }
    if (Number(bpm) > 0) {
      parts.push(`${Math.round(Number(bpm))} BPM`);
    }
    if (truncated) {
      parts.push('90s limit applied');
    }
    return parts.join(' · ');
  }
});

export default en;
