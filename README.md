# Atelier Grand — Virtual Studio Piano

A professional, responsive 88-key virtual piano studio built with Vanilla JavaScript (ES6+), HTML5, CSS3, Vite, Tone.js, and the Web Audio API.

## Features

- **Complete 88-Key Keyboard (`A0`–`C8`)**: 52 white keys and 36 black keys with accurate positioning, octave quick-jump controls, and horizontal scrolling across desktop, tablet, and mobile viewports.
- **Multi-Source Polyphonic Input**:
  - Mouse click & drag glissando.
  - Multi-touch touchscreen support with independent per-pointer tracking.
  - Physical computer keyboard (`A`–`[` default layout) with octave shifting (`−` / `+`), momentary `Space` sustain, and customizable key remapping.
- **Tone.js Audio Engine**:
  - **Acoustic Grand**: Salamander Grand Piano `Tone.Sampler` with automatic harmonic synthesizer fallback when offline or buffering.
  - **Electric Rhodes**: Warm FM tine electric piano.
  - **Soft Felt**: Muted felt upright piano.
  - Master volume, damper sustain pedal, hall reverb, and stereo chorus.
- **Performance Recorder & Export**:
  - Records note pitch, timestamps, and durations with pause/resume playback.
  - Instant Standard MIDI File (`.mid`) export.
  - Real-time Web Audio export (`.webm` / `.ogg`) via `MediaRecorder` where supported by the browser.
- **LocalStorage Persistence**: Automatically saves volume, instrument voice, octave, effects, display toggles, and custom key mappings.

## Architecture

```
src/
├── main.js                 # Application composition and state coordination
├── components/             # Modular UI components (piano, key, toolbar, controls, settings)
├── engine/                 # AudioEngine, NoteEngine, KeyboardEngine, RecordingEngine
├── config/                 # 88-key definitions, default keyboard map, studio settings
├── utils/                  # DOM helpers, LocalStorage persistence, utilities
└── styles/                 # CSS custom properties, piano keybed, controls, responsive rules
tests/
└── piano-engines.test.js   # Automated unit tests for note, keyboard, recording, and storage logic
```

## Development

```bash
npm install
npm run dev      # Starts Vite dev server on http://localhost:3000
npm test         # Runs automated engine & MIDI unit tests
npm run lint     # Validates JS syntax via tsc --noEmit
npm run build    # Builds production bundle in dist/
```

## Browser Audio Export Notes

Audio export captures the live Web Audio output through `MediaRecorder`. Chromium and Firefox browsers export `.webm` or `.ogg` audio files; browsers that do not support `MediaRecorder` for Web Audio streams can always export Standard MIDI (`.mid`) files instantaneously.
