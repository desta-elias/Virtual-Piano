import { normalizeKeyBinding, resolveActiveKeyMaps } from '../config/keyboard-mapping.js';
import { isEditableElement } from '../utils/helpers.js';

const PREVENT_DEFAULT_CODES = new Set([
  'Quote',
  'Slash',
  'Semicolon',
  'BracketLeft',
  'BracketRight',
]);

export class KeyboardEngine {
  #listenersBound = false;

  constructor(options = {}) {
    this.noteEngine = options.noteEngine;
    this.onMappingUpdated = options.onMappingUpdated || (() => {});
    this.onOctaveStep = options.onOctaveStep || (() => {});
    this.onMomentarySustain = options.onMomentarySustain || (() => {});
    this.isAudioInitialized = options.isAudioInitialized || (() => false);
    this.debug = Boolean(options.debug);

    this.baseOctave = options.baseOctave ?? 4;
    this.slotMapping = { ...(options.keyMapping || {}) };
    this.keyToNote = new Map();
    this.noteToKey = new Map();

    // Map<normalizedBindingCode, activeNoteName>
    this.pressedKeys = new Map();
    this.sustainKeyHeld = false;
    this.suspended = false;

    this.#rebuildMaps();
    this.#bindListeners();
  }

  #isDebugEnabled() {
    return Boolean(this.debug || globalThis.window?.__PIANO_DEBUG__);
  }

  #logDebug(details) {
    if (!this.#isDebugEnabled()) return;
    console.debug('[KeyboardEngine]', {
      ...details,
      audioInitialized: Boolean(this.isAudioInitialized()),
    });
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
    for (const [binding, note] of this.pressedKeys.entries()) {
      this.noteEngine.noteOff(note, `keyboard:${binding}`);
    }
    this.pressedKeys.clear();

    if (this.sustainKeyHeld) {
      this.sustainKeyHeld = false;
      this.onMomentarySustain(false);
    }
  }

  #handleKeyDown = (e) => {
    if (this.suspended) {
      this.#logDebug({
        event: 'keydown',
        code: e.code,
        key: e.key,
        mappedNote: null,
        ignored: true,
        reason: 'suspended',
      });
      return;
    }

    if (e.repeat) return;

    if (e.ctrlKey || e.metaKey || e.altKey) {
      this.#logDebug({
        event: 'keydown',
        code: e.code,
        key: e.key,
        mappedNote: null,
        ignored: true,
        reason: 'modifier-held',
      });
      return;
    }

    if (isEditableElement(e.target)) {
      this.#logDebug({
        event: 'keydown',
        code: e.code,
        key: e.key,
        mappedNote: null,
        ignored: true,
        reason: 'editable-target',
      });
      return;
    }

    // Momentary sustain pedal with Space (skip when focused on modal controls or non-piano buttons)
    if (e.code === 'Space' || e.key === ' ') {
      if (e.target instanceof Element && e.target.closest('.modal-backdrop')) {
        this.#logDebug({
          event: 'keydown',
          code: e.code,
          key: e.key,
          mappedNote: null,
          ignored: true,
          reason: 'modal-space',
        });
        return;
      }
      const targetTag = e.target?.tagName?.toLowerCase();
      if (targetTag !== 'button' || e.target?.classList?.contains('piano-key')) {
        e.preventDefault();
        if (!this.sustainKeyHeld) {
          this.sustainKeyHeld = true;
          this.onMomentarySustain(true);
          this.#logDebug({
            event: 'keydown',
            code: e.code,
            key: e.key,
            mappedNote: null,
            ignored: false,
            action: 'sustain-on',
          });
        }
      }
      return;
    }

    const binding = normalizeKeyBinding(e.code || e.key);
    const note = binding ? this.keyToNote.get(binding) || null : null;

    if (!note) {
      if (e.key === '-' || e.key === '_' || binding === 'Minus' || binding === 'NumpadSubtract') {
        e.preventDefault();
        this.onOctaveStep(-1);
        this.#logDebug({
          event: 'keydown',
          code: e.code,
          key: e.key,
          mappedNote: null,
          ignored: false,
          action: 'octave-down',
        });
        return;
      }

      if (e.key === '=' || e.key === '+' || binding === 'Equal' || binding === 'NumpadAdd') {
        e.preventDefault();
        this.onOctaveStep(1);
        this.#logDebug({
          event: 'keydown',
          code: e.code,
          key: e.key,
          mappedNote: null,
          ignored: false,
          action: 'octave-up',
        });
        return;
      }

      this.#logDebug({
        event: 'keydown',
        code: e.code,
        key: e.key,
        mappedNote: null,
        ignored: true,
        reason: 'unmapped-key',
      });
      return;
    }

    if (this.pressedKeys.has(binding)) return;

    if (PREVENT_DEFAULT_CODES.has(binding)) {
      e.preventDefault();
    }

    this.pressedKeys.set(binding, note);
    this.noteEngine.noteOn(note, `keyboard:${binding}`, 0.85);
    this.#logDebug({
      event: 'keydown',
      code: e.code,
      key: e.key,
      binding,
      mappedNote: note,
      ignored: false,
      action: 'note-on',
    });
  };

  #handleKeyUp = (e) => {
    if ((e.code === 'Space' || e.key === ' ') && this.sustainKeyHeld) {
      this.sustainKeyHeld = false;
      this.onMomentarySustain(false);
      this.#logDebug({
        event: 'keyup',
        code: e.code,
        key: e.key,
        mappedNote: null,
        ignored: false,
        action: 'sustain-off',
      });
      return;
    }

    const binding = normalizeKeyBinding(e.code || e.key);
    if (!binding) return;

    const note = this.pressedKeys.get(binding);
    if (!note) return;

    this.pressedKeys.delete(binding);
    this.noteEngine.noteOff(note, `keyboard:${binding}`);
    this.#logDebug({
      event: 'keyup',
      code: e.code,
      key: e.key,
      binding,
      mappedNote: note,
      ignored: false,
      action: 'note-off',
    });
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
    if (this.#listenersBound) return;
    this.#listenersBound = true;
    window.addEventListener('keydown', this.#handleKeyDown);
    window.addEventListener('keyup', this.#handleKeyUp);
    window.addEventListener('blur', this.#handleFocusLoss);
    document.addEventListener('visibilitychange', this.#handleVisibilityChange);
  }

  destroy() {
    this.releaseAllKeys();
    if (!this.#listenersBound) return;
    this.#listenersBound = false;
    window.removeEventListener('keydown', this.#handleKeyDown);
    window.removeEventListener('keyup', this.#handleKeyUp);
    window.removeEventListener('blur', this.#handleFocusLoss);
    document.removeEventListener('visibilitychange', this.#handleVisibilityChange);
  }
}
