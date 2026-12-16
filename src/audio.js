// [CLAUDE] All sound is synthesized with WebAudio, so there are no audio files to ship.
// [CLAUDE] Music: a slow lofi chord loop with tape wobble, soft drums and vinyl crackle.
// [CLAUDE] To use recorded audio later, replace the bodies of bark()/baa()/etc. with buffer playback.

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

const PROGRESSIONS = {
  // [CLAUDE] Fmaj7 - Em7 - Dm7 - Cmaj7
  day: { bpm: 72, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]] },
  // [CLAUDE] Am7 - Fmaj7 - Dm7 - E7sus
  night: { bpm: 62, chords: [[45, 52, 55, 60], [41, 48, 52, 57], [38, 45, 48, 53], [40, 47, 50, 57]] },
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicOn = true;
    this.mood = 'day';
  }

  // [CLAUDE] Must be called from a user gesture (browsers block audio until a click).
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);

    // [CLAUDE] Music bus runs through a warm lowpass for the muffled lofi sound.
    this.music = ctx.createGain();
    this.music.gain.value = this.musicOn ? 0.5 : 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    lp.Q.value = 0.6;
    this.music.connect(lp).connect(this.master);
    this.musicIn = this.music;

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(this.master);

    // [CLAUDE] Shared tape wobble LFO, applied to every synth voice's detune.
    this.wow = ctx.createOscillator();
    this.wow.frequency.value = 0.4;
    this.wowDepth = ctx.createGain();
    this.wowDepth.gain.value = 9;
    this.wow.connect(this.wowDepth);
    this.wow.start();

    this.noise = this._noiseBuffer(2);
    this._crackle();
    this.nextBar = ctx.currentTime + 0.1;
    this.bar = 0;
    this.timer = setInterval(() => this._schedule(), 150);
  }

  setMood(mood) { this.mood = mood; }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.music) this.music.gain.setTargetAtTime(this.musicOn ? 0.5 : 0, this.ctx.currentTime, 0.2);
    return this.musicOn;
  }

  _noiseBuffer(sec) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _crackle() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * 0.02;
      if (Math.random() < 0.0004) d[i] = (Math.random() * 2 - 1) * 0.7;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2500;
    bp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = 0.35;
    src.connect(bp).connect(g).connect(this.musicIn);
    src.start();
  }

  _schedule() {
    const ctx = this.ctx;
    while (this.nextBar < ctx.currentTime + 0.6) {
      this._playBar(this.nextBar);
      const p = PROGRESSIONS[this.mood];
      this.nextBar += (60 / p.bpm) * 4;
      this.bar++;
    }
  }

  _playBar(t) {
    const p = PROGRESSIONS[this.mood];
    const beat = 60 / p.bpm;
    const chord = p.chords[this.bar % p.chords.length];
    const barLen = beat * 4;
    // [CLAUDE] Pad chord.
    for (const n of chord) this._voice(midi(n), t, barLen * 0.98, 'triangle', 0.05, 0.4, 0.9);
    this._voice(midi(chord[0] - 12), t, barLen * 0.9, 'sine', 0.12, 0.05, 0.5);
    // [CLAUDE] Sparse pentatonic plinks picked from the chord, an octave up.
    for (let i = 0; i < 8; i++) {
      if (Math.random() < 0.28) {
        const n = chord[Math.floor(Math.random() * chord.length)] + 12 + (Math.random() < 0.3 ? 12 : 0);
        this._voice(midi(n), t + i * beat / 2 + Math.random() * 0.03, 0.6, 'sine', 0.05, 0.005, 0.5);
      }
    }
    // [CLAUDE] Soft kick on 1 and 3 (swung slightly late), brushy hats on the off-beats.
    if (this.mood === 'day' || this.bar % 2 === 0) {
      this._kick(t);
      this._kick(t + beat * 2.08);
    }
    for (let i = 0; i < 4; i++) this._hat(t + beat * i + beat * 0.55, i % 2 ? 0.05 : 0.03);
  }

  _voice(freq, t, dur, type, vol, attack, release) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = (Math.random() - 0.5) * 8;
    this.wowDepth.connect(o.detune);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setTargetAtTime(0, t + dur - release * 0.3, release / 3);
    o.connect(g).connect(this.musicIn);
    o.start(t);
    o.stop(t + dur + release * 2);
    o.onended = () => { try { this.wowDepth.disconnect(o.detune); } catch { /* [CLAUDE] already gone */ } };
  }

  _kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.musicIn);
    o.start(t);
    o.stop(t + 0.35);
  }

  _hat(t, vol) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    s.connect(hp).connect(g).connect(this.musicIn);
    s.start(t, Math.random());
    s.stop(t + 0.08);
  }

  // [CLAUDE] Two quick "ruff" pulses: filtered noise plus a falling square tone.
  bark() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const base = 420 + Math.random() * 80;
    for (const off of [0, 0.13]) {
      const t = ctx.currentTime + off;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 0.45, t + 0.1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(bp).connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.14);
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.15, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      n.connect(bp);
      n.connect(ng).connect(this.sfx);
      n.start(t, Math.random());
      n.stop(t + 0.08);
    }
  }

  // [CLAUDE] Bleat: sawtooth with vibrato through a vowel-ish bandpass.
  baa(kind = 'normal') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pitch = kind === 'panic' ? 520 : kind === 'stubborn' ? 210 : kind === 'flighty' ? 380 : 300;
    const dur = kind === 'panic' ? 0.9 : 0.55;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch * (0.95 + Math.random() * 0.1), t);
    o.frequency.linearRampToValueAtTime(pitch * 0.9, t + dur);
    const vib = ctx.createOscillator();
    vib.frequency.value = 22;
    const vg = ctx.createGain();
    vg.gain.value = pitch * 0.06;
    vib.connect(vg).connect(o.frequency);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
    g.gain.setTargetAtTime(0, t + dur * 0.6, 0.08);
    o.connect(bp).connect(g).connect(this.sfx);
    o.start(t); vib.start(t);
    o.stop(t + dur + 0.3); vib.stop(t + dur + 0.3);
  }

  // [CLAUDE] Lead ewe's bell: a few inharmonic partials with a fast decay, like a small tin sheep bell.
  // [CLAUDE] vol 0..1 (scaled by how fast she moves), pan -1..1 (her left/right position on the field).
  bell(vol = 0.5, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = 1150 + Math.random() * 60;
    const out = ctx.createGain();
    out.gain.value = 0.09 * vol;
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) { panner.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(panner).connect(this.sfx); }
    else out.connect(this.sfx);
    for (const [ratio, amp, decay] of [[1, 1, 0.5], [2.76, 0.5, 0.25], [5.4, 0.25, 0.12], [8.93, 0.12, 0.07]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  // [CLAUDE] Shepherd's two-note whistle.
  whistle() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(2300, t + 0.25);
    o.frequency.setValueAtTime(1700, t + 0.35);
    o.frequency.exponentialRampToValueAtTime(2600, t + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.04);
    g.gain.setValueAtTime(0.18, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.01, t + 0.32);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.85);
  }

  howl() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(320, t);
    o.frequency.linearRampToValueAtTime(560, t + 0.6);
    o.frequency.linearRampToValueAtTime(520, t + 1.6);
    o.frequency.linearRampToValueAtTime(300, t + 2.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.4);
    g.gain.setTargetAtTime(0, t + 1.8, 0.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 2.6);
  }

  chime(good = true) {
    if (!this.ctx) return;
    const notes = good ? [72, 76, 79, 84] : [64, 60, 57];
    notes.forEach((n, i) => {
      const t = this.ctx.currentTime + i * 0.14;
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = midi(n);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
      o.connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.9);
    });
  }
}
