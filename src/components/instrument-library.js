import { INSTRUMENT_CATEGORIES, INSTRUMENTS } from '../config/instruments.js';
import { createElement } from '../utils/dom.js';

export class InstrumentLibraryComponent {
  constructor(container, initialSettings, callbacks = {}) {
    this.container = container;
    this.selectedInstrumentId = initialSettings?.instrument || 'acoustic';
    this.callbacks = callbacks;

    this.searchQuery = '';
    this.activeCategoryId = 'all';
    this.previewingId = null;
    this.lastFocusedEl = null;

    this.categoryButtons = new Map();
    this.itemElements = new Map();
    this.previewButtons = new Map();
    this.selectLabels = new Map();
    this.#onGlobalKeyDown = null;

    this.#render();
    this.#bindGlobalKeys();
    this.syncSelectedInstrument(this.selectedInstrumentId);
  }

  #onGlobalKeyDown = null;

  #render() {
    this.backdropEl = createElement('div', {
      className: 'modal-backdrop',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'library-modal-title',
      },
    });
    this.backdropEl.hidden = true;

    const dialog = createElement('div', {
      className: 'modal-dialog modal-dialog--library',
    });

    // Header
    const header = createElement('div', { className: 'modal-header' });
    const titleWrap = createElement('div', { className: 'library-header-title-wrap' });
    const title = createElement('h2', {
      id: 'library-modal-title',
      className: 'modal-title',
      text: 'Instrument Library',
    });
    this.headerCountEl = createElement('span', {
      className: 'deck-panel-subtitle tabular-nums',
      text: `${INSTRUMENTS.length} voices · ${INSTRUMENT_CATEGORIES.length} categories`,
    });
    titleWrap.append(title, this.headerCountEl);

    this.closeBtn = createElement('button', {
      className: 'studio-btn studio-btn--icon-sm',
      text: 'Done',
      attrs: { type: 'button', 'aria-label': 'Close instrument library' },
    });
    this.closeBtn.addEventListener('click', (e) => {
      if (e.detail > 0) this.closeBtn.blur();
      this.close();
    });
    header.append(titleWrap, this.closeBtn);

    // Search + Category Filter Toolbar
    const controlsBar = createElement('div', { className: 'library-controls' });

    const searchRow = createElement('div', { className: 'library-search-row' });
    const searchWrap = createElement('div', { className: 'library-search-wrap' });
    const searchIcon = createElement('span', {
      className: 'library-search-icon',
      attrs: { 'aria-hidden': 'true' },
      html: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`,
    });

    this.searchInput = createElement('input', {
      className: 'library-search-input',
      attrs: {
        type: 'search',
        id: 'instrument-library-search',
        placeholder: 'Search instruments by name, category, or tone…',
        'aria-label': 'Search instruments',
        autocomplete: 'off',
      },
    });
    this.searchInput.addEventListener('input', (e) => {
      this.searchQuery = e.target.value;
      this.clearSearchBtn.hidden = this.searchQuery.trim().length === 0;
      this.#renderList();
    });

    this.clearSearchBtn = createElement('button', {
      className: 'library-search-clear',
      text: 'Clear',
      attrs: { type: 'button' },
    });
    this.clearSearchBtn.hidden = true;
    this.clearSearchBtn.addEventListener('click', (e) => {
      if (e.detail > 0) this.clearSearchBtn.blur();
      this.searchQuery = '';
      this.searchInput.value = '';
      this.clearSearchBtn.hidden = true;
      this.#renderList();
      this.searchInput.focus();
    });

    searchWrap.append(searchIcon, this.searchInput, this.clearSearchBtn);
    this.resultCountEl = createElement('span', {
      className: 'library-result-count tabular-nums',
      text: `${INSTRUMENTS.length} shown`,
      attrs: { 'aria-live': 'polite' },
    });
    searchRow.append(searchWrap, this.resultCountEl);

    const filterRow = createElement('div', {
      className: 'library-category-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Filter instruments by category' },
    });

    const allTab = this.#createCategoryTab('all', 'All');
    filterRow.append(allTab);
    for (const cat of INSTRUMENT_CATEGORIES) {
      filterRow.append(this.#createCategoryTab(cat.id, cat.label));
    }

    controlsBar.append(searchRow, filterRow);

    // Scrollable Instrument List Body
    this.listBodyEl = createElement('div', { className: 'library-body' });

    dialog.append(header, controlsBar, this.listBodyEl);
    this.backdropEl.append(dialog);

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    this.container.append(this.backdropEl);
    this.#renderList();
  }

  #createCategoryTab(categoryId, label) {
    const btn = createElement('button', {
      className: `library-tab-btn ${categoryId === this.activeCategoryId ? 'is-active' : ''}`,
      text: label,
      attrs: {
        type: 'button',
        role: 'tab',
        'aria-selected': categoryId === this.activeCategoryId ? 'true' : 'false',
        'data-category': categoryId,
      },
    });
    btn.addEventListener('click', (e) => {
      if (e.detail > 0) btn.blur();
      this.activeCategoryId = categoryId;
      for (const [id, tabBtn] of this.categoryButtons.entries()) {
        const isActive = id === categoryId;
        tabBtn.classList.toggle('is-active', isActive);
        tabBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      }
      this.#renderList();
    });
    this.categoryButtons.set(categoryId, btn);
    return btn;
  }

  #getFilteredInstruments() {
    const query = this.searchQuery.trim().toLowerCase();
    return INSTRUMENTS.filter((inst) => {
      if (this.activeCategoryId !== 'all' && inst.categoryId !== this.activeCategoryId) {
        return false;
      }
      if (!query) return true;
      return (
        inst.label.toLowerCase().includes(query) ||
        inst.category.toLowerCase().includes(query) ||
        inst.description.toLowerCase().includes(query)
      );
    });
  }

  #renderList() {
    this.listBodyEl.innerHTML = '';
    this.itemElements.clear();
    this.previewButtons.clear();
    this.selectLabels.clear();

    const filtered = this.#getFilteredInstruments();
    this.resultCountEl.textContent = `${filtered.length} shown`;

    if (filtered.length === 0) {
      const emptyEl = createElement('div', { className: 'library-empty-state' });
      const msg = createElement('p', {
        className: 'library-empty-text',
        text: `No instruments match "${this.searchQuery.trim()}".`,
      });
      const resetBtn = createElement('button', {
        className: 'studio-btn studio-btn--icon-sm',
        text: 'Reset Filters',
        attrs: { type: 'button' },
      });
      resetBtn.addEventListener('click', (e) => {
        if (e.detail > 0) resetBtn.blur();
        this.searchQuery = '';
        this.searchInput.value = '';
        this.clearSearchBtn.hidden = true;
        this.activeCategoryId = 'all';
        for (const [id, tabBtn] of this.categoryButtons.entries()) {
          const isActive = id === 'all';
          tabBtn.classList.toggle('is-active', isActive);
          tabBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        }
        this.#renderList();
      });
      emptyEl.append(msg, resetBtn);
      this.listBodyEl.append(emptyEl);
      return;
    }

    const categoriesToRender =
      this.activeCategoryId === 'all'
        ? INSTRUMENT_CATEGORIES
        : INSTRUMENT_CATEGORIES.filter((cat) => cat.id === this.activeCategoryId);

    for (const cat of categoriesToRender) {
      const items = filtered.filter((inst) => inst.categoryId === cat.id);
      if (items.length === 0) continue;

      const section = createElement('section', { className: 'library-category-section' });
      const sectionHeader = createElement('div', { className: 'library-category-header' });
      sectionHeader.append(
        createElement('h3', { className: 'library-category-title', text: cat.label }),
        createElement('span', {
          className: 'library-category-count tabular-nums',
          text: String(items.length),
        })
      );

      const grid = createElement('div', { className: 'library-grid' });

      for (const inst of items) {
        const isSelected = inst.id === this.selectedInstrumentId;
        const isPreviewing = inst.id === this.previewingId;

        const card = createElement('div', {
          className: `library-item ${isSelected ? 'is-selected' : ''}`,
          attrs: { 'data-instrument-id': inst.id },
        });

        const selectBtn = createElement('button', {
          className: 'library-item-select',
          attrs: {
            type: 'button',
            'aria-pressed': isSelected ? 'true' : 'false',
          },
        });

        const topRow = createElement('div', { className: 'library-item-top' });
        const nameEl = createElement('span', {
          className: 'library-item-name',
          text: inst.label,
        });
        const stateLabel = createElement('span', {
          className: 'library-item-state',
          text: isSelected ? 'Active' : '',
        });
        topRow.append(nameEl, stateLabel);

        const metaEl = createElement('span', {
          className: 'library-item-meta',
          text: `${inst.category} · ${inst.description}`,
        });

        selectBtn.append(topRow, metaEl);
        selectBtn.addEventListener('click', (e) => {
          if (e.detail > 0) selectBtn.blur();
          this.callbacks.onSelectInstrument?.(inst.id);
        });

        const previewBtn = createElement('button', {
          className: `studio-btn studio-btn--icon-sm library-preview-btn ${
            isPreviewing ? 'studio-btn--active' : ''
          }`,
          text: isPreviewing ? 'Stop' : 'Preview',
          attrs: {
            type: 'button',
            'aria-label': `${isPreviewing ? 'Stop preview for' : 'Preview'} ${inst.label}`,
          },
        });
        previewBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (e.detail > 0) previewBtn.blur();
          this.callbacks.onPreviewInstrument?.(inst.id);
        });

        card.append(selectBtn, previewBtn);
        grid.append(card);

        this.itemElements.set(inst.id, { card, selectBtn });
        this.selectLabels.set(inst.id, stateLabel);
        this.previewButtons.set(inst.id, previewBtn);
      }

      section.append(sectionHeader, grid);
      this.listBodyEl.append(section);
    }
  }

  #bindGlobalKeys() {
    this.#onGlobalKeyDown = (e) => {
      if (this.backdropEl.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
    };
    window.addEventListener('keydown', this.#onGlobalKeyDown);
  }

  open() {
    this.lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.backdropEl.hidden = false;
    this.callbacks.onOpenChange?.(true);
    this.searchInput?.focus();
  }

  close() {
    const wasOpen = !this.backdropEl.hidden;
    this.backdropEl.hidden = true;
    if (wasOpen) {
      this.callbacks.onStopPreview?.();
      this.callbacks.onOpenChange?.(false);
      this.lastFocusedEl?.focus?.();
      this.lastFocusedEl = null;
    }
  }

  isOpen() {
    return !this.backdropEl.hidden;
  }

  syncSelectedInstrument(instrumentId) {
    this.selectedInstrumentId = instrumentId;
    for (const [id, refs] of this.itemElements.entries()) {
      const isSelected = id === instrumentId;
      refs.card.classList.toggle('is-selected', isSelected);
      refs.selectBtn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      const stateLabel = this.selectLabels.get(id);
      if (stateLabel) {
        stateLabel.textContent = isSelected ? 'Active' : '';
      }
    }
  }

  syncPreviewState(instrumentId, isPlaying) {
    this.previewingId = isPlaying ? instrumentId : null;
    for (const [id, btn] of this.previewButtons.entries()) {
      const active = isPlaying && id === instrumentId;
      btn.classList.toggle('studio-btn--active', active);
      btn.textContent = active ? 'Stop' : 'Preview';
    }
  }

  destroy() {
    if (this.#onGlobalKeyDown) {
      window.removeEventListener('keydown', this.#onGlobalKeyDown);
      this.#onGlobalKeyDown = null;
    }
  }
}
