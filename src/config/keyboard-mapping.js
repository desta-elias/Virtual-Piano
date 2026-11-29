import { getKeyByMidi } from './notes.js';

/**
 * Chromatic offsets relative to the selected base octave's C note (C = 0).
 * Default at baseOctave = 4:
 * A = C4, W = C#4, S = D4, E = D#4, D = E4, F = F4, T = F#4,
 * G = G4, Y = G#4, H = A4, U = A#4, J = B4, K = C5, ...
 */
export const DEFAULT_KEY_SLOTS = [
  { id: 'slot-0', defaultKey: 'a', semitoneOffset: 0, label: 'C' },
  { id: 'slot-1', defaultKey: 'w', semitoneOffset: 1, label: 'C#' },
  { id: 'slot-2', defaultKey: 's', semitoneOffset: 2, label: 'D' },
  { id: 'slot-3', defaultKey: 'e', semitoneOffset: 3, label: 'D#' },
  { id: 'slot-4', defaultKey: 'd', semitoneOffset: 4, label: 'E' },
  { id: 'slot-5', defaultKey: 'f', semitoneOffset: 5, label: 'F' },
  { id: 'slot-6', defaultKey: 't', semitoneOffset: 6, label: 'F#' },
  { id: 'slot-7', defaultKey: 'g', semitoneOffset: 7, label: 'G' },
  { id: 'slot-8', defaultKey: 'y', semitoneOffset: 8, label: 'G#' },
  { id: 'slot-9', defaultKey: 'h', semitoneOffset: 9, label: 'A' },
  { id: 'slot-10', defaultKey: 'u', semitoneOffset: 10, label: 'A#' },
  { id: 'slot-11', defaultKey: 'j', semitoneOffset: 11, label: 'B' },
  { id: 'slot-12', defaultKey: 'k', semitoneOffset: 12, label: 'C (+1)' },
  { id: 'slot-13', defaultKey: 'o', semitoneOffset: 13, label: 'C# (+1)' },
  { id: 'slot-14', defaultKey: 'l', semitoneOffset: 14, label: 'D (+1)' },
  { id: 'slot-15', defaultKey: 'p', semitoneOffset: 15, label: 'D# (+1)' },
  { id: 'slot-16', defaultKey: ';', semitoneOffset: 16, label: 'E (+1)' },
  { id: 'slot-17', defaultKey: "'", semitoneOffset: 17, label: 'F (+1)' },
  { id: 'slot-18', defaultKey: '[', semitoneOffset: 18, label: 'F# (+1)' },
];

export function createDefaultKeyMapping() {
  const mapping = {};
  for (const slot of DEFAULT_KEY_SLOTS) {
    mapping[slot.id] = slot.defaultKey;
  }
  return mapping;
}

export function normalizeKeyboardKey(rawKey) {
  if (!rawKey || typeof rawKey !== 'string') return '';
  if (rawKey === ' ') return 'space';
  return rawKey.trim().toLowerCase();
}

export function formatKeyDisplay(key) {
  if (!key) return '—';
  if (key === ' ') return 'SPACE';
  if (key.length === 1) return key.toUpperCase();
  return key.toUpperCase();
}

/**
 * Resolves a Map<computerKey, noteName> and Map<noteName, computerKey>
 * for a given baseOctave (1..6) and user slot mapping.
 */
export function resolveActiveKeyMaps(baseOctave, slotMapping) {
  const baseMidi = (baseOctave + 1) * 12; // C4 => (4 + 1) * 12 = 60
  const keyToNote = new Map();
  const noteToKey = new Map();

  for (const slot of DEFAULT_KEY_SLOTS) {
    const assignedKey = normalizeKeyboardKey(slotMapping[slot.id] ?? slot.defaultKey);
    if (!assignedKey) continue;

    const targetMidi = baseMidi + slot.semitoneOffset;
    const pianoKey = getKeyByMidi(targetMidi);
    if (!pianoKey) continue;

    if (!keyToNote.has(assignedKey)) {
      keyToNote.set(assignedKey, pianoKey.note);
    }
    if (!noteToKey.has(pianoKey.note)) {
      noteToKey.set(pianoKey.note, assignedKey);
    }
  }

  return { keyToNote, noteToKey };
}
