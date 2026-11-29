import { createDefaultKeyMapping } from './keyboard-mapping.js';
import {
  INSTRUMENTS,
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_MAP,
  getInstrumentById,
} from './instruments.js';

export { INSTRUMENTS, INSTRUMENT_CATEGORIES, INSTRUMENT_MAP, getInstrumentById };

export const APP_VERSION = '1.1.0';
export const MIN_OCTAVE = 1;
export const MAX_OCTAVE = 6;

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
