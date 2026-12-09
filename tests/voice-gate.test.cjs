const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
require(path.join(__dirname, '../src/vendor/rnnoise/sona-voice-gate.js')); // registers globalThis.SonaVoiceGate, as in the worklet
const { SonaVoiceGate } = globalThis;

const FRAME = 480; // one RNNoise frame: 10 ms at 48 kHz
const tone = (amplitude, hz = 220) => Float32Array.from({ length: FRAME }, (_, i) => amplitude * Math.sin(2 * Math.PI * hz * i / 48000));
const rms = frame => Math.sqrt(frame.reduce((sum, x) => sum + x * x, 0) / frame.length);

// Runs `frames` frames of a signal through the gate; returns output/input level of the last frame.
function run(gate, frames, amplitude, voice) {
  let ratio = 0;
  for (let i = 0; i < frames; i += 1) {
    const input = tone(amplitude);
    const before = rms(input);
    gate.apply(input, voice);
    ratio = rms(input) / before;
  }
  return ratio;
}

test('the agent close to the headset mic passes at full level', () => {
  const gate = new SonaVoiceGate();
  assert.ok(run(gate, 20, 0.2, 0.95) > 0.99);
});

test('a quieter colleague is pulled down once the agent level is known', () => {
  const gate = new SonaVoiceGate();
  run(gate, 100, 0.2, 0.95);                    // agent talks for 1 s
  run(gate, 40, 0, 0);                          // pause longer than the hold
  const colleague = run(gate, 50, 0.02, 0.95);  // voiced but 20 dB quieter
  assert.ok(colleague <= gate.floor + 0.01, `colleague passed at ${colleague}`);
});

test('a door bang or footstep without voice does not open the gate', () => {
  const gate = new SonaVoiceGate();
  run(gate, 100, 0.2, 0.95);
  run(gate, 40, 0, 0);
  const bang = run(gate, 5, 0.6, 0.05);         // loud, but RNNoise says not speech
  assert.ok(bang <= gate.floor + 0.01, `door passed at ${bang}`);
});

test('word endings survive: the gate holds after the agent stops', () => {
  const gate = new SonaVoiceGate();
  run(gate, 50, 0.2, 0.95);
  const tail = run(gate, 10, 0.03, 0.05);       // quiet unvoiced consonant right after speech
  assert.ok(tail > 0.99, `word ending clipped to ${tail}`);
});

test('the gate re-learns a louder agent after a headset change', () => {
  const gate = new SonaVoiceGate();
  run(gate, 100, 0.02, 0.95);                   // quiet headset
  assert.ok(run(gate, 5, 0.2, 0.95) > 0.99);    // much louder: opens immediately
});

test('the shipped gate setting really reduces background voices (at least 12 dB)', () => {
  // Guards the GATE_FLOOR choice itself: a floor near 1 silently turns the gate off.
  const gate = new SonaVoiceGate();
  run(gate, 100, 0.2, 0.95);
  run(gate, 40, 0, 0);
  const colleague = run(gate, 50, 0.02, 0.95);
  assert.ok(gate.floor <= 0.25, `GATE_FLOOR ${gate.floor} barely gates`);
  assert.ok(colleague <= 0.25, `colleague still passes at ${colleague}`);
});
