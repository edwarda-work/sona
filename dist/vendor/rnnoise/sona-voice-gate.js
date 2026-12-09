// Sona's own code (not vendored). Loaded into the AudioWorklet scope before
// rnnoiseWorkletProcessor.js, which applies it to each 480-sample RNNoise frame
// of the agent's microphone. Incoming customer audio is never gated.
//
// Headset close-mic gate: RNNoise keeps every human voice, so colleagues in the
// room reach the customer. A headset mic sits a few centimetres from the agent's
// mouth, so the agent is much louder than anyone else. The gate stays open for
// loud voiced frames (the agent) and closes for quiet voices, doors and steps.
(() => {
  // Gain applied while the gate is closed (0 = silence, 1 = no gating).
  // 0.1 (-20 dB): colleagues become unintelligible, but the line never goes
  // fully dead, so customers don't think the call dropped while the agent listens.
  const GATE_FLOOR = 0.1;
  // Frames (10 ms each at 48 kHz) the gate stays open after the agent's voice,
  // so word endings and unvoiced consonants are not clipped.
  const GATE_HOLD_FRAMES = 30;

  const OPEN_THRESHOLD = 0.3;    // RNNoise voice probability to open
  const CLOSE_THRESHOLD = 0.15;  // hysteresis: lower probability keeps it open
  const ATTACK_SAMPLES = 96;     // 2 ms fade in: first syllable is not lost
  const RELEASE_SAMPLES = 2400;  // 50 ms fade out: no click when closing
  const NEAR_RATIO = 0.25;       // voices under 25% (-12 dB) of the agent's level are someone else
  const LEVEL_DECAY = 0.9996;    // agent level slowly forgets (~17 s half-life) after a headset change
  const SEED_RMS = 0.004;        // minimum level before the agent has spoken
  const LOUDER_RATIO = 1.5;      // a much louder voice re-learns the agent level quickly

  class SonaVoiceGate {
    constructor({ floor = GATE_FLOOR, holdFrames = GATE_HOLD_FRAMES } = {}) {
      this.floor = floor;
      this.holdFrames = holdFrames;
      this.attackStep = (1 - floor) / ATTACK_SAMPLES;
      this.releaseStep = (1 - floor) / RELEASE_SAMPLES;
      this.gain = floor;
      this.hold = 0;
      this.speech = 0;
      this.voiced = false;
    }

    // frame: Float32Array in [-1, 1], changed in place. voiceProbability: 0..1 from RNNoise.
    apply(frame, voiceProbability) {
      let energy = 0;
      for (let i = 0; i < frame.length; i += 1) energy += frame[i] * frame[i];
      const rms = Math.sqrt(energy / Math.max(frame.length, 1));

      const scoreMissing = !Number.isFinite(voiceProbability);
      const threshold = this.voiced ? CLOSE_THRESHOLD : OPEN_THRESHOLD;
      this.voiced = scoreMissing || voiceProbability >= threshold;
      const near = rms >= Math.max(SEED_RMS, this.speech * NEAR_RATIO);

      if (this.voiced && near) {
        const jump = this.speech < SEED_RMS || rms > this.speech * LOUDER_RATIO;
        this.speech += (rms - this.speech) * (jump ? 0.5 : 0.02);
        this.hold = this.holdFrames;
      } else if (this.voiced && !near) {
        this.hold = 0; // a quieter voice is a colleague: close now, no hold
      } else if (this.hold > 0) {
        this.hold -= 1;
      }
      this.speech *= LEVEL_DECAY;

      const target = this.hold > 0 ? 1 : this.floor;
      for (let i = 0; i < frame.length; i += 1) {
        if (this.gain < target) this.gain = Math.min(target, this.gain + this.attackStep);
        else if (this.gain > target) this.gain = Math.max(target, this.gain - this.releaseStep);
        frame[i] *= this.gain;
      }
      return this.gain;
    }
  }

  globalThis.SonaVoiceGate = SonaVoiceGate;
})();
