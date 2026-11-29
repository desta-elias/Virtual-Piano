import { createDefaultKeyMapping } from './keyboard-mapping.js';

export const APP_VERSION = '1.0.0';
export const MIN_OCTAVE = 1;
export const MAX_OCTAVE = 6;

export const INSTRUMENTS = [
  {
    id: 'acoustic',
    label: 'Acoustic Grand',
    description: 'Concert grand piano (Salamander samples with harmonic fallback)',
  },
  {
    id: 'electric',
    label: 'Electric Rhodes',
    description: 'Warm bell-tine electric piano synthesis',
  },
  {
    id: 'soft',
    label: 'Soft Felt',
    description: 'Intimate muted felt upright timbre',
  },
];

export const DEFAULT_SETTINGS = {
  volume: 0.8,
  instrument: 'acoustic',
  baseOctave: 4,
  sustain: false,
  reverb: 0.22,
  chorus: 0.1,
  showNoteLabels: true,
  showKeyBindings: true,
  keyMapping: createDefaultKeyMapping(),
};
