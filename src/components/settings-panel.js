import {
  DEFAULT_KEY_SLOTS,
  formatKeyDisplay,
  normalizeKeyBinding,
} from '../config/keyboard-mapping.js';
import { createElement } from '../utils/dom.js';

export class SettingsPanelComponent {
  constructor(container, initialSettings, callbacks = {}) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;

    this.listeningSlotId = null;
    this.captureButtons = new Map();
    this.lastFocusedEl = null;
    this.#onGlobalKeyDown = null;

    this.#renderSettingsModal();
    this.#renderHelpModal();
    this.#bindGlobalModalKeys();
    this.syncSettings(this.settings);
  }

  #renderSettingsModal() {
    this.settingsBackdrop = createElement('div', {
      className: 'modal-backdrop',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'settings-modal-title' },
    });
    this.settingsBackdrop.hidden = true;

    const dialog = createElement('div', { className: 'modal-dialog' });

    const header = createElement('div', { className: 'modal-header' });
    const title = createElement('h2', {
      id: 'settings-modal-title',
      className: 'modal-title',
      text: 'Studio Settings & Keyboard Mapping',
    });
    this.settingsCloseBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: 'Close',
      attrs: { type: 'button' },
    });
    this.settingsCloseBtn.addEventListener('click', () => this.closeSettings());
    header.append(title, this.settingsCloseBtn);

    const body = createElement('div', { className: 'modal-body' });

    // Display Preferences Section
    const displaySection = createElement('section', { className: 'modal-section' });
    displaySection.append(
      createElement('h3', { className: 'modal-section-title', text: 'Keyboard Visuals' })
    );

    const noteLabelRow = createElement('div', { className: 'toggle-row' });
    noteLabelRow.innerHTML = `
      <div class="toggle-info">
        <span class="toggle-title">Show All Note Names</span>
        <span class="toggle-desc">Display note labels on every key (C octave anchors always stay visible)</span>
      </div>
    `;
    this.noteLabelsToggle = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      attrs: { type: 'button', 'aria-pressed': 'true' },
    });
    this.noteLabelsToggle.addEventListener('click', () => {
      this.callbacks.onToggleNoteLabels?.(!this.settings.showNoteLabels);
    });
    noteLabelRow.append(this.noteLabelsToggle);

    const keyBindingRow = createElement('div', { className: 'toggle-row' });
    keyBindingRow.innerHTML = `
      <div class="toggle-info">
        <span class="toggle-title">Show Computer Key Caps</span>
        <span class="toggle-desc">Overlay mapped keyboard characters on active octave keys</span>
      </div>
    `;
    this.keyBindingsToggle = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      attrs: { type: 'button', 'aria-pressed': 'true' },
    });
    this.keyBindingsToggle.addEventListener('click', () => {
      this.callbacks.onToggleKeyBindings?.(!this.settings.showKeyBindings);
    });
    keyBindingRow.append(this.keyBindingsToggle);

    displaySection.append(noteLabelRow, keyBindingRow);

    // Key Mapping Section
    const mapSection = createElement('section', { className: 'modal-section' });
    const mapHeader = createElement('div', { className: 'control-label-row' });
    mapHeader.append(
      createElement('h3', { className: 'modal-section-title', text: 'Computer Keyboard Mapping' }),
      (() => {
        const resetMapBtn = createElement('button', {
          className: 'studio-btn studio-btn--icon-sm',
          text: 'Reset All Defaults',
          attrs: { type: 'button' },
        });
        resetMapBtn.addEventListener('click', () => {
          this.#cancelKeyCapture();
          this.callbacks.onResetDefaults?.();
        });
        return resetMapBtn;
      })()
    );

    const mapHint = createElement('p', {
      className: 'toggle-desc',
      text: 'Click any key button and press a new keyboard key to reassign. Press Escape to cancel.',
    });
    mapHint.style.margin = '0';

    const mapGrid = createElement('div', { className: 'key-mapping-grid' });
    for (const slot of DEFAULT_KEY_SLOTS) {
      const item = createElement('div', { className: 'key-map-item' });
      const noteText = createElement('span', {
        className: 'key-map-note',
        text: slot.label,
      });
      const captureBtn = createElement('button', {
        className: 'key-map-capture-btn',
        attrs: { type: 'button', 'data-slot': slot.id },
      });
      captureBtn.addEventListener('click', () => this.#startKeyCapture(slot.id));
      this.captureButtons.set(slot.id, captureBtn);
      item.append(noteText, captureBtn);
      mapGrid.append(item);
    }

    mapSection.append(mapHeader, mapHint, mapGrid);
    body.append(displaySection, mapSection);
    dialog.append(header, body);
    this.settingsBackdrop.append(dialog);
    this.settingsBackdrop.addEventListener('click', (e) => {
      if (e.target === this.settingsBackdrop) {
        this.closeSettings();
      }
    });
    this.container.append(this.settingsBackdrop);
  }

  #renderHelpModal() {
    this.helpBackdrop = createElement('div', {
      className: 'modal-backdrop',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'help-modal-title' },
    });
    this.helpBackdrop.hidden = true;

    const dialog = createElement('div', { className: 'modal-dialog' });
    const header = createElement('div', { className: 'modal-header' });
    const title = createElement('h2', {
      id: 'help-modal-title',
      className: 'modal-title',
      text: 'Playing Guide & Shortcuts',
    });
    this.helpCloseBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: 'Close',
      attrs: { type: 'button' },
    });
    this.helpCloseBtn.addEventListener('click', () => this.closeHelp());
    header.append(title, this.helpCloseBtn);

    const body = createElement('div', { className: 'modal-body' });
    body.innerHTML = `
      <section class="modal-section">
        <h3 class="modal-section-title">Playing the Piano</h3>
        <ul class="help-list">
          <li><strong>Mouse &amp; Touch:</strong> Click or tap any of the 88 keys (A0 to C8). Drag across keys while holding the mouse button or finger for smooth glissando, and use multi-touch on tablets or phones.</li>
          <li><strong>Physical Keyboard:</strong> Use home row keys <span class="kbd-hint">A</span> <span class="kbd-hint">S</span> <span class="kbd-hint">D</span> <span class="kbd-hint">F</span> <span class="kbd-hint">G</span> <span class="kbd-hint">H</span> <span class="kbd-hint">J</span> <span class="kbd-hint">K</span> for white keys and <span class="kbd-hint">W</span> <span class="kbd-hint">E</span> <span class="kbd-hint">T</span> <span class="kbd-hint">Y</span> <span class="kbd-hint">U</span> for black keys.</li>
          <li><strong>Octave Shift:</strong> Press <span class="kbd-hint">-</span> or <span class="kbd-hint">+</span> (or use the Octave stepper) to shift your computer keyboard across octaves 1–6.</li>
          <li><strong>Sustain Pedal:</strong> Hold <span class="kbd-hint">Space</span> for momentary damper sustain, or toggle the Damper Pedal lock button.</li>
        </ul>
      </section>
      <section class="modal-section">
        <h3 class="modal-section-title">Recording &amp; Exporting</h3>
        <ul class="help-list">
          <li><strong>Capture:</strong> Press <strong>Record</strong> and play using mouse, touch, or keyboard. Every note timing and duration is captured accurately.</li>
          <li><strong>MIDI Export:</strong> Exports a Standard MIDI File (<code>.mid</code>) instantly for use in any DAW or notation software.</li>
          <li><strong>Audio Export:</strong> Uses the Web Audio <code>MediaRecorder</code> API to capture the live synthesized output in real time (produces <code>.webm</code> or <code>.ogg</code> in Chromium/Firefox; browsers without WebM MediaRecorder support can export MIDI).</li>
        </ul>
      </section>
    `;

    dialog.append(header, body);
    this.helpBackdrop.append(dialog);
    this.helpBackdrop.addEventListener('click', (e) => {
      if (e.target === this.helpBackdrop) {
        this.closeHelp();
      }
    });
    this.container.append(this.helpBackdrop);
  }

  #startKeyCapture(slotId) {
    this.#cancelKeyCapture();
    this.listeningSlotId = slotId;
    this.callbacks.onCaptureModeChange?.(true);
    const btn = this.captureButtons.get(slotId);
    if (btn) {
      btn.classList.add('is-listening');
      btn.textContent = 'Press…';
    }
  }

  #cancelKeyCapture() {
    if (!this.listeningSlotId) return;
    const prevSlotId = this.listeningSlotId;
    this.listeningSlotId = null;
    this.callbacks.onCaptureModeChange?.(false);
    const btn = this.captureButtons.get(prevSlotId);
    if (btn) {
      btn.classList.remove('is-listening');
      btn.textContent = formatKeyDisplay(this.settings.keyMapping?.[prevSlotId]);
    }
  }

  #onGlobalKeyDown = null;

  #bindGlobalModalKeys() {
    this.#onGlobalKeyDown = (e) => {
      if (this.listeningSlotId) {
        e.preventDefault();
        e.stopPropagation();

        if (e.key === 'Escape') {
          this.#cancelKeyCapture();
          return;
        }

        if (
          ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', ' ', 'Spacebar'].includes(e.key) ||
          e.code === 'Space'
        ) {
          return;
        }

        const nextKey = normalizeKeyBinding(e.code || e.key);
        if (!nextKey) return;

        const targetSlot = this.listeningSlotId;
        this.listeningSlotId = null;
        this.callbacks.onCaptureModeChange?.(false);
        this.callbacks.onRemapKeySlot?.(targetSlot, nextKey);
        return;
      }

      if (e.key === 'Escape') {
        if (!this.settingsBackdrop.hidden) this.closeSettings();
        if (!this.helpBackdrop.hidden) this.closeHelp();
      }
    };

    window.addEventListener('keydown', this.#onGlobalKeyDown);
  }

  openSettings() {
    this.lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.helpBackdrop.hidden = true;
    this.settingsBackdrop.hidden = false;
    this.callbacks.onModalStateChange?.(true);
    this.settingsCloseBtn?.focus();
  }

  closeSettings() {
    this.#cancelKeyCapture();
    const wasOpen = !this.settingsBackdrop.hidden;
    this.settingsBackdrop.hidden = true;
    if (wasOpen) {
      this.callbacks.onModalStateChange?.(false);
      this.lastFocusedEl?.focus?.();
      this.lastFocusedEl = null;
    }
  }

  openHelp() {
    this.lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.#cancelKeyCapture();
    this.settingsBackdrop.hidden = true;
    this.helpBackdrop.hidden = false;
    this.callbacks.onModalStateChange?.(true);
    this.helpCloseBtn?.focus();
  }

  closeHelp() {
    const wasOpen = !this.helpBackdrop.hidden;
    this.helpBackdrop.hidden = true;
    if (wasOpen) {
      this.callbacks.onModalStateChange?.(false);
      this.lastFocusedEl?.focus?.();
      this.lastFocusedEl = null;
    }
  }

  destroy() {
    this.#cancelKeyCapture();
    if (this.#onGlobalKeyDown) {
      window.removeEventListener('keydown', this.#onGlobalKeyDown);
      this.#onGlobalKeyDown = null;
    }
  }

  syncSettings(settings) {
    this.settings = { ...settings };

    this.noteLabelsToggle.textContent = settings.showNoteLabels ? 'Enabled' : 'C Anchors Only';
    this.noteLabelsToggle.classList.toggle('studio-btn--active', settings.showNoteLabels);
    this.noteLabelsToggle.setAttribute('aria-pressed', settings.showNoteLabels ? 'true' : 'false');

    this.keyBindingsToggle.textContent = settings.showKeyBindings ? 'Visible' : 'Hidden';
    this.keyBindingsToggle.classList.toggle('studio-btn--active', settings.showKeyBindings);
    this.keyBindingsToggle.setAttribute('aria-pressed', settings.showKeyBindings ? 'true' : 'false');

    for (const slot of DEFAULT_KEY_SLOTS) {
      const btn = this.captureButtons.get(slot.id);
      if (!btn || this.listeningSlotId === slot.id) continue;
      btn.classList.remove('is-listening');
      btn.textContent = formatKeyDisplay(settings.keyMapping?.[slot.id] ?? slot.defaultKey);
    }
  }
}
