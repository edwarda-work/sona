// MAIN world: RNNoise plumbing shared by outgoing-audio.js and incoming-audio.js.
// A top-level const is not a window property, so page scripts cannot replace it.
const SonaAudioRuntime = (() => {
  const STARTUP_MS = 3000;
  const HEARTBEAT_MS = 2500;
  const PROCESSOR_NAME = '@sapphi-red/web-noise-suppressor/rnnoise';
  const ASSETS = Object.freeze({
    voiceGate: 'worklet/voice-gate.js',
    processor: 'vendor/rnnoise/rnnoiseWorkletProcessor.js',
    model: 'vendor/rnnoise/rnnoise.wasm',
    modelSimd: 'vendor/rnnoise/rnnoise_simd.wasm'
  });
  // Smallest module using a SIMD instruction; validates only where SIMD works.
  const SIMD_PROBE = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
  ]);
  // The page can dispatch its own config events, so only accept the root of a
  // packaged extension. Assets are then loaded from fixed relative paths.
  const EXTENSION_ROOT = /^chrome-extension:\/\/[a-p]{32}\/$/;
  const modelCache = new Map();

  function withTimeout(promise, label, ms = STARTUP_MS) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })
    ]).finally(() => clearTimeout(timer));
  }

  function isExtensionRoot(baseUrl) {
    return typeof baseUrl === 'string' && EXTENSION_ROOT.test(baseUrl);
  }

  function assetUrl(baseUrl, name) {
    if (!isExtensionRoot(baseUrl)) throw new Error('Untrusted asset location');
    return baseUrl + ASSETS[name];
  }

  // One download per frame, shared by the microphone and customer pipelines.
  function loadModel(baseUrl) {
    if (modelCache.has(baseUrl)) return modelCache.get(baseUrl);
    const loading = (async () => {
      const file = WebAssembly.validate(SIMD_PROBE) ? 'modelSimd' : 'model';
      const response = await withTimeout(fetch(assetUrl(baseUrl, file)), 'RNNoise download timed out');
      if (!response.ok) throw new Error('RNNoise download failed');
      return withTimeout(response.arrayBuffer(), 'RNNoise download timed out');
    })();
    modelCache.set(baseUrl, loading);
    loading.catch(() => modelCache.delete(baseUrl));
    return loading;
  }

  // Resume a fresh context and register the worklet modules it needs.
  async function prepareContext(context, baseUrl, { gate = false } = {}) {
    await withTimeout(context.resume(), 'Audio context did not start');
    if (context.state !== 'running') throw new Error('Audio context unavailable');
    // The gate must be registered in the worklet scope before the processor.
    if (gate) {
      await withTimeout(context.audioWorklet.addModule(assetUrl(baseUrl, 'voiceGate')), 'Voice gate load timed out');
    }
    await withTimeout(context.audioWorklet.addModule(assetUrl(baseUrl, 'processor')), 'RNNoise worklet load timed out');
  }

  function createDenoiser(context, binary, { gate = false } = {}) {
    return new AudioWorkletNode(context, PROCESSOR_NAME, {
      channelCount: 1,
      channelCountMode: 'explicit',
      outputChannelCount: [1],
      processorOptions: gate ? { maxChannels: 1, wasmBinary: binary, gate: true } :
        { maxChannels: 1, wasmBinary: binary }
    });
  }

  // Resolves when the processor reports ready. Heartbeats call onBeat.
  function waitForReady(node, onBeat) {
    return withTimeout(new Promise((resolve, reject) => {
      node.port.onmessage = ({ data }) => {
        if (data?.type === 'ready') resolve();
        else if (data?.type === 'error') reject(new Error(data.message));
        else if (data?.type === 'heartbeat') onBeat();
      };
      node.onprocessorerror = () => reject(new Error('RNNoise processor failed'));
    }), 'RNNoise initialization timed out');
  }

  // Calls fail(reason) once if the context stops, the processor errors or
  // heartbeats stop arriving. Returns a stop function.
  function watchHealth({ context, node, lastBeat, isClosed, fail }) {
    context.onstatechange = () => {
      if (!isClosed() && context.state !== 'running') fail('Audio context stopped');
    };
    node.onprocessorerror = () => {
      if (!isClosed()) fail('RNNoise processor failed');
    };
    const timer = setInterval(() => {
      if (!isClosed() && Date.now() - lastBeat() > HEARTBEAT_MS) fail('RNNoise stopped processing');
    }, 1000);
    return () => clearInterval(timer);
  }

  return Object.freeze({
    isExtensionRoot, loadModel, prepareContext, createDenoiser, waitForReady, watchHealth
  });
})();
