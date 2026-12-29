// All sound is made here from scratch, so there are no audio files to load.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export class Sound {
  constructor() { this.on = false; this.muted = false; this.ear = { x: 0, y: 0, z: 0, yaw: 0 }; this.loops = {}; }
  // Browsers only allow sound after a click
  start() {
    if (this.on) { this.c.resume?.(); return; } const A = window.AudioContext ?? window.webkitAudioContext; if (!A) return;
    const c = this.c = new A(); this.on = true; const squash = c.createDynamicsCompressor(); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : .8; this.out.connect(squash).connect(c.destination);
    const n = c.sampleRate * 2, b = this.noise = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const ir = c.createBuffer(2, c.sampleRate * 3.2, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const e = ir.getChannelData(ch); for (let i = 0; i < e.length; i++) e[i] = (Math.random() * 2 - 1) * (1 - i / e.length) ** 3.2; }
    this.echo = c.createConvolver(); this.echo.buffer = ir; const wet = c.createGain(); wet.gain.value = .3; this.echo.connect(wet).connect(this.out);
    this.loops.wind = this.loop('noise', { type: 'lowpass', f: 260 }); this.loops.ray = this.loop('sawtooth', { type: 'bandpass', f: 900, q: 2 }, 220, 223.5); this.loops.hiss = this.loop('noise', { type: 'bandpass', f: 2600, q: .7 }); this.loops.probe = this.loop('triangle', { type: 'lowpass', f: 900 }, 92, 138.8); this.loops.hum = this.loop('sine', { type: 'lowpass', f: 160 }, 38, 57.4);
  }
  mute(m) { this.muted = m; if (this.on) this.out.gain.setTargetAtTime(m ? 0 : .8, this.c.currentTime, .05); }
  loop(type, f, ...tones) { const c = this.c, g = c.createGain(), p = c.createStereoPanner(), q = c.createBiquadFilter(); g.gain.value = 0; q.type = f.type; q.frequency.value = f.f; q.Q.value = f.q ?? .7; if (type === 'noise') { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.connect(q); s.start(); } else for (const t of tones) { const o = c.createOscillator(); o.type = type; o.frequency.value = t; o.connect(q); o.start(); } q.connect(p).connect(g).connect(this.out); return { g, p, q }; }
  // Loudness of a running sound, by where it comes from
  level(name, v, pos, ref = 20) { if (!this.on) return; const l = this.loops[name], [g, pan] = pos ? this.place(pos, ref) : [1, 0]; l.g.gain.setTargetAtTime(v * g, this.c.currentTime, .08); l.p.pan.setTargetAtTime(pan, this.c.currentTime, .08); }
  place(p, ref) { const e = this.ear, dx = p.x - e.x, dy = p.y - e.y, dz = p.z - e.z, d = Math.hypot(dx, dy, dz); return [ref / (ref + d), clamp((dz * Math.sin(e.yaw) - dx * Math.cos(e.yaw)) / (d + 2), -.85, .85)]; }
  bus(p, ref, v, echo = 0) { const c = this.c, g = c.createGain(), s = c.createStereoPanner(), [k, pan] = p ? this.place(p, ref) : [1, 0]; g.gain.value = v * k; s.pan.value = pan; g.connect(s).connect(this.out); if (echo) { const w = c.createGain(); w.gain.value = echo; s.connect(w).connect(this.echo); } return g; }
  puff(bus, f0, f1, len, v, type = 'lowpass', at = 0, q = .8) { const c = this.c, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(f).connect(g).connect(bus); s.start(t, Math.random()); s.stop(t + len); }
  tone(bus, type, f0, f1, len, v, at = 0, attack = .005) { const c = this.c, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(bus); o.start(t); o.stop(t + len); }
  // The tripod's call: a huge, rough horn that slides up and falls away
  horn(p) {
    if (!this.on) return; const c = this.c, b = this.bus(p, 170, .8, .9), f = c.createBiquadFilter(), sh = c.createWaveShaper(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 3.2); sh.curve = curve; f.type = 'lowpass'; f.Q.value = 2.5; f.connect(sh).connect(b);
    for (const [at, len, k] of [[0, 1.5, 1], [1.75, 3.4, .84]]) { const t = c.currentTime + at; f.frequency.setValueAtTime(120, t); f.frequency.linearRampToValueAtTime(760, t + .35); f.frequency.linearRampToValueAtTime(230, t + len);
      for (const [m, v, w] of [[43.6, .34, 'sawtooth'], [44.1, .34, 'sawtooth'], [65.4, .24, 'sawtooth'], [87.3, .16, 'square'], [130.6, .07, 'sawtooth']]) { const o = c.createOscillator(), g = c.createGain(); o.type = w; o.frequency.setValueAtTime(m * k * .8, t); o.frequency.exponentialRampToValueAtTime(m * k, t + .22); o.frequency.setValueAtTime(m * k, t + len * .7); o.frequency.exponentialRampToValueAtTime(m * k * .86, t + len); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + .12); g.gain.setValueAtTime(v, t + len * .72); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(f); o.start(t); o.stop(t + len); } }
  }
  step(p, k = 1) { if (!this.on) return; const b = this.bus(p, 30, .9 * k, .3); this.tone(b, 'sine', 66, 27, .7, 1); this.puff(b, 420, 60, .5, .6); }
  walk(p, run) { if (!this.on) return; const b = this.bus(p, 3, run ? .22 : .11); this.puff(b, run ? 1300 : 800, 240, .09, 1); }
  boom(p, k = 1) { if (!this.on) return; const b = this.bus(p, 60, 1.1 * k, .6); this.puff(b, 2400, 50, 1.7, 1); this.tone(b, 'sine', 92, 22, 1.1, 1); }
  crash(p, k = 1) { if (!this.on) return; const b = this.bus(p, 45, .9 * k, .4); this.puff(b, 1700, 90, 2.2, 1); for (let i = 0; i < 9; i++) this.puff(b, 900 + Math.random() * 1500, 200, .12 + Math.random() * .2, .7, 'bandpass', Math.random() * 1.3, 2); }
  thunder() { if (!this.on) return; const b = this.bus(null, 1, .9, .7); this.puff(b, 5200, 300, .22, .9); this.puff(b, 600, 40, 3.4, .9, 'lowpass', .08); }
  zap(p) { if (!this.on) return; const b = this.bus(p, 60, .5, .3); this.tone(b, 'sawtooth', 90, 1500, 1.15, .28, 0, .6); }
  clang(p) { if (!this.on) return; const b = this.bus(p, 14, .6, .3); for (const f of [523, 811, 1307, 2093]) this.tone(b, 'triangle', f, f * .97, .5, .3); this.puff(b, 5000, 900, .08, .8); }
  grab(p) { if (!this.on) return; const b = this.bus(p, 14, .7, .3); this.tone(b, 'sawtooth', 70, 210, .5, .35); this.puff(b, 900, 200, .35, .6); }
  pick() { if (!this.on) return; const b = this.bus(null, 1, .25); this.tone(b, 'triangle', 420, 640, .1, .6); this.tone(b, 'triangle', 640, 860, .12, .5, .07); }
  use(kind) { if (!this.on) return; const b = this.bus(null, 1, .3); if (kind === 'water') for (let i = 0; i < 4; i++) this.tone(b, 'sine', 230 + i * 25, 420 + i * 30, .11, .7, i * .19); else if (kind === 'food') for (let i = 0; i < 4; i++) this.puff(b, 2400, 700, .09, .8, 'bandpass', i * .2, 2); else this.puff(b, 3200, 900, .5, .5, 'bandpass', 0, 1.4); }
  swing() { if (!this.on) return; this.puff(this.bus(null, 1, .35), 500, 2200, .2, .7, 'bandpass', 0, 1.6); }
  hurt() { if (!this.on) return; const b = this.bus(null, 1, .5); this.tone(b, 'sine', 130, 55, .25, .9); this.puff(b, 700, 150, .18, .7); }
  beat() { if (!this.on) return; const b = this.bus(null, 1, .6); this.tone(b, 'sine', 58, 38, .16, 1); this.tone(b, 'sine', 52, 34, .18, .8, .2); }
  alarm() { if (!this.on) return; const b = this.bus(null, 1, .3, .5); this.tone(b, 'sawtooth', 196, 185, .9, .35, 0, .02); this.tone(b, 'sawtooth', 277, 262, .9, .35, 0, .02); }
  over(won) { if (!this.on) return; const b = this.bus(null, 1, .3, .6); (won ? [196, 247, 294, 392] : [196, 185, 156, 131]).forEach((f, i) => this.tone(b, 'triangle', f, f, 2.2, .5, i * .45, .05)); }
}
