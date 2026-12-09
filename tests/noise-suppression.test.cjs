const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, '../src/noise-suppression.js'), 'utf8');
const filters = fs.readFileSync(path.join(__dirname, '../src/noise-voice-filter.js'), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup({ enabled = true, failWorklet = false, delayProcessedSwitch = false } = {}) {
  class Track extends EventTarget {
    constructor(kind = 'audio') { super(); this.kind = kind; this._enabled = true; this.readyState = 'live'; }
    get enabled() { return this._enabled; }
    set enabled(value) { this._enabled = Boolean(value); }
    stop() { this.readyState = 'ended'; }
    clone() { return new Track(this.kind); }
    applyConstraints(constraints) { this.applied = constraints; return Promise.resolve(); }
  }
  class Stream {
    constructor(tracks = []) { this.tracks = [...tracks]; }
    getTracks() { return [...this.tracks]; }
    getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
    clone() { return new Stream(this.tracks.map(track => track.clone())); }
  }
  class MediaElement extends EventTarget {
    constructor() { super(); this.volume = 1; this.paused = false; this._muted = false; this._srcObject = null; this.sinkId = ''; }
    get muted() { return this._muted; }
    set muted(value) { this._muted = Boolean(value); this.dispatchEvent(new Event('volumechange')); }
    get srcObject() { return this._srcObject; }
    set srcObject(value) { this._srcObject = value; }
    play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    setSinkId(id) { this.sinkId = id; return Promise.resolve(); }
  }
  class AudioElement extends MediaElement {}
  class Node {
    constructor() { this.connections = []; }
    connect(node) { this.connections.push(node); return node; }
    disconnect(node) { this.connections = node ? this.connections.filter(item => item !== node) : []; }
  }
  const contexts = [], worklets = [], players = [], calls = [], warnings = [], pendingSwitches = [], modules = [];
  class Context {
    constructor() {
      contexts.push(this);
      this.state = 'running'; this.sampleRate = 48000; this.destination = new Node();
      this.audioWorklet = { addModule: async url => { if (failWorklet) throw Error('CSP'); modules.push(url); } };
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createMediaStreamSource() { return new Node(); }
    createMediaStreamDestination() { const node = new Node(); node.stream = new Stream([new Track()]); return node; }
    createBiquadFilter() { const node = new Node(); node.frequency = {}; node.Q = {}; return node; }
    createWaveShaper() { return new Node(); }
  }
  class Worklet extends Node {
    constructor(context, name, options) {
      super(); this.context = context; this.options = options; worklets.push(this);
      this.port = { postMessage(message) { if (message === 'destroy') this.destroyed = true; } };
      queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
    }
  }
  class Sender {
    constructor(track) { this.track = track; this.original = track; }
    replaceTrack(track) {
      if (delayProcessedSwitch && track !== this.original) {
        return new Promise(resolve => pendingSwitches.push(() => { this.track = track; resolve(); }));
      }
      this.track = track;
      return Promise.resolve();
    }
  }
  class PeerConnection {
    constructor() { this.senders = []; }
    addTrack(track) { const sender = new Sender(track); this.senders.push(sender); return sender; }
    addTransceiver(track) { return { sender: this.addTrack(track) }; }
    getSenders() { return [...this.senders]; }
    removeTrack(sender) { sender.track = null; }
    // Like Chrome: legacy stream APIs do not call the page-visible addTrack/removeTrack.
    addStream(stream) { for (const track of stream.getTracks()) this.senders.push(new Sender(track)); }
    removeStream(stream) {
      for (const sender of this.senders) if (stream.getTracks().includes(sender.track)) sender.track = null;
    }
    close() { this.closed = true; }
  }
  const window = new EventTarget();
  const phases = [];
  window.addEventListener('sona-audio-state', event => phases.push(event.detail.phase));
  window.RTCPeerConnection = PeerConnection;
  window.RTCRtpSender = Sender;
  class CustomEvent extends Event { constructor(name, options) { super(name); this.detail = options?.detail; } }
  const navigator = { mediaDevices: { getUserMedia: async constraints => {
    calls.push(constraints);
    return new Stream(constraints.audio ? [new Track()] : []);
  } } };
  function Audio() { const player = new AudioElement(); players.push(player); return player; }
  vm.runInNewContext(filters + '\n' + code, {
    navigator, window, CustomEvent, Event, MediaStream: Stream, MediaStreamTrack: Track,
    HTMLMediaElement: MediaElement, HTMLAudioElement: AudioElement, Audio,
    AudioContext: Context, AudioWorkletNode: Worklet, WebAssembly, Uint8Array,
    console: { info() {}, warn: (...args) => warnings.push(args.join(' ')) },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }),
    setTimeout, clearTimeout, setInterval, clearInterval
  });
  window.dispatchEvent(new CustomEvent('sona-audio-config', { detail: {
    enabled, baseUrl: 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/'
  } }));
  return { navigator, window, CustomEvent, Track, Stream, AudioElement, PeerConnection,
    contexts, worklets, players, calls, warnings, pendingSwitches, phases, modules };
}

test('outgoing call starts on original microphone and upgrades after RNNoise is ready', async () => {
  const s = setup();
  const stream = await s.navigator.mediaDevices.getUserMedia({ audio: true });
  const raw = stream.getAudioTracks()[0];
  const pc = new s.PeerConnection();
  const sender = pc.addTrack(raw, stream);
  assert.equal(sender.track, raw);
  await tick();
  assert.notEqual(sender.track, raw);
  assert.equal(raw.readyState, 'live');
  assert.equal(s.calls[0].audio.noiseSuppression, false);
  pc.close();
  assert.equal(s.contexts[0].state, 'closed');
});

test('processor failure returns the sender to the original microphone', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const pc = new s.PeerConnection();
  const sender = pc.addTrack(raw);
  await tick();
  const processed = sender.track;
  s.worklets[0].onprocessorerror();
  await tick();
  assert.equal(sender.track, raw);
  assert.equal(raw.readyState, 'live');
  assert.equal(processed.readyState, 'ended');
  assert.equal(s.contexts[0].state, 'closed');
  assert.equal(raw.applied.noiseSuppression, true);
});

test('disabling while the processed track is attaching restores the live microphone', async () => {
  const s = setup({ delayProcessedSwitch: true });
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  assert.equal(s.pendingSwitches.length, 1);
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: {
    enabled: false, baseUrl: 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/'
  } }));
  s.pendingSwitches.shift()();
  await tick();
  assert.equal(sender.track, raw);
  assert.equal(s.contexts[0].state, 'closed');
});

test('turning suppression back on filters the active microphone', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  assert.notEqual(sender.track, raw);
  const baseUrl = 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/';
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: { enabled: false, baseUrl } }));
  await tick();
  assert.equal(sender.track, raw);
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: { enabled: true, baseUrl } }));
  await tick();
  assert.notEqual(sender.track, raw);
  assert.equal(s.contexts.length, 2);
  assert.equal(s.contexts[0].state, 'closed');
});

test('enabling during fallback waits for the original microphone before filtering', async () => {
  const s = setup({ delayProcessedSwitch: true });
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  const baseUrl = 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/';
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: { enabled: false, baseUrl } }));
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: { enabled: true, baseUrl } }));
  s.pendingSwitches.shift()();
  await tick();
  assert.equal(s.contexts[0].state, 'closed');
  assert.equal(s.pendingSwitches.length, 1);
  s.pendingSwitches.shift()();
  await tick();
  assert.notEqual(sender.track, raw);
});

test('muting the original microphone also mutes processed audio', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  raw.enabled = false;
  assert.equal(sender.track.enabled, false);
  raw.enabled = true;
  assert.equal(sender.track.enabled, true);
});

test('fallback preserves mute and recovers when the audio context is interrupted', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  sender.track.enabled = false;
  s.contexts[0].state = 'interrupted';
  s.contexts[0].onstatechange();
  await tick();
  assert.equal(sender.track, raw);
  assert.equal(raw.enabled, false);
  assert.equal(s.contexts[0].state, 'closed');
});

test('repeated calls release every audio context', async () => {
  const s = setup();
  for (let i = 0; i < 4; i++) {
    const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
    const pc = new s.PeerConnection();
    pc.addTrack(raw);
    await tick();
    pc.close();
    raw.stop();
  }
  assert.equal(s.contexts.length, 4);
  assert.ok(s.contexts.every(context => context.state === 'closed'));
});

test('worklet setup failure leaves original outgoing audio attached', async () => {
  const s = setup({ failWorklet: true });
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  assert.equal(sender.track, raw);
  assert.equal(s.contexts[0].state, 'closed');
});

test('customer playback remains untouched', async () => {
  const s = setup();
  const element = new s.AudioElement();
  const remote = new s.Stream([new s.Track()]);
  element.srcObject = remote;
  await tick();
  assert.equal(element.srcObject, remote);
  assert.equal(s.players.length, 0);
  assert.equal(element.muted, false);
  assert.equal(s.contexts.length, 0);
});

test('disabled suppression uses original capture without any processor', async () => {
  const s = setup({ enabled: false });
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  assert.equal(sender.track, raw);
  assert.equal(s.contexts.length, 0);
});

test('a microphone captured while off can be filtered without restarting the call', async () => {
  const s = setup({ enabled: false });
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  const baseUrl = 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/';
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: { enabled: true, baseUrl } }));
  await tick();
  assert.notEqual(sender.track, raw);
  assert.equal(s.contexts.length, 1);
});

test('replacing the sender with its original microphone resumes filtering', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  const sender = new s.PeerConnection().addTrack(raw);
  await tick();
  assert.notEqual(sender.track, raw);
  await sender.replaceTrack(raw);
  await tick();
  assert.notEqual(sender.track, raw);
  assert.equal(s.contexts.length, 2);
  assert.equal(s.contexts[0].state, 'closed');
});


test('status reports filtering, fallback, and off truthfully', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  new s.PeerConnection().addTrack(raw);
  await tick();
  assert.equal(s.phases.at(-1), 'filtering');
  s.worklets[0].onprocessorerror();
  await tick();
  assert.equal(s.phases.at(-1), 'fallback');
  s.window.dispatchEvent(new s.CustomEvent('sona-audio-config', { detail: {
    enabled: false, baseUrl: 'chrome-extension://' + 'a'.repeat(32) + '/vendor/rnnoise/'
  } }));
  assert.equal(s.phases.at(-1), 'off');
});


test('page exit ends status without publishing a stale filtering state', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  new s.PeerConnection().addTrack(raw);
  await tick();
  assert.equal(s.phases.at(-1), 'filtering');
  s.window.dispatchEvent(new Event('pagehide'));
  await tick();
  assert.equal(s.phases.at(-1), 'closed');
});

test('agent microphone is captured without browser auto-gain and runs through the voice gate', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: true } })).getAudioTracks()[0];
  const pc = new s.PeerConnection();
  pc.addTrack(raw);
  await tick();
  assert.equal(s.calls[0].audio.autoGainControl, false);
  const gate = s.modules.findIndex(url => url.endsWith('/sona-voice-gate.js'));
  const processor = s.modules.findIndex(url => url.endsWith('/rnnoiseWorkletProcessor.js'));
  assert.ok(gate >= 0 && gate < processor, 'gate must load before the RNNoise processor');
  assert.equal(s.worklets[0].options.processorOptions.gate, true);
});

test('fallback hands noise suppression and auto-gain back to the browser', async () => {
  const s = setup();
  const raw = (await s.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  new s.PeerConnection().addTrack(raw);
  await tick();
  s.worklets[0].onprocessorerror();
  await tick();
  assert.deepEqual({ ...raw.applied }, { noiseSuppression: true, autoGainControl: true });
});

test('a microphone sent with legacy addStream is filtered and removable', async () => {
  const s = setup();
  const stream = await s.navigator.mediaDevices.getUserMedia({ audio: true });
  const raw = stream.getAudioTracks()[0];
  const pc = new s.PeerConnection();
  pc.addStream(stream);
  const [sender] = pc.getSenders();
  await tick();
  assert.notEqual(sender.track, raw, 'addStream sender should carry the processed track');
  assert.equal(s.phases.at(-1), 'filtering');
  pc.removeStream(stream);
  assert.equal(sender.track, null, 'removeStream must stop the processed track too');
  assert.equal(s.contexts[0].state, 'closed');
});

test('a microphone that bypassed Sona is reported, not silently treated as ready', async () => {
  const s = setup();
  const foreign = new s.Track();
  new s.PeerConnection().addTrack(foreign);
  await tick();
  assert.equal(s.warnings.filter(text => text.includes('without passing through Sona')).length, 1);
  const report = s.window.SonaOutgoing.diagnose();
  assert.equal(report.micsNotThroughSona, 1);
  assert.equal(report.senders.length, 0);
});
