export class NoteEngine {
  constructor(options = {}) {
    this.audioEngine = options.audioEngine;
    this.onVisualNoteChange = options.onVisualNoteChange || (() => {});
    this.onRecordNoteOn = options.onRecordNoteOn || (() => {});
    this.onRecordNoteOff = options.onRecordNoteOff || (() => {});

    // Map<noteName, Set<sourceId>>
    this.activeSources = new Map();
  }

  noteOn(note, sourceId = 'pointer', velocity = 0.85) {
    if (!note) return;

    let sources = this.activeSources.get(note);
    const wasActive = Boolean(sources && sources.size > 0);

    if (!sources) {
      sources = new Set();
      this.activeSources.set(note, sources);
    }

    if (sources.has(sourceId)) return;
    sources.add(sourceId);

    if (!wasActive) {
      this.audioEngine?.triggerNoteAttack(note, velocity);
      this.onVisualNoteChange(note, true);
      if (!sourceId.startsWith('playback')) {
        this.onRecordNoteOn(note, velocity);
      }
    }
  }

  noteOff(note, sourceId = 'pointer') {
    if (!note) return;
    const sources = this.activeSources.get(note);
    if (!sources || !sources.has(sourceId)) return;

    sources.delete(sourceId);
    if (sources.size === 0) {
      this.activeSources.delete(note);
      this.audioEngine?.triggerNoteRelease(note);
      this.onVisualNoteChange(note, false);
      if (!sourceId.startsWith('playback')) {
        this.onRecordNoteOff(note);
      }
    }
  }

  releaseBySourcePrefix(prefix) {
    const entries = Array.from(this.activeSources.entries());
    for (const [note, sources] of entries) {
      for (const sourceId of Array.from(sources)) {
        if (sourceId.startsWith(prefix)) {
          this.noteOff(note, sourceId);
        }
      }
    }
  }

  releaseAll() {
    const activeNotes = Array.from(this.activeSources.keys());
    for (const note of activeNotes) {
      const sources = this.activeSources.get(note);
      const hadLiveInput =
        Boolean(sources) && Array.from(sources).some((sourceId) => !sourceId.startsWith('playback'));
      this.activeSources.delete(note);
      this.onVisualNoteChange(note, false);
      if (hadLiveInput) {
        this.onRecordNoteOff(note);
      }
    }
    this.audioEngine?.releaseAllNotes();
  }
}
