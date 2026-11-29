import * as Tone from 'tone';
import { clamp } from '../utils/helpers.js';

const SALAMANDER_BASE_URL = 'https://tonejs.github.io/audio/salamander/';
const SALAMANDER_URLS = {
  A0: 'A0.mp3',
  C1: 'C1.mp3',
  'D#1': 'Ds1.mp3',
  'F#1': 'Fs1.mp3',
  A1: 'A1.mp3',
  C2: 'C2.mp3',
  'D#2': 'Ds2.mp3',
  'F#2': 'Fs2.mp3',
  A2: 'A2.mp3',
  C3: 'C3.mp3',
  'D#3': 'Ds3.mp3',
  'F#3': 'Fs3.mp3',
  A3: 'A3.mp3',
  C4: 'C4.mp3',
  'D#4': 'Ds4.mp3',
  'F#4': 'Fs4.mp3',
  A4: 'A4.mp3',
  C5: 'C5.mp3',
  'D#5': 'Ds5.mp3',
  'F#5': 'Fs5.mp3',
  A5: 'A5.mp3',
  C6: 'C6.mp3',
  'D#6': 'Ds6.mp3',
  'F#6': 'Fs6.mp3',
  A6: 'A6.mp3',
  C7: 'C7.mp3',
  'D#7': 'Ds7.mp3',
  'F#7': 'Fs7.mp3',
  A7: 'A7.mp3',
  C8: 'C8.mp3',
};

export class AudioEngine {
  constructor(options = {}) {
    this.onStatusChange = options.onStatusChange || (() => {});
    this.onSustainChange = options.onSustainChange || (() => {});

    this.instrumentId = options.instrument || 'acoustic';
    this.volumeLevel = clamp(options.volume ?? 0.8, 0, 1);
    this.reverbLevel = clamp(options.reverb ?? 0.22, 0, 1);
    this.chorusLevel = clamp(options.chorus ?? 0.1, 0, 1);
    this.sustainEnabled = Boolean(options.sustain);

    this.isInitialized = false;
    this.isStarted = false;
    this.startPromise = null;
    this.samplerReady = false;
    this.samplerFailed = false;

    this.heldNotes = new Set();
    this.sustainedNotes = new Set();

    // Audio nodes (created once)
    this.masterVolume = null;
    this.limiter = null;
    this.compressor = null;
    this.reverb = null;
    this.chorus = null;
    this.softFilter = null;
    this.acousticFallbackFilter = null;

    this.instruments = {
      acousticSampler: null,
      acousticFallback: null,
      electric: null,
      soft: null,
    };

    // Audio capture stream
    this.mediaStreamDest = null;
  }

  #volumeToDb(level) {
    const safe = clamp(level, 0, 1);
    if (safe <= 0.001) return -Infinity;
    return 20 * Math.log10(safe);
  }

  #setupGraph() {
    if (this.isInitialized) return;

    this.masterVolume = new Tone.Volume(this.#volumeToDb(this.volumeLevel)).toDestination();
    this.limiter = new Tone.Limiter(-1).connect(this.masterVolume);
    this.compressor = new Tone.Compressor({
      threshold: -16,
      ratio: 3,
      attack: 0.008,
      release: 0.22,
    }).connect(this.limiter);

    this.reverb = new Tone.Reverb({
      decay: 2.9,
      preDelay: 0.015,
      wet: this.reverbLevel * 0.55,
    }).connect(this.compressor);

    this.chorus = new Tone.Chorus({
      frequency: 1.4,
      delayTime: 3.4,
      depth: 0.45,
      wet: this.chorusLevel * 0.55,
    })
      .connect(this.reverb)
      .start();

    // Synthesized acoustic grand fallback (always ready, zero network dependency)
    this.acousticFallbackFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: 3400,
      rolloff: -12,
    }).connect(this.chorus);

    this.instruments.acousticFallback = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 24,
      oscillator: {
        type: 'fatsawtooth',
        count: 2,
        spread: 6,
      },
      envelope: {
        attack: 0.004,
        decay: 1.4,
        sustain: 0.16,
        release: 1.15,
      },
      volume: -10,
    }).connect(this.acousticFallbackFilter);

    // Electric Rhodes FM Piano
    this.instruments.electric = new Tone.PolySynth(Tone.FMSynth, {
      maxPolyphony: 20,
      harmonicity: 2,
      modulationIndex: 2.2,
      oscillator: { type: 'sine' },
      envelope: {
        attack: 0.005,
        decay: 1.35,
        sustain: 0.24,
        release: 0.9,
      },
      modulation: { type: 'triangle' },
      modulationEnvelope: {
        attack: 0.002,
        decay: 0.32,
        sustain: 0.05,
        release: 0.4,
      },
      volume: -8,
    }).connect(this.chorus);

    // Soft Felt Upright Piano
    this.softFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: 980,
      rolloff: -24,
    }).connect(this.chorus);

    this.instruments.soft = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 20,
      oscillator: {
        type: 'triangle',
      },
      envelope: {
        attack: 0.026,
        decay: 1.1,
        sustain: 0.2,
        release: 1.35,
      },
      volume: -5,
    }).connect(this.softFilter);

    this.isInitialized = true;
    this.#loadAcousticSampler();
  }

  #loadAcousticSampler() {
    this.onStatusChange('loading', 'Loading acoustic piano samples…');

    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled && !this.samplerReady) {
        this.samplerFailed = true;
        if (this.instrumentId === 'acoustic') {
          this.onStatusChange('fallback', 'Studio Synth Active (Samples timed out)');
        }
      }
    }, 6500);

    try {
      this.instruments.acousticSampler = new Tone.Sampler({
        urls: SALAMANDER_URLS,
        baseUrl: SALAMANDER_BASE_URL,
        release: 1.3,
        attack: 0.002,
        onload: () => {
          settled = true;
          clearTimeout(timeoutId);
          this.samplerReady = true;
          this.samplerFailed = false;
          if (this.instrumentId === 'acoustic') {
            this.onStatusChange('ready', 'Salamander Grand Ready');
          }
        },
        onerror: () => {
          settled = true;
          clearTimeout(timeoutId);
          this.samplerFailed = true;
          if (this.instrumentId === 'acoustic') {
            this.onStatusChange('fallback', 'Studio Synth Active (Samples unavailable)');
          }
        },
      }).connect(this.chorus);
    } catch {
      settled = true;
      clearTimeout(timeoutId);
      this.samplerFailed = true;
      if (this.instrumentId === 'acoustic') {
        this.onStatusChange('fallback', 'Studio Synth Active (Offline fallback)');
      }
    }
  }

  async ensureStarted() {
    this.#setupGraph();

    if (this.isStarted && Tone.getContext().state === 'running') {
      return true;
    }

    if (!this.startPromise) {
      this.startPromise = Tone.start()
        .then(() => {
          this.isStarted = true;
          this.#emitCurrentInstrumentStatus();
          return true;
        })
        .catch(() => {
          return false;
        })
        .finally(() => {
          this.startPromise = null;
        });
    }

    return this.startPromise;
  }

  #emitCurrentInstrumentStatus() {
    if (this.instrumentId === 'acoustic') {
      if (this.samplerReady) {
        this.onStatusChange('ready', 'Salamander Grand Ready');
      } else if (this.samplerFailed) {
        this.onStatusChange('fallback', 'Studio Synth Active (Offline fallback)');
      } else {
        this.onStatusChange('loading', 'Synthesizer active · Loading samples…');
      }
      return;
    }

    if (this.instrumentId === 'electric') {
      this.onStatusChange('ready', 'Electric Rhodes Ready');
      return;
    }

    this.onStatusChange('ready', 'Soft Felt Ready');
  }

  #getActiveVoiceEngine() {
    this.#setupGraph();
    if (this.instrumentId === 'electric') {
      return this.instruments.electric;
    }
    if (this.instrumentId === 'soft') {
      return this.instruments.soft;
    }
    if (this.samplerReady && this.instruments.acousticSampler) {
      return this.instruments.acousticSampler;
    }
    return this.instruments.acousticFallback;
  }

  triggerNoteAttack(note, velocity = 0.85) {
    if (!note) return;

    // Ensure Web Audio context resumes on first user interaction without blocking UI
    if (!this.isStarted || Tone.getContext().state !== 'running') {
      this.heldNotes.add(note);
      this.ensureStarted().then((ok) => {
        if (!ok) {
          this.heldNotes.delete(note);
          return;
        }
        if (this.heldNotes.has(note) || this.sustainedNotes.has(note)) {
          this.#playAttackNow(note, velocity);
        } else {
          // User tapped and released quickly while context was unlocking: play short staccato without sticking
          const engine = this.#getActiveVoiceEngine();
          if (engine) {
            try {
              engine.triggerAttackRelease(note, 0.22, Tone.now(), clamp(velocity, 0.1, 1));
            } catch {
              // Ignore
            }
          }
        }
      });
      return;
    }

    this.#playAttackNow(note, velocity);
  }

  #playAttackNow(note, velocity) {
    const engine = this.#getActiveVoiceEngine();
    if (!engine) return;

    const now = Tone.now();
    if (this.sustainedNotes.has(note)) {
      try {
        engine.triggerRelease(note, now);
      } catch {
        // Ignore if note was already naturally decayed
      }
      this.sustainedNotes.delete(note);
      this.onSustainChange(note, false);
    }

    this.heldNotes.add(note);
    try {
      engine.triggerAttack(note, now, clamp(velocity, 0.1, 1));
    } catch {
      // Guard polyphony edge cases
    }
  }

  triggerNoteRelease(note) {
    if (!note) return;
    this.heldNotes.delete(note);

    if (this.sustainEnabled) {
      this.sustainedNotes.add(note);
      this.onSustainChange(note, true);
      return;
    }

    this.#releaseVoice(note);
  }

  #releaseVoice(note) {
    if (!this.isInitialized) return;
    const now = Tone.now();
    const engines = [
      this.instruments.acousticSampler,
      this.instruments.acousticFallback,
      this.instruments.electric,
      this.instruments.soft,
    ];
    for (const engine of engines) {
      if (!engine) continue;
      try {
        engine.triggerRelease(note, now);
      } catch {
        // Ignore inactive note releases
      }
    }
  }

  releaseAllNotes() {
    this.heldNotes.clear();
    const previouslySustained = Array.from(this.sustainedNotes);
    this.sustainedNotes.clear();
    for (const note of previouslySustained) {
      this.onSustainChange(note, false);
    }

    if (!this.isInitialized) return;
    const now = Tone.now();
    const engines = [
      this.instruments.acousticSampler,
      this.instruments.acousticFallback,
      this.instruments.electric,
      this.instruments.soft,
    ];
    for (const engine of engines) {
      if (!engine) continue;
      try {
        engine.releaseAll(now);
      } catch {
        // Ignore release errors
      }
    }
  }

  setVolume(level) {
    this.volumeLevel = clamp(level, 0, 1);
    if (this.masterVolume) {
      this.masterVolume.volume.rampTo(this.#volumeToDb(this.volumeLevel), 0.04);
    }
  }

  setInstrument(instrumentId) {
    if (instrumentId === this.instrumentId) return;
    this.releaseAllNotes();
    this.instrumentId = instrumentId;
    if (this.isInitialized) {
      this.#emitCurrentInstrumentStatus();
    }
  }

  setSustain(enabled) {
    const next = Boolean(enabled);
    if (this.sustainEnabled === next) return;
    this.sustainEnabled = next;

    if (!next) {
      const toRelease = Array.from(this.sustainedNotes);
      this.sustainedNotes.clear();
      for (const note of toRelease) {
        this.onSustainChange(note, false);
        if (!this.heldNotes.has(note)) {
          this.#releaseVoice(note);
        }
      }
    }
  }

  setReverb(level) {
    this.reverbLevel = clamp(level, 0, 1);
    if (this.reverb) {
      this.reverb.wet.rampTo(this.reverbLevel * 0.55, 0.06);
    }
  }

  setChorus(level) {
    this.chorusLevel = clamp(level, 0, 1);
    if (this.chorus) {
      this.chorus.wet.rampTo(this.chorusLevel * 0.55, 0.06);
    }
  }

  getAudioCaptureStream() {
    this.#setupGraph();
    if (!this.mediaStreamDest) {
      const rawCtx = Tone.getContext().rawContext;
      if (typeof rawCtx.createMediaStreamDestination !== 'function') {
        return null;
      }
      this.mediaStreamDest = rawCtx.createMediaStreamDestination();
      Tone.connect(this.masterVolume, this.mediaStreamDest);
    }
    return this.mediaStreamDest.stream;
  }

  dispose() {
    this.releaseAllNotes();
    for (const key of Object.keys(this.instruments)) {
      if (this.instruments[key]) {
        this.instruments[key].dispose();
        this.instruments[key] = null;
      }
    }
    this.softFilter?.dispose();
    this.acousticFallbackFilter?.dispose();
    this.chorus?.dispose();
    this.reverb?.dispose();
    this.compressor?.dispose();
    this.limiter?.dispose();
    this.masterVolume?.dispose();
    this.isInitialized = false;
  }
}
