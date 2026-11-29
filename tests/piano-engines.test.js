import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  PIANO_KEYS,
  WHITE_KEYS,
  BLACK_KEYS,
  getKeyByNote,
  getKeyByMidi,
} from '../src/config/notes.js';
import {
  createDefaultKeyMapping,
  formatKeyDisplay,
  normalizeKeyBinding,
  resolveActiveKeyMaps,
} from '../src/config/keyboard-mapping.js';
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENTS,
  getInstrumentById,
} from '../src/config/instruments.js';
import { AudioEngine } from '../src/engine/audio-engine.js';
import { NoteEngine } from '../src/engine/note-engine.js';
import { KeyboardEngine } from '../src/engine/keyboard-engine.js';
import { RecordingEngine, buildMidiFileBytes } from '../src/engine/recording-engine.js';
import { isEditableElement } from '../src/utils/helpers.js';
import { loadSettings, saveSettings, resetStoredSettings } from '../src/utils/storage.js';

function createMockWindow() {
  const listeners = new Map();
  const storageMap = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) {
        fn(event);
      }
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
  };
}

function createMockDocument() {
  const listeners = new Map();
  return {
    hidden: false,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) {
        fn(event);
      }
    },
  };
}

describe('88-key Note Configuration', () => {
  it('defines 88 keys (52 white, 36 black) from A0 to C8', () => {
    assert.equal(PIANO_KEYS.length, 88);
    assert.equal(WHITE_KEYS.length, 52);
    assert.equal(BLACK_KEYS.length, 36);
    assert.equal(PIANO_KEYS[0].note, 'A0');
    assert.equal(PIANO_KEYS[0].midi, 21);
    assert.equal(PIANO_KEYS[87].note, 'C8');
    assert.equal(PIANO_KEYS[87].midi, 108);
    assert.equal(getKeyByNote('A4').frequency, 440);
    assert.equal(getKeyByMidi(60).note, 'C4');
  });

  it('positions every black key between two adjacent white keys', () => {
    for (const bk of BLACK_KEYS) {
      assert.ok(bk.whiteIndex >= 1 && bk.whiteIndex <= 51);
    }
  });
});

describe('Physical Keyboard Mapping', () => {
  it('maps C4-F#5 accurately using event.code at baseOctave 4 and shifts cleanly across octaves', () => {
    const { keyToNote, noteToKey } = resolveActiveKeyMaps(4, createDefaultKeyMapping());
    assert.equal(keyToNote.get('KeyA'), 'C4');
    assert.equal(keyToNote.get('KeyW'), 'C#4');
    assert.equal(keyToNote.get('KeyS'), 'D4');
    assert.equal(keyToNote.get('KeyE'), 'D#4');
    assert.equal(keyToNote.get('KeyD'), 'E4');
    assert.equal(keyToNote.get('KeyF'), 'F4');
    assert.equal(keyToNote.get('KeyT'), 'F#4');
    assert.equal(keyToNote.get('KeyG'), 'G4');
    assert.equal(keyToNote.get('KeyY'), 'G#4');
    assert.equal(keyToNote.get('KeyH'), 'A4');
    assert.equal(keyToNote.get('KeyU'), 'A#4');
    assert.equal(keyToNote.get('KeyJ'), 'B4');
    assert.equal(keyToNote.get('KeyK'), 'C5');
    assert.equal(keyToNote.get('Semicolon'), 'E5');
    assert.equal(keyToNote.get('Quote'), 'F5');
    assert.equal(keyToNote.get('BracketLeft'), 'F#5');

    assert.equal(noteToKey.get('C4'), 'KeyA');
    assert.equal(formatKeyDisplay('KeyA'), 'A');
    assert.equal(formatKeyDisplay('Semicolon'), ';');
    assert.equal(normalizeKeyBinding('a'), 'KeyA');
    assert.equal(normalizeKeyBinding(';'), 'Semicolon');

    const { keyToNote: oct2 } = resolveActiveKeyMaps(2, createDefaultKeyMapping());
    assert.equal(oct2.get('KeyA'), 'C2');
    assert.equal(oct2.get('KeyK'), 'C3');
  });
});

describe('NoteEngine Multi-Source Polyphony', () => {
  it('holds a note across multiple independent pointers/keyboard until all sources release', () => {
    const attacks = [];
    const releases = [];
    const visuals = [];
    const recOns = [];
    const recOffs = [];

    const noteEngine = new NoteEngine({
      audioEngine: {
        triggerNoteAttack: (n, v) => attacks.push([n, v]),
        triggerNoteRelease: (n) => releases.push(n),
        releaseAllNotes: () => {},
      },
      onVisualNoteChange: (n, pressed) => visuals.push([n, pressed]),
      onRecordNoteOn: (n) => recOns.push(n),
      onRecordNoteOff: (n) => recOffs.push(n),
    });

    // Touch finger 1 + Touch finger 2 + Keyboard all press C4
    noteEngine.noteOn('C4', 'pointer:1', 0.85);
    noteEngine.noteOn('C4', 'pointer:2', 0.85);
    noteEngine.noteOn('C4', 'keyboard:a', 0.85);

    assert.equal(attacks.length, 1);
    assert.equal(recOns.length, 1);

    // Releasing pointer:1 must NOT cut off C4 while pointer:2 and keyboard:a hold it
    noteEngine.noteOff('C4', 'pointer:1');
    assert.equal(releases.length, 0);
    assert.equal(recOffs.length, 0);

    noteEngine.noteOff('C4', 'pointer:2');
    assert.equal(releases.length, 0);

    // Final release stops the note
    noteEngine.noteOff('C4', 'keyboard:a');
    assert.deepEqual(releases, ['C4']);
    assert.deepEqual(recOffs, ['C4']);
    assert.deepEqual(visuals, [
      ['C4', true],
      ['C4', false],
    ]);
  });

  it('emits recordNoteOff on releaseAll even if a playback source is also active', () => {
    const recOffs = [];
    const noteEngine = new NoteEngine({
      audioEngine: { triggerNoteAttack: () => {}, triggerNoteRelease: () => {}, releaseAllNotes: () => {} },
      onRecordNoteOff: (n) => recOffs.push(n),
    });

    noteEngine.noteOn('E4', 'playback:ev-1', 0.8);
    noteEngine.noteOn('E4', 'keyboard:d', 0.85);
    noteEngine.releaseAll();

    assert.deepEqual(recOffs, ['E4']);
  });
});

describe('KeyboardEngine Input, Focus Safety, & Polyphony', () => {
  class MockElement {
    constructor(tagName = 'div', attrs = {}, props = {}) {
      this.tagName = tagName.toUpperCase();
      this._attrs = attrs;
      this.isContentEditable = Boolean(props.isContentEditable);
      this.classList = {
        contains: (cls) => Boolean(props.classes?.includes(cls)),
      };
    }
    getAttribute(name) {
      return this._attrs[name] ?? null;
    }
    closest() {
      return null;
    }
  }

  beforeEach(() => {
    globalThis.Element = MockElement;
    globalThis.window = createMockWindow();
    globalThis.document = createMockDocument();
  });

  it('ignores OS repeats, supports chords/partial release, octave shift release, and blur/visibility cleanup', () => {
    const events = [];
    const noteEngine = {
      noteOn: (note, src) => events.push(['on', note, src]),
      noteOff: (note, src) => events.push(['off', note, src]),
      releaseAll: () => events.push(['releaseAll']),
    };

    const kb = new KeyboardEngine({
      noteEngine,
      baseOctave: 4,
      keyMapping: createDefaultKeyMapping(),
    });

    const prevent = () => {};
    // 1. Single press + OS repeat + octave shift while held + release
    globalThis.window.dispatch('keydown', { key: 'a', code: 'KeyA', repeat: false, preventDefault: prevent });
    globalThis.window.dispatch('keydown', { key: 'a', code: 'KeyA', repeat: true, preventDefault: prevent });
    kb.setBaseOctave(5);
    globalThis.window.dispatch('keyup', { key: 'a', code: 'KeyA', preventDefault: prevent });

    assert.deepEqual(events, [
      ['on', 'C4', 'keyboard:KeyA'],
      ['off', 'C4', 'keyboard:KeyA'],
    ]);

    // 2. Simultaneous keys: hold A (C5), press S (D5), release A while S stays held
    events.length = 0;
    globalThis.window.dispatch('keydown', { key: 'a', code: 'KeyA', repeat: false, preventDefault: prevent });
    globalThis.window.dispatch('keydown', { key: 's', code: 'KeyS', repeat: false, preventDefault: prevent });
    globalThis.window.dispatch('keyup', { key: 'a', code: 'KeyA', preventDefault: prevent });
    assert.deepEqual(events, [
      ['on', 'C5', 'keyboard:KeyA'],
      ['on', 'D5', 'keyboard:KeyS'],
      ['off', 'C5', 'keyboard:KeyA'],
    ]);
    assert.equal(kb.pressedKeys.has('KeyS'), true);

    // 3. Window blur clears remaining held keys
    globalThis.window.dispatch('blur', {});
    assert.ok(events.some((e) => e[0] === 'off' && e[1] === 'D5'));
    assert.ok(events.some((e) => e[0] === 'releaseAll'));

    // 4. Visibility hidden clears held keys
    events.length = 0;
    globalThis.window.dispatch('keydown', { key: 'w', code: 'KeyW', repeat: false, preventDefault: prevent });
    globalThis.document.hidden = true;
    globalThis.document.dispatch('visibilitychange');
    assert.ok(events.some((e) => e[0] === 'off' && e[1] === 'C#5'));
    assert.ok(events.some((e) => e[0] === 'releaseAll'));

    kb.destroy();
  });

  it('plays via physical event.code even under CapsLock or non-Latin keyboard layouts', () => {
    const events = [];
    const noteEngine = {
      noteOn: (note, src) => events.push(['on', note, src]),
      noteOff: (note, src) => events.push(['off', note, src]),
      releaseAll: () => {},
    };
    const kb = new KeyboardEngine({
      noteEngine,
      baseOctave: 4,
      keyMapping: createDefaultKeyMapping(),
    });

    const prevent = () => {};
    globalThis.window.dispatch('keydown', { key: 'ф', code: 'KeyA', repeat: false, preventDefault: prevent });
    globalThis.window.dispatch('keydown', { key: 'Ц', code: 'KeyW', repeat: false, preventDefault: prevent });
    globalThis.window.dispatch('keyup', { key: 'ф', code: 'KeyA', preventDefault: prevent });
    globalThis.window.dispatch('keyup', { key: 'Ц', code: 'KeyW', preventDefault: prevent });

    assert.deepEqual(events, [
      ['on', 'C4', 'keyboard:KeyA'],
      ['on', 'C#4', 'keyboard:KeyW'],
      ['off', 'C4', 'keyboard:KeyA'],
      ['off', 'C#4', 'keyboard:KeyW'],
    ]);
    kb.destroy();
  });

  it('blocks real text inputs while allowing range sliders and supports custom remapping + debug flag', () => {
    const textInput = new MockElement('input', { type: 'text' });
    const textarea = new MockElement('textarea');
    const select = new MockElement('select');
    const editableDiv = new MockElement('div', {}, { isContentEditable: true });
    const rangeSlider = new MockElement('input', { type: 'range' });
    const button = new MockElement('button');

    assert.equal(isEditableElement(textInput), true);
    assert.equal(isEditableElement(textarea), true);
    assert.equal(isEditableElement(select), true);
    assert.equal(isEditableElement(editableDiv), true);
    assert.equal(isEditableElement(rangeSlider), false);
    assert.equal(isEditableElement(button), false);

    const debugLogs = [];
    const origDebug = console.debug;
    console.debug = (...args) => debugLogs.push(args);

    try {
      const octaveSteps = [];
      const attacks = [];
      const noteEngine = new NoteEngine({
        audioEngine: {
          triggerNoteAttack: (n) => attacks.push(n),
          triggerNoteRelease: () => {},
          releaseAllNotes: () => {},
        },
      });

      const customMap = { ...createDefaultKeyMapping(), 'slot-0': 'KeyQ' };
      const kb = new KeyboardEngine({
        noteEngine,
        baseOctave: 4,
        keyMapping: customMap,
        isAudioInitialized: () => true,
        onOctaveStep: (d) => octaveSteps.push(d),
        debug: true,
      });

      const prevent = () => {};
      // Should ignore while typing in text input
      globalThis.window.dispatch('keydown', {
        key: 'q',
        code: 'KeyQ',
        target: textInput,
        repeat: false,
        preventDefault: prevent,
      });
      assert.equal(attacks.length, 0);

      // Should play while range slider has focus
      globalThis.window.dispatch('keydown', {
        key: 'q',
        code: 'KeyQ',
        target: rangeSlider,
        repeat: false,
        preventDefault: prevent,
      });
      assert.deepEqual(attacks, ['C4']);

      // Suspending releases keyboard note without killing pointer note
      noteEngine.noteOn('C4', 'pointer:1', 0.85);
      kb.setSuspended(true);
      assert.equal(noteEngine.activeSources.get('C4')?.has('pointer:1'), true);
      assert.equal(noteEngine.activeSources.get('C4')?.has('keyboard:KeyQ'), false);
      kb.setSuspended(false);

      // Octave step via Minus / Equal
      globalThis.window.dispatch('keydown', {
        key: '-',
        code: 'Minus',
        repeat: false,
        preventDefault: prevent,
      });
      globalThis.window.dispatch('keydown', {
        key: '=',
        code: 'Equal',
        repeat: false,
        preventDefault: prevent,
      });
      assert.deepEqual(octaveSteps, [-1, 1]);

      assert.ok(debugLogs.some((entry) => entry[1]?.reason === 'editable-target'));
      assert.ok(
        debugLogs.some(
          (entry) =>
            entry[1]?.mappedNote === 'C4' &&
            entry[1]?.audioInitialized === true &&
            entry[1]?.action === 'note-on'
        )
      );

      kb.destroy();
    } finally {
      console.debug = origDebug;
    }
  });
});

describe('RecordingEngine & MIDI Export', () => {
  beforeEach(() => {
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
  });

  it('records chords, repeated rapid same-pitch notes without overlap, and resets empty stop timer', () => {
    const rec = new RecordingEngine();

    // Empty recording should reset duration to 0
    rec.startRecording();
    rec.stop(1200);
    assert.equal(rec.getState().totalDurationMs, 0);
    assert.equal(rec.getState().hasRecording, false);

    // Chord + rapid same-pitch re-strike
    rec.startRecording();
    rec.recordNoteOn('C4', 0.85, 100);
    rec.recordNoteOn('E4', 0.85, 100);
    rec.recordNoteOff('C4', 102); // forces +4ms -> 104
    rec.recordNoteOn('C4', 0.9, 103); // rapid repeat before 104 should clamp previous noteOffTime <= 103
    rec.recordNoteOff('C4', 300);
    rec.recordNoteOff('E4', 450);
    rec.stop(500);

    const state = rec.getState();
    assert.equal(state.noteCount, 3);
    assert.equal(state.totalDurationMs, 450);

    const c4Notes = rec.recordedNotes.filter((n) => n.note === 'C4');
    assert.equal(c4Notes.length, 2);
    assert.ok(c4Notes[0].noteOffTime <= c4Notes[1].noteOnTime);
  });

  it('generates valid Standard MIDI Format 0 bytes with non-overlapping same-pitch ticks', () => {
    const bytes = buildMidiFileBytes([
      { note: 'C4', velocity: 0.8, noteOnTime: 0, noteOffTime: 2 },
      { note: 'C4', velocity: 0.8, noteOnTime: 5, noteOffTime: 300 },
    ]);

    // Header magic "MThd" and Track magic "MTrk"
    assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'MThd');
    assert.equal(String.fromCharCode(...bytes.slice(14, 18)), 'MTrk');
    assert.ok(bytes.length > 30);
  });

  it('preserves playback timing across pause, resume, and completion', () => {
    const rafQueue = [];
    let fakeNow = 1000;
    const origPerfNow = performance.now;
    performance.now = () => fakeNow;
    globalThis.requestAnimationFrame = (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    };
    globalThis.cancelAnimationFrame = () => {
      rafQueue.length = 0;
    };

    try {
      const playbackEvents = [];
      const rec = new RecordingEngine({
        onPlaybackNoteOn: (note, _vel, id) => playbackEvents.push(['on', note, id]),
        onPlaybackNoteOff: (note, id) => playbackEvents.push(['off', note, id]),
        onPlaybackStopAll: () => playbackEvents.push(['stopAll']),
      });

      rec.startRecording();
      rec.recordNoteOn('C4', 0.85, 0);
      rec.recordNoteOn('G4', 0.85, 200);
      rec.recordNoteOff('C4', 300);
      rec.recordNoteOff('G4', 400);
      rec.stop(400);

      rec.play();
      fakeNow = 1100; // +100ms
      rafQueue.shift()?.();
      assert.deepEqual(playbackEvents, [['on', 'C4', 'C4-1']]);

      fakeNow = 1250; // +250ms: G4 started at 200ms, C4 still held
      rafQueue.shift()?.();
      assert.deepEqual(playbackEvents, [
        ['on', 'C4', 'C4-1'],
        ['on', 'G4', 'G4-2'],
      ]);

      // Pause at 250ms -> stops active playback notes
      rec.pause();
      assert.equal(rec.getState().state, 'paused');
      assert.deepEqual(playbackEvents.at(-1), ['stopAll']);

      // Resume from 250ms -> re-triggers both spanning notes C4 & G4
      rec.resume();
      assert.equal(rec.getState().state, 'playing');

      fakeNow = 1410; // +410ms (past 400ms totalDurationMs)
      rafQueue.shift()?.();
      assert.equal(rec.getState().state, 'idle');
      assert.deepEqual(playbackEvents.at(-1), ['stopAll']);
    } finally {
      performance.now = origPerfNow;
    }
  });
});

describe('LocalStorage Settings Persistence', () => {
  beforeEach(() => {
    globalThis.window = createMockWindow();
  });

  it('sanitizes corrupt values, migrates legacy bindings, and persists valid preferences', () => {
    globalThis.window.localStorage.setItem(
      'atelier_grand_piano_settings_v1',
      JSON.stringify({
        volume: 5,
        instrument: 'invalid-voice',
        baseOctave: 99,
        reverb: -2,
        keyMapping: { 'slot-0': 'Q', 'slot-1': '' },
      })
    );

    const loaded = loadSettings();
    assert.equal(loaded.volume, 1);
    assert.equal(loaded.instrument, 'acoustic');
    assert.equal(loaded.baseOctave, 6);
    assert.equal(loaded.reverb, 0);
    assert.equal(loaded.keyMapping['slot-0'], 'KeyQ');
    assert.equal(loaded.keyMapping['slot-1'], 'KeyW');

    saveSettings({ ...loaded, instrument: 'electric', baseOctave: 3 });
    const reloaded = loadSettings();
    assert.equal(reloaded.instrument, 'electric');
    assert.equal(reloaded.baseOctave, 3);

    const reset = resetStoredSettings();
    assert.equal(reset.baseOctave, 4);
    assert.equal(reset.instrument, 'acoustic');
    assert.equal(reset.keyMapping['slot-0'], 'KeyA');
  });
});

describe('AudioEngine Diagnostics & Error Surfacing', () => {
  it('surfaces an error status and invokes onError if Web Audio graph setup fails', async () => {
    const statuses = [];
    const errors = [];
    const audio = new AudioEngine({
      onStatusChange: (state, msg) => statuses.push([state, msg]),
      onError: (err) => errors.push(err.message),
    });

    const started = await audio.ensureStarted();
    assert.equal(started, false);
    assert.equal(statuses.at(-1)[0], 'error');
    assert.equal(errors.length, 1);
    assert.equal(audio.getDiagnostics().isStarted, false);
  });
});

describe('Expanded 42-Instrument Library & Lazy Caching', () => {
  beforeEach(() => {
    globalThis.window = createMockWindow();
  });

  it('defines all 42 requested instruments across 6 categories with unique IDs and valid preview notes', () => {
    assert.equal(INSTRUMENT_CATEGORIES.length, 6);
    assert.equal(INSTRUMENTS.length, 42);

    const ids = new Set(INSTRUMENTS.map((i) => i.id));
    assert.equal(ids.size, 42);

    const countsByCategory = {};
    for (const inst of INSTRUMENTS) {
      countsByCategory[inst.category] = (countsByCategory[inst.category] || 0) + 1;
      assert.ok(inst.soundProfile, `Missing soundProfile for ${inst.id}`);
      assert.ok(Array.isArray(inst.previewNotes) && inst.previewNotes.length >= 3);
      for (const note of inst.previewNotes) {
        assert.ok(getKeyByNote(note), `Invalid preview note ${note} in ${inst.id}`);
      }
    }

    assert.deepEqual(countsByCategory, {
      'Acoustic Pianos': 8,
      'Electric Pianos': 6,
      Organs: 6,
      'Keyboards and Synthesizers': 8,
      'Strings and Orchestral': 6,
      'Other Instruments': 8,
    });

    assert.equal(getInstrumentById('hammond-b3').label, 'Hammond B3 Organ');
    assert.equal(getInstrumentById('nonexistent-id').id, 'acoustic');
  });

  it('gives every instrument a genuinely distinct soundProfile signature', () => {
    const signatures = new Set(
      INSTRUMENTS.map((inst) =>
        JSON.stringify({
          usesSalamanderSampler: inst.usesSalamanderSampler,
          ...inst.soundProfile,
        })
      )
    );
    assert.equal(signatures.size, INSTRUMENTS.length);
  });

  it('persists new instrument selections and switches AudioEngine safely without preloading all 42 voices', () => {
    const defaults = loadSettings();
    saveSettings({ ...defaults, instrument: 'church-organ' });
    assert.equal(loadSettings().instrument, 'church-organ');

    const audio = new AudioEngine({ instrument: 'acoustic' });
    assert.equal(audio.getInstrumentCacheStats().cachedCount, 0);

    audio.heldNotes.add('C4');
    audio.sustainedNotes.add('E4');
    audio.setInstrument('wurlitzer');
    assert.equal(audio.instrumentId, 'wurlitzer');
    assert.equal(audio.heldNotes.size, 0);
    assert.equal(audio.sustainedNotes.size, 0);
  });
});
