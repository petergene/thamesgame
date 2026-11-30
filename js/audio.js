// Small WebAudio soundscape: water, engine, steam whistle, sluices, bells.
export class Audio {
  constructor() { this.ctx = null; this.on = true; this.paused = false; this._susTimer = null; }
  start() {
    if (this.ctx) return; try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx; this.master = c.createGain(); this.master.gain.value = 0.7; this.master.connect(c.destination);
    const noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = noise.getChannelData(0);
    let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    this.noiseBuf = noise;
    const mk = (f, q, g) => { const s = c.createBufferSource(); s.buffer = noise; s.loop = true; const bp = c.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = f; bp.Q.value = q; const gn = c.createGain(); gn.gain.value = g; s.connect(bp); bp.connect(gn); gn.connect(this.master); s.start(); return { gn, bp }; };
    this.water = mk(500, 0.5, 0.18);
    this.sluice = mk(900, 0.7, 0.0);
    // engine: pulsed low tone
    this.eng = c.createOscillator(); this.eng.type = 'sawtooth'; this.eng.frequency.value = 38;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.lfo = c.createOscillator(); this.lfo.frequency.value = 3; const lfoG = c.createGain(); lfoG.gain.value = 0.0; this.lfoG = lfoG;
    this.lfo.connect(lfoG); lfoG.connect(this.engGain.gain);
    this.eng.connect(lp); lp.connect(this.engGain); this.engGain.connect(this.master); this.eng.start(); this.lfo.start();
    // MTB petrol marine engine: twin high-revving oscillators + throaty exhaust noise
    this.mtbEng1 = c.createOscillator(); this.mtbEng1.type = 'sawtooth'; this.mtbEng1.frequency.value = 58;
    this.mtbEng2 = c.createOscillator(); this.mtbEng2.type = 'triangle'; this.mtbEng2.frequency.value = 29;
    this.mtbLp = c.createBiquadFilter(); this.mtbLp.type = 'lowpass'; this.mtbLp.frequency.value = 240; this.mtbLp.Q.value = 1.8;
    this.mtbGain = c.createGain(); this.mtbGain.gain.value = 0;
    this.mtbEng1.connect(this.mtbLp); this.mtbEng2.connect(this.mtbLp); this.mtbLp.connect(this.mtbGain); this.mtbGain.connect(this.master);
    this.mtbEng1.start(); this.mtbEng2.start();
    this.mtbExh = c.createBufferSource(); this.mtbExh.buffer = noise; this.mtbExh.loop = true;
    this.mtbExhBp = c.createBiquadFilter(); this.mtbExhBp.type = 'bandpass'; this.mtbExhBp.frequency.value = 220; this.mtbExhBp.Q.value = 1.2;
    this.mtbExhGain = c.createGain(); this.mtbExhGain.gain.value = 0;
    this.mtbExh.connect(this.mtbExhBp); this.mtbExhBp.connect(this.mtbExhGain); this.mtbExhGain.connect(this.master);
    this.mtbExh.start();
    this.setOn(this.on);
    if (this.paused) this.setPaused(true, true);
  }
  setOn(v) {
    this.on = v;
    if (this.master && !this.paused) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.master.gain.value, t);
      this.master.gain.setTargetAtTime(v ? 0.7 : 0, t, 0.1);
    }
  }
  setPaused(v, force = false) {
    v = !!v;
    if (!force && this.paused === v) return;
    this.paused = v;
    if (!this.ctx) return;
    clearTimeout(this._susTimer);
    if (v) {
      if (this.master) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setValueAtTime(this.master.gain.value, t);
        this.master.gain.setTargetAtTime(0, t, 0.025);
      }
      if (this.ctx.state === 'running') {
        this._susTimer = setTimeout(() => {
          if (this.paused && this.ctx && this.ctx.state === 'running') {
            this.ctx.suspend().catch(() => {});
          }
        }, 140);
      }
    } else {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.master) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setValueAtTime(this.master.gain.value, t);
        this.master.gain.setTargetAtTime(this.on ? 0.7 : 0, t, 0.04);
      }
    }
  }
  engine(frac, type) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const f = Math.max(0, Math.min(1, frac || 0));
    if (type === 'mtb') {
      this.engGain.gain.setTargetAtTime(0, t, 0.15);
      this.lfoG.gain.setTargetAtTime(0, t, 0.15);
      this.mtbEng1.frequency.setTargetAtTime(58 + f * 96, t, 0.18);
      this.mtbEng2.frequency.setTargetAtTime(29 + f * 48, t, 0.18);
      this.mtbLp.frequency.setTargetAtTime(220 + f * 720, t, 0.18);
      this.mtbGain.gain.setTargetAtTime(0.045 + f * 0.11, t, 0.18);
      this.mtbExhBp.frequency.setTargetAtTime(180 + f * 360, t, 0.18);
      this.mtbExhGain.gain.setTargetAtTime(0.015 + f * 0.045, t, 0.18);
    } else {
      this.mtbGain.gain.setTargetAtTime(0, t, 0.15);
      this.mtbExhGain.gain.setTargetAtTime(0, t, 0.15);
      this.engGain.gain.setTargetAtTime(0.05 + f * 0.14, t, 0.3);
      this.lfo.frequency.setTargetAtTime(1.6 + f * 4.5, t, 0.3);
      this.lfoG.gain.setTargetAtTime(0.04 + f * 0.08, t, 0.3);
      this.eng.frequency.setTargetAtTime(34 + f * 16, t, 0.3);
    }
  }
  sluiceLevel(v) { if (!this.ctx) return; this.sluice.gn.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.4); }
  // gain: 1 for your own whistle; less for another vessel's, by distance. when: seconds from now
  whistle(dur = 1.6, base = 1, gain = 1, when = 0) {
    if (!this.ctx || !this.on) return; const c = this.ctx, t = c.currentTime + when, pk = 0.22 * gain;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, t + 0.12); g.gain.setValueAtTime(pk, t + dur - 0.25); g.gain.linearRampToValueAtTime(0, t + dur);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600 * base; bp.Q.value = 0.8;
    for (const f of [233, 294, 349]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * base * 0.94, t); o.frequency.linearRampToValueAtTime(f * base, t + 0.18); o.connect(bp); o.start(t); o.stop(t + dur + 0.05); }
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500; const ng = c.createGain(); ng.gain.value = 0.15;
    s.connect(hp); hp.connect(ng); ng.connect(g); s.start(t); s.stop(t + dur);
    bp.connect(g); g.connect(this.master);
  }
  bell(n = 3, gain = 1) {
    if (!this.ctx || !this.on || gain <= 0.01) return; const c = this.ctx;
    for (let k = 0; k < n; k++) { const t = c.currentTime + k * 0.55; const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
      o.frequency.value = 880; o2.frequency.value = 2310; o.connect(g); o2.connect(g); g.connect(this.master);
      g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.12 * gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 1.4); o.start(t); o2.start(t); o.stop(t + 1.5); o2.stop(t + 1.5); }
  }
  thud(v = 1) {
    if (!this.ctx || !this.on) return; const c = this.ctx, t = c.currentTime; const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.4); g.gain.setValueAtTime(0.4 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.6);
  }
  distantHorn() {
    if (!this.ctx || !this.on) return; const c = this.ctx, t = c.currentTime; const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = 110 + Math.random() * 60; lp.type = 'lowpass'; lp.frequency.value = 400;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.3); g.gain.setValueAtTime(0.05, t + 2.2); g.gain.linearRampToValueAtTime(0, t + 3);
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 3.1);
  }
  gull() {
    if (!this.ctx || !this.on) return; const c = this.ctx; let t = c.currentTime;
    for (let k = 0; k < 2 + (Math.random() * 3 | 0); k++) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.22); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.03, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.3); t += 0.28 + Math.random() * 0.1; }
  }
}
