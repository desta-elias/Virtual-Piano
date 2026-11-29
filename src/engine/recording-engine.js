import { getKeyByNote } from '../config/notes.js';
import { downloadBlob } from '../utils/helpers.js';

function encodeVLQ(value) {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

export function buildMidiFileBytes(recordedNotes) {
  const ticksPerBeat = 480;
  const tempoMicroseconds = 500000; // 120 BPM => 500,000 us/beat => 960 ticks/sec
  const msToTicks = (ms) => Math.max(0, Math.round((ms * ticksPerBeat * 1000) / tempoMicroseconds));

  const sortedNotes = [...recordedNotes].sort((a, b) => a.noteOnTime - b.noteOnTime);
  const midiNotes = [];

  for (const item of sortedNotes) {
    const keyInfo = getKeyByNote(item.note);
    if (!keyInfo) continue;
    const vel = Math.min(127, Math.max(1, Math.round((item.velocity ?? 0.85) * 127)));
    const onTick = msToTicks(item.noteOnTime);
    const rawOffTick = Math.max(onTick + 12, msToTicks(item.noteOffTime));
    midiNotes.push({ midi: keyInfo.midi, vel, onTick, offTick: rawOffTick });
  }

  // Prevent same-pitch Note Off from crossing into a subsequent Note On tick
  for (let i = 0; i < midiNotes.length; i += 1) {
    const cur = midiNotes[i];
    for (let j = i + 1; j < midiNotes.length; j += 1) {
      if (midiNotes[j].midi === cur.midi) {
        if (cur.offTick > midiNotes[j].onTick) {
          cur.offTick = Math.max(cur.onTick + 1, midiNotes[j].onTick);
        }
        break;
      }
    }
  }

  const midiEvents = [];
  for (const note of midiNotes) {
    midiEvents.push({ tick: note.onTick, type: 0x90, midi: note.midi, vel: note.vel });
    midiEvents.push({ tick: note.offTick, type: 0x80, midi: note.midi, vel: 0 });
  }

  midiEvents.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    return a.type - b.type; // Note Off (0x80) before Note On (0x90) at identical tick
  });

  const trackData = [];
  // Meta Tempo Event: FF 51 03 tt tt tt
  trackData.push(0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20);

  let lastTick = 0;
  for (const ev of midiEvents) {
    const delta = Math.max(0, ev.tick - lastTick);
    lastTick = ev.tick;
    trackData.push(...encodeVLQ(delta), ev.type, ev.midi, ev.vel);
  }

  // Meta End of Track: FF 2F 00
  trackData.push(0x00, 0xff, 0x2f, 0x00);

  const trackLen = trackData.length;
  const headerChunk = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    0x00, 0x00, 0x00, 0x06, // header size = 6
    0x00, 0x00, // Format 0
    0x00, 0x01, // 1 track
    (ticksPerBeat >> 8) & 0xff,
    ticksPerBeat & 0xff,
  ];

  const trackChunkHeader = [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    (trackLen >> 24) & 0xff,
    (trackLen >> 16) & 0xff,
    (trackLen >> 8) & 0xff,
    trackLen & 0xff,
  ];

  return new Uint8Array([...headerChunk, ...trackChunkHeader, ...trackData]);
}

export function getSupportedAudioMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return null;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (typeof window.MediaRecorder.isTypeSupported === 'function' && window.MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class RecordingEngine {
  constructor(options = {}) {
    this.onStateChange = options.onStateChange || (() => {});
    this.onTimerUpdate = options.onTimerUpdate || (() => {});
    this.onPlaybackNoteOn = options.onPlaybackNoteOn || (() => {});
    this.onPlaybackNoteOff = options.onPlaybackNoteOff || (() => {});
    this.onPlaybackStopAll = options.onPlaybackStopAll || (() => {});
    this.audioEngine = options.audioEngine || null;

    this.state = 'idle'; // 'idle' | 'recording' | 'playing' | 'paused' | 'rendering'
    this.recordedNotes = [];
    this.openNotes = new Map(); // Map<noteName, pendingNoteObj>

    this.recordStartPerf = 0;
    this.totalDurationMs = 0;

    // Playback scheduler state
    this.playbackRafId = null;
    this.playbackStartPerf = 0;
    this.playbackOffsetMs = 0;
    this.triggeredEventIds = new Set();
    this.releasedEventIds = new Set();
    this.activePlaybackNotes = new Set();
    this.tailTimeoutId = null;

    // Audio export state
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.renderCancelled = false;
    this.eventSeq = 0;
  }

  getState() {
    return {
      state: this.state,
      noteCount: this.recordedNotes.length,
      totalDurationMs: this.totalDurationMs,
      hasRecording: this.recordedNotes.length > 0,
    };
  }

  #emitState() {
    this.onStateChange(this.getState());
  }

  startRecording() {
    this.stop();
    this.recordedNotes = [];
    this.openNotes.clear();
    this.totalDurationMs = 0;
    this.recordStartPerf = performance.now();
    this.state = 'recording';
    this.#emitState();
    this.#startTimerLoop();
  }

  recordNoteOn(note, velocity = 0.85, timestampMs = null) {
    if (this.state !== 'recording' || !note) return;
    const nowMs =
      typeof timestampMs === 'number'
        ? Math.max(0, timestampMs)
        : Math.max(0, performance.now() - this.recordStartPerf);

    // Close existing open note if re-triggered before release
    if (this.openNotes.has(note)) {
      this.recordNoteOff(note, nowMs);
    }

    // Ensure no earlier note of the same pitch overlaps past this note-on timestamp
    for (let i = this.recordedNotes.length - 1; i >= 0; i -= 1) {
      const prev = this.recordedNotes[i];
      if (prev.note === note) {
        if (prev.noteOffTime > nowMs) {
          prev.noteOffTime = Math.max(prev.noteOnTime + 1, nowMs);
          prev.duration = prev.noteOffTime - prev.noteOnTime;
        }
        break;
      }
    }

    const keyInfo = getKeyByNote(note);
    this.eventSeq += 1;
    const entry = {
      id: `${note}-${this.eventSeq}`,
      note,
      midi: keyInfo ? keyInfo.midi : null,
      velocity,
      noteOnTime: nowMs,
      noteOffTime: nowMs,
      duration: 0,
    };
    this.openNotes.set(note, entry);
  }

  recordNoteOff(note, timestampMs = null) {
    if (this.state !== 'recording' || !note) return;
    const entry = this.openNotes.get(note);
    if (!entry) return;

    const rawMs =
      typeof timestampMs === 'number'
        ? Math.max(0, timestampMs)
        : Math.max(0, performance.now() - this.recordStartPerf);
    const nowMs = Math.max(entry.noteOnTime + 4, rawMs);
    entry.noteOffTime = nowMs;
    entry.duration = nowMs - entry.noteOnTime;
    this.recordedNotes.push(entry);
    this.openNotes.delete(note);
    this.totalDurationMs = Math.max(this.totalDurationMs, nowMs);
  }

  stop(timestampMs = null) {
    if (this.state === 'recording') {
      const endMs =
        typeof timestampMs === 'number'
          ? Math.max(0, timestampMs)
          : Math.max(0, performance.now() - this.recordStartPerf);
      for (const entry of this.openNotes.values()) {
        entry.noteOffTime = Math.max(entry.noteOnTime + 10, endMs);
        entry.duration = entry.noteOffTime - entry.noteOnTime;
        this.recordedNotes.push(entry);
      }
      this.openNotes.clear();
      this.recordedNotes.sort((a, b) => a.noteOnTime - b.noteOnTime);
      this.totalDurationMs =
        this.recordedNotes.length > 0
          ? this.recordedNotes.reduce((max, item) => Math.max(max, item.noteOffTime), 0)
          : 0;
      this.state = 'idle';
      this.#stopTimerLoop();
      this.onTimerUpdate(this.totalDurationMs);
      this.#emitState();
      return;
    }

    if (this.state === 'playing' || this.state === 'paused' || this.state === 'rendering') {
      this.#cancelPlaybackTimers();
      if (this.state === 'rendering') {
        this.renderCancelled = true;
      }
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        try {
          this.mediaRecorder.stop();
        } catch {
          // Ignore recorder stop errors
        }
      }
      this.mediaRecorder = null;
      this.activePlaybackNotes.clear();
      this.onPlaybackStopAll();
      this.playbackOffsetMs = 0;
      this.state = 'idle';
      this.onTimerUpdate(0);
      this.#emitState();
    }
  }

  play() {
    if (this.recordedNotes.length === 0) return;
    if (this.state === 'paused') {
      this.resume();
      return;
    }

    this.stop();
    this.playbackOffsetMs = 0;
    this.triggeredEventIds.clear();
    this.releasedEventIds.clear();
    this.activePlaybackNotes.clear();
    this.state = 'playing';
    this.playbackStartPerf = performance.now();
    this.#emitState();
    this.#runPlaybackLoop();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.playbackOffsetMs = Math.max(0, performance.now() - this.playbackStartPerf);
    this.#cancelPlaybackTimers();
    this.activePlaybackNotes.clear();
    this.onPlaybackStopAll();
    this.state = 'paused';
    this.onTimerUpdate(this.playbackOffsetMs);
    this.#emitState();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.playbackStartPerf = performance.now() - this.playbackOffsetMs;

    // Mark events that already ended before the resume point as completed
    for (const ev of this.recordedNotes) {
      if (ev.noteOffTime <= this.playbackOffsetMs) {
        this.triggeredEventIds.add(ev.id);
        this.releasedEventIds.add(ev.id);
      } else if (ev.noteOnTime < this.playbackOffsetMs && ev.noteOffTime > this.playbackOffsetMs) {
        // Re-trigger notes spanning across pause position so sustained phrasing continues
        this.triggeredEventIds.add(ev.id);
        this.activePlaybackNotes.add(ev.note);
        this.onPlaybackNoteOn(ev.note, ev.velocity, ev.id);
      }
    }

    this.#emitState();
    this.#runPlaybackLoop();
  }

  clear() {
    this.stop();
    this.recordedNotes = [];
    this.openNotes.clear();
    this.totalDurationMs = 0;
    this.playbackOffsetMs = 0;
    this.onTimerUpdate(0);
    this.#emitState();
  }

  exportMidi(filename = 'atelier-grand-recording.mid') {
    if (this.recordedNotes.length === 0) {
      return { ok: false, message: 'Record a performance before exporting MIDI.' };
    }
    const bytes = buildMidiFileBytes(this.recordedNotes);
    const blob = new Blob([bytes], { type: 'audio/midi' });
    downloadBlob(blob, filename);
    return { ok: true, message: 'MIDI file exported.' };
  }

  async exportAudio() {
    if (this.recordedNotes.length === 0) {
      return { ok: false, message: 'Record a performance before exporting audio.' };
    }

    const mime = getSupportedAudioMimeType();
    if (mime === null) {
      return {
        ok: false,
        message: 'MediaRecorder is not supported in this browser. Use Export MIDI instead.',
      };
    }

    if (!this.audioEngine) {
      return { ok: false, message: 'Audio engine is unavailable.' };
    }

    await this.audioEngine.ensureStarted();
    const stream = this.audioEngine.getAudioCaptureStream();
    if (!stream) {
      return {
        ok: false,
        message: 'Web Audio stream capture is unavailable in this browser. Use Export MIDI instead.',
      };
    }

    this.stop();
    this.recordedChunks = [];
    this.renderCancelled = false;

    try {
      this.mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      return {
        ok: false,
        message: 'Audio recording codec unavailable in this browser. Use Export MIDI instead.',
      };
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const usedMime = this.mediaRecorder.mimeType || mime || 'audio/webm';
      const extension = usedMime.includes('ogg') ? 'ogg' : usedMime.includes('mp4') ? 'm4a' : 'webm';

      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && !this.renderCancelled) {
          this.recordedChunks.push(ev.data);
        }
      };

      this.mediaRecorder.onerror = () => {
        this.recordedChunks = [];
        this.mediaRecorder = null;
        this.#cancelPlaybackTimers();
        this.onPlaybackStopAll();
        this.state = 'idle';
        this.onTimerUpdate(0);
        this.#emitState();
        finish({
          ok: false,
          message: 'Audio encoding failed in this browser. Use Export MIDI instead.',
        });
      };

      this.mediaRecorder.onstop = () => {
        if (this.renderCancelled) {
          this.recordedChunks = [];
          this.renderCancelled = false;
          finish({ ok: false, message: 'Audio export cancelled.' });
          return;
        }
        if (this.recordedChunks.length > 0) {
          const blob = new Blob(this.recordedChunks, { type: usedMime });
          downloadBlob(blob, `atelier-grand-audio.${extension}`);
          finish({ ok: true, message: `Audio exported (${extension.toUpperCase()}).` });
        } else {
          finish({ ok: false, message: 'Audio export produced empty data.' });
        }
        this.recordedChunks = [];
      };

      this.mediaRecorder.start(100);
      this.playbackOffsetMs = 0;
      this.triggeredEventIds.clear();
      this.releasedEventIds.clear();
      this.activePlaybackNotes.clear();
      this.state = 'rendering';
      this.playbackStartPerf = performance.now();
      this.#emitState();
      this.#runPlaybackLoop({ finishRecorderOnEnd: true });
    });
  }

  #startTimerLoop() {
    this.#cancelPlaybackTimers();
    const tick = () => {
      if (this.state !== 'recording') return;
      this.onTimerUpdate(performance.now() - this.recordStartPerf);
      this.playbackRafId = requestAnimationFrame(tick);
    };
    this.playbackRafId = requestAnimationFrame(tick);
  }

  #runPlaybackLoop(options = {}) {
    this.#cancelPlaybackTimers();
    const finishRecorderOnEnd = Boolean(options.finishRecorderOnEnd);

    const step = () => {
      if (this.state !== 'playing' && this.state !== 'rendering') return;

      const elapsed = Math.max(0, performance.now() - this.playbackStartPerf);
      this.onTimerUpdate(Math.min(elapsed, this.totalDurationMs));

      for (const ev of this.recordedNotes) {
        if (!this.triggeredEventIds.has(ev.id) && elapsed >= ev.noteOnTime) {
          this.triggeredEventIds.add(ev.id);
          this.activePlaybackNotes.add(ev.note);
          this.onPlaybackNoteOn(ev.note, ev.velocity, ev.id);
        }
        if (!this.releasedEventIds.has(ev.id) && elapsed >= ev.noteOffTime) {
          this.releasedEventIds.add(ev.id);
          this.activePlaybackNotes.delete(ev.note);
          this.onPlaybackNoteOff(ev.note, ev.id);
        }
      }

      if (elapsed >= this.totalDurationMs) {
        this.onPlaybackStopAll();
        this.activePlaybackNotes.clear();

        if (finishRecorderOnEnd && this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
          this.tailTimeoutId = setTimeout(() => {
            if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
              this.mediaRecorder.stop();
            }
            this.mediaRecorder = null;
            this.state = 'idle';
            this.onTimerUpdate(0);
            this.#emitState();
          }, 950);
          return;
        }

        this.state = 'idle';
        this.playbackOffsetMs = 0;
        this.onTimerUpdate(0);
        this.#emitState();
        return;
      }

      this.playbackRafId = requestAnimationFrame(step);
    };

    this.playbackRafId = requestAnimationFrame(step);
  }

  #cancelPlaybackTimers() {
    if (this.playbackRafId !== null) {
      cancelAnimationFrame(this.playbackRafId);
      this.playbackRafId = null;
    }
    if (this.tailTimeoutId !== null) {
      clearTimeout(this.tailTimeoutId);
      this.tailTimeoutId = null;
    }
  }

  #stopTimerLoop() {
    this.#cancelPlaybackTimers();
  }
}
