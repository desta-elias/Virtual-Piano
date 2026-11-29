import { createElement } from '../utils/dom.js';

export class ToolbarComponent {
  constructor(container, options = {}) {
    this.container = container;
    this.onOpenSettings = options.onOpenSettings || (() => {});
    this.onOpenHelp = options.onOpenHelp || (() => {});

    this.#render();
  }

  #render() {
    const header = createElement('header', { className: 'studio-header' });

    const brand = createElement('div', { className: 'brand-lockup' });
    const logo = createElement('img', {
      className: 'brand-logo',
      attrs: {
        src: '/favicon.svg',
        alt: 'Atelier Grand piano emblem',
        width: '34',
        height: '34',
      },
    });
    const title = createElement('h1', {
      className: 'brand-name',
      text: 'Atelier Grand',
    });
    brand.append(logo, title);

    const actions = createElement('div', { className: 'header-actions' });

    const settingsBtn = createElement('button', {
      className: 'studio-btn',
      attrs: { type: 'button', 'aria-label': 'Open piano settings and key mapping' },
      html: `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="12" cy="12" r="3"></circle>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
        </svg>
        <span>Settings</span>
      `,
    });
    settingsBtn.addEventListener('click', (e) => {
      if (e.detail > 0) settingsBtn.blur();
      this.onOpenSettings();
    });

    const helpBtn = createElement('button', {
      className: 'studio-btn',
      attrs: { type: 'button', 'aria-label': 'Open keyboard guide and help' },
      html: `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span>Help</span>
      `,
    });
    helpBtn.addEventListener('click', (e) => {
      if (e.detail > 0) helpBtn.blur();
      this.onOpenHelp();
    });

    actions.append(settingsBtn, helpBtn);
    header.append(brand, actions);
    this.container.append(header);
  }
}
