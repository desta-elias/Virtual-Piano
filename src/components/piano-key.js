import { formatKeyDisplay } from '../config/keyboard-mapping.js';
import { createElement } from '../utils/dom.js';

export class PianoKeyComponent {
  constructor(keyData) {
    this.keyData = keyData;
    this.element = this.#buildElement();
    this.shortcutEl = this.element.querySelector('.key-shortcut-cap');
  }

  #buildElement() {
    const { note, pitchClass, midi, isBlack, whiteIndex } = this.keyData;

    const btn = createElement('button', {
      className: `piano-key ${isBlack ? 'piano-key--black' : 'piano-key--white'}`,
      attrs: {
        type: 'button',
        'data-note': note,
        'data-midi': midi,
        'data-pitch': pitchClass,
        'data-black': isBlack ? 'true' : 'false',
        'aria-label': `Piano key ${note}`,
        'aria-pressed': 'false',
        tabindex: '-1',
      },
    });

    btn.style.setProperty('--white-index', String(whiteIndex));

    const shortcutCap = createElement('span', {
      className: 'key-shortcut-cap',
      attrs: { 'aria-hidden': 'true' },
    });
    shortcutCap.hidden = true;

    const noteLabel = createElement('span', {
      className: 'key-note-label',
      text: note,
      attrs: {
        'data-octave-anchor': pitchClass === 'C' ? 'true' : 'false',
        'aria-hidden': 'true',
      },
    });

    btn.append(shortcutCap, noteLabel);
    return btn;
  }

  setPressed(isPressed) {
    this.element.classList.toggle('is-pressed', isPressed);
    this.element.setAttribute('aria-pressed', isPressed ? 'true' : 'false');
  }

  setSustained(isSustained) {
    this.element.classList.toggle('is-sustained', isSustained);
  }

  setShortcutKey(computerKey) {
    if (!computerKey) {
      this.shortcutEl.textContent = '';
      this.shortcutEl.hidden = true;
      return;
    }
    this.shortcutEl.textContent = formatKeyDisplay(computerKey);
    this.shortcutEl.hidden = false;
  }
}
