const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_ALIASES = {
  'C#': 'Db',
  'D#': 'Eb',
  'F#': 'Gb',
  'G#': 'Ab',
  'A#': 'Bb',
};
const BLACK_PITCH_SET = new Set(['C#', 'D#', 'F#', 'G#', 'A#']);

export const MIN_MIDI = 21; // A0
export const MAX_MIDI = 108; // C8

function buildPianoKeys() {
  const keys = [];
  let whiteCounter = 0;

  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi += 1) {
    const pitchClass = PITCH_CLASSES[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    const note = `${pitchClass}${octave}`;
    const isBlack = BLACK_PITCH_SET.has(pitchClass);
    const frequency = Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(3));
    const flatAlias = FLAT_ALIASES[pitchClass] ? `${FLAT_ALIASES[pitchClass]}${octave}` : null;

    if (isBlack) {
      keys.push({
        note,
        pitchClass,
        flatAlias,
        octave,
        midi,
        frequency,
        isBlack: true,
        // Centered on the boundary after the preceding white key
        whiteIndex: whiteCounter,
      });
    } else {
      keys.push({
        note,
        pitchClass,
        flatAlias: null,
        octave,
        midi,
        frequency,
        isBlack: false,
        whiteIndex: whiteCounter,
      });
      whiteCounter += 1;
    }
  }

  return keys;
}

export const PIANO_KEYS = Object.freeze(buildPianoKeys());
export const WHITE_KEYS = Object.freeze(PIANO_KEYS.filter((k) => !k.isBlack));
export const BLACK_KEYS = Object.freeze(PIANO_KEYS.filter((k) => k.isBlack));
export const NOTE_MAP = new Map(PIANO_KEYS.map((k) => [k.note, k]));
export const MIDI_MAP = new Map(PIANO_KEYS.map((k) => [k.midi, k]));

export function getKeyByNote(note) {
  return NOTE_MAP.get(note) || null;
}

export function getKeyByMidi(midi) {
  return MIDI_MAP.get(midi) || null;
}

export function getNoteByMidi(midi) {
  const key = MIDI_MAP.get(midi);
  return key ? key.note : null;
}
