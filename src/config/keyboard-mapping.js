import { getKeyByMidi } from './notes.js';

/**
 * Chromatic offsets relative to the selected base octave's C note (C = 0).
 * Uses physical KeyboardEvent.code values for QWERTY layout independence.
 * Default at baseOctave = 4:
 * A (KeyA) = C4, W (KeyW) = C#4, S (KeyS) = D4, E (KeyE) = D#4,
 * D (KeyD) = E4, F (KeyF) = F4, T (KeyT) = F#4, G (KeyG) = G4,
 * Y (KeyY) = G#4, H (KeyH) = A4, U (KeyU) = A#4, J (KeyJ) = B4,
 * K (KeyK) = C5, ...
 */
export const DEFAULT_KEY_SLOTS = [
  { id: 'slot-0', defaultKey: 'KeyA', semitoneOffset: 0, label: 'C' },
  { id: 'slot-1', defaultKey: 'KeyW', semitoneOffset: 1, label: 'C#' },
  { id: 'slot-2', defaultKey: 'KeyS', semitoneOffset: 2, label: 'D' },
  { id: 'slot-3', defaultKey: 'KeyE', semitoneOffset: 3, label: 'D#' },
  { id: 'slot-4', defaultKey: 'KeyD', semitoneOffset: 4, label: 'E' },
  { id: 'slot-5', defaultKey: 'KeyF', semitoneOffset: 5, label: 'F' },
  { id: 'slot-6', defaultKey: 'KeyT', semitoneOffset: 6, label: 'F#' },
  { id: 'slot-7', defaultKey: 'KeyG', semitoneOffset: 7, label: 'G' },
  { id: 'slot-8', defaultKey: 'KeyY', semitoneOffset: 8, label: 'G#' },
  { id: 'slot-9', defaultKey: 'KeyH', semitoneOffset: 9, label: 'A' },
  { id: 'slot-10', defaultKey: 'KeyU', semitoneOffset: 10, label: 'A#' },
  { id: 'slot-11', defaultKey: 'KeyJ', semitoneOffset: 11, label: 'B' },
  { id: 'slot-12', defaultKey: 'KeyK', semitoneOffset: 12, label: 'C (+1)' },
  { id: 'slot-13', defaultKey: 'KeyO', semitoneOffset: 13, label: 'C# (+1)' },
  { id: 'slot-14', defaultKey: 'KeyL', semitoneOffset: 14, label: 'D (+1)' },
  { id: 'slot-15', defaultKey: 'KeyP', semitoneOffset: 15, label: 'D# (+1)' },
  { id: 'slot-16', defaultKey: 'Semicolon', semitoneOffset: 16, label: 'E (+1)' },
  { id: 'slot-17', defaultKey: 'Quote', semitoneOffset: 17, label: 'F (+1)' },
  { id: 'slot-18', defaultKey: 'BracketLeft', semitoneOffset: 18, label: 'F# (+1)' },
];

const LEGACY_CHAR_TO_CODE = {
  ';': 'Semicolon',
  "'": 'Quote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '\\': 'Backslash',
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
};

const CODE_DISPLAY_MAP = {
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'SPACE',
};

export function createDefaultKeyMapping() {
  const mapping = {};
  for (const slot of DEFAULT_KEY_SLOTS) {
    mapping[slot.id] = slot.defaultKey;
  }
  return mapping;
}

/**
 * Normalizes either a KeyboardEvent.code (e.g., "KeyA", "Semicolon")
 * or a legacy single-character key (e.g., "a", ";") into a canonical code.
 */
export function normalizeKeyBinding(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return '';
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  if (/^Key[A-Z]$/.test(trimmed) || /^Digit[0-9]$/.test(trimmed) || CODE_DISPLAY_MAP[trimmed]) {
    return trimmed;
  }

  // Handle standard e.code strings like "Numpad1", "ArrowUp", etc.
  if (trimmed.length > 1 && /^[A-Z][A-Za-z0-9]+$/.test(trimmed)) {
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  if (lower.length === 1 && lower >= 'a' && lower <= 'z') {
    return `Key${lower.toUpperCase()}`;
  }
  if (lower.length === 1 && lower >= '0' && lower <= '9') {
    return `Digit${lower}`;
  }
  if (LEGACY_CHAR_TO_CODE[lower]) {
    return LEGACY_CHAR_TO_CODE[lower];
  }
  if (lower === ' ' || lower === 'space') {
    return 'Space';
  }

  return lower;
}

export function normalizeKeyboardKey(rawKey) {
  if (!rawKey || typeof rawKey !== 'string') return '';
  if (rawKey === ' ') return 'space';
  return rawKey.trim().toLowerCase();
}

export function formatKeyDisplay(binding) {
  if (!binding) return '—';
  const normalized = normalizeKeyBinding(binding);
  if (normalized.startsWith('Key') && normalized.length === 4) {
    return normalized.slice(3);
  }
  if (normalized.startsWith('Digit') && normalized.length === 6) {
    return normalized.slice(5);
  }
  if (CODE_DISPLAY_MAP[normalized]) {
    return CODE_DISPLAY_MAP[normalized];
  }
  return normalized.toUpperCase();
}

/**
 * Resolves a Map<bindingCode, noteName> and Map<noteName, bindingCode>
 * for a given baseOctave (1..6) and user slot mapping.
 */
export function resolveActiveKeyMaps(baseOctave, slotMapping) {
  const baseMidi = (baseOctave + 1) * 12; // C4 => (4 + 1) * 12 = 60
  const keyToNote = new Map();
  const noteToKey = new Map();

  for (const slot of DEFAULT_KEY_SLOTS) {
    const rawAssigned = slotMapping?.[slot.id] ?? slot.defaultKey;
    const assignedBinding = normalizeKeyBinding(rawAssigned);
    if (!assignedBinding) continue;

    const targetMidi = baseMidi + slot.semitoneOffset;
    const pianoKey = getKeyByMidi(targetMidi);
    if (!pianoKey) continue;

    if (!keyToNote.has(assignedBinding)) {
      keyToNote.set(assignedBinding, pianoKey.note);
    }
    if (!noteToKey.has(pianoKey.note)) {
      noteToKey.set(pianoKey.note, assignedBinding);
    }
  }

  return { keyToNote, noteToKey };
}
