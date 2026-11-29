import * as Tone from 'tone';
import { getInstrumentById } from '../config/instruments.js';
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
    this.onError = options.onError || (() => {});
    this.onPreviewChange = options.onPreviewChange || (() => {});

    this.instrumentId = getInstrumentById(options.instrument || 'acoustic').id;
    this.volumeLevel = clamp(options.volume ?? 0.8, 0, 1);
    this.reverbLevel = clamp(options.reverb ?? 0.22, 0, 1);
    this.chorusLevel = clamp(options.chorus ?? 0.1, 0, 1);
    this.sustainEnabled = Boolean(options.sustain);

    this.isInitialized = false;
    this.isStarted = false;
    this.startPromise = null;

    // Shared Salamander sampler (loaded on demand when an Acoustic Piano is active)
    this.sharedSampler = null;
    this.sharedSamplerTarget = null;
    this.samplerLoading = false;
    this.samplerReady = false;
    this.samplerFailed = false;
    this.samplerTimeoutId = null;

    // Lazy per-instrument voice & DSP chain cache: Map<instrumentId, VoiceBundle>
    this.instrumentCache = new Map();

    // Active note state
    this.heldNotes = new Set();
    this.sustainedNotes = new Set();
    this.pendingUnlockNotes = new Map(); // Map<note, { velocity: number, releasedEarly: boolean }>

    // Preview playback state
    this.previewTimers = [];
    this.activePreviewNotes = [];
    this.previewingInstrumentId = null;

    // Master audio bus (created once)
    this.masterVolume = null;
    this.limiter = null;
    this.compressor = null;
    this.reverb = null;
    this.chorus = null;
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

    this.isInitialized = true;

    // Lazily initialize only the currently selected instrument
    this.#prepareActiveInstrument();
  }

  #prepareActiveInstrument() {
    if (!this.isInitialized) return;
    const meta = getInstrumentById(this.instrumentId);
    this.#getOrCreateInstrumentBundle(meta.id);

    if (meta.usesSalamanderSampler) {
      this.#ensureSharedSampler();
      this.#syncSharedSamplerRouting();
    } else {
      this.#syncSharedSamplerRouting();
    }

    this.#emitCurrentInstrumentStatus();
  }

  #getOrCreateInstrumentBundle(instrumentId) {
    const meta = getInstrumentById(instrumentId);
    const cached = this.instrumentCache.get(meta.id);
    if (cached) return cached;

    const p = meta.soundProfile;
    const disposableNodes = [];
    let chainHead = this.chorus;

    const attachNode = (node) => {
      node.connect(chainHead);
      disposableNodes.push(node);
      chainHead = node;
      return node;
    };

    if (p.stereoWidth) {
      attachNode(new Tone.StereoWidener(p.stereoWidth));
    }

    if (p.chorusFx) {
      const ch = new Tone.Chorus(p.chorusFx);
      attachNode(ch);
      ch.start();
    }

    if (p.phaser) {
      attachNode(new Tone.Phaser(p.phaser));
    }

    if (p.tremolo) {
      const trem = new Tone.Tremolo(p.tremolo.frequency, p.tremolo.depth);
      attachNode(trem);
      trem.start();
    }

    if (p.vibrato) {
      attachNode(new Tone.Vibrato(p.vibrato.frequency, p.vibrato.depth));
    }

    if (p.distortion) {
      attachNode(new Tone.Distortion(p.distortion));
    }

    if (p.eq) {
      attachNode(new Tone.EQ3(p.eq));
    }

    if (p.filter) {
      attachNode(new Tone.Filter(p.filter));
    }

    const presetBus = attachNode(new Tone.Volume(p.volumeOffsetDb ?? 0));

    let synth;
    const polyVolume = p.fallbackVolumeDb ?? 0;

    if (p.voiceType === 'fm') {
      synth = new Tone.PolySynth(Tone.FMSynth, {
        maxPolyphony: p.maxPolyphony ?? 20,
        harmonicity: p.harmonicity ?? 2,
        modulationIndex: p.modulationIndex ?? 2,
        oscillator: p.oscillator ?? { type: 'sine' },
        envelope: p.envelope,
        modulation: p.modulation ?? { type: 'sine' },
        modulationEnvelope: p.modulationEnvelope,
        volume: polyVolume,
      }).connect(presetBus);
    } else if (p.voiceType === 'am') {
      synth = new Tone.PolySynth(Tone.AMSynth, {
        maxPolyphony: p.maxPolyphony ?? 16,
        harmonicity: p.harmonicity ?? 1,
        oscillator: p.oscillator ?? { type: 'triangle' },
        envelope: p.envelope,
        modulation: p.modulation ?? { type: 'sine' },
        modulationEnvelope: p.modulationEnvelope,
        volume: polyVolume,
      }).connect(presetBus);
    } else {
      synth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: p.maxPolyphony ?? 22,
        oscillator: p.oscillator ?? { type: 'triangle' },
        envelope: p.envelope,
        volume: polyVolume,
      }).connect(presetBus);
    }
    disposableNodes.push(synth);

    let detuneSynth = null;
    if (p.detuneLayer) {
      detuneSynth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: 16,
        detune: p.detuneLayer.detuneCents ?? 15,
        oscillator: p.oscillator ?? { type: 'triangle' },
        envelope: p.envelope,
        volume: p.detuneLayer.volumeDb ?? -11,
      }).connect(presetBus);
      disposableNodes.push(detuneSynth);
    }

    const bundle = {
      id: meta.id,
      meta,
      presetBus,
      synth,
      detuneSynth,
      disposableNodes,
    };

    this.instrumentCache.set(meta.id, bundle);
    return bundle;
  }

  #ensureSharedSampler() {
    if (this.sharedSampler || this.samplerLoading || this.samplerFailed) {
      return;
    }

    this.samplerLoading = true;
    this.onStatusChange('loading', 'Loading acoustic piano samples…');

    let settled = false;
    if (this.samplerTimeoutId !== null) {
      clearTimeout(this.samplerTimeoutId);
    }

    this.samplerTimeoutId = setTimeout(() => {
      this.samplerTimeoutId = null;
      if (!settled && !this.samplerReady) {
        this.samplerLoading = false;
        this.samplerFailed = true;
        this.#emitCurrentInstrumentStatus();
      }
    }, 6500);

    try {
      this.sharedSampler = new Tone.Sampler({
        urls: SALAMANDER_URLS,
        baseUrl: SALAMANDER_BASE_URL,
        release: 1.3,
        attack: 0.002,
        onload: () => {
          settled = true;
          if (this.samplerTimeoutId !== null) {
            clearTimeout(this.samplerTimeoutId);
            this.samplerTimeoutId = null;
          }
          this.samplerLoading = false;
          this.samplerReady = true;
          this.samplerFailed = false;
          this.#syncSharedSamplerRouting();
          this.#emitCurrentInstrumentStatus();
        },
        onerror: () => {
          settled = true;
          if (this.samplerTimeoutId !== null) {
            clearTimeout(this.samplerTimeoutId);
            this.samplerTimeoutId = null;
          }
          this.samplerLoading = false;
          this.samplerFailed = true;
          this.#emitCurrentInstrumentStatus();
        },
      });
    } catch {
      settled = true;
      if (this.samplerTimeoutId !== null) {
        clearTimeout(this.samplerTimeoutId);
        this.samplerTimeoutId = null;
      }
      this.samplerLoading = false;
      this.samplerFailed = true;
      this.#emitCurrentInstrumentStatus();
    }
  }

  #syncSharedSamplerRouting() {
    if (!this.sharedSampler) return;
    const meta = getInstrumentById(this.instrumentId);

    if (!meta.usesSalamanderSampler) {
      if (this.sharedSamplerTarget) {
        try {
          this.sharedSampler.disconnect(this.sharedSamplerTarget);
        } catch {
          // Ignore disconnect errors
        }
        this.sharedSamplerTarget = null;
      }
      return;
    }

    const bundle = this.#getOrCreateInstrumentBundle(meta.id);
    if (this.sharedSamplerTarget && this.sharedSamplerTarget !== bundle.presetBus) {
      try {
        this.sharedSampler.disconnect(this.sharedSamplerTarget);
      } catch {
        // Ignore disconnect errors
      }
    }

    if (this.sharedSamplerTarget !== bundle.presetBus) {
      this.sharedSampler.connect(bundle.presetBus);
      this.sharedSamplerTarget = bundle.presetBus;
    }

    this.sharedSampler.attack = meta.soundProfile.samplerAttack ?? 0.002;
    this.sharedSampler.release = meta.soundProfile.samplerRelease ?? 1.3;
  }

  async ensureStarted() {
    try {
      this.#setupGraph();
    } catch (err) {
      this.pendingUnlockNotes.clear();
      this.heldNotes.clear();
      const message = 'Web Audio initialization failed — check browser audio permissions';
      this.onStatusChange('error', message);
      this.onError(err instanceof Error ? err : new Error(message));
      return false;
    }

    if (this.isStarted && Tone.getContext().state === 'running') {
      return true;
    }

    if (!this.startPromise) {
      this.startPromise = Promise.resolve()
        .then(() => Tone.start())
        .then(() => {
          const state = Tone.getContext().state;
          if (state !== 'running') {
            throw new Error(`AudioContext did not resume (state: ${state})`);
          }
          this.isStarted = true;
          this.#emitCurrentInstrumentStatus();
          this.#flushPendingUnlockNotes();
          return true;
        })
        .catch((err) => {
          this.isStarted = false;
          this.pendingUnlockNotes.clear();
          this.heldNotes.clear();
          const message = 'Audio blocked — click a key or press again to enable sound';
          this.onStatusChange('error', message);
          this.onError(err instanceof Error ? err : new Error(message));
          return false;
        })
        .finally(() => {
          this.startPromise = null;
        });
    }

    return this.startPromise;
  }

  getDiagnostics() {
    let contextState = 'uninitialized';
    try {
      contextState = Tone.getContext().state;
    } catch {
      contextState = 'unavailable';
    }
    return {
      isInitialized: this.isInitialized,
      isStarted: this.isStarted,
      contextState,
      instrumentId: this.instrumentId,
      samplerReady: this.samplerReady,
      samplerFailed: this.samplerFailed,
      cachedInstrumentCount: this.instrumentCache.size,
    };
  }

  getInstrumentCacheStats() {
    return {
      cachedCount: this.instrumentCache.size,
      cachedIds: Array.from(this.instrumentCache.keys()),
      samplerReady: this.samplerReady,
      samplerFailed: this.samplerFailed,
      samplerLoading: this.samplerLoading,
    };
  }

  #flushPendingUnlockNotes() {
    if (this.pendingUnlockNotes.size === 0) return;
    const entries = Array.from(this.pendingUnlockNotes.entries());
    this.pendingUnlockNotes.clear();

    for (const [note, info] of entries) {
      if (this.heldNotes.has(note) || this.sustainedNotes.has(note)) {
        this.#playAttackNow(note, info.velocity);
      } else if (info.releasedEarly) {
        const bundle = this.#getOrCreateInstrumentBundle(this.instrumentId);
        const engine = this.#getPrimaryVoiceForBundle(bundle);
        if (engine) {
          try {
            engine.triggerAttackRelease(note, 0.22, Tone.now(), clamp(info.velocity, 0.1, 1));
          } catch {
            // Ignore voice allocation errors
          }
        }
      }
    }
  }

  #emitCurrentInstrumentStatus() {
    const meta = getInstrumentById(this.instrumentId);

    if (meta.usesSalamanderSampler) {
      if (this.samplerReady) {
        this.onStatusChange('ready', `${meta.label} Ready`);
      } else if (this.samplerFailed) {
        this.onStatusChange('fallback', `Studio Synth Active · ${meta.label}`);
      } else {
        this.onStatusChange('loading', `Synthesizer active · Loading samples for ${meta.label}…`);
      }
      return;
    }

    this.onStatusChange('ready', `${meta.label} Ready`);
  }

  #getPrimaryVoiceForBundle(bundle) {
    if (bundle.meta.usesSalamanderSampler && this.samplerReady && this.sharedSampler) {
      return this.sharedSampler;
    }
    return bundle.synth;
  }

  triggerNoteAttack(note, velocity = 0.85) {
    if (!note) return;
    const meta = getInstrumentById(this.instrumentId);
    const scale = meta.soundProfile.velocityScale ?? 1;
    const safeVelocity = clamp(velocity * scale, 0.1, 1);

    // Ensure Web Audio context resumes on first user interaction without blocking UI or duplicating attacks
    if (!this.isStarted || Tone.getContext().state !== 'running') {
      this.heldNotes.add(note);
      this.pendingUnlockNotes.set(note, {
        velocity: safeVelocity,
        releasedEarly: false,
      });
      this.ensureStarted();
      return;
    }

    this.#playAttackNow(note, safeVelocity);
  }

  #playAttackNow(note, velocity) {
    if (!this.isInitialized) return;
    const bundle = this.#getOrCreateInstrumentBundle(this.instrumentId);
    const engine = this.#getPrimaryVoiceForBundle(bundle);
    if (!engine) return;

    const now = Tone.now();
    let attackTime = now;

    if (this.sustainedNotes.has(note)) {
      this.#releaseVoice(note, now);
      this.sustainedNotes.delete(note);
      this.onSustainChange(note, false);
      // Offset re-attack slightly so release and attack do not collide at identical Web Audio time
      attackTime = now + 0.005;
    }

    this.heldNotes.add(note);
    const safeVel = clamp(velocity, 0.1, 1);

    try {
      engine.triggerAttack(note, attackTime, safeVel);
    } catch {
      // Guard polyphony edge cases
    }

    if (bundle.detuneSynth) {
      try {
        bundle.detuneSynth.triggerAttack(note, attackTime, safeVel * 0.85);
      } catch {
        // Guard detune layer edge cases
      }
    }
  }

  triggerNoteRelease(note) {
    if (!note) return;
    this.heldNotes.delete(note);

    const pending = this.pendingUnlockNotes.get(note);
    if (pending) {
      if (this.sustainEnabled) {
        this.sustainedNotes.add(note);
        this.onSustainChange(note, true);
      } else {
        pending.releasedEarly = true;
      }
      return;
    }

    if (this.sustainEnabled) {
      this.sustainedNotes.add(note);
      this.onSustainChange(note, true);
      return;
    }

    this.#releaseVoice(note);
  }

  #releaseVoice(note, time = Tone.now()) {
    if (!this.isInitialized) return;

    if (this.samplerReady && this.sharedSampler) {
      try {
        this.sharedSampler.triggerRelease(note, time);
      } catch {
        // Ignore inactive note releases
      }
    }

    for (const bundle of this.instrumentCache.values()) {
      try {
        bundle.synth.triggerRelease(note, time);
      } catch {
        // Ignore inactive note releases
      }
      if (bundle.detuneSynth) {
        try {
          bundle.detuneSynth.triggerRelease(note, time);
        } catch {
          // Ignore inactive note releases
        }
      }
    }
  }

  releaseAllNotes() {
    this.heldNotes.clear();
    this.pendingUnlockNotes.clear();
    const previouslySustained = Array.from(this.sustainedNotes);
    this.sustainedNotes.clear();
    for (const note of previouslySustained) {
      this.onSustainChange(note, false);
    }

    if (!this.isInitialized) return;
    const now = Tone.now();

    if (this.samplerReady && this.sharedSampler) {
      try {
        this.sharedSampler.releaseAll(now);
      } catch {
        // Ignore release errors
      }
    }

    for (const bundle of this.instrumentCache.values()) {
      try {
        bundle.synth.releaseAll(now);
      } catch {
        // Ignore release errors
      }
      if (bundle.detuneSynth) {
        try {
          bundle.detuneSynth.releaseAll(now);
        } catch {
          // Ignore release errors
        }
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
    const nextMeta = getInstrumentById(instrumentId);
    if (nextMeta.id === this.instrumentId) return;

    this.stopPreview();
    this.releaseAllNotes();
    this.instrumentId = nextMeta.id;

    if (this.isInitialized) {
      this.#prepareActiveInstrument();
    }
  }

  async previewInstrument(instrumentId) {
    const meta = getInstrumentById(instrumentId);

    if (this.previewingInstrumentId === meta.id) {
      this.stopPreview();
      return { playing: false, instrumentId: meta.id };
    }

    this.stopPreview();
    const started = await this.ensureStarted();
    if (!started) {
      return { playing: false, instrumentId: meta.id };
    }

    const bundle = this.#getOrCreateInstrumentBundle(meta.id);
    const useSampler =
      meta.usesSalamanderSampler && meta.id === this.instrumentId && this.samplerReady && this.sharedSampler;
    const voice = useSampler ? this.sharedSampler : bundle.synth;

    const notes = meta.previewNotes?.length ? meta.previewNotes : ['C4', 'E4', 'G4', 'B4'];
    const stepMs = 135;
    const holdMs = 520;

    this.previewingInstrumentId = meta.id;
    this.onPreviewChange(meta.id, true);

    notes.forEach((note, index) => {
      const startTimer = setTimeout(() => {
        if (this.previewingInstrumentId !== meta.id) return;
        try {
          const vel = clamp(0.76 * (meta.soundProfile.velocityScale ?? 1), 0.15, 0.95);
          voice.triggerAttack(note, Tone.now(), vel);
          if (bundle.detuneSynth) {
            bundle.detuneSynth.triggerAttack(note, Tone.now(), vel * 0.85);
          }
          this.activePreviewNotes.push({ voice, detuneSynth: bundle.detuneSynth, note });
        } catch {
          // Guard preview polyphony errors
        }
      }, index * stepMs);
      this.previewTimers.push(startTimer);
    });

    const totalMs = (notes.length - 1) * stepMs + holdMs;
    const stopTimer = setTimeout(() => {
      this.stopPreview();
    }, totalMs);
    this.previewTimers.push(stopTimer);

    return { playing: true, instrumentId: meta.id };
  }

  stopPreview() {
    for (const timerId of this.previewTimers) {
      clearTimeout(timerId);
    }
    this.previewTimers = [];

    if (this.activePreviewNotes.length > 0) {
      const now = Tone.now();
      for (const item of this.activePreviewNotes) {
        if (!this.heldNotes.has(item.note) && !this.sustainedNotes.has(item.note)) {
          try {
            item.voice.triggerRelease(item.note, now);
          } catch {
            // Ignore release errors
          }
          if (item.detuneSynth) {
            try {
              item.detuneSynth.triggerRelease(item.note, now);
            } catch {
              // Ignore release errors
            }
          }
        }
      }
      this.activePreviewNotes = [];
    }

    if (this.previewingInstrumentId !== null) {
      const prevId = this.previewingInstrumentId;
      this.previewingInstrumentId = null;
      this.onPreviewChange(prevId, false);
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
    this.stopPreview();

    if (this.samplerTimeoutId !== null) {
      clearTimeout(this.samplerTimeoutId);
      this.samplerTimeoutId = null;
    }

    this.releaseAllNotes();

    if (this.sharedSampler) {
      try {
        this.sharedSampler.dispose();
      } catch {
        // Ignore dispose errors
      }
      this.sharedSampler = null;
      this.sharedSamplerTarget = null;
    }

    for (const bundle of this.instrumentCache.values()) {
      for (const node of bundle.disposableNodes) {
        try {
          node.dispose();
        } catch {
          // Ignore dispose errors
        }
      }
    }
    this.instrumentCache.clear();

    if (this.mediaStreamDest) {
      try {
        this.masterVolume?.disconnect(this.mediaStreamDest);
      } catch {
        // Ignore disconnect error
      }
      this.mediaStreamDest = null;
    }

    this.chorus?.dispose();
    this.reverb?.dispose();
    this.compressor?.dispose();
    this.limiter?.dispose();
    this.masterVolume?.dispose();

    this.isInitialized = false;
    this.isStarted = false;
    this.samplerLoading = false;
    this.samplerReady = false;
    this.samplerFailed = false;
  }
}
