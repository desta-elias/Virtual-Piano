import { PIANO_KEYS } from '../config/notes.js';
import { createElement } from '../utils/dom.js';
import { debounce, isEditableElement } from '../utils/helpers.js';
import { PianoKeyComponent } from './piano-key.js';

const OCTAVE_RANGES = [
  { id: 'low', label: 'A0–B2', anchorNote: 'C2' },
  { id: 'mid-low', label: 'C3–B3', anchorNote: 'C3' },
  { id: 'center', label: 'C4–B5', anchorNote: 'C4' },
  { id: 'high', label: 'C6–C8', anchorNote: 'C6' },
];

export class PianoComponent {
  constructor(container, options = {}) {
    this.container = container;
    this.onNoteStart = options.onNoteStart || (() => {});
    this.onNoteStop = options.onNoteStop || (() => {});
    this.keyComponents = new Map();
    this.activePointers = new Map(); // Map<pointerId, noteName | null>
    this.activeKeysDisplay = new Set();

    this.#render();
    this.#bindPointerEvents();
    this.#bindScrollSync();
  }

  #render() {
    this.rootEl = createElement('section', {
      className: 'piano-console',
      attrs: { 'aria-label': '88-key virtual piano keyboard' },
    });

    const stageHeader = createElement('div', { className: 'piano-stage-header' });

    const titleGroup = createElement('div', { className: 'piano-title-group' });
    this.instrumentTitleEl = createElement('h2', {
      className: 'piano-instrument-title',
      text: 'Acoustic Grand Piano',
    });

    const metaLine = createElement('div', { className: 'piano-meta-line' });
    this.instrumentCategoryEl = createElement('span', {
      text: 'Acoustic Pianos',
    });
    const sep0 = createElement('span', {
      className: 'piano-meta-sep',
      text: '·',
      attrs: { 'aria-hidden': 'true' },
    });
    const keysSpan = createElement('span', { text: '88 Keys' });
    const sep1 = createElement('span', {
      className: 'piano-meta-sep',
      text: '·',
      attrs: { 'aria-hidden': 'true' },
    });
    const rangeSpan = createElement('span', { text: 'A0 – C8' });
    const sep2 = createElement('span', {
      className: 'piano-meta-sep',
      text: '·',
      attrs: { 'aria-hidden': 'true' },
    });
    this.audioStatusEl = createElement('span', {
      className: 'audio-status-readout',
      text: 'Click any key to enable audio',
    });
    metaLine.append(
      this.instrumentCategoryEl,
      sep0,
      keysSpan,
      sep1,
      rangeSpan,
      sep2,
      this.audioStatusEl
    );

    titleGroup.append(this.instrumentTitleEl, metaLine);

    const navBar = createElement('div', { className: 'piano-nav-bar' });
    this.activeNoteEl = createElement('span', {
      className: 'active-note-readout tabular-nums',
      text: 'Note: —',
      attrs: { 'aria-live': 'polite' },
    });

    const jumpGroup = createElement('div', {
      className: 'octave-jump-group',
      attrs: { role: 'group', 'aria-label': 'Jump to keyboard range' },
    });

    this.jumpButtons = [];
    for (const range of OCTAVE_RANGES) {
      const btn = createElement('button', {
        className: `octave-jump-btn ${range.id === 'center' ? 'is-active' : ''}`,
        text: range.label,
        attrs: { type: 'button', 'data-anchor': range.anchorNote, 'data-range': range.id },
      });
      btn.addEventListener('click', (e) => {
        if (e.detail > 0) btn.blur();
        this.scrollToNote(range.anchorNote);
        this.#setActiveJumpButton(range.id);
      });
      this.jumpButtons.push(btn);
      jumpGroup.append(btn);
    }

    navBar.append(this.activeNoteEl, jumpGroup);
    stageHeader.append(titleGroup, navBar);

    const feltRail = createElement('div', {
      className: 'piano-felt-rail',
      attrs: { 'aria-hidden': 'true' },
    });

    this.viewportEl = createElement('div', {
      className: 'piano-viewport',
      attrs: { role: 'application', 'aria-label': 'Scrollable piano keybed' },
    });

    this.keybedEl = createElement('div', { className: 'piano-keybed' });

    for (const keyData of PIANO_KEYS) {
      const keyComp = new PianoKeyComponent(keyData);
      this.keyComponents.set(keyData.note, keyComp);
      this.keybedEl.append(keyComp.element);
    }

    this.viewportEl.append(this.keybedEl);
    this.rootEl.append(stageHeader, feltRail, this.viewportEl);
    this.container.append(this.rootEl);
  }

  #setActiveJumpButton(rangeId) {
    for (const btn of this.jumpButtons) {
      btn.classList.toggle('is-active', btn.dataset.range === rangeId);
    }
  }

  #findNoteFromEventTarget(target) {
    if (!target || !(target instanceof Element)) return null;
    const keyEl = target.closest('.piano-key');
    return keyEl ? keyEl.dataset.note : null;
  }

  #pointerSourceId(pointerId) {
    return `pointer:${pointerId}`;
  }

  #bindPointerEvents() {
    this.keybedEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const note = this.#findNoteFromEventTarget(e.target);
      if (!note) return;

      e.preventDefault();
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body &&
        !isEditableElement(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      const sourceId = this.#pointerSourceId(e.pointerId);
      const prevNote = this.activePointers.get(e.pointerId);
      if (prevNote && prevNote !== note) {
        this.onNoteStop(prevNote, sourceId);
      }

      this.activePointers.set(e.pointerId, note);
      this.onNoteStart(note, sourceId);
    });

    this.keybedEl.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const sourceId = this.#pointerSourceId(e.pointerId);

      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        const prevNote = this.activePointers.get(e.pointerId);
        this.activePointers.delete(e.pointerId);
        if (prevNote) this.onNoteStop(prevNote, sourceId);
        return;
      }

      const hoveredEl = document.elementFromPoint(e.clientX, e.clientY);
      const nextNote = this.#findNoteFromEventTarget(hoveredEl);
      const prevNote = this.activePointers.get(e.pointerId);

      if (nextNote !== prevNote) {
        this.activePointers.set(e.pointerId, nextNote || null);
        if (prevNote) this.onNoteStop(prevNote, sourceId);
        if (nextNote) this.onNoteStart(nextNote, sourceId);
      }
    });

    this.#onWindowPointerEnd = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const note = this.activePointers.get(e.pointerId);
      this.activePointers.delete(e.pointerId);
      if (note) {
        this.onNoteStop(note, this.#pointerSourceId(e.pointerId));
      }
    };

    window.addEventListener('pointerup', this.#onWindowPointerEnd);
    window.addEventListener('pointercancel', this.#onWindowPointerEnd);
  }

  #onWindowPointerEnd = null;
  #onViewportScroll = null;

  #bindScrollSync() {
    this.#onViewportScroll = debounce(() => {
      if (!this.viewportEl) return;
      const viewportCenter = this.viewportEl.scrollLeft + this.viewportEl.clientWidth * 0.35;
      let closestId = 'center';
      let closestDist = Infinity;

      for (const range of OCTAVE_RANGES) {
        const keyComp = this.keyComponents.get(range.anchorNote);
        if (!keyComp) continue;
        const dist = Math.abs(keyComp.element.offsetLeft - viewportCenter);
        if (dist < closestDist) {
          closestDist = dist;
          closestId = range.id;
        }
      }
      this.#setActiveJumpButton(closestId);
    }, 90);

    this.viewportEl.addEventListener('scroll', this.#onViewportScroll, { passive: true });
  }

  destroy() {
    if (this.#onWindowPointerEnd) {
      window.removeEventListener('pointerup', this.#onWindowPointerEnd);
      window.removeEventListener('pointercancel', this.#onWindowPointerEnd);
      this.#onWindowPointerEnd = null;
    }
    if (this.#onViewportScroll && this.viewportEl) {
      this.viewportEl.removeEventListener('scroll', this.#onViewportScroll);
      this.#onViewportScroll = null;
    }
    this.clearAllVisualStates();
  }

  setInstrumentTitle(label, category) {
    this.instrumentTitleEl.textContent = label;
    if (category && this.instrumentCategoryEl) {
      this.instrumentCategoryEl.textContent = category;
    }
  }

  setAudioStatus(state, message) {
    this.audioStatusEl.className = 'audio-status-readout';
    if (state === 'ready') this.audioStatusEl.classList.add('is-ready');
    if (state === 'loading') this.audioStatusEl.classList.add('is-loading');
    if (state === 'fallback') this.audioStatusEl.classList.add('is-fallback');
    if (state === 'error') this.audioStatusEl.classList.add('is-error');
    this.audioStatusEl.textContent = message;
  }

  setKeyPressed(note, isPressed) {
    const keyComp = this.keyComponents.get(note);
    if (!keyComp) return;
    keyComp.setPressed(isPressed);

    if (isPressed) {
      this.activeKeysDisplay.add(note);
    } else {
      this.activeKeysDisplay.delete(note);
    }

    if (this.activeKeysDisplay.size === 0) {
      this.activeNoteEl.textContent = 'Note: —';
    } else {
      const notesList = Array.from(this.activeKeysDisplay).slice(-4).join(' ');
      this.activeNoteEl.textContent = `Note: ${notesList}`;
    }
  }

  setKeySustained(note, isSustained) {
    const keyComp = this.keyComponents.get(note);
    if (keyComp) {
      keyComp.setSustained(isSustained);
    }
  }

  clearAllVisualStates() {
    this.activePointers.clear();
    this.activeKeysDisplay.clear();
    this.activeNoteEl.textContent = 'Note: —';
    for (const keyComp of this.keyComponents.values()) {
      keyComp.setPressed(false);
      keyComp.setSustained(false);
    }
  }

  updateShortcutLabels(noteToKeyMap) {
    for (const [note, keyComp] of this.keyComponents.entries()) {
      keyComp.setShortcutKey(noteToKeyMap.get(note) || null);
    }
  }

  applyDisplayPreferences({ showNoteLabels, showKeyBindings }) {
    this.keybedEl.classList.toggle('hide-note-labels', !showNoteLabels);
    this.keybedEl.classList.toggle('hide-key-bindings', !showKeyBindings);
  }

  scrollToNote(noteName, behavior = 'smooth') {
    const keyComp = this.keyComponents.get(noteName);
    if (!keyComp || !this.viewportEl) return;

    const viewportWidth = this.viewportEl.clientWidth;
    const keyLeft = keyComp.element.offsetLeft;
    const targetScrollLeft = Math.max(0, keyLeft - viewportWidth * 0.25);

    this.viewportEl.scrollTo({
      left: targetScrollLeft,
      behavior,
    });
  }

  scrollToOctave(octave, behavior = 'smooth') {
    const targetNote = `C${Math.min(7, Math.max(1, octave))}`;
    this.scrollToNote(targetNote, behavior);
  }
}
