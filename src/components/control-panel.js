import { INSTRUMENTS, MAX_OCTAVE, MIN_OCTAVE } from '../config/settings.js';
import { createElement } from '../utils/dom.js';
import { formatDuration } from '../utils/helpers.js';

export class ControlPanelComponent {
  constructor(container, initialSettings, callbacks = {}) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;

    this.instrumentButtons = new Map();
    this.#render();
    this.syncSettings(this.settings);
    this.syncRecordingState({
      state: 'idle',
      noteCount: 0,
      totalDurationMs: 0,
      hasRecording: false,
    });
  }

  #render() {
    this.deckEl = createElement('section', {
      className: 'studio-deck',
      attrs: { 'aria-label': 'Piano controls and recorder' },
    });

    // Left Panel: Instrument, Volume, Octave, Sustain, Effects
    const controlsPanel = createElement('div', { className: 'deck-panel' });
    const controlsHeader = createElement('div', { className: 'deck-panel-header' });
    controlsHeader.innerHTML = `
      <h2 class="deck-panel-title">Tone &amp; Controls</h2>
      <span class="deck-panel-subtitle">Real-time studio shaping</span>
    `;

    const grid = createElement('div', { className: 'controls-grid' });

    // Instrument selector
    const instBlock = createElement('div', { className: 'control-block control-block--full' });
    const instLabelRow = createElement('div', { className: 'control-label-row' });
    const instLabel = createElement('span', { className: 'control-label', text: 'Instrument' });
    this.instDescEl = createElement('span', { className: 'deck-panel-subtitle' });
    instLabelRow.append(instLabel, this.instDescEl);

    const instGroup = createElement('div', {
      className: 'segmented-group',
      attrs: { role: 'radiogroup', 'aria-label': 'Instrument voice' },
    });

    for (const inst of INSTRUMENTS) {
      const btn = createElement('button', {
        className: 'segmented-btn',
        text: inst.label,
        attrs: {
          type: 'button',
          role: 'radio',
          'aria-checked': 'false',
          'data-instrument': inst.id,
        },
      });
      btn.addEventListener('click', () => {
        this.callbacks.onInstrumentChange?.(inst.id);
      });
      this.instrumentButtons.set(inst.id, btn);
      instGroup.append(btn);
    }
    instBlock.append(instLabelRow, instGroup);

    // Master Volume
    const volBlock = createElement('div', { className: 'control-block' });
    const volLabelRow = createElement('div', { className: 'control-label-row' });
    const volLabel = createElement('label', {
      className: 'control-label',
      text: 'Master Volume',
      attrs: { for: 'ctrl-volume' },
    });
    this.volValueEl = createElement('span', { className: 'control-value tabular-nums', text: '80%' });
    volLabelRow.append(volLabel, this.volValueEl);

    this.volSlider = createElement('input', {
      className: 'studio-slider',
      attrs: {
        id: 'ctrl-volume',
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
      },
    });
    this.volSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      this.volValueEl.textContent = `${Math.round(val * 100)}%`;
      this.callbacks.onVolumeChange?.(val);
    });
    volBlock.append(volLabelRow, this.volSlider);

    // Keyboard Octave Stepper
    const octBlock = createElement('div', { className: 'control-block' });
    const octLabelRow = createElement('div', { className: 'control-label-row' });
    const octLabel = createElement('span', { className: 'control-label', text: 'Keyboard Octave' });
    this.octRangeEl = createElement('span', { className: 'control-value tabular-nums', text: 'C4 – F#5' });
    octLabelRow.append(octLabel, this.octRangeEl);

    const octStepper = createElement('div', { className: 'octave-stepper' });
    this.octDownBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: '− Oct',
      attrs: { type: 'button', 'aria-label': 'Lower keyboard octave' },
    });
    this.octReadoutEl = createElement('span', {
      className: 'octave-stepper-readout tabular-nums',
      text: 'Oct 4',
    });
    this.octUpBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: '+ Oct',
      attrs: { type: 'button', 'aria-label': 'Raise keyboard octave' },
    });

    this.octDownBtn.addEventListener('click', () => this.callbacks.onOctaveStep?.(-1));
    this.octUpBtn.addEventListener('click', () => this.callbacks.onOctaveStep?.(1));
    octStepper.append(this.octDownBtn, this.octReadoutEl, this.octUpBtn);
    octBlock.append(octLabelRow, octStepper);

    // Reverb
    const revBlock = createElement('div', { className: 'control-block' });
    const revLabelRow = createElement('div', { className: 'control-label-row' });
    const revLabel = createElement('label', {
      className: 'control-label',
      text: 'Hall Reverb',
      attrs: { for: 'ctrl-reverb' },
    });
    this.revValueEl = createElement('span', { className: 'control-value tabular-nums', text: '22%' });
    revLabelRow.append(revLabel, this.revValueEl);

    this.revSlider = createElement('input', {
      className: 'studio-slider',
      attrs: {
        id: 'ctrl-reverb',
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
      },
    });
    this.revSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      this.revValueEl.textContent = `${Math.round(val * 100)}%`;
      this.callbacks.onReverbChange?.(val);
    });
    revBlock.append(revLabelRow, this.revSlider);

    // Chorus
    const choBlock = createElement('div', { className: 'control-block' });
    const choLabelRow = createElement('div', { className: 'control-label-row' });
    const choLabel = createElement('label', {
      className: 'control-label',
      text: 'Stereo Chorus',
      attrs: { for: 'ctrl-chorus' },
    });
    this.choValueEl = createElement('span', { className: 'control-value tabular-nums', text: '10%' });
    choLabelRow.append(choLabel, this.choValueEl);

    this.choSlider = createElement('input', {
      className: 'studio-slider',
      attrs: {
        id: 'ctrl-chorus',
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
      },
    });
    this.choSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      this.choValueEl.textContent = `${Math.round(val * 100)}%`;
      this.callbacks.onChorusChange?.(val);
    });
    choBlock.append(choLabelRow, this.choSlider);

    // Sustain Pedal
    const sustainBlock = createElement('div', { className: 'control-block control-block--full' });
    const sustainLabelRow = createElement('div', { className: 'control-label-row' });
    sustainLabelRow.innerHTML = `
      <span class="control-label">Sustain Pedal</span>
      <span class="deck-panel-subtitle">Hold Spacebar or toggle lock</span>
    `;

    this.sustainBtn = createElement('button', {
      className: 'studio-btn sustain-toggle-btn',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    this.sustainLabelText = createElement('span', { text: 'Damper Pedal' });
    this.sustainStateText = createElement('span', {
      className: 'sustain-state-text',
      text: 'OFF',
    });
    this.sustainBtn.append(this.sustainLabelText, this.sustainStateText);
    this.sustainBtn.addEventListener('click', () => {
      this.callbacks.onSustainToggle?.();
    });
    sustainBlock.append(sustainLabelRow, this.sustainBtn);

    grid.append(instBlock, volBlock, octBlock, revBlock, choBlock, sustainBlock);
    controlsPanel.append(controlsHeader, grid);

    // Right Panel: Recording & Export
    const recPanel = createElement('div', { className: 'deck-panel' });
    const recHeader = createElement('div', { className: 'deck-panel-header' });
    recHeader.innerHTML = `
      <h2 class="deck-panel-title">Performance Recorder</h2>
      <span class="deck-panel-subtitle">Capture &amp; Export</span>
    `;

    const statusBar = createElement('div', { className: 'recording-status-bar' });
    this.recStatusEl = createElement('span', {
      className: 'recording-status-text',
      text: 'Ready to record',
      attrs: { 'aria-live': 'polite' },
    });
    this.recTimerEl = createElement('span', {
      className: 'recording-timer tabular-nums',
      text: '00:00.0',
    });
    statusBar.append(this.recStatusEl, this.recTimerEl);

    const transport = createElement('div', { className: 'recording-transport' });

    this.recordBtn = createElement('button', {
      className: 'studio-btn studio-btn--record',
      text: 'Record',
      attrs: { type: 'button' },
    });
    this.stopBtn = createElement('button', {
      className: 'studio-btn',
      text: 'Stop',
      attrs: { type: 'button' },
    });
    this.playBtn = createElement('button', {
      className: 'studio-btn studio-btn--primary',
      text: 'Play',
      attrs: { type: 'button' },
    });
    this.clearBtn = createElement('button', {
      className: 'studio-btn',
      text: 'Clear',
      attrs: { type: 'button' },
    });

    this.recordBtn.addEventListener('click', () => this.callbacks.onRecordStart?.());
    this.stopBtn.addEventListener('click', () => this.callbacks.onRecordStop?.());
    this.playBtn.addEventListener('click', () => this.callbacks.onRecordPlayPause?.());
    this.clearBtn.addEventListener('click', () => this.callbacks.onRecordClear?.());

    transport.append(this.recordBtn, this.stopBtn, this.playBtn, this.clearBtn);

    const exportRow = createElement('div', { className: 'recording-export-row' });
    this.recNotesMetaEl = createElement('span', {
      className: 'recording-note-meta tabular-nums',
      text: '0 notes captured',
    });

    const exportActions = createElement('div', { className: 'recording-export-actions' });
    this.exportMidiBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: 'Export MIDI',
      attrs: { type: 'button', title: 'Download Standard MIDI (.mid) file' },
    });
    this.exportAudioBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: 'Export Audio',
      attrs: {
        type: 'button',
        title: 'Render performance in real-time via Web Audio MediaRecorder',
      },
    });

    this.exportMidiBtn.addEventListener('click', () => this.callbacks.onExportMidi?.());
    this.exportAudioBtn.addEventListener('click', () => this.callbacks.onExportAudio?.());

    exportActions.append(this.exportMidiBtn, this.exportAudioBtn);
    exportRow.append(this.recNotesMetaEl, exportActions);

    const exportHint = createElement('p', {
      className: 'recording-note-meta',
      text: 'MIDI exports instantly (.mid). Audio export captures real-time Web Audio output (WebM/Ogg in Chromium & Firefox).',
    });
    exportHint.style.margin = '0';

    recPanel.append(recHeader, statusBar, transport, exportRow, exportHint);

    this.deckEl.append(controlsPanel, recPanel);
    this.container.append(this.deckEl);
  }

  syncSettings(settings, effectiveSustain = settings.sustain) {
    this.settings = { ...settings };

    // Instrument
    for (const [id, btn] of this.instrumentButtons.entries()) {
      const isSelected = id === settings.instrument;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    }
    const instMeta = INSTRUMENTS.find((item) => item.id === settings.instrument);
    this.instDescEl.textContent = instMeta ? instMeta.description : '';

    // Sliders
    const volPct = Math.round(settings.volume * 100);
    this.volSlider.value = String(volPct);
    this.volValueEl.textContent = `${volPct}%`;

    const revPct = Math.round(settings.reverb * 100);
    this.revSlider.value = String(revPct);
    this.revValueEl.textContent = `${revPct}%`;

    const choPct = Math.round(settings.chorus * 100);
    this.choSlider.value = String(choPct);
    this.choValueEl.textContent = `${choPct}%`;

    // Octave
    this.octReadoutEl.textContent = `Oct ${settings.baseOctave}`;
    this.octRangeEl.textContent = `C${settings.baseOctave} – F#${settings.baseOctave + 1}`;
    this.octDownBtn.disabled = settings.baseOctave <= MIN_OCTAVE;
    this.octUpBtn.disabled = settings.baseOctave >= MAX_OCTAVE;

    // Sustain
    this.syncSustainState(effectiveSustain, settings.sustain);
  }

  syncSustainState(effectiveSustain, lockedSustain) {
    this.sustainBtn.classList.toggle('studio-btn--active', effectiveSustain);
    this.sustainBtn.setAttribute('aria-pressed', lockedSustain ? 'true' : 'false');
    if (effectiveSustain) {
      this.sustainStateText.textContent = lockedSustain ? 'LOCKED ON' : 'HELD (SPACE)';
    } else {
      this.sustainStateText.textContent = 'OFF';
    }
  }

  syncRecordingState({ state, noteCount, totalDurationMs, hasRecording }) {
    this.recStatusEl.className = 'recording-status-text';

    if (state === 'recording') {
      this.recStatusEl.classList.add('is-recording');
      this.recStatusEl.textContent = 'Recording performance…';
    } else if (state === 'playing') {
      this.recStatusEl.classList.add('is-playing');
      this.recStatusEl.textContent = 'Playing recording';
    } else if (state === 'paused') {
      this.recStatusEl.textContent = 'Playback paused';
    } else if (state === 'rendering') {
      this.recStatusEl.classList.add('is-playing');
      this.recStatusEl.textContent = 'Rendering audio…';
    } else {
      this.recStatusEl.textContent = hasRecording ? 'Take ready' : 'Ready to record';
    }

    this.recordBtn.classList.toggle('is-recording', state === 'recording');
    this.recordBtn.disabled = state === 'recording' || state === 'rendering';
    this.stopBtn.disabled = state === 'idle';
    this.playBtn.disabled = !hasRecording || state === 'recording' || state === 'rendering';
    this.clearBtn.disabled = (!hasRecording && state === 'idle') || state === 'rendering';
    this.exportMidiBtn.disabled = !hasRecording || state === 'recording' || state === 'rendering';
    this.exportAudioBtn.disabled = !hasRecording || state === 'recording' || state === 'rendering';

    if (state === 'playing') {
      this.playBtn.textContent = 'Pause';
    } else if (state === 'paused') {
      this.playBtn.textContent = 'Resume';
    } else {
      this.playBtn.textContent = 'Play';
    }

    const durationLabel = totalDurationMs > 0 ? ` · ${formatDuration(totalDurationMs)}` : '';
    this.recNotesMetaEl.textContent = `${noteCount} ${noteCount === 1 ? 'note' : 'notes'} captured${durationLabel}`;
  }

  updateRecordingTimer(ms) {
    this.recTimerEl.textContent = formatDuration(ms);
  }
}
