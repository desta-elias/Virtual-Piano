import './styles/main.css';
import './styles/piano.css';
import './styles/controls.css';
import './styles/responsive.css';

import { APP_VERSION, INSTRUMENTS, MAX_OCTAVE, MIN_OCTAVE, getInstrumentById } from './config/settings.js';
import { createElement, qs } from './utils/dom.js';
import { clamp } from './utils/helpers.js';
import { loadSettings, resetStoredSettings, saveSettings } from './utils/storage.js';

import { AudioEngine } from './engine/audio-engine.js';
import { NoteEngine } from './engine/note-engine.js';
import { KeyboardEngine } from './engine/keyboard-engine.js';
import { RecordingEngine } from './engine/recording-engine.js';

import { ToolbarComponent } from './components/toolbar.js';
import { PianoComponent } from './components/piano.js';
import { ControlPanelComponent } from './components/control-panel.js';
import { SettingsPanelComponent } from './components/settings-panel.js';
import { InstrumentLibraryComponent } from './components/instrument-library.js';

class VirtualPianoApp {
  constructor(rootEl) {
    this.rootEl = rootEl;
    this.settings = loadSettings();
    this.momentarySustain = false;
    this.toastTimerId = null;

    this.#buildLayout();
    this.#initEngines();
    this.#initComponents();
    this.#syncInitialView();
  }

  #buildLayout() {
    this.shellEl = createElement('div', { className: 'studio-shell' });
    this.headerMount = createElement('div');
    this.mainEl = createElement('main', { className: 'studio-main' });

    this.footerEl = createElement('footer', { className: 'studio-footer' });
    this.footerEl.innerHTML = `
      <div class="footer-shortcuts">
        <span class="footer-shortcut-item">
          <span class="kbd-hint">A–K</span> White Keys
        </span>
        <span class="footer-shortcut-item">
          <span class="kbd-hint">W E T Y U</span> Black Keys
        </span>
        <span class="footer-shortcut-item">
          <span class="kbd-hint">Space</span> Hold Sustain
        </span>
        <span class="footer-shortcut-item">
          <span class="kbd-hint">− / +</span> Shift Octave
        </span>
      </div>
      <div class="footer-meta">
        <span>88-Key Studio Piano</span>
        <span aria-hidden="true">·</span>
        <span>v${APP_VERSION}</span>
      </div>
    `;

    this.toastEl = createElement('div', {
      className: 'studio-toast',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });
    this.toastEl.hidden = true;

    this.shellEl.append(this.headerMount, this.mainEl, this.footerEl);
    this.rootEl.innerHTML = '';
    this.rootEl.append(this.shellEl, this.toastEl);
  }

  #initEngines() {
    this.audioEngine = new AudioEngine({
      instrument: this.settings.instrument,
      volume: this.settings.volume,
      reverb: this.settings.reverb,
      chorus: this.settings.chorus,
      sustain: this.settings.sustain,
      onStatusChange: (state, msg) => {
        this.piano?.setAudioStatus(state, msg);
      },
      onSustainChange: (note, isSustained) => {
        this.piano?.setKeySustained(note, isSustained);
      },
      onPreviewChange: (instrumentId, isPlaying) => {
        this.instrumentLibrary?.syncPreviewState(instrumentId, isPlaying);
      },
      onError: (err) => {
        this.showToast(err?.message || 'Unable to initialize Web Audio. Click a key to retry.');
      },
    });

    this.noteEngine = new NoteEngine({
      audioEngine: this.audioEngine,
      onVisualNoteChange: (note, isPressed) => {
        this.piano?.setKeyPressed(note, isPressed);
      },
      onRecordNoteOn: (note, velocity) => {
        this.recordingEngine?.recordNoteOn(note, velocity);
      },
      onRecordNoteOff: (note) => {
        this.recordingEngine?.recordNoteOff(note);
      },
    });

    this.recordingEngine = new RecordingEngine({
      audioEngine: this.audioEngine,
      onStateChange: (recState) => {
        this.controlPanel?.syncRecordingState(recState);
      },
      onTimerUpdate: (ms) => {
        this.controlPanel?.updateRecordingTimer(ms);
      },
      onPlaybackNoteOn: (note, velocity, eventId) => {
        this.noteEngine.noteOn(note, eventId ? `playback:${eventId}` : 'playback', velocity);
      },
      onPlaybackNoteOff: (note, eventId) => {
        this.noteEngine.noteOff(note, eventId ? `playback:${eventId}` : 'playback');
      },
      onPlaybackStopAll: () => {
        this.noteEngine.releaseBySourcePrefix('playback');
      },
    });

    this.keyboardEngine = new KeyboardEngine({
      noteEngine: this.noteEngine,
      baseOctave: this.settings.baseOctave,
      keyMapping: this.settings.keyMapping,
      isAudioInitialized: () => Boolean(this.audioEngine?.isStarted && this.audioEngine?.isInitialized),
      onMappingUpdated: (noteToKeyMap) => {
        this.piano?.updateShortcutLabels(noteToKeyMap);
      },
      onOctaveStep: (delta) => this.#setBaseOctave(this.settings.baseOctave + delta),
      onMomentarySustain: (held) => {
        this.momentarySustain = held;
        this.#applyEffectiveSustain();
      },
    });
  }

  #initComponents() {
    this.toolbar = new ToolbarComponent(this.headerMount, {
      onOpenSettings: () => this.settingsPanel.openSettings(),
      onOpenHelp: () => this.settingsPanel.openHelp(),
    });

    this.piano = new PianoComponent(this.mainEl, {
      onNoteStart: (note, sourceId = 'pointer') => this.noteEngine.noteOn(note, sourceId, 0.85),
      onNoteStop: (note, sourceId = 'pointer') => this.noteEngine.noteOff(note, sourceId),
    });

    this.controlPanel = new ControlPanelComponent(this.mainEl, this.settings, {
      onInstrumentChange: (id) => this.#setInstrument(id),
      onStepInstrument: (delta) => this.#stepInstrument(delta),
      onOpenLibrary: () => this.instrumentLibrary.open(),
      onVolumeChange: (val) => this.#setVolume(val),
      onReverbChange: (val) => this.#setReverb(val),
      onChorusChange: (val) => this.#setChorus(val),
      onOctaveStep: (delta) => this.#setBaseOctave(this.settings.baseOctave + delta),
      onSustainToggle: () => this.#toggleSustainLock(),
      onRecordStart: () => {
        this.audioEngine.ensureStarted();
        this.recordingEngine.startRecording();
      },
      onRecordStop: () => {
        this.recordingEngine.stop();
        this.noteEngine.releaseAll();
      },
      onRecordPlayPause: async () => {
        await this.audioEngine.ensureStarted();
        const { state } = this.recordingEngine.getState();
        if (state === 'playing') {
          this.recordingEngine.pause();
        } else if (state === 'paused') {
          this.recordingEngine.resume();
        } else {
          this.recordingEngine.play();
        }
      },
      onRecordClear: () => {
        this.recordingEngine.clear();
        this.showToast('Recording cleared.');
      },
      onExportMidi: () => {
        const res = this.recordingEngine.exportMidi();
        this.showToast(res.message);
      },
      onExportAudio: async () => {
        this.showToast('Rendering recording in real time…');
        const res = await this.recordingEngine.exportAudio();
        this.showToast(res.message);
      },
    });

    this.settingsPanel = new SettingsPanelComponent(this.shellEl, this.settings, {
      onToggleNoteLabels: (val) => {
        this.settings.showNoteLabels = val;
        this.#persistAndSyncDisplay();
      },
      onToggleKeyBindings: (val) => {
        this.settings.showKeyBindings = val;
        this.#persistAndSyncDisplay();
      },
      onCaptureModeChange: (isCapturing) => {
        this.keyboardEngine.setSuspended(isCapturing);
      },
      onModalStateChange: (isOpen) => {
        if (isOpen) {
          this.keyboardEngine.releaseAllKeys();
        }
      },
      onRemapKeySlot: (slotId, nextKey) => {
        const currentMap = { ...this.settings.keyMapping };
        const previousKey = currentMap[slotId];

        // Swap if the key is already assigned to another slot
        for (const [otherSlot, assignedKey] of Object.entries(currentMap)) {
          if (otherSlot !== slotId && assignedKey === nextKey) {
            currentMap[otherSlot] = previousKey;
          }
        }
        currentMap[slotId] = nextKey;

        this.settings.keyMapping = currentMap;
        saveSettings(this.settings);
        this.keyboardEngine.setSlotMapping(currentMap);
        this.settingsPanel.syncSettings(this.settings);
      },
      onResetDefaults: () => {
        this.settings = resetStoredSettings();
        this.momentarySustain = false;
        this.noteEngine.releaseAll();

        this.audioEngine.setVolume(this.settings.volume);
        this.audioEngine.setInstrument(this.settings.instrument);
        this.audioEngine.setReverb(this.settings.reverb);
        this.audioEngine.setChorus(this.settings.chorus);
        this.#applyEffectiveSustain();

        this.keyboardEngine.setBaseOctave(this.settings.baseOctave);
        this.keyboardEngine.setSlotMapping(this.settings.keyMapping);

        this.#syncInstrumentTitle();
        this.piano.applyDisplayPreferences(this.settings);
        this.piano.scrollToOctave(this.settings.baseOctave);
        this.controlPanel.syncSettings(this.settings, this.#getEffectiveSustain());
        this.settingsPanel.syncSettings(this.settings);
        this.instrumentLibrary.syncSelectedInstrument(this.settings.instrument);
        this.showToast('Settings reset to studio defaults.');
      },
    });

    this.instrumentLibrary = new InstrumentLibraryComponent(this.shellEl, this.settings, {
      onSelectInstrument: (id) => this.#setInstrument(id),
      onPreviewInstrument: (id) => this.audioEngine.previewInstrument(id),
      onStopPreview: () => this.audioEngine.stopPreview(),
      onOpenChange: (isOpen) => {
        if (isOpen) {
          this.keyboardEngine.releaseAllKeys();
        }
      },
    });
  }

  #syncInitialView() {
    this.#syncInstrumentTitle();
    this.piano.updateShortcutLabels(this.keyboardEngine.getNoteToKeyMap());
    this.piano.applyDisplayPreferences(this.settings);
    this.controlPanel.syncSettings(this.settings, this.#getEffectiveSustain());
    this.settingsPanel.syncSettings(this.settings);
    this.instrumentLibrary.syncSelectedInstrument(this.settings.instrument);

    requestAnimationFrame(() => {
      this.piano.scrollToOctave(this.settings.baseOctave, 'auto');
    });
  }

  #syncInstrumentTitle() {
    const inst = getInstrumentById(this.settings.instrument);
    this.piano.setInstrumentTitle(inst.label, inst.category);
  }

  #getEffectiveSustain() {
    return Boolean(this.settings.sustain || this.momentarySustain);
  }

  #applyEffectiveSustain() {
    const effective = this.#getEffectiveSustain();
    this.audioEngine.setSustain(effective);
    this.controlPanel?.syncSustainState(effective, this.settings.sustain);
  }

  #setInstrument(id) {
    const resolved = getInstrumentById(id);
    this.settings.instrument = resolved.id;
    saveSettings(this.settings);
    this.noteEngine.releaseAll();
    this.audioEngine.setInstrument(resolved.id);
    this.#syncInstrumentTitle();
    this.controlPanel.syncSettings(this.settings, this.#getEffectiveSustain());
    this.instrumentLibrary?.syncSelectedInstrument(resolved.id);
  }

  #stepInstrument(delta) {
    const currentIndex = INSTRUMENTS.findIndex((item) => item.id === this.settings.instrument);
    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (safeIndex + delta + INSTRUMENTS.length) % INSTRUMENTS.length;
    this.#setInstrument(INSTRUMENTS[nextIndex].id);
  }

  #setVolume(val) {
    this.settings.volume = clamp(val, 0, 1);
    saveSettings(this.settings);
    this.audioEngine.setVolume(this.settings.volume);
  }

  #setReverb(val) {
    this.settings.reverb = clamp(val, 0, 1);
    saveSettings(this.settings);
    this.audioEngine.setReverb(this.settings.reverb);
  }

  #setChorus(val) {
    this.settings.chorus = clamp(val, 0, 1);
    saveSettings(this.settings);
    this.audioEngine.setChorus(this.settings.chorus);
  }

  #setBaseOctave(nextOctave) {
    const clamped = clamp(Math.round(nextOctave), MIN_OCTAVE, MAX_OCTAVE);
    if (clamped === this.settings.baseOctave) return;

    this.settings.baseOctave = clamped;
    saveSettings(this.settings);
    this.keyboardEngine.setBaseOctave(clamped);
    this.controlPanel.syncSettings(this.settings, this.#getEffectiveSustain());
    this.piano.scrollToOctave(clamped, 'smooth');
  }

  #toggleSustainLock() {
    this.settings.sustain = !this.settings.sustain;
    saveSettings(this.settings);
    this.#applyEffectiveSustain();
  }

  #persistAndSyncDisplay() {
    saveSettings(this.settings);
    this.piano.applyDisplayPreferences(this.settings);
    this.settingsPanel.syncSettings(this.settings);
  }

  showToast(message) {
    if (!message) return;
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    if (this.toastTimerId) clearTimeout(this.toastTimerId);
    this.toastTimerId = setTimeout(() => {
      this.toastEl.hidden = true;
    }, 3800);
  }
}

const appRoot = qs('#app');
if (appRoot) {
  new VirtualPianoApp(appRoot);
}
