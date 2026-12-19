// Synthesized WebAudio: engine + wind bed that follows throttle and
// airspeed, ring chimes that climb with the combo, warnings, gear clunks,
// touchdown thump and a small title pad. No audio files.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws + sub sine through a lowpass.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    this.oscSub = ctx.createOscillator(); this.oscSub.type = 'sine';
    const gA = ctx.createGain(); gA.gain.value = 0.5;
    const gB = ctx.createGain(); gB.gain.value = 0.22;
    const gS = ctx.createGain(); gS.gain.value = 0.7;
    this.oscA.connect(gA).connect(this.engineFilter);
    this.oscB.connect(gB).connect(this.engineFilter);
    this.oscSub.connect(gS).connect(this.engineFilter);
    this.oscA.start(); this.oscB.start(); this.oscSub.start();

    // Wind: looped noise through a bandpass.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    this.noiseBuffer = buffer;
    const wind = ctx.createBufferSource();
    wind.buffer = buffer; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.9;
  }

  // Called every frame while flying.
  updateFlight(flight, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 52 + flight.throttle * 88 + flight.speed * 0.22;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.06);
    this.oscB.frequency.setTargetAtTime(rpm * 1.494, t, 0.06);
    this.oscSub.frequency.setTargetAtTime(rpm * 0.5, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(300 + flight.throttle * 950, t, 0.08);
    this.engineGain.gain.setTargetAtTime(active ? 0.05 + flight.throttle * 0.075 : 0, t, 0.12);
    const windK = Math.max(0, (flight.speed - 30) / 85);
    this.windGain.gain.setTargetAtTime(active ? windK * windK * 0.16 : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(520 + flight.speed * 9, t, 0.15);
  }

  tone(freq, dur, { type = 'sine', gain = 0.16, delay = 0, slide = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { gain = 0.2, freq = 900, delay = 0, type = 'lowpass' } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  ring(combo, centered) {
    const base = 523.25 * Math.pow(2, Math.min(combo - 1, 4) * 2 / 12);
    this.tone(base, 0.5, { type: 'sine', gain: 0.2 });
    this.tone(base * 1.5, 0.55, { type: 'sine', gain: 0.14, delay: 0.07 });
    if (centered) this.tone(base * 2, 0.7, { type: 'triangle', gain: 0.16, delay: 0.14 });
  }

  miss() { this.tone(196, 0.32, { type: 'triangle', gain: 0.12, slide: -60 }); }
  stall() { this.tone(880, 0.16, { type: 'square', gain: 0.045 }); }
  gear() { this.noise(0.22, { gain: 0.14, freq: 500 }); this.tone(140, 0.18, { type: 'sine', gain: 0.12, delay: 0.16 }); }
  click() { this.tone(660, 0.07, { type: 'triangle', gain: 0.08 }); }
  touchdown(grade) {
    this.noise(0.3, { gain: 0.22, freq: 380 });
    this.tone(72, 0.4, { type: 'sine', gain: 0.24 });
    if (grade === 'BUTTER') [659, 784, 988].forEach((f, i) =>
      this.tone(f, 0.5, { type: 'triangle', gain: 0.13, delay: 0.12 + i * 0.1 }));
  }

  crash() {
    this.noise(0.9, { gain: 0.4, freq: 700 });
    this.tone(58, 0.9, { type: 'sine', gain: 0.3, slide: -24 });
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone(f, 0.65, { type: 'triangle', gain: 0.15, delay: i * 0.13 }));
    this.tone(1319, 0.9, { type: 'sine', gain: 0.12, delay: 0.55 });
  }

  pad() {
    // Gentle title-screen chord (Cmaj9-ish), very quiet.
    [130.8, 196, 246.9, 329.6].forEach((f, i) =>
      this.tone(f, 3.6, { type: 'sine', gain: 0.028, delay: i * 0.22 }));
  }
}
