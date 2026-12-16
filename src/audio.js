// [CLAUDE] Music: pre-rendered N64-style loops (assets/music/*.mp3) played with WebAudio, plus musical events
// [CLAUDE] locked to the loop's bar/beat clock: occasional riffs on downbeats, a wolf sting on the next beat,
// [CLAUDE] and a climbing harp note for each sheep penned (strummed when several go in at once). Spec: assets/music/README.md.
// [CLAUDE] Sound effects (bark, baa, whistle, howl, chimes) are still synthesized live.

import { CONFIG } from './config.js';

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

const MUSIC_DIR = 'assets/music/';

// [CLAUDE] Timing per mood (from assets/music/manifest.json). 16-bar loops, chord = bar % 4.
const MOODS = {
  day: { bpm: 72, bars: 16 },
  night: { bpm: 62, bars: 16 },
};
for (const m of Object.values(MOODS)) { m.beat = 60 / m.bpm; m.bar = m.beat * 4; }

// [CLAUDE] Chord tones (pitch classes 1,3,5,7,9) per chord index, used to pick each pen bell note.
const CHORD_PCS = {
  day: [[5, 9, 0, 4, 7], [4, 7, 11, 2], [2, 5, 9, 0, 4], [0, 4, 7, 11, 2]],
  night: [[9, 0, 4, 7, 11], [5, 9, 0, 4, 7], [2, 5, 9, 0, 4], [4, 9, 11, 2]],
};

const MUSIC_LEVEL = 0.7;
const RIFF_CHANCE = 0.25;
const DUCK_LEVEL = 0.55;
const ROLL_GAP = 0.07;  // [CLAUDE] seconds between notes when several sheep are penned together

function musicFiles() {
  const files = [];
  for (const mood of ['day', 'night']) {
    files.push(`loop-${mood}`, `pen-harp-${mood}`);
    for (let c = 0; c < 4; c++) {
      files.push(`wolf-${mood}-${c}`);
      for (let v = 0; v < 4; v++) files.push(`riff-${mood}-${c}-${v}`);
    }
  }
  return files;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicOn = true;
    this.mood = 'day';
    this.buffers = {};
    this.offsets = {};      // [CLAUDE] seconds of MP3 padding to skip per file (0 when the browser trimmed it)
    this.penPrev = 62;
    // [CLAUDE] Start downloading right away; decoding waits for the AudioContext (first click).
    // [CLAUDE] The two loops are fetched first so music can start as soon as possible.
    const files = musicFiles().sort((a, b) => (b.startsWith('loop') ? 1 : 0) - (a.startsWith('loop') ? 1 : 0));
    this.timing = fetch(MUSIC_DIR + 'timing.json').then((r) => r.json()).catch(() => null);
    this.fetches = Object.fromEntries(files.map((f) => [f, fetch(MUSIC_DIR + f + '.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]));
  }

  // [CLAUDE] Must be called from a user gesture (browsers block audio until a click).
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);

    // [CLAUDE] music (on/off) -> duck (wolf sting dips it) -> master. Loops and riffs both go through it.
    this.music = ctx.createGain();
    this.music.gain.value = this.musicOn ? MUSIC_LEVEL : 0;
    this.duck = ctx.createGain();
    this.music.connect(this.duck).connect(this.master);
    // [CLAUDE] Stings and pen bells sit on top of the duck so they stay full volume, but still mute with [m].
    this.musicTop = ctx.createGain();
    this.musicTop.gain.value = this.musicOn ? MUSIC_LEVEL : 0;
    this.musicTop.connect(this.master);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(this.master);

    this.noise = this._noiseBuffer(2);
    this.loop = null;        // [CLAUDE] { src, gain, mood, start }
    this.lastRiffBar = -99;
    this.nextBarIndex = 0;
    this.riffs = [];
    this.riffBlockUntil = 0;
    this.lastPenTime = -1;

    this._decodeAll();
    this.timer = setInterval(() => this._schedule(), 100);
  }

  async _decodeAll() {
    const timing = await this.timing;
    for (const [name, p] of Object.entries(this.fetches)) {
      const data = await p;
      if (!data) { console.warn('[audio] missing', name); continue; }
      try { this.buffers[name] = await this.ctx.decodeAudioData(data); } catch { console.warn('[audio] bad', name); continue; }
      // [CLAUDE] Decoded longer than the true length = the browser kept the MP3 start padding, so skip it.
      const expected = timing?.files?.[name];
      const extra = expected ? this.buffers[name].duration - expected : 0;
      this.offsets[name] = extra > 0.02 ? timing.delay : 0;
      if (name.startsWith('loop-')) this._maybeSwitch();
    }
  }

  // [CLAUDE] Start a mood's loop at time t, fading in over `fade` seconds. The bar clock restarts at t.
  // [CLAUDE] The file holds one 16-bar period plus a short repeat of its start, so it loops on an exact
  // [CLAUDE] one-period window beginning 0.25 s in, clear of any MP3 padding at either end.
  _startLoop(mood, t, fade) {
    const name = `loop-${mood}`;
    const buf = this.buffers[name];
    if (!buf) return false;
    const off = this.offsets[name] || 0;
    const m = MOODS[mood];
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = off + 0.25;
    src.loopEnd = off + 0.25 + m.bar * m.bars;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + fade);
    src.connect(gain).connect(this.music);
    src.start(t, off);
    this.loop = { src, gain, mood, start: t };
    this.nextBarIndex = 0;
    this.lastRiffBar = -99;
    return true;
  }

  // [CLAUDE] Switch mood: crossfade over about a bar, starting on the current loop's next bar line.
  // [CLAUDE] If the new loop hasn't finished loading, the scheduler retries until it has.
  setMood(mood) {
    this.mood = mood;
    this._maybeSwitch();
  }

  _maybeSwitch() {
    if (!this.ctx) return;
    const buf = this.buffers[`loop-${this.mood}`];
    if (!buf) return;
    if (!this.loop) { this._startLoop(this.mood, this.ctx.currentTime + 0.05, 0.3); return; }
    if (this.loop.mood === this.mood) return;
    const old = this.loop;
    const t = this._nextBarTime();
    const fade = MOODS[this.mood].bar;
    old.gain.gain.setValueAtTime(1, t);
    old.gain.gain.linearRampToValueAtTime(0, t + fade);
    old.src.stop(t + fade + 0.1);
    this._startLoop(this.mood, t, fade);
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.music) {
      const v = this.musicOn ? MUSIC_LEVEL : 0;
      this.music.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
      this.musicTop.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
    }
    return this.musicOn;
  }

  // [CLAUDE] ---- bar/beat clock ----

  _m() { return MOODS[this.loop ? this.loop.mood : this.mood]; }

  _nextBarTime() {
    const now = this.ctx.currentTime;
    if (!this.loop) return now + 0.05;
    const m = this._m();
    const n = Math.max(0, Math.ceil((now - this.loop.start) / m.bar + 1e-6));
    return this.loop.start + n * m.bar;
  }

  // [CLAUDE] Next grid time (step = beat or eighth) and the chord index playing at that moment.
  _nextGrid(step) {
    const now = this.ctx.currentTime;
    const m = this._m();
    const n = Math.max(0, Math.ceil((now + 0.01 - this.loop.start) / step));
    const t = this.loop.start + n * step;
    const bar = Math.floor((t - this.loop.start) / m.bar + 1e-6) % m.bars;
    return { t, chord: bar % 4 };
  }

  // [CLAUDE] Look ahead a little and place riffs exactly on upcoming downbeats.
  _schedule() {
    if (this.ctx.state !== 'running') return;
    this._maybeSwitch();
    const L = this.loop;
    if (!L) return;
    this.riffs = this.riffs.filter((r) => r.end > this.ctx.currentTime);
    const m = MOODS[L.mood];
    const horizon = this.ctx.currentTime + 0.3;
    while (L.start + this.nextBarIndex * m.bar < horizon) {
      const i = this.nextBarIndex++;
      const t = L.start + i * m.bar;
      if (t < this.ctx.currentTime) continue;
      // [CLAUDE] ~25% of bar lines, never two bars in a row.
      if (i - this.lastRiffBar > 1 && Math.random() < RIFF_CHANCE) {
        const chord = (i % m.bars) % 4;
        const name = `riff-${L.mood}-${chord}-${Math.floor(Math.random() * 4)}`;
        if (this.buffers[name] && t >= this.riffBlockUntil) {
          // [CLAUDE] Each riff gets its own gain so a wolf sting can cut it off.
          const g = this.ctx.createGain();
          g.connect(this.music);
          const src = this._play(name, t, g);
          this.riffs.push({ src, g, end: t + this.buffers[name].duration });
          this.lastRiffBar = i;
        }
      }
    }
  }

  _play(name, t, dest, rate = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.playbackRate.value = rate;
    src.connect(dest);
    src.start(Math.max(t, this.ctx.currentTime), this.offsets[name] || 0);
    return src;
  }

  // [CLAUDE] ---- musical game events ----

  // [CLAUDE] Wolf appears: sting on the next beat in the current chord, with the music ducked under it.
  wolfSting() {
    if (!this.ctx || !this.loop) return;
    const m = MOODS[this.loop.mood];
    const { t, chord } = this._nextGrid(m.beat);
    const name = `wolf-${this.loop.mood}-${chord}`;
    if (!this.buffers[name]) return;
    this._play(name, t, this.musicTop);
    // [CLAUDE] Cut any riff that would ring under the sting, and hold new riffs until the sting is over.
    for (const r of this.riffs) {
      if (r.end <= t) continue;
      r.g.gain.setTargetAtTime(0, t, 0.03);
      r.src.stop(t + 0.3);
    }
    this.riffBlockUntil = t + this.buffers[name].duration;
    const g = this.duck.gain;
    g.cancelScheduledValues(t - 0.03);
    g.setTargetAtTime(DUCK_LEVEL, t - 0.03, 0.01);
    g.setTargetAtTime(1, t + m.beat / 2, 1.2);
  }

  // [CLAUDE] Call at level start so each level's pen bells start low again.
  resetPenMelody() { this.penPrev = 62; }

  // [CLAUDE] Sheep penned: next chord tone above the previous note, quantized to the next eighth note.
  // [CLAUDE] Several sheep in at once roll upward like a strummed harp chord, ROLL_GAP apart.
  penNote() {
    if (!this.ctx || !this.loop) return;
    const mood = this.loop.mood;
    const m = MOODS[mood];
    const { t, chord } = this._nextGrid(m.beat / 2);
    const pcs = CHORD_PCS[mood][chord];
    let n = this.penPrev + 1;
    while (!pcs.includes(((n % 12) + 12) % 12)) n++;
    if (n > 91) n -= 24;
    this.penPrev = n;
    const name = `pen-harp-${mood}`;
    let when = t;
    if (this.lastPenTime > this.ctx.currentTime - 0.05) when = Math.max(t, this.lastPenTime + ROLL_GAP);
    this.lastPenTime = when;
    if (!this.buffers[name]) return;
    // [CLAUDE] Per-note lowpass + volume, read live from CONFIG.music so the [t] sliders apply instantly.
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = CONFIG.music?.harpLowpass ?? 2200;
    lp.Q.value = 0.5;
    const g = this.ctx.createGain();
    g.gain.value = CONFIG.music?.harpVolume ?? 0.8;
    lp.connect(g).connect(this.musicTop);
    this._play(name, when, lp, Math.pow(2, (n - 72) / 12));
  }

  _noiseBuffer(sec) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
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
