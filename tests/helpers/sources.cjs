// One place that knows where source files live, so moving a file is one edit.
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '../../src');
const read = relative => fs.readFileSync(path.join(SRC, relative), 'utf8');

const paths = Object.freeze({
  audioRuntime: 'content/main/audio-runtime.js',
  voiceFilter: 'content/main/voice-filter.js',
  outgoing: 'content/main/outgoing-audio.js',
  incoming: 'content/main/incoming-audio.js',
  callSites: 'content/main/call-sites.js',
  xcally: 'content/main/xcally-popup-closer.js',
  bridge: 'content/isolated/bridge.js',
  serviceWorker: 'background/service-worker.js',
  statusPhases: 'shared/status-phases.js',
  settings: 'shared/settings.js',
  voiceGate: 'worklet/voice-gate.js'
});

// Concatenate scripts in manifest order, as Chrome runs them in one world.
const bundle = (...names) => names.map(name => read(paths[name])).join('\n');

// What the isolated bridge sends: the extension root.
const BASE_URL = 'chrome-extension://' + 'a'.repeat(32) + '/';

module.exports = { SRC, read, paths, bundle, BASE_URL, abs: name => path.join(SRC, paths[name]) };
