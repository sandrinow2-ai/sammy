// Procedural WebAudio: engine rumble, wind, boost roar, crash and UI blips.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.started = false;
    this.volume = 0.55;
  }

  init() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.started = true;

    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    this.master.connect(ctx.destination);

    // ---- engine: two detuned saw oscillators through lowpass ----
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 620;
    this.engineFilter.Q.value = 3.2;
    this.engineGain.connect(this.engineFilter);
    this.engineFilter.connect(this.master);

    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscA.frequency.value = 62;
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    this.oscB.frequency.value = 93;
    this.oscB.detune.value = 7;
    const oGainA = ctx.createGain(); oGainA.gain.value = 0.5;
    const oGainB = ctx.createGain(); oGainB.gain.value = 0.22;
    this.oscA.connect(oGainA); oGainA.connect(this.engineGain);
    this.oscB.connect(oGainB); oGainB.connect(this.engineGain);
    this.oscA.start(); this.oscB.start();

    // ---- wind: filtered noise ----
    const len = 2 * ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.5;
    }
    this.noise = ctx.createBufferSource();
    this.noise.buffer = buf;
    this.noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 800;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.noise.start();

    // ---- boost rumble ----
    this.boostOsc = ctx.createOscillator();
    this.boostOsc.type = 'sawtooth';
    this.boostOsc.frequency.value = 180;
    this.boostGain = ctx.createGain();
    this.boostGain.gain.value = 0;
    const bf = ctx.createBiquadFilter();
    bf.type = 'lowpass';
    bf.frequency.value = 900;
    this.boostOsc.connect(bf); bf.connect(this.boostGain); this.boostGain.connect(this.master);
    this.boostOsc.start();
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) {
      this.master.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, 0.05);
    }
  }

  update(plane, boosting) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    const thr = plane.state.throttle;
    const spd = plane.state.speed;
    const alive = !plane.crashed;

    this.engineGain.gain.setTargetAtTime(alive ? 0.06 + thr * 0.16 : 0, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(420 + thr * 1500 + spd * 2, t, 0.1);
    this.oscA.frequency.setTargetAtTime(52 + thr * 74 + spd * 0.09, t, 0.12);
    this.oscB.frequency.setTargetAtTime(78 + thr * 104 + spd * 0.12, t, 0.12);

    this.windGain.gain.setTargetAtTime(alive ? Math.min(0.3, spd / 1400) : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(500 + spd * 3.2, t, 0.2);

    // tyres on tarmac
    const rolling = plane.onGround && plane.state.speed > 2;
    this.windGain.gain.setTargetAtTime(
      alive ? (rolling ? Math.min(0.12, plane.state.speed / 900) : Math.min(0.3, spd / 1400)) : 0, t, 0.15);
    this.boostGain.gain.setTargetAtTime(boosting ? 0.16 : 0, t, 0.1);
    this.boostOsc.frequency.setTargetAtTime(boosting ? 240 : 180, t, 0.15);
  }

  crash() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = ctx.sampleRate * 1.4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const e = Math.pow(1 - i / len, 2.4);
      d[i] = (Math.random() * 2 - 1) * e;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(160, t + 1.2);
    const g = ctx.createGain();
    g.gain.value = 0.85;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    src.stop(t + 1.4);
  }

  blip(freq = 520, dur = 0.09) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.6, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
}
