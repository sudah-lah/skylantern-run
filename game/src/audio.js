// audio.js — every sound is synthesized with WebAudio: engine hum, wind,
// ring chimes, lantern sparkle, landing thump and the crash. No audio files.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
  }

  // Browsers require a user gesture; main.js calls this on first input.
  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = "sawtooth";
    const engineOsc2 = ctx.createOscillator();
    engineOsc2.type = "square";
    engineOsc2.detune.value = 1205; // an octave + a whisper above
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(this.engineGain).connect(ctx.destination);
    this.engineOsc.start();
    engineOsc2.start();
    this.engineOsc2 = engineOsc2;
    this.engineFilter = engineFilter;

    // Wind: filtered noise, louder with airspeed.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter).connect(this.windGain).connect(ctx.destination);
    noise.start();
  }

  // Called every frame while flying; silent when muted or not started.
  updateEngine(throttle, speed, engineOn) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = engineOn ? 52 + throttle * 74 : 0;
    this.engineOsc.frequency.setTargetAtTime(Math.max(30, base), t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(Math.max(60, base * 2.01), t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 700, t, 0.1);
    const gain = this.muted || !engineOn ? 0 : 0.028 + throttle * 0.05;
    this.engineGain.gain.setTargetAtTime(gain, t, 0.12);
    const wind = this.muted ? 0 : Math.min(0.11, Math.max(0, (speed - 30) / 900));
    this.windGain.gain.setTargetAtTime(wind, t, 0.15);
  }

  stopEngine() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.1);
    this.windGain.gain.setTargetAtTime(0, t, 0.2);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopEngine();
    return this.muted;
  }

  // A short synthesized note with a soft envelope.
  note(freq, { type = "sine", dur = 0.35, gain = 0.16, delay = 0, slideTo = null } = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  // Ring passed: a bright two-note chime, higher as the combo climbs.
  ringChime(combo) {
    const base = 660 * Math.pow(1.059, Math.min(combo, 8));
    this.note(base, { type: "triangle", dur: 0.4, gain: 0.18 });
    this.note(base * 1.5, { type: "triangle", dur: 0.55, gain: 0.16, delay: 0.09 });
    this.note(base * 2, { type: "sine", dur: 0.7, gain: 0.1, delay: 0.18 });
  }

  // Dead-centre ring: add a little sparkle on top of the chime.
  centreSparkle() {
    for (let i = 0; i < 4; i++) {
      this.note(1560 + i * 320, { type: "sine", dur: 0.3, gain: 0.07, delay: i * 0.05 });
    }
  }

  lanternPickup() {
    this.note(1180, { type: "sine", dur: 0.25, gain: 0.1 });
    this.note(1770, { type: "sine", dur: 0.35, gain: 0.08, delay: 0.06 });
  }

  // Stall warning: two soft beeps, throttled by the caller.
  stallBeep() {
    this.note(880, { type: "square", dur: 0.12, gain: 0.045 });
    this.note(880, { type: "square", dur: 0.12, gain: 0.045, delay: 0.18 });
  }

  towerClip() {
    this.note(140, { type: "sawtooth", dur: 0.3, gain: 0.2, slideTo: 55 });
  }

  landingThump(quality) {
    this.note(90, { type: "sine", dur: 0.5, gain: 0.3, slideTo: 45 });
    if (quality > 0.6) {
      [523, 659, 784, 1046].forEach((f, i) =>
        this.note(f, { type: "triangle", dur: 0.6, gain: 0.14, delay: 0.15 + i * 0.13 }));
    }
  }

  crash() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const dur = 0.9;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.6);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
    this.note(70, { type: "sine", dur: 1.0, gain: 0.35, slideTo: 34 });
  }

  uiClick() {
    this.note(920, { type: "triangle", dur: 0.12, gain: 0.08 });
  }
}
