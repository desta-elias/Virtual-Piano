import { normalizeKeyboardKey, resolveActiveKeyMaps } from '../config/keyboard-mapping.js';
import { isEditableElement } from '../utils/helpers.js';

export class KeyboardEngine {
  constructor(options = {}) {
    this.noteEngine = options.noteEngine;
    this.onMappingUpdated = options.onMappingUpdated || (() => {});
    this.onOctaveStep = options.onOctaveStep || (() => {});
    this.onMomentarySustain = options.onMomentarySustain || (() => {});

    this.baseOctave = options.baseOctave ?? 4;
    this.slotMapping = { ...(options.keyMapping || {}) };
    this.keyToNote = new Map();
    this.noteToKey = new Map();

    // Map<normalizedComputerKey, activeNoteName>
    this.pressedKeys = new Map();
    this.sustainKeyHeld = false;
    this.suspended = false;

    this.#rebuildMaps();
    this.#bindListeners();
  }

  #rebuildMaps() {
    const { keyToNote, noteToKey } = resolveActiveKeyMaps(this.baseOctave, this.slotMapping);
    this.keyToNote = keyToNote;
    this.noteToKey = noteToKey;
    this.onMappingUpdated(this.noteToKey);
  }

  setBaseOctave(octave) {
    this.baseOctave = octave;
    this.#rebuildMaps();
  }

  setSlotMapping(slotMapping) {
    this.releaseAllKeys();
    this.slotMapping = { ...slotMapping };
    this.#rebuildMaps();
  }

  setSuspended(isSuspended) {
    this.suspended = Boolean(isSuspended);
    if (this.suspended) {
      this.releaseAllKeys();
    }
  }

  getNoteToKeyMap() {
    return this.noteToKey;
  }

  releaseAllKeys() {
    for (const [compKey, note] of this.pressedKeys.entries()) {
      this.noteEngine.noteOff(note, `keyboard:${compKey}`);
    }
    this.pressedKeys.clear();

    if (this.sustainKeyHeld) {
      this.sustainKeyHeld = false;
      this.onMomentarySustain(false);
    }
  }

  #handleKeyDown = (e) => {
    if (this.suspended) return;
    if (e.repeat) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableElement(e.target)) return;

    // Momentary sustain pedal with Space (only when focus is not on an interactive button)
    if (e.code === 'Space') {
      const targetTag = e.target?.tagName?.toLowerCase();
      if (targetTag !== 'button' || e.target?.classList?.contains('piano-key')) {
        e.preventDefault();
        if (!this.sustainKeyHeld) {
          this.sustainKeyHeld = true;
          this.onMomentarySustain(true);
        }
      }
      return;
    }

    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      this.onOctaveStep(-1);
      return;
    }

    if (e.key === '=' || e.key === '+') {
      e.preventDefault();
      this.onOctaveStep(1);
      return;
    }

    const compKey = normalizeKeyboardKey(e.key);
    if (!compKey || this.pressedKeys.has(compKey)) return;

    const note = this.keyToNote.get(compKey);
    if (!note) return;

    if (compKey === "'" || compKey === '/') {
      e.preventDefault();
    }

    this.pressedKeys.set(compKey, note);
    this.noteEngine.noteOn(note, `keyboard:${compKey}`, 0.85);
  };

  #handleKeyUp = (e) => {
    if (e.code === 'Space' && this.sustainKeyHeld) {
      this.sustainKeyHeld = false;
      this.onMomentarySustain(false);
      return;
    }

    const compKey = normalizeKeyboardKey(e.key);
    if (!compKey) return;

    const note = this.pressedKeys.get(compKey);
    if (!note) return;

    this.pressedKeys.delete(compKey);
    this.noteEngine.noteOff(note, `keyboard:${compKey}`);
  };

  #handleFocusLoss = () => {
    this.releaseAllKeys();
    this.noteEngine.releaseAll();
  };

  #handleVisibilityChange = () => {
    if (document.hidden) {
      this.#handleFocusLoss();
    }
  };

  #bindListeners() {
    window.addEventListener('keydown', this.#handleKeyDown);
    window.addEventListener('keyup', this.#handleKeyUp);
    window.addEventListener('blur', this.#handleFocusLoss);
    document.addEventListener('visibilitychange', this.#handleVisibilityChange);
  }

  destroy() {
    this.releaseAllKeys();
    window.removeEventListener('keydown', this.#handleKeyDown);
    window.removeEventListener('keyup', this.#handleKeyUp);
    window.removeEventListener('blur', this.#handleFocusLoss);
    document.removeEventListener('visibilitychange', this.#handleVisibilityChange);
  }
}
