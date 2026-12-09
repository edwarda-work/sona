# Sona

Sona is a Chrome extension for Fido agents. On the call sites listed in `src/manifest.json` (the agent call platform and Google Meet), it:

- **Noise cancellation**: filters the agent's microphone with RNNoise and a headset voice gate (on by default).
- **Clearer customer audio (beta)**: filters the caller's voice before the agent hears it (off by default).
- **Auto-close call popup**: closes the XCALLY customer popup tab when a call ends (on by default).

All audio is processed locally in the browser. Sona sends nothing over the network and stores no audio, transcripts or customer data. See [docs/privacy.md](docs/privacy.md).

## Layout

```
src/
  manifest.json
  background/service-worker.js   per-tab status store (chrome.storage.session)
  content/
    isolated/bridge.js           the only page script with chrome.* access; validates everything from the page
    main/                        runs in the call site's own JavaScript world
      audio-runtime.js           shared RNNoise loading, worklet setup and health checks
      voice-filter.js            rumble filter, customer leveller, peak limiter
      outgoing-audio.js          agent microphone pipeline
      incoming-audio.js          customer audio pipeline (beta)
      xcally-popup-closer.js     closes the customer popup when a call ends
  popup/                         settings and status UI
  shared/                        settings defaults and status phases, used by bridge, worker and popup
  worklet/voice-gate.js          Sona's own AudioWorklet code
  vendor/rnnoise/                third-party code only (see vendor/rnnoise/README.md)
tests/
  unit/                          node:test suites, run by CI
  browser/                       Chrome smoke tests with fake devices
  helpers/                       shared test helpers
```

`build.mjs` copies `src/` to `dist/` and fails if the manifest references a missing file, if the content scripts and audio assets cover different sites, if a new permission appears, or if the `package.json` and manifest versions differ.

## Build and install

Use Node 24 (`nvm use 24`). The Freshworks FDK installs an Intel-only `node` early on `PATH`, which fails on Apple Silicon with "Bad CPU type".

```
npm test
npm run build
```

In `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `dist/`. Reload any open call or meeting tabs.

The call site asks for microphone permission. Sona does not. A call starts on the original microphone and switches to the filtered track once RNNoise is ready. If processing fails, Sona restores the original microphone and asks the browser for its own noise suppression.

## Verification

- `npm test` runs the unit tests for microphone and customer-audio lifecycles, status, the voice gate and popup auto-close.
- `python3 tests/browser/outgoing-audio.py "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` runs a one-minute fake-microphone call and ten repeated calls. It checks that customer playback is untouched and that audio contexts close. It needs Python's `websockets` package.
- `python3 tests/browser/incoming-audio.py <chrome>` runs a loopback call with synthesized speech. It checks that the customer is audible at once, that playback switches to the processed stream and keeps a usable level, that toggling the setting restores the original, and that contexts close.

In DevTools on a call tab (select the call's frame first), `SonaOutgoing.diagnose()` and `SonaIncoming.diagnose()` show what each sender and media element is carrying.

Before team rollout, pilot with agents for a full shift on the call platform and in long, repeated Google Meet meetings. Check mute, hold, headset changes, and switching Sona on and off mid-call.
