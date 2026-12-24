import {
  DEFAULT_BPM,
  DEFAULT_TIME_SIGNATURE
} from '../../../shared/core/constants.js';
import {
  getKeySignature,
  getTimeSignature,
  normalizePitchClass
} from '../../../shared/core/musicTheory.js';
import { escapeAttr, escapeHtml } from '../../../shared/ui/domHelpers.js';
import { getIcon } from '../../../shared/ui/icons.js';
import { getDemoSongList } from '../data/demoSongs.js';
import { VALID_LIBRARY_SORTS } from '../state/store.js';
import { queryScores } from '../storage/libraryDb.js';
import { ko } from '../i18n/ko.js';

const toNonNegativeInt = (value, fallback = 0) => {
  const numeric = Math.floor(Number(value));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const toNonNegativeNumber = (value, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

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

const normalizeDict = (dict) => {
  const src = isPlainObject(dict) ? dict : {};
  const srcLib = isPlainObject(src.library) ? src.library : {};
  const srcA4 = isPlainObject(src.a4Modal) ? src.a4Modal : {};
  const srcHeader = isPlainObject(src.scoreHeader) ? src.scoreHeader : {};
  return {
    ...ko,
    ...src,
    scoreHeader: { ...ko.scoreHeader, ...srcHeader },
    a4Modal: { ...ko.a4Modal, ...srcA4 },
    library: {
      ...ko.library,
      ...srcLib,
      sorts: {
        ...ko.library.sorts,
        ...(isPlainObject(srcLib.sorts) ? srcLib.sorts : {})
      },
      demoSongs: {
        ...ko.library.demoSongs,
        ...(isPlainObject(srcLib.demoSongs) ? srcLib.demoSongs : {})
      }
    }
  };
};

const normalizeScoreItem = (raw) => {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) return null;
  const ts = getTimeSignature(raw.timeSignature || DEFAULT_TIME_SIGNATURE);
  const transposeSemitones = normalizePitchClass(raw.transposeSemitones ?? raw.keySemitones ?? 0);
  const ks = getKeySignature(transposeSemitones);
  const rawNotes = Array.isArray(raw.notes)
    ? raw.notes
    : (Array.isArray(raw.scoreNotes) ? raw.scoreNotes : null);
  const noteCount = rawNotes
    ? rawNotes.filter((note) => note && !note.isRest).length
    : toNonNegativeInt(raw.noteCount, 0);
  const chordCount = isPlainObject(raw.measureChords)
    ? countChordsInMap(raw.measureChords)
    : toNonNegativeInt(raw.chordCount, 0);
  const updatedAt = toNonNegativeInt(raw.updatedAt ?? raw.lastSavedAt, 0);
  const createdAt = toNonNegativeInt(raw.createdAt, updatedAt);
  const bpmRaw = Math.round(Number(raw.bpm));
  const bpm = Number.isFinite(bpmRaw) && bpmRaw > 0 ? bpmRaw : DEFAULT_BPM;

  return {
    id,
    title: typeof raw.title === 'string' ? raw.title.trim() : '',
    composer: typeof raw.composer === 'string' ? raw.composer.trim() : '',
    bpm,
    timeSignature: ts.id,
    transposeSemitones,
    keyName: ks.name,
    preferFlat: typeof raw.preferFlat === 'boolean' ? raw.preferFlat : ks.type === 'flat',
    isDemo: Boolean(raw.isDemo),
    demoId: typeof raw.demoId === 'string' && raw.demoId.trim() ? raw.demoId.trim() : null,
    noteCount,
    chordCount,
    hasAudio: Boolean(raw.hasAudio),
    audioDurationSec: toNonNegativeNumber(raw.audioDurationSec, 0),
    audioSize: toNonNegativeInt(raw.audioSize, 0),
    createdAt,
    updatedAt
  };
};

const normalizeStats = (rawStats, scores, fallbackFlag) => {
  const src = isPlainObject(rawStats) ? rawStats : null;
  let derivedAudioCount = 0;
  let derivedAudioBytes = 0;
  for (let i = 0; i < scores.length; i += 1) {
    if (scores[i].hasAudio) {
      derivedAudioCount += 1;
      derivedAudioBytes += scores[i].audioSize;
    }
  }
  return {
    scoreCount: src && Number.isFinite(Number(src.scoreCount))
      ? toNonNegativeInt(src.scoreCount, scores.length)
      : scores.length,
    audioCount: src && Number.isFinite(Number(src.audioCount))
      ? toNonNegativeInt(src.audioCount, derivedAudioCount)
      : derivedAudioCount,
    totalAudioBytes: src && Number.isFinite(Number(src.totalAudioBytes))
      ? toNonNegativeInt(src.totalAudioBytes, derivedAudioBytes)
      : derivedAudioBytes,
    usingFallback: src && typeof src.usingFallback === 'boolean'
      ? src.usingFallback
      : Boolean(fallbackFlag)
  };
};

const normalizeState = (rawState = {}) => {
  const src = isPlainObject(rawState) ? rawState : {};
  const rawList = Array.isArray(src.savedScores)
    ? src.savedScores
    : (Array.isArray(src.scores) ? src.scores : []);
  const savedScores = rawList.map(normalizeScoreItem).filter(Boolean);
  const sortBy = VALID_LIBRARY_SORTS.includes(src.librarySortBy)
    ? src.librarySortBy
    : (VALID_LIBRARY_SORTS.includes(src.sortBy) ? src.sortBy : 'updated_desc');
  const searchQuery = typeof src.librarySearchQuery === 'string'
    ? src.librarySearchQuery
    : (typeof src.searchQuery === 'string' ? src.searchQuery : '');
  const fallbackFlag = Boolean(src.usingFallback ?? src.libraryUsingFallback);
  const stats = normalizeStats(src.stats ?? src.libraryStats, savedScores, fallbackFlag);
  const rawDemos = Array.isArray(src.demoSongs) && src.demoSongs.length > 0
    ? src.demoSongs
    : getDemoSongList();

  return {
    savedScores,
    activeScoreId: typeof src.activeScoreId === 'string' && src.activeScoreId.trim()
      ? src.activeScoreId.trim()
      : null,
    isDirty: Boolean(src.isDirty),
    librarySearchQuery: searchQuery,
    librarySortBy: sortBy,
    libraryLoading: Boolean(src.libraryLoading ?? src.loading),
    playingAudioScoreId: typeof src.playingAudioScoreId === 'string' && src.playingAudioScoreId.trim()
      ? src.playingAudioScoreId.trim()
      : null,
    usingFallback: stats.usingFallback,
    stats,
    demoSongs: rawDemos
  };
};

const formatAudioBytes = (bytes) => {
  const safe = toNonNegativeNumber(bytes, 0);
  if (safe <= 0) return '0.0 MB';
  if (safe < 1024 * 1024) {
    return `${Math.max(1, Math.round(safe / 1024))} KB`;
  }
  return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
};

const formatAudioDuration = (durationSec) => {
  const total = Math.max(0, Math.round(toNonNegativeNumber(durationSec, 0)));
  if (total <= 0) return '';
  const mins = Math.floor(total / 60);
  const secs = String(total % 60).padStart(2, '0');
  return `${mins}:${secs}`;
};

const formatUpdatedAt = (timestamp, lang = 'ko') => {
  const numeric = Number(timestamp);
  if (!Number.isFinite(numeric) || numeric <= 0) return '';
  const date = new Date(numeric);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(lang || 'ko', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${d} ${hh}:${mm}`;
  }
};

export function buildSortOptionsMarkup(selectedSort = 'updated_desc', rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const safeSort = VALID_LIBRARY_SORTS.includes(selectedSort) ? selectedSort : 'updated_desc';
  return VALID_LIBRARY_SORTS.map((sortKey) => {
    const selectedAttr = sortKey === safeSort ? ' selected' : '';
    const label = dict.library.sorts[sortKey] || sortKey;
    return `<option value="${escapeAttr(sortKey)}"${selectedAttr}>${escapeHtml(label)}</option>`;
  }).join('');
}

export function renderScoreCardMarkup(rawItem, options = {}, rawDict = ko) {
  const item = normalizeScoreItem(rawItem);
  if (!item) return '';
  const opts = isPlainObject(options) ? options : {};
  const dict = normalizeDict(rawDict);
  const lib = dict.library;
  const isActive = Boolean(opts.activeScoreId && opts.activeScoreId === item.id);
  const isDirty = isActive && Boolean(opts.isDirty);
  const isPlayingAudio = Boolean(opts.playingAudioScoreId && opts.playingAudioScoreId === item.id);
  const cardClasses = ['score-list-card', 'p-3', 'space-y-2.5'];
  if (isActive) cardClasses.push('is-active');
  if (isDirty) cardClasses.push('is-dirty');

  const displayTitle = item.title || dict.untitledScore;
  const metaText = lib.metaLine(
    item.keyName,
    item.timeSignature,
    item.bpm,
    item.noteCount,
    item.chordCount
  );
  const updatedText = formatUpdatedAt(item.updatedAt, dict.lang);
  const audioDur = formatAudioDuration(item.audioDurationSec);
  const idAttr = escapeAttr(item.id);

  const badges = [];
  if (isActive) {
    badges.push(`<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/45 text-[10px] font-black text-emerald-300">${escapeHtml(lib.activeBadge)}</span>`);
  }
  if (isDirty) {
    badges.push(`<span class="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/45 text-[10px] font-black text-amber-300">${escapeHtml(lib.dirtyBadge)}</span>`);
  }
  if (item.isDemo) {
    badges.push(`<span class="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-black text-sky-300">${escapeHtml(lib.demoBadge)}</span>`);
  }
  if (item.hasAudio) {
    const audioLabel = audioDur ? `${lib.audioBadge} · ${audioDur}` : lib.audioBadge;
    badges.push(`<span class="px-2 py-0.5 rounded-full bg-slate-900 border border-emerald-500/35 text-[10px] font-black text-emerald-200 inline-flex items-center gap-1">${getIcon('wave', { size: 10 })}<span>${escapeHtml(audioLabel)}</span></span>`);
  }

  const audioBtnClass = isPlayingAudio
    ? 'edit-deck-btn is-warning min-h-[30px] px-2.5'
    : 'edit-deck-btn is-active min-h-[30px] px-2.5';

  const audioControlsMarkup = item.hasAudio
    ? `<div class="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-800/80">
        <button type="button" data-hn-lib-play-audio="${idAttr}" class="${audioBtnClass}" aria-pressed="${isPlayingAudio ? 'true' : 'false'}">
          ${getIcon(isPlayingAudio ? 'stop' : 'play', { size: 11 })}
          <span>${escapeHtml(isPlayingAudio ? lib.stopAudioBtn : lib.playAudioBtn)}</span>
        </button>
        <button type="button" data-hn-lib-delete-audio="${idAttr}" class="edit-deck-btn is-danger min-h-[30px] px-2.5">
          ${getIcon('trash', { size: 11 })}
          <span>${escapeHtml(lib.deleteAudioBtn)}</span>
        </button>
      </div>`
    : '';

  return `<article class="${cardClasses.join(' ')}" data-hn-score-card="${idAttr}" role="listitem">
    <div class="flex items-start justify-between gap-2">
      <button type="button" data-hn-lib-open="${idAttr}" class="min-w-0 flex-1 text-left space-y-1 cursor-pointer group focus-visible:outline-2 focus-visible:outline-emerald-400 rounded-lg">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-sm font-black text-white truncate max-w-full group-hover:text-emerald-300 transition-colors">${escapeHtml(displayTitle)}</span>
          ${badges.join('')}
        </div>
        ${item.composer ? `<p class="text-[11px] font-bold text-slate-400 truncate">${escapeHtml(item.composer)}</p>` : ''}
        <p class="text-[11px] font-semibold text-slate-300 tabular-nums">${escapeHtml(metaText)}</p>
        ${updatedText ? `<p class="text-[10px] font-semibold text-slate-500 tabular-nums">${escapeHtml(lib.updatedAtLabel(updatedText))}</p>` : ''}
      </button>
    </div>
    <div class="flex items-center justify-between gap-1.5 flex-wrap">
      <div class="flex items-center gap-1.5 flex-wrap">
        <button type="button" data-hn-lib-open="${idAttr}" class="edit-deck-btn is-active min-h-[32px] px-2.5">${escapeHtml(lib.openBtn)}</button>
        <button type="button" data-hn-lib-rename="${idAttr}" class="edit-deck-btn min-h-[32px] px-2.5">${escapeHtml(lib.renameBtn)}</button>
        <button type="button" data-hn-lib-duplicate="${idAttr}" class="edit-deck-btn min-h-[32px] px-2.5">${escapeHtml(lib.duplicateBtn)}</button>
        <button type="button" data-hn-lib-export-one="${idAttr}" class="edit-deck-btn min-h-[32px] px-2.5">${getIcon('save', { size: 11 })}<span>${escapeHtml(lib.exportScoreJsonBtn)}</span></button>
      </div>
      <button type="button" data-hn-lib-delete="${idAttr}" class="edit-deck-btn is-danger min-h-[32px] px-2.5">
        ${getIcon('trash', { size: 11 })}
        <span>${escapeHtml(lib.deleteBtn)}</span>
      </button>
    </div>
    ${audioControlsMarkup}
  </article>`;
}

export function renderDemoCardsMarkup(demos = getDemoSongList(), rawDict = ko) {
  const dict = normalizeDict(rawDict);
  const lib = dict.library;
  const list = Array.isArray(demos) ? demos : [];
  return list.map((demo) => {
    if (!isPlainObject(demo) || !demo.id) return '';
    const loc = isPlainObject(lib.demoSongs[demo.id]) ? lib.demoSongs[demo.id] : null;
    const title = (loc && loc.title) || demo.title || demo.id;
    const subtitle = (loc && loc.subtitle) || `${demo.composer || ''} · ${demo.keyLabel || 'C'} · ${demo.timeSignature || DEFAULT_TIME_SIGNATURE}`;
    const idAttr = escapeAttr(demo.id);
    return `<div class="score-list-card p-2.5 flex items-center justify-between gap-2.5" data-hn-demo-card="${idAttr}">
      <div class="min-w-0 flex-1 space-y-0.5">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-xs font-black text-white truncate">${escapeHtml(title)}</span>
          <span class="px-1.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[9px] font-bold text-slate-300 tabular-nums shrink-0">${escapeHtml(demo.timeSignature || DEFAULT_TIME_SIGNATURE)}</span>
          <span class="px-1.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[9px] font-bold text-emerald-300 tabular-nums shrink-0">${escapeHtml(`${demo.bpm || DEFAULT_BPM} BPM`)}</span>
        </div>
        <p class="text-[10px] font-semibold text-slate-400 truncate">${escapeHtml(subtitle)}</p>
      </div>
      <button type="button" data-hn-lib-demo="${idAttr}" class="studio-btn-muted min-h-[32px] px-2.5 text-[11px] font-extrabold text-emerald-300 border-emerald-500/40 inline-flex items-center gap-1 shrink-0">
        ${getIcon('play', { size: 10 })}
        <span>${escapeHtml(lib.openBtn)}</span>
      </button>
    </div>`;
  }).join('');
}

export function renderScoreListMarkup(scores = [], rawState = {}, rawDict = ko) {
  const state = normalizeState({ ...rawState, savedScores: scores });
  const dict = normalizeDict(rawDict);
  const filtered = queryScores(state.savedScores, {
    searchQuery: state.librarySearchQuery,
    sortBy: state.librarySortBy
  });

  if (state.libraryLoading) {
    return {
      html: '',
      filteredCount: filtered.length,
      totalCount: state.savedScores.length,
      isEmpty: false,
      isSearchEmpty: false,
      loading: true
    };
  }

  if (filtered.length === 0) {
    const isSearchEmpty = state.savedScores.length > 0 && state.librarySearchQuery.trim().length > 0;
    return {
      html: '',
      filteredCount: 0,
      totalCount: state.savedScores.length,
      isEmpty: true,
      isSearchEmpty,
      loading: false
    };
  }

  const cardOptions = {
    activeScoreId: state.activeScoreId,
    isDirty: state.isDirty,
    playingAudioScoreId: state.playingAudioScoreId
  };

  return {
    html: filtered.map((item) => renderScoreCardMarkup(item, cardOptions, dict)).join(''),
    filteredCount: filtered.length,
    totalCount: state.savedScores.length,
    isEmpty: false,
    isSearchEmpty: false,
    loading: false
  };
}

export function renderScoresMarkup(rawState = {}, rawDict = ko) {
  const state = normalizeState(rawState);
  const dict = normalizeDict(rawDict);
  const lib = dict.library;
  const listResult = renderScoreListMarkup(state.savedScores, state, dict);
  const hasScores = state.savedScores.length > 0;
  const hasQuery = state.librarySearchQuery.trim().length > 0;
  const statsText = lib.statsSummary(
    state.stats.scoreCount,
    state.stats.audioCount,
    formatAudioBytes(state.stats.totalAudioBytes)
  );
  const emptyTitle = listResult.isSearchEmpty ? lib.emptySearchTitle : lib.emptyTitle;
  const emptyHint = listResult.isSearchEmpty ? lib.emptySearchHint : lib.emptyHint;

  return `<section class="scores-panel space-y-3" data-hn-lib-root="true" role="region" aria-label="${escapeAttr(lib.title)}">
    <div class="studio-display p-3.5 sm:p-4 space-y-3">
      <div class="flex items-start justify-between gap-2 flex-wrap">
        <div class="space-y-0.5 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 class="text-sm font-black text-white truncate" data-hn-lib-title="true">${escapeHtml(lib.title)}</h2>
            <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-black text-emerald-300 tabular-nums shrink-0" data-hn-lib-count-badge="true">${escapeHtml(lib.countBadge(state.stats.scoreCount))}</span>
          </div>
          <p class="text-[11px] font-semibold text-slate-400" data-hn-lib-subtitle="true">${escapeHtml(lib.subtitle)}</p>
        </div>
        <p class="text-[10px] font-bold text-slate-300 tabular-nums" data-hn-lib-stats="true">${escapeHtml(statsText)}</p>
      </div>

      <div class="rounded-xl bg-amber-500/12 border border-amber-500/40 px-3 py-2 text-[11px] font-bold text-amber-200 flex items-start gap-2 ${state.usingFallback ? '' : 'hidden'}" data-hn-lib-fallback-notice="true" role="status">
        <span class="shrink-0 mt-0.5">${getIcon('alert', { size: 13 })}</span>
        <span data-hn-lib-fallback-text="true">${escapeHtml(lib.fallbackNotice)}</span>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button type="button" data-hn-lib-new-btn="true" class="studio-btn-primary min-h-[38px] px-3 text-xs font-black inline-flex items-center justify-center gap-1.5">
          <span data-hn-lib-new-label="true">${escapeHtml(lib.newScoreBtn)}</span>
        </button>
        <button type="button" data-hn-lib-import-btn="true" class="studio-btn-muted min-h-[38px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1.5">
          <span>${getIcon('upload', { size: 12 })}</span>
          <span data-hn-lib-import-label="true">${escapeHtml(lib.importJsonBtn)}</span>
        </button>
        <button type="button" data-hn-lib-export-btn="true" class="studio-btn-muted min-h-[38px] px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"${hasScores ? '' : ' disabled'}>
          <span>${getIcon('download', { size: 12 })}</span>
          <span data-hn-lib-export-label="true">${escapeHtml(lib.exportBackupBtn)}</span>
        </button>
        <button type="button" data-hn-lib-clear-btn="true" class="studio-btn-muted min-h-[38px] px-3 text-xs font-extrabold text-rose-300 border-rose-500/40 inline-flex items-center justify-center gap-1.5"${hasScores ? '' : ' disabled'}>
          <span>${getIcon('trash', { size: 12 })}</span>
          <span data-hn-lib-clear-label="true">${escapeHtml(lib.clearLibraryBtn)}</span>
        </button>
      </div>
      <input type="file" accept=".json,application/json" class="hidden" data-hn-lib-import-input="true" />
    </div>

    <div class="studio-card p-3 space-y-3">
      <div class="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-2 items-end">
        <div class="relative">
          <input type="search" value="${escapeAttr(state.librarySearchQuery)}" placeholder="${escapeAttr(lib.searchPlaceholder)}" aria-label="${escapeAttr(lib.searchAriaLabel)}" class="studio-select w-full min-h-[36px] pl-3 pr-8 text-xs font-bold" data-hn-lib-search-input="true" />
          <button type="button" data-hn-lib-search-clear="true" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-white inline-flex items-center justify-center cursor-pointer ${hasQuery ? '' : 'hidden'}" aria-label="${escapeAttr(dict.a4Modal.closeBtn)}">${getIcon('close', { size: 12 })}</button>
        </div>
        <div class="space-y-1">
          <label for="hnLibSortSelect" class="lcd-label block" data-hn-lib-sort-label="true">${escapeHtml(lib.sortLabel)}</label>
          <select id="hnLibSortSelect" data-hn-lib-sort-select="true" class="studio-select w-full min-h-[36px] px-2.5 text-xs font-bold" aria-label="${escapeAttr(lib.sortAriaLabel)}">${buildSortOptionsMarkup(state.librarySortBy, dict)}</select>
        </div>
      </div>

      <div class="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-6 text-center text-xs font-bold text-slate-300 flex items-center justify-center gap-2 ${listResult.loading ? '' : 'hidden'}" data-hn-lib-loading="true" aria-live="polite">
        <span class="animate-spin inline-flex">${getIcon('refresh', { size: 13 })}</span>
        <span data-hn-lib-loading-text="true">${escapeHtml(lib.loadingText)}</span>
      </div>

      <div class="space-y-2 ${listResult.loading || listResult.isEmpty ? 'hidden' : ''}" data-hn-lib-list="true" role="list">${listResult.html}</div>

      <div class="score-empty-state px-4 py-7 text-center space-y-1 ${listResult.loading || !listResult.isEmpty ? 'hidden' : ''}" data-hn-lib-empty="true" aria-live="polite">
        <p class="text-xs font-black text-slate-200" data-hn-lib-empty-title="true">${escapeHtml(emptyTitle)}</p>
        <p class="text-[11px] font-semibold text-slate-400" data-hn-lib-empty-hint="true">${escapeHtml(emptyHint)}</p>
      </div>
    </div>

    <div class="studio-card p-3 space-y-2.5">
      <div class="space-y-0.5">
        <h3 class="text-xs font-black text-white" data-hn-lib-demos-title="true">${escapeHtml(lib.demosTitle)}</h3>
        <p class="text-[11px] font-semibold text-slate-400" data-hn-lib-demos-hint="true">${escapeHtml(lib.demosHint)}</p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2" data-hn-lib-demos-grid="true">${renderDemoCardsMarkup(state.demoSongs, dict)}</div>
    </div>
  </section>`;
}

export function createScoresView(options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const callbacks = {
    onNewScore: typeof opts.onNewScore === 'function' ? opts.onNewScore : null,
    onImportBackup: typeof opts.onImportBackup === 'function' ? opts.onImportBackup : null,
    onExportBackup: typeof opts.onExportBackup === 'function' ? opts.onExportBackup : null,
    onClearLibrary: typeof opts.onClearLibrary === 'function' ? opts.onClearLibrary : null,
    onSearchChange: typeof opts.onSearchChange === 'function' ? opts.onSearchChange : null,
    onSortChange: typeof opts.onSortChange === 'function' ? opts.onSortChange : null,
    onOpenScore: typeof opts.onOpenScore === 'function' ? opts.onOpenScore : null,
    onRenameScore: typeof opts.onRenameScore === 'function' ? opts.onRenameScore : null,
    onDuplicateScore: typeof opts.onDuplicateScore === 'function' ? opts.onDuplicateScore : null,
    onDeleteScore: typeof opts.onDeleteScore === 'function' ? opts.onDeleteScore : null,
    onExportScore: typeof opts.onExportScore === 'function' ? opts.onExportScore : null,
    onToggleAudio: typeof opts.onToggleAudio === 'function' ? opts.onToggleAudio : null,
    onDeleteAudio: typeof opts.onDeleteAudio === 'function' ? opts.onDeleteAudio : null,
    onLoadDemo: typeof opts.onLoadDemo === 'function' ? opts.onLoadDemo : null
  };

  let containerEl = null;
  let els = null;
  let state = normalizeState(opts.initialState);
  let dict = normalizeDict(opts.initialDict);

  const invoke = (name, ...args) => {
    const fn = callbacks[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch {}
  };

  const queryElements = (container) => {
    const q = (sel) => (container && typeof container.querySelector === 'function' ? container.querySelector(sel) : null);
    return {
      root: q('[data-hn-lib-root]'),
      title: q('[data-hn-lib-title]'),
      countBadge: q('[data-hn-lib-count-badge]'),
      subtitle: q('[data-hn-lib-subtitle]'),
      stats: q('[data-hn-lib-stats]'),
      fallbackNotice: q('[data-hn-lib-fallback-notice]'),
      fallbackText: q('[data-hn-lib-fallback-text]'),
      newBtn: q('[data-hn-lib-new-btn]'),
      newLabel: q('[data-hn-lib-new-label]'),
      importBtn: q('[data-hn-lib-import-btn]'),
      importLabel: q('[data-hn-lib-import-label]'),
      importInput: q('[data-hn-lib-import-input]'),
      exportBtn: q('[data-hn-lib-export-btn]'),
      exportLabel: q('[data-hn-lib-export-label]'),
      clearBtn: q('[data-hn-lib-clear-btn]'),
      clearLabel: q('[data-hn-lib-clear-label]'),
      searchInput: q('[data-hn-lib-search-input]'),
      searchClear: q('[data-hn-lib-search-clear]'),
      sortLabel: q('[data-hn-lib-sort-label]'),
      sortSelect: q('[data-hn-lib-sort-select]'),
      loading: q('[data-hn-lib-loading]'),
      loadingText: q('[data-hn-lib-loading-text]'),
      list: q('[data-hn-lib-list]'),
      empty: q('[data-hn-lib-empty]'),
      emptyTitle: q('[data-hn-lib-empty-title]'),
      emptyHint: q('[data-hn-lib-empty-hint]'),
      demosTitle: q('[data-hn-lib-demos-title]'),
      demosHint: q('[data-hn-lib-demos-hint]'),
      demosGrid: q('[data-hn-lib-demos-grid]')
    };
  };

  const applyListToDom = () => {
    if (!els) return;
    const lib = dict.library;
    const listResult = renderScoreListMarkup(state.savedScores, state, dict);
    const hasQuery = state.librarySearchQuery.trim().length > 0;

    if (els.searchClear) {
      els.searchClear.classList.toggle('hidden', !hasQuery);
    }
    if (els.loading) {
      els.loading.classList.toggle('hidden', !listResult.loading);
    }
    if (els.list) {
      els.list.classList.toggle('hidden', listResult.loading || listResult.isEmpty);
      if (!listResult.loading && !listResult.isEmpty) {
        els.list.innerHTML = listResult.html;
      } else {
        els.list.innerHTML = '';
      }
    }
    if (els.empty) {
      els.empty.classList.toggle('hidden', listResult.loading || !listResult.isEmpty);
    }
    if (els.emptyTitle) {
      els.emptyTitle.textContent = listResult.isSearchEmpty ? lib.emptySearchTitle : lib.emptyTitle;
    }
    if (els.emptyHint) {
      els.emptyHint.textContent = listResult.isSearchEmpty ? lib.emptySearchHint : lib.emptyHint;
    }
  };

  const syncState = (nextState = undefined) => {
    if (isPlainObject(nextState)) {
      const hasStatsOverride = Object.prototype.hasOwnProperty.call(nextState, 'stats')
        || Object.prototype.hasOwnProperty.call(nextState, 'libraryStats');
      const hasScoresUpdate = Object.prototype.hasOwnProperty.call(nextState, 'savedScores')
        || Object.prototype.hasOwnProperty.call(nextState, 'scores');
      const merged = {
        ...state,
        ...nextState,
        ...(hasScoresUpdate && !hasStatsOverride ? { stats: null, libraryStats: null } : {})
      };
      state = normalizeState(merged);
    }
    if (!els) return;

    const lib = dict.library;
    const hasScores = state.savedScores.length > 0;
    const statsText = lib.statsSummary(
      state.stats.scoreCount,
      state.stats.audioCount,
      formatAudioBytes(state.stats.totalAudioBytes)
    );

    if (els.countBadge) {
      els.countBadge.textContent = lib.countBadge(state.stats.scoreCount);
    }
    if (els.stats) {
      els.stats.textContent = statsText;
    }
    if (els.fallbackNotice) {
      els.fallbackNotice.classList.toggle('hidden', !state.usingFallback);
    }
    if (els.exportBtn) {
      els.exportBtn.disabled = !hasScores;
    }
    if (els.clearBtn) {
      els.clearBtn.disabled = !hasScores;
    }

    const doc = typeof document !== 'undefined' ? document : null;
    const activeEl = doc ? doc.activeElement : null;
    if (els.searchInput && activeEl !== els.searchInput && els.searchInput.value !== state.librarySearchQuery) {
      els.searchInput.value = state.librarySearchQuery;
    }
    if (els.sortSelect && els.sortSelect.value !== state.librarySortBy) {
      els.sortSelect.value = state.librarySortBy;
    }

    applyListToDom();
  };

  const syncScores = (scores = [], nextStats = undefined) => {
    const patch = { savedScores: Array.isArray(scores) ? scores : [] };
    if (nextStats !== undefined) {
      patch.stats = nextStats;
    }
    syncState(patch);
  };

  const syncStats = (nextStats = null) => {
    if (!isPlainObject(nextStats)) return;
    syncState({ stats: nextStats, usingFallback: Boolean(nextStats.usingFallback) });
  };

  const setPlayingAudioId = (scoreId = null) => {
    const nextId = typeof scoreId === 'string' && scoreId.trim() ? scoreId.trim() : null;
    if (state.playingAudioScoreId === nextId) return;
    state.playingAudioScoreId = nextId;
    applyListToDom();
  };

  const syncDict = (nextDict = undefined, nextState = undefined) => {
    if (isPlainObject(nextDict)) {
      dict = normalizeDict(nextDict);
    }
    if (isPlainObject(nextState)) {
      syncState(nextState);
    }
    if (!els) return;

    const lib = dict.library;
    if (els.root) els.root.setAttribute('aria-label', lib.title);
    if (els.title) els.title.textContent = lib.title;
    if (els.subtitle) els.subtitle.textContent = lib.subtitle;
    if (els.fallbackText) els.fallbackText.textContent = lib.fallbackNotice;
    if (els.newLabel) els.newLabel.textContent = lib.newScoreBtn;
    if (els.importLabel) els.importLabel.textContent = lib.importJsonBtn;
    if (els.exportLabel) els.exportLabel.textContent = lib.exportBackupBtn;
    if (els.clearLabel) els.clearLabel.textContent = lib.clearLibraryBtn;
    if (els.searchInput) {
      els.searchInput.setAttribute('placeholder', lib.searchPlaceholder);
      els.searchInput.setAttribute('aria-label', lib.searchAriaLabel);
    }
    if (els.searchClear) {
      els.searchClear.setAttribute('aria-label', dict.a4Modal.closeBtn);
    }
    if (els.sortLabel) els.sortLabel.textContent = lib.sortLabel;
    if (els.sortSelect) {
      els.sortSelect.setAttribute('aria-label', lib.sortAriaLabel);
      els.sortSelect.innerHTML = buildSortOptionsMarkup(state.librarySortBy, dict);
      els.sortSelect.value = state.librarySortBy;
    }
    if (els.loadingText) els.loadingText.textContent = lib.loadingText;
    if (els.demosTitle) els.demosTitle.textContent = lib.demosTitle;
    if (els.demosHint) els.demosHint.textContent = lib.demosHint;
    if (els.demosGrid) {
      els.demosGrid.innerHTML = renderDemoCardsMarkup(state.demoSongs, dict);
    }

    syncState();
  };

  const handleRootClick = (event) => {
    const target = event && event.target;
    if (!target || typeof target.closest !== 'function') return;

    const btn = target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.hasAttribute('data-hn-lib-new-btn')) return invoke('onNewScore');
    if (btn.hasAttribute('data-hn-lib-import-btn')) {
      if (els && els.importInput) {
        els.importInput.value = '';
        els.importInput.click();
      }
      return;
    }
    if (btn.hasAttribute('data-hn-lib-export-btn')) return invoke('onExportBackup');
    if (btn.hasAttribute('data-hn-lib-clear-btn')) return invoke('onClearLibrary');
    if (btn.hasAttribute('data-hn-lib-search-clear')) {
      state.librarySearchQuery = '';
      if (els && els.searchInput) {
        els.searchInput.value = '';
        if (typeof els.searchInput.focus === 'function') {
          els.searchInput.focus();
        }
      }
      applyListToDom();
      return invoke('onSearchChange', '');
    }

    if (btn.hasAttribute('data-hn-lib-open')) {
      return invoke('onOpenScore', btn.getAttribute('data-hn-lib-open'));
    }
    if (btn.hasAttribute('data-hn-lib-rename')) {
      return invoke('onRenameScore', btn.getAttribute('data-hn-lib-rename'));
    }
    if (btn.hasAttribute('data-hn-lib-duplicate')) {
      return invoke('onDuplicateScore', btn.getAttribute('data-hn-lib-duplicate'));
    }
    if (btn.hasAttribute('data-hn-lib-delete')) {
      return invoke('onDeleteScore', btn.getAttribute('data-hn-lib-delete'));
    }
    if (btn.hasAttribute('data-hn-lib-export-one')) {
      return invoke('onExportScore', btn.getAttribute('data-hn-lib-export-one'));
    }
    if (btn.hasAttribute('data-hn-lib-play-audio')) {
      return invoke('onToggleAudio', btn.getAttribute('data-hn-lib-play-audio'));
    }
    if (btn.hasAttribute('data-hn-lib-delete-audio')) {
      return invoke('onDeleteAudio', btn.getAttribute('data-hn-lib-delete-audio'));
    }
    if (btn.hasAttribute('data-hn-lib-demo')) {
      return invoke('onLoadDemo', btn.getAttribute('data-hn-lib-demo'));
    }
  };

  const handleRootInput = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;

    if (target.hasAttribute('data-hn-lib-search-input')) {
      const query = String(target.value || '');
      state.librarySearchQuery = query;
      applyListToDom();
      invoke('onSearchChange', query);
    }
  };

  const handleRootChange = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;

    if (target.hasAttribute('data-hn-lib-sort-select')) {
      const nextSort = VALID_LIBRARY_SORTS.includes(target.value)
        ? target.value
        : 'updated_desc';
      state.librarySortBy = nextSort;
      applyListToDom();
      invoke('onSortChange', nextSort);
      return;
    }

    if (target.hasAttribute('data-hn-lib-import-input')) {
      const file = target.files && target.files[0] ? target.files[0] : null;
      if (file) {
        invoke('onImportBackup', file);
      }
      target.value = '';
    }
  };

  const handleRootKeydown = (event) => {
    const target = event && event.target;
    if (!target || typeof target.hasAttribute !== 'function') return;
    if (event.key === 'Escape' && target.hasAttribute('data-hn-lib-search-input') && target.value) {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      target.value = '';
      state.librarySearchQuery = '';
      applyListToDom();
      invoke('onSearchChange', '');
    }
  };

  const bindListeners = () => {
    if (!els || !els.root) return;
    els.root.addEventListener('click', handleRootClick);
    els.root.addEventListener('input', handleRootInput);
    els.root.addEventListener('change', handleRootChange);
    els.root.addEventListener('keydown', handleRootKeydown);
  };

  const unbindListeners = () => {
    if (!els || !els.root) return;
    els.root.removeEventListener('click', handleRootClick);
    els.root.removeEventListener('input', handleRootInput);
    els.root.removeEventListener('change', handleRootChange);
    els.root.removeEventListener('keydown', handleRootKeydown);
  };

  const setCallbacks = (nextCallbacks = {}) => {
    if (!isPlainObject(nextCallbacks)) return;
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
    if (isPlainObject(initialState)) {
      state = normalizeState({ ...state, ...initialState });
    }
    if (isPlainObject(initialDict)) {
      dict = normalizeDict(initialDict);
    }
    containerEl = container;
    containerEl.innerHTML = renderScoresMarkup(state, dict);
    els = queryElements(containerEl);
    bindListeners();
    syncState();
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
    syncScores,
    syncStats,
    syncDict,
    setPlayingAudioId,
    setCallbacks,
    getElements,
    isMounted,
    dispose
  });
}

export default createScoresView;
