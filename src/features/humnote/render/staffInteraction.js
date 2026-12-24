import {
  DEFAULT_TIME_SIGNATURE,
  MIDI_MAX,
  MIDI_MIN,
  STAFF_DRAG_THRESHOLD_PX
} from '../../../shared/core/constants.js';
import {
  KEY_SIGNATURES,
  clampMidi,
  getKeySignature,
  getTimeSignature,
  normalizePitchClass,
  snapMidiToScale,
  staffStepToKeyMidi
} from '../../../shared/core/musicTheory.js';
import { humnoteStore as defaultStore } from '../state/store.js';
import {
  DEFAULT_LINE_SPACING,
  staffStepToY
} from './glyphs.js';
import {
  findSlotAtStaffX,
  yToStaffStep
} from './staffSvg.js';

const lastPlayingMap = new WeakMap();
const lastSelectedMap = new WeakMap();
const lastActiveBarMap = new WeakMap();
const lastActiveChordMap = new WeakMap();

const fmt = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.round(num * 100) / 100);
};

const toInt = (value, fallback = -1) => {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isInteger(num) ? num : fallback;
};

const toPositive = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const safeInvoke = (fn, ...args) => {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch {
    return undefined;
  }
};

const resolveSvgFromMount = (mountEl, target = null) => {
  if (target && typeof target.closest === 'function') {
    const found = target.closest('svg.staff-svg');
    if (found) return found;
  }
  if (!mountEl) return null;
  if (typeof mountEl.matches === 'function' && mountEl.matches('svg.staff-svg')) {
    return mountEl;
  }
  if (typeof mountEl.querySelector === 'function') {
    return mountEl.querySelector('svg.staff-svg');
  }
  return null;
};

const resolveScrollContainer = (mountEl) => {
  if (!mountEl) return null;
  if (mountEl.classList && mountEl.classList.contains('staff-scroll-container')) {
    return mountEl;
  }
  if (typeof mountEl.closest === 'function') {
    const parent = mountEl.closest('.staff-scroll-container');
    if (parent) return parent;
  }
  if (typeof mountEl.querySelector === 'function') {
    const child = mountEl.querySelector('.staff-scroll-container');
    if (child) return child;
  }
  return mountEl;
};

const parseBooleanAttr = (value, fallback = false) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
};

const computeMidiFromStep = (step, ks, scaleMode, minMidi, maxMidi) => {
  const baseMidi = staffStepToKeyMidi(step, ks, minMidi, maxMidi);
  if (scaleMode === 'diatonic') {
    return clampMidi(snapMidiToScale(baseMidi, ks.index, 'diatonic'), minMidi, maxMidi);
  }
  return clampMidi(baseMidi, minMidi, maxMidi);
};

export function clientToSvgCoords(svgEl, clientX, clientY) {
  const cx = Number(clientX);
  const cy = Number(clientY);
  if (!svgEl || !Number.isFinite(cx) || !Number.isFinite(cy)) {
    return null;
  }

  if (typeof svgEl.getScreenCTM === 'function' && typeof svgEl.createSVGPoint === 'function') {
    try {
      const ctm = svgEl.getScreenCTM();
      if (ctm && typeof ctm.inverse === 'function') {
        const pt = svgEl.createSVGPoint();
        pt.x = cx;
        pt.y = cy;
        const local = pt.matrixTransform(ctm.inverse());
        if (Number.isFinite(local.x) && Number.isFinite(local.y)) {
          return { x: local.x, y: local.y };
        }
      }
    } catch {}
  }

  if (typeof svgEl.getBoundingClientRect === 'function') {
    try {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        let vbX = 0;
        let vbY = 0;
        let vbW = Number(typeof svgEl.getAttribute === 'function' ? svgEl.getAttribute('data-svg-width') : 0) || rect.width;
        let vbH = Number(typeof svgEl.getAttribute === 'function' ? svgEl.getAttribute('data-svg-height') : 0) || rect.height;
        const baseVal = svgEl.viewBox && svgEl.viewBox.baseVal;
        if (baseVal && baseVal.width > 0 && baseVal.height > 0) {
          vbX = baseVal.x;
          vbY = baseVal.y;
          vbW = baseVal.width;
          vbH = baseVal.height;
        } else if (typeof svgEl.getAttribute === 'function') {
          const vbAttr = svgEl.getAttribute('viewBox');
          if (typeof vbAttr === 'string') {
            const parts = vbAttr.trim().split(/[\s,]+/).map(Number);
            if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
              vbX = parts[0];
              vbY = parts[1];
              vbW = parts[2];
              vbH = parts[3];
            }
          }
        }
        return {
          x: vbX + ((cx - rect.left) / rect.width) * vbW,
          y: vbY + ((cy - rect.top) / rect.height) * vbH
        };
      }
    } catch {}
  }

  return null;
}

export function getNoteGroupElements(svgMountEl, noteIdx) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') {
    return [];
  }
  const idx = toInt(noteIdx, -1);
  if (idx < 0) return [];
  return Array.from(svgMountEl.querySelectorAll(`.score-note-group[data-note-idx="${idx}"]`));
}

export function clearPlayingHighlights(svgMountEl) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return;
  svgMountEl.querySelectorAll('.score-note-group.is-playing').forEach((el) => {
    if (el && el.classList) el.classList.remove('is-playing');
  });
  svgMountEl.querySelectorAll('.staff-tie-path.is-playing').forEach((el) => {
    if (el && el.classList) el.classList.remove('is-playing');
  });
  lastPlayingMap.delete(svgMountEl);
}

export function clearSelectedHighlights(svgMountEl) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return;
  svgMountEl.querySelectorAll('.score-note-group.is-selected').forEach((el) => {
    if (el && el.classList) el.classList.remove('is-selected');
  });
  lastSelectedMap.delete(svgMountEl);
}

export function clearChordHighlights(svgMountEl) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return;
  svgMountEl.querySelectorAll('.staff-chord-label.is-active').forEach((el) => {
    if (el && el.classList) el.classList.remove('is-active');
  });
  lastActiveChordMap.delete(svgMountEl);
}

export function clearActiveBarHighlights(svgMountEl) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return;
  svgMountEl.querySelectorAll('.staff-bar-highlight.is-active').forEach((el) => {
    if (el && el.classList) el.classList.remove('is-active');
    if (el && typeof el.setAttribute === 'function') {
      el.setAttribute('opacity', '0');
    }
  });
  lastActiveBarMap.delete(svgMountEl);
}

export function clearAllStaffHighlights(svgMountEl) {
  if (!svgMountEl) return;
  clearPlayingHighlights(svgMountEl);
  clearSelectedHighlights(svgMountEl);
  clearChordHighlights(svgMountEl);
  clearActiveBarHighlights(svgMountEl);
  if (typeof svgMountEl.querySelectorAll === 'function') {
    svgMountEl.querySelectorAll('.staff-chord-label.is-playing').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-playing');
    });
    svgMountEl.querySelectorAll('.score-note-group.is-dragging').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-dragging');
      if (el && typeof el.removeAttribute === 'function') el.removeAttribute('transform');
    });
  }
}

export function highlightPlayingNote(svgMountEl, noteIdx, options = {}) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return [];
  const opts = options && typeof options === 'object' ? options : {};
  const nextIdx = toInt(noteIdx, -1);
  const prevIdx = lastPlayingMap.has(svgMountEl) ? lastPlayingMap.get(svgMountEl) : -1;

  if (prevIdx >= 0 && prevIdx !== nextIdx) {
    svgMountEl.querySelectorAll(`.score-note-group[data-note-idx="${prevIdx}"]`).forEach((el) => {
      if (el && el.classList) el.classList.remove('is-playing');
    });
    svgMountEl.querySelectorAll(`.staff-tie-path[data-note-idx="${prevIdx}"], .staff-tie-path[data-tie-from="${prevIdx}"]`).forEach((el) => {
      if (el && el.classList) el.classList.remove('is-playing');
    });
  } else if (prevIdx < 0) {
    svgMountEl.querySelectorAll('.score-note-group.is-playing, .staff-tie-path.is-playing').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-playing');
    });
  }

  lastPlayingMap.set(svgMountEl, nextIdx);
  if (nextIdx < 0) {
    return [];
  }

  const targets = Array.from(svgMountEl.querySelectorAll(`.score-note-group[data-note-idx="${nextIdx}"]`));
  targets.forEach((el) => {
    if (el && el.classList) el.classList.add('is-playing');
  });

  if (opts.highlightTie) {
    svgMountEl.querySelectorAll(`.staff-tie-path[data-note-idx="${nextIdx}"], .staff-tie-path[data-tie-from="${nextIdx}"]`).forEach((el) => {
      if (el && el.classList) el.classList.add('is-playing');
    });
  }

  if (opts.autoScroll !== false && targets[0] && typeof targets[0].scrollIntoView === 'function') {
    try {
      targets[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    } catch {
      try {
        targets[0].scrollIntoView(false);
      } catch {}
    }
  }

  return targets;
}

export function highlightSelectedNote(svgMountEl, noteIdx, options = {}) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return [];
  const opts = options && typeof options === 'object' ? options : {};
  const nextIdx = toInt(noteIdx, -1);
  const prevIdx = lastSelectedMap.has(svgMountEl) ? lastSelectedMap.get(svgMountEl) : -1;

  if (prevIdx >= 0 && prevIdx !== nextIdx) {
    svgMountEl.querySelectorAll(`.score-note-group[data-note-idx="${prevIdx}"]`).forEach((el) => {
      if (el && el.classList) el.classList.remove('is-selected');
    });
  } else if (prevIdx < 0) {
    svgMountEl.querySelectorAll('.score-note-group.is-selected').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-selected');
    });
  }

  lastSelectedMap.set(svgMountEl, nextIdx);
  if (nextIdx < 0) return [];

  const targets = Array.from(svgMountEl.querySelectorAll(`.score-note-group[data-note-idx="${nextIdx}"]`));
  targets.forEach((el) => {
    if (el && el.classList) el.classList.add('is-selected');
  });

  if (opts.autoScroll && targets[0] && typeof targets[0].scrollIntoView === 'function') {
    try {
      targets[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    } catch {
      try {
        targets[0].scrollIntoView(false);
      } catch {}
    }
  }

  return targets;
}

export function highlightActiveChordSlot(svgMountEl, barIdx, slotIdx = -1) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return [];
  const nextBar = toInt(barIdx, -1);
  const nextSlot = toInt(slotIdx, -1);
  const prev = lastActiveChordMap.get(svgMountEl);

  if (prev && (prev.barIdx !== nextBar || prev.slotIdx !== nextSlot)) {
    svgMountEl.querySelectorAll(`.staff-chord-label[data-bar-idx="${prev.barIdx}"][data-slot-idx="${prev.slotIdx}"]`).forEach((el) => {
      if (el && el.classList) el.classList.remove('is-active');
    });
  } else if (!prev) {
    svgMountEl.querySelectorAll('.staff-chord-label.is-active').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-active');
    });
  }

  if (nextBar < 0 || nextSlot < 0) {
    lastActiveChordMap.delete(svgMountEl);
    return [];
  }

  lastActiveChordMap.set(svgMountEl, { barIdx: nextBar, slotIdx: nextSlot });
  const targets = Array.from(svgMountEl.querySelectorAll(`.staff-chord-label[data-bar-idx="${nextBar}"][data-slot-idx="${nextSlot}"]`));
  targets.forEach((el) => {
    if (el && el.classList) el.classList.add('is-active');
  });
  return targets;
}

export function highlightActiveBar(svgMountEl, barIdx) {
  if (!svgMountEl || typeof svgMountEl.querySelectorAll !== 'function') return [];
  const nextBar = toInt(barIdx, -1);
  const prevBar = lastActiveBarMap.has(svgMountEl) ? lastActiveBarMap.get(svgMountEl) : -1;

  if (prevBar >= 0 && prevBar !== nextBar) {
    svgMountEl.querySelectorAll(`.staff-bar-highlight[data-bar-idx="${prevBar}"]`).forEach((el) => {
      if (el && el.classList) el.classList.remove('is-active');
      if (el && typeof el.setAttribute === 'function') el.setAttribute('opacity', '0');
    });
  } else if (prevBar < 0) {
    svgMountEl.querySelectorAll('.staff-bar-highlight.is-active').forEach((el) => {
      if (el && el.classList) el.classList.remove('is-active');
      if (el && typeof el.setAttribute === 'function') el.setAttribute('opacity', '0');
    });
  }

  lastActiveBarMap.set(svgMountEl, nextBar);
  if (nextBar < 0) return [];

  const targets = Array.from(svgMountEl.querySelectorAll(`.staff-bar-highlight[data-bar-idx="${nextBar}"]`));
  targets.forEach((el) => {
    if (el && el.classList) el.classList.add('is-active');
    if (el && typeof el.removeAttribute === 'function') el.removeAttribute('opacity');
  });
  return targets;
}

export function createStaffInteraction(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const store = opts.store !== undefined ? opts.store : defaultStore;
  const win = opts.window !== undefined
    ? opts.window
    : (typeof window !== 'undefined' ? window : null);
  const doc = opts.document !== undefined
    ? opts.document
    : (typeof document !== 'undefined' ? document : null);

  let dragThresholdPx = toPositive(opts.dragThresholdPx, STAFF_DRAG_THRESHOLD_PX);
  let tapCancelThresholdPx = Math.max(dragThresholdPx * 2, toPositive(opts.tapCancelThresholdPx, STAFF_DRAG_THRESHOLD_PX * 2.5));
  let allowDrag = opts.allowDrag !== false;
  let autoTransform = opts.autoTransform !== false;
  let getLayoutFn = typeof opts.getLayout === 'function' ? opts.getLayout : null;
  let currentLayout = opts.layout || null;
  let contextOverrides = opts.context && typeof opts.context === 'object' ? { ...opts.context } : {};

  let callbacks = {
    onNoteTap: typeof opts.onNoteTap === 'function' ? opts.onNoteTap : null,
    onChordTap: typeof opts.onChordTap === 'function' ? opts.onChordTap : null,
    onStaffTap: typeof opts.onStaffTap === 'function' ? opts.onStaffTap : null,
    onDragStart: typeof opts.onDragStart === 'function' ? opts.onDragStart : null,
    onDragMove: typeof opts.onDragMove === 'function' ? opts.onDragMove : null,
    onDragEnd: typeof opts.onDragEnd === 'function' ? opts.onDragEnd : null,
    onDragCancel: typeof opts.onDragCancel === 'function' ? opts.onDragCancel : null
  };

  let mountEl = null;
  let attached = false;
  let session = null;
  let windowDragListenersBound = false;
  let safetyListenersBound = false;
  let bodyStylesLocked = false;
  let savedBodyStyles = null;

  const readStoreState = () => (
    store && typeof store.getState === 'function' ? store.getState() : null
  );

  const syncStore = (patch) => {
    if (!store || typeof store.setState !== 'function') return;
    try {
      store.setState(patch, { markDirty: false });
    } catch {}
  };

  const resolveContext = (svgEl) => {
    const st = readStoreState();
    const layout = getLayoutFn ? safeInvoke(getLayoutFn) || currentLayout : currentLayout;
    const svgTimeSig = svgEl && typeof svgEl.getAttribute === 'function'
      ? svgEl.getAttribute('data-time-signature')
      : null;
    const svgKeyAttr = svgEl && typeof svgEl.getAttribute === 'function'
      ? svgEl.getAttribute('data-key-semitones')
      : null;
    const svgFlatAttr = svgEl && typeof svgEl.getAttribute === 'function'
      ? svgEl.getAttribute('data-prefer-flat')
      : null;

    const ts = getTimeSignature(
      contextOverrides.timeSignature ||
      (layout && layout.ts && layout.ts.id) ||
      svgTimeSig ||
      (st && st.timeSignature) ||
      DEFAULT_TIME_SIGNATURE
    );

    const rawKey = contextOverrides.keySemitones ??
      contextOverrides.transposeSemitones ??
      (layout && layout.ks && layout.ks.index) ??
      (svgKeyAttr !== null && svgKeyAttr !== '' ? Number(svgKeyAttr) : undefined) ??
      (st && st.transposeSemitones) ??
      0;

    const ks = rawKey && typeof rawKey === 'object' && Array.isArray(rawKey.alteredSteps)
      ? rawKey
      : (KEY_SIGNATURES[normalizePitchClass(rawKey)] || getKeySignature(rawKey));

    const preferFlat = typeof contextOverrides.preferFlat === 'boolean'
      ? contextOverrides.preferFlat
      : (layout && typeof layout.preferFlat === 'boolean'
        ? layout.preferFlat
        : parseBooleanAttr(svgFlatAttr, st && typeof st.preferFlat === 'boolean' ? st.preferFlat : ks.type === 'flat'));

    const scaleMode = contextOverrides.scaleMode ||
      (st && st.scaleMode) ||
      'chromatic';

    const minMidi = Number.isFinite(Number(contextOverrides.minMidi))
      ? Math.round(Number(contextOverrides.minMidi))
      : MIDI_MIN;
    const maxMidi = Number.isFinite(Number(contextOverrides.maxMidi))
      ? Math.round(Number(contextOverrides.maxMidi))
      : MIDI_MAX;

    return {
      layout,
      ts,
      ks,
      preferFlat,
      scaleMode,
      minMidi,
      maxMidi
    };
  };

  const lockBodyDragStyles = () => {
    const body = doc && doc.body ? doc.body : null;
    if (!body) return;
    if (!bodyStylesLocked) {
      savedBodyStyles = {
        touchAction: body.style ? body.style.touchAction : '',
        userSelect: body.style ? body.style.userSelect : '',
        webkitUserSelect: body.style ? body.style.webkitUserSelect : ''
      };
      bodyStylesLocked = true;
    }
    if (body.classList) {
      body.classList.add('is-staff-dragging');
    }
    if (body.style) {
      body.style.touchAction = 'none';
      body.style.userSelect = 'none';
      body.style.webkitUserSelect = 'none';
    }
  };

  const restoreBodyDragStyles = () => {
    const body = doc && doc.body ? doc.body : null;
    if (body && body.classList) {
      body.classList.remove('is-staff-dragging');
    }
    if (bodyStylesLocked && body && body.style && savedBodyStyles) {
      try {
        body.style.touchAction = savedBodyStyles.touchAction;
        body.style.userSelect = savedBodyStyles.userSelect;
        body.style.webkitUserSelect = savedBodyStyles.webkitUserSelect;
      } catch {}
    }
    savedBodyStyles = null;
    bodyStylesLocked = false;
  };

  const setDraggingVisualClasses = (active, activeSession = null) => {
    const targetSvg = activeSession && activeSession.svgEl
      ? activeSession.svgEl
      : resolveSvgFromMount(mountEl);
    const scrollEl = resolveScrollContainer(mountEl);

    if (targetSvg && targetSvg.classList) {
      targetSvg.classList.toggle('is-dragging', active);
    }
    if (scrollEl && scrollEl.classList) {
      scrollEl.classList.toggle('is-dragging', active);
    }
  };

  const applyDragTransform = (noteIdx, deltaY) => {
    if (!mountEl || typeof mountEl.querySelectorAll !== 'function') return;
    mountEl.querySelectorAll(`.score-note-group[data-note-idx="${noteIdx}"]`).forEach((group) => {
      if (!group) return;
      if (group.classList) group.classList.add('is-dragging');
      if (autoTransform && typeof group.setAttribute === 'function') {
        if (Math.abs(deltaY) > 0.01) {
          group.setAttribute('transform', `translate(0 ${fmt(deltaY)})`);
        } else if (typeof group.removeAttribute === 'function') {
          group.removeAttribute('transform');
        }
      }
    });
  };

  const clearDragTransform = (noteIdx = -1) => {
    if (!mountEl || typeof mountEl.querySelectorAll !== 'function') return;
    const selector = noteIdx >= 0
      ? `.score-note-group[data-note-idx="${noteIdx}"]`
      : '.score-note-group.is-dragging';
    mountEl.querySelectorAll(selector).forEach((group) => {
      if (!group) return;
      if (group.classList) group.classList.remove('is-dragging');
      if (typeof group.removeAttribute === 'function') {
        group.removeAttribute('transform');
      }
    });
  };

  const releaseCaptureSafe = (activeSession) => {
    if (!activeSession || !activeSession.captureEl || activeSession.pointerId === null) return;
    const el = activeSession.captureEl;
    if (typeof el.releasePointerCapture === 'function') {
      try {
        el.releasePointerCapture(activeSession.pointerId);
      } catch {}
    }
  };

  const unbindWindowDragListeners = () => {
    if (!windowDragListenersBound) return;
    windowDragListenersBound = false;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('pointermove', handlePointerMove, { passive: false });
      win.removeEventListener('pointerup', handlePointerUp);
      win.removeEventListener('pointercancel', handlePointerCancel);
      win.removeEventListener('keydown', handleKeyDown);
    }
  };

  const bindWindowDragListeners = () => {
    if (windowDragListenersBound) return;
    if (!win || typeof win.addEventListener !== 'function') return;
    windowDragListenersBound = true;
    win.addEventListener('pointermove', handlePointerMove, { passive: false });
    win.addEventListener('pointerup', handlePointerUp);
    win.addEventListener('pointercancel', handlePointerCancel);
    win.addEventListener('keydown', handleKeyDown);
  };

  const endDrag = (reason = 'manual', event = null) => {
    const active = session;
    session = null;
    unbindWindowDragListeners();

    if (!active) {
      if (bodyStylesLocked) {
        restoreBodyDragStyles();
      }
      setDraggingVisualClasses(false, null);
      clearDragTransform(-1);
      return null;
    }

    const wasDragging = Boolean(active.isDragging);
    const cancelled = reason !== 'pointerup';

    try {
      releaseCaptureSafe(active);
      clearDragTransform(active.noteIdx);
      setDraggingVisualClasses(false, active);
    } finally {
      restoreBodyDragStyles();
      if (wasDragging) {
        syncStore({ isDraggingNote: false, draggingNoteIdx: -1 });
      }
    }

    if (!wasDragging) {
      return null;
    }

    const payload = {
      noteIdx: active.noteIdx,
      barIdx: active.barIdx,
      slotIdx: active.slotIdx,
      sliceIdx: active.sliceIdx,
      startMidi: active.startMidi,
      midi: active.currentMidi,
      prevMidi: active.startMidi,
      startStep: active.startStep,
      step: active.currentStep,
      preferFlat: active.preferFlat,
      changed: active.currentMidi !== active.startMidi,
      cancelled,
      reason,
      event
    };

    if (cancelled) {
      safeInvoke(callbacks.onDragCancel, payload);
    }
    safeInvoke(callbacks.onDragEnd, payload);
    return payload;
  };

  const handleBlur = () => {
    endDrag('blur');
  };

  const handlePageHide = () => {
    endDrag('pagehide');
  };

  const handleVisibilityChange = () => {
    if (doc && doc.visibilityState === 'hidden') {
      endDrag('visibilitychange');
    }
  };

  const unbindSafetyListeners = () => {
    if (!safetyListenersBound) return;
    safetyListenersBound = false;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('blur', handleBlur);
      win.removeEventListener('pagehide', handlePageHide);
    }
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };

  const bindSafetyListeners = () => {
    if (safetyListenersBound) return;
    safetyListenersBound = true;
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('blur', handleBlur);
      win.addEventListener('pagehide', handlePageHide);
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', handleVisibilityChange);
    }
  };

  const beginDragSession = (activeSession, event) => {
    if (activeSession.isDragging) return;
    activeSession.isDragging = true;
    lockBodyDragStyles();
    setDraggingVisualClasses(true, activeSession);
    if (activeSession.captureEl && activeSession.pointerId !== null && typeof activeSession.captureEl.setPointerCapture === 'function') {
      try {
        activeSession.captureEl.setPointerCapture(activeSession.pointerId);
      } catch {}
    }
    syncStore({ isDraggingNote: true, draggingNoteIdx: activeSession.noteIdx });
    applyDragTransform(activeSession.noteIdx, 0);
    safeInvoke(callbacks.onDragStart, {
      noteIdx: activeSession.noteIdx,
      barIdx: activeSession.barIdx,
      slotIdx: activeSession.slotIdx,
      sliceIdx: activeSession.sliceIdx,
      startMidi: activeSession.startMidi,
      midi: activeSession.currentMidi,
      startStep: activeSession.startStep,
      step: activeSession.currentStep,
      preferFlat: activeSession.preferFlat,
      event
    });
  };

  const handleKeyDown = (event) => {
    if (!session || !session.isDragging || !event) return;
    if (event.key === 'Escape') {
      if (typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      endDrag('escape', event);
    }
  };

  const handlePointerCancel = (event) => {
    if (!session) return;
    if (event && event.pointerId !== undefined && session.pointerId !== null && event.pointerId !== session.pointerId) {
      return;
    }
    endDrag('pointercancel', event);
  };

  const handlePointerMove = (event) => {
    const active = session;
    if (!active || !event) return;
    if (event.pointerId !== undefined && active.pointerId !== null && event.pointerId !== active.pointerId) {
      return;
    }

    const dx = event.clientX - active.startClientX;
    const dy = event.clientY - active.startClientY;
    const dist = Math.hypot(dx, dy);

    if (active.kind !== 'note' || active.isRest || !allowDrag) {
      if (dist >= tapCancelThresholdPx) {
        active.movedTooFar = true;
      }
      return;
    }

    if (!active.isDragging) {
      if (Math.abs(dy) >= dragThresholdPx) {
        beginDragSession(active, event);
      } else if (dist >= tapCancelThresholdPx) {
        active.movedTooFar = true;
        return;
      } else {
        return;
      }
    }

    if (typeof event.preventDefault === 'function') {
      event.preventDefault();
    }

    const svgEl = resolveSvgFromMount(mountEl) || active.svgEl;
    if (!svgEl) return;
    active.svgEl = svgEl;

    const coords = clientToSvgCoords(svgEl, event.clientX, event.clientY);
    if (!coords) return;

    const nextStep = yToStaffStep(coords.y, active.staffBottomY, active.lineSpacing);
    const ctx = resolveContext(svgEl);
    const nextMidi = nextStep === active.startStep
      ? active.startMidi
      : computeMidiFromStep(nextStep, ctx.ks, ctx.scaleMode, ctx.minMidi, ctx.maxMidi);

    const deltaY = staffStepToY(nextStep, active.staffBottomY, active.lineSpacing) - active.startNoteY;
    applyDragTransform(active.noteIdx, deltaY);

    if (nextMidi !== active.currentMidi || nextStep !== active.currentStep) {
      const prevMidi = active.currentMidi;
      const prevStep = active.currentStep;
      active.currentMidi = nextMidi;
      active.currentStep = nextStep;
      safeInvoke(callbacks.onDragMove, {
        noteIdx: active.noteIdx,
        barIdx: active.barIdx,
        slotIdx: active.slotIdx,
        sliceIdx: active.sliceIdx,
        startMidi: active.startMidi,
        prevMidi,
        midi: nextMidi,
        startStep: active.startStep,
        prevStep,
        step: nextStep,
        preferFlat: ctx.preferFlat,
        changed: nextMidi !== active.startMidi,
        event
      });
    }
  };

  const handlePointerUp = (event) => {
    const active = session;
    if (!active) return;
    if (event && event.pointerId !== undefined && active.pointerId !== null && event.pointerId !== active.pointerId) {
      return;
    }

    if (active.isDragging) {
      endDrag('pointerup', event);
      return;
    }

    session = null;
    unbindWindowDragListeners();

    if (active.movedTooFar) return;

    const svgEl = resolveSvgFromMount(mountEl) || active.svgEl;
    const ctx = resolveContext(svgEl);

    if (active.kind === 'chord') {
      safeInvoke(callbacks.onChordTap, {
        barIdx: active.barIdx,
        slotIdx: active.slotIdx,
        symbol: active.symbol,
        event
      });
      return;
    }

    if (active.kind === 'note') {
      safeInvoke(callbacks.onNoteTap, {
        noteIdx: active.noteIdx,
        barIdx: active.barIdx,
        slotIdx: active.slotIdx,
        sliceIdx: active.sliceIdx,
        midi: active.startMidi,
        isRest: active.isRest,
        preferFlat: active.preferFlat,
        step: active.startStep,
        event
      });
      return;
    }

    if (active.kind === 'staff') {
      const coords = svgEl ? clientToSvgCoords(svgEl, event ? event.clientX : active.startClientX, event ? event.clientY : active.startClientY) : null;
      if (!coords) return;
      const step = yToStaffStep(coords.y, active.staffBottomY, active.lineSpacing);
      let slotIdx = 0;
      if (ctx.layout) {
        const slotInfo = findSlotAtStaffX(ctx.layout, active.barIdx, coords.x);
        if (slotInfo) {
          slotIdx = slotInfo.slotIdx;
        }
      } else if (active.barWidth > 0) {
        const ratio = Math.max(0, Math.min(0.9999, (coords.x - active.barStartX) / active.barWidth));
        slotIdx = Math.min(ctx.ts.beats - 1, Math.floor(ratio * ctx.ts.beats));
      }
      const midi = computeMidiFromStep(step, ctx.ks, ctx.scaleMode, ctx.minMidi, ctx.maxMidi);
      safeInvoke(callbacks.onStaffTap, {
        barIdx: active.barIdx,
        slotIdx,
        step,
        midi,
        x: coords.x,
        y: coords.y,
        staffBottomY: active.staffBottomY,
        lineSpacing: active.lineSpacing,
        preferFlat: ctx.preferFlat,
        keySemitones: ctx.ks.index,
        timeSignature: ctx.ts.id,
        event
      });
    }
  };

  const handlePointerDown = (event) => {
    if (!attached || !mountEl || !event) return;
    if (event.pointerType === 'mouse' && typeof event.button === 'number' && event.button !== 0) {
      return;
    }
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    const svgEl = resolveSvgFromMount(mountEl, target);
    if (!svgEl) return;

    if (session) {
      endDrag('superseded', event);
    }

    const pointerId = event.pointerId !== undefined ? event.pointerId : null;

    const chordEl = target.closest('.staff-chord-label');
    if (chordEl) {
      const barIdx = toInt(chordEl.getAttribute('data-bar-idx'), -1);
      const slotIdx = toInt(chordEl.getAttribute('data-slot-idx'), -1);
      if (barIdx >= 0 && slotIdx >= 0) {
        session = {
          kind: 'chord',
          pointerId,
          svgEl,
          captureEl: null,
          barIdx,
          slotIdx,
          symbol: typeof chordEl.textContent === 'string' ? chordEl.textContent.trim() : '',
          startClientX: Number(event.clientX) || 0,
          startClientY: Number(event.clientY) || 0,
          isDragging: false,
          movedTooFar: false
        };
        bindWindowDragListeners();
        return;
      }
    }

    const noteEl = target.closest('.score-note-group');
    if (noteEl) {
      const noteIdx = toInt(noteEl.getAttribute('data-note-idx'), -1);
      if (noteIdx >= 0) {
        const isRest = parseBooleanAttr(noteEl.getAttribute('data-is-rest'), false);
        const rawMidi = noteEl.getAttribute('data-midi');
        const startMidi = isRest ? -1 : toInt(rawMidi, -1);
        const startStep = toInt(noteEl.getAttribute('data-step'), 0);
        const staffBottomY = Number(noteEl.getAttribute('data-staff-bottom-y')) || 0;
        const lineSpacing = toPositive(noteEl.getAttribute('data-line-spacing'), DEFAULT_LINE_SPACING);
        const startNoteY = Number.isFinite(Number(noteEl.getAttribute('data-note-y')))
          ? Number(noteEl.getAttribute('data-note-y'))
          : staffStepToY(startStep, staffBottomY, lineSpacing);
        const preferFlat = parseBooleanAttr(noteEl.getAttribute('data-prefer-flat'), false);

        if (!isRest && allowDrag && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }

        session = {
          kind: 'note',
          pointerId,
          svgEl,
          captureEl: noteEl,
          noteIdx,
          barIdx: toInt(noteEl.getAttribute('data-bar-idx'), 0),
          slotIdx: toInt(noteEl.getAttribute('data-slot-idx'), 0),
          sliceIdx: toInt(noteEl.getAttribute('data-slice-idx'), 0),
          isRest,
          preferFlat,
          startMidi,
          currentMidi: startMidi,
          startStep,
          currentStep: startStep,
          startNoteY,
          staffBottomY,
          lineSpacing,
          startClientX: Number(event.clientX) || 0,
          startClientY: Number(event.clientY) || 0,
          isDragging: false,
          movedTooFar: false
        };
        bindWindowDragListeners();
        return;
      }
    }

    const tapZone = target.closest('.staff-tap-zone');
    if (tapZone) {
      const barIdx = toInt(tapZone.getAttribute('data-bar-idx'), -1);
      if (barIdx >= 0) {
        session = {
          kind: 'staff',
          pointerId,
          svgEl,
          captureEl: null,
          barIdx,
          barStartX: Number(tapZone.getAttribute('data-bar-start-x')) || 0,
          barWidth: Number(tapZone.getAttribute('data-bar-width')) || 0,
          staffBottomY: Number(tapZone.getAttribute('data-staff-bottom-y')) || 0,
          lineSpacing: toPositive(tapZone.getAttribute('data-line-spacing'), DEFAULT_LINE_SPACING),
          startClientX: Number(event.clientX) || 0,
          startClientY: Number(event.clientY) || 0,
          isDragging: false,
          movedTooFar: false
        };
        bindWindowDragListeners();
      }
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

  const setLayout = (layout) => {
    currentLayout = layout || null;
  };

  const setContext = (nextContext = {}) => {
    if (!nextContext || typeof nextContext !== 'object') return;
    contextOverrides = { ...contextOverrides, ...nextContext };
  };

  const configure = (patch = {}) => {
    if (!patch || typeof patch !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(patch, 'dragThresholdPx')) {
      dragThresholdPx = toPositive(patch.dragThresholdPx, STAFF_DRAG_THRESHOLD_PX);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'tapCancelThresholdPx')) {
      tapCancelThresholdPx = toPositive(patch.tapCancelThresholdPx, STAFF_DRAG_THRESHOLD_PX * 2.5);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'allowDrag')) {
      allowDrag = Boolean(patch.allowDrag);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'autoTransform')) {
      autoTransform = Boolean(patch.autoTransform);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'getLayout')) {
      getLayoutFn = typeof patch.getLayout === 'function' ? patch.getLayout : null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'layout')) {
      currentLayout = patch.layout || null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'context')) {
      setContext(patch.context);
    }
  };

  const detach = () => {
    if (session || bodyStylesLocked) {
      endDrag('detach');
    }
    unbindWindowDragListeners();
    unbindSafetyListeners();
    if (mountEl && typeof mountEl.removeEventListener === 'function') {
      mountEl.removeEventListener('pointerdown', handlePointerDown);
    }
    attached = false;
    mountEl = null;
  };

  const attach = (targetMountEl, attachOptions = {}) => {
    if (!targetMountEl) return false;
    if (mountEl === targetMountEl && attached) {
      configure(attachOptions);
      setCallbacks(attachOptions);
      return true;
    }
    detach();
    configure(attachOptions);
    setCallbacks(attachOptions);
    mountEl = targetMountEl;
    if (typeof mountEl.addEventListener === 'function') {
      mountEl.addEventListener('pointerdown', handlePointerDown);
    }
    bindSafetyListeners();
    attached = true;
    return true;
  };

  const getDragState = () => {
    if (!session || !session.isDragging) {
      return {
        isDragging: false,
        noteIdx: -1,
        barIdx: -1,
        slotIdx: -1,
        startMidi: -1,
        midi: -1,
        startStep: 0,
        step: 0
      };
    }
    return {
      isDragging: true,
      noteIdx: session.noteIdx,
      barIdx: session.barIdx,
      slotIdx: session.slotIdx,
      startMidi: session.startMidi,
      midi: session.currentMidi,
      startStep: session.startStep,
      step: session.currentStep
    };
  };

  const dispose = () => {
    detach();
    currentLayout = null;
    getLayoutFn = null;
    contextOverrides = {};
    Object.keys(callbacks).forEach((key) => {
      callbacks[key] = null;
    });
  };

  return Object.freeze({
    attach,
    detach,
    setLayout,
    setContext,
    setCallbacks,
    configure,
    endDrag,
    cancelDrag: () => endDrag('escape'),
    isAttached: () => attached,
    isDragging: () => Boolean(session && session.isDragging),
    getDragState,
    highlightPlayingNote: (noteIdx, hlOptions) => highlightPlayingNote(mountEl, noteIdx, hlOptions),
    highlightSelectedNote: (noteIdx, hlOptions) => highlightSelectedNote(mountEl, noteIdx, hlOptions),
    highlightActiveChordSlot: (barIdx, slotIdx) => highlightActiveChordSlot(mountEl, barIdx, slotIdx),
    highlightActiveBar: (barIdx) => highlightActiveBar(mountEl, barIdx),
    clearHighlights: () => clearAllStaffHighlights(mountEl),
    dispose
  });
}

export const staffInteraction = createStaffInteraction();

export default createStaffInteraction;
