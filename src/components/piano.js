import { PIANO_KEYS } from '../config/notes.js';
import { createElement } from '../utils/dom.js';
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
    this.activePointers = new Map();
    this.activeKeysDisplay = new Set();

    this.#render();
    this.#bindPointerEvents();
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
    metaLine.innerHTML = `
      <span>88 Keys</span>
      <span class="piano-meta-sep" aria-hidden="true">·</span>
      <span>A0 – C8</span>
      <span class="piano-meta-sep" aria-hidden="true">·</span>
    `;
    this.audioStatusEl = createElement('span', {
      className: 'audio-status-readout',
      text: 'Click any key to enable audio',
    });
    metaLine.append(this.audioStatusEl);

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
      btn.addEventListener('click', () => {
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

  #bindPointerEvents() {
    this.keybedEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const note = this.#findNoteFromEventTarget(e.target);
      if (!note) return;

      e.preventDefault();
      this.activePointers.set(e.pointerId, note);
      this.onNoteStart(note, 'pointer');
    });

    this.keybedEl.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        const prevNote = this.activePointers.get(e.pointerId);
        this.activePointers.delete(e.pointerId);
        if (prevNote) this.onNoteStop(prevNote, 'pointer');
        return;
      }

      const hoveredEl = document.elementFromPoint(e.clientX, e.clientY);
      const nextNote = this.#findNoteFromEventTarget(hoveredEl);
      const prevNote = this.activePointers.get(e.pointerId);

      if (nextNote && nextNote !== prevNote) {
        this.activePointers.set(e.pointerId, nextNote);
        if (prevNote) this.onNoteStop(prevNote, 'pointer');
        this.onNoteStart(nextNote, 'pointer');
      }
    });

    const releasePointer = (e) => {
      const note = this.activePointers.get(e.pointerId);
      if (!note) return;
      this.activePointers.delete(e.pointerId);
      this.onNoteStop(note, 'pointer');
    };

    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
  }

  setInstrumentTitle(label) {
    this.instrumentTitleEl.textContent = label;
  }

  setAudioStatus(state, message) {
    this.audioStatusEl.className = 'audio-status-readout';
    if (state === 'ready') this.audioStatusEl.classList.add('is-ready');
    if (state === 'loading') this.audioStatusEl.classList.add('is-loading');
    if (state === 'fallback') this.audioStatusEl.classList.add('is-fallback');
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
