import { DEFAULT_SETTINGS, INSTRUMENTS, MAX_OCTAVE, MIN_OCTAVE } from '../config/settings.js';
import { createDefaultKeyMapping } from '../config/keyboard-mapping.js';
import { clamp } from './helpers.js';

const STORAGE_KEY = 'atelier_grand_piano_settings_v1';

const VALID_INSTRUMENTS = new Set(INSTRUMENTS.map((item) => item.id));

export function loadSettings() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return structuredClone(DEFAULT_SETTINGS);
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return structuredClone(DEFAULT_SETTINGS);
    }

    const defaultMapping = createDefaultKeyMapping();
    const mergedMapping =
      parsed.keyMapping && typeof parsed.keyMapping === 'object'
        ? { ...defaultMapping, ...parsed.keyMapping }
        : defaultMapping;

    return {
      volume:
        typeof parsed.volume === 'number'
          ? clamp(parsed.volume, 0, 1)
          : DEFAULT_SETTINGS.volume,
      instrument: VALID_INSTRUMENTS.has(parsed.instrument)
        ? parsed.instrument
        : DEFAULT_SETTINGS.instrument,
      baseOctave:
        typeof parsed.baseOctave === 'number'
          ? clamp(Math.round(parsed.baseOctave), MIN_OCTAVE, MAX_OCTAVE)
          : DEFAULT_SETTINGS.baseOctave,
      sustain: Boolean(parsed.sustain),
      reverb:
        typeof parsed.reverb === 'number'
          ? clamp(parsed.reverb, 0, 1)
          : DEFAULT_SETTINGS.reverb,
      chorus:
        typeof parsed.chorus === 'number'
          ? clamp(parsed.chorus, 0, 1)
          : DEFAULT_SETTINGS.chorus,
      showNoteLabels:
        typeof parsed.showNoteLabels === 'boolean'
          ? parsed.showNoteLabels
          : DEFAULT_SETTINGS.showNoteLabels,
      showKeyBindings:
        typeof parsed.showKeyBindings === 'boolean'
          ? parsed.showKeyBindings
          : DEFAULT_SETTINGS.showKeyBindings,
      keyMapping: mergedMapping,
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    const safePayload = {
      volume: clamp(Number(settings.volume ?? DEFAULT_SETTINGS.volume), 0, 1),
      instrument: VALID_INSTRUMENTS.has(settings.instrument)
        ? settings.instrument
        : DEFAULT_SETTINGS.instrument,
      baseOctave: clamp(
        Math.round(Number(settings.baseOctave ?? DEFAULT_SETTINGS.baseOctave)),
        MIN_OCTAVE,
        MAX_OCTAVE
      ),
      sustain: Boolean(settings.sustain),
      reverb: clamp(Number(settings.reverb ?? DEFAULT_SETTINGS.reverb), 0, 1),
      chorus: clamp(Number(settings.chorus ?? DEFAULT_SETTINGS.chorus), 0, 1),
      showNoteLabels: Boolean(settings.showNoteLabels),
      showKeyBindings: Boolean(settings.showKeyBindings),
      keyMapping: settings.keyMapping || createDefaultKeyMapping(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safePayload));
    return true;
  } catch {
    return false;
  }
}

export function resetStoredSettings() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
  return structuredClone(DEFAULT_SETTINGS);
}
