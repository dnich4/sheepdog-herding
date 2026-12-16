#!/usr/bin/env python3
# [CLAUDE] Plucked harp note at MIDI 72 (C5) via Karplus-Strong, for the pen sound. 22.05 kHz mono WAV.
# [CLAUDE] Usage: python3 tools/make_harp.py <outdir>, then encode with tools/encode_music.py.
# [CLAUDE] Rendered at 4x rate and decimated so the string tunes accurately (integer delay lines go flat).
import numpy as np, wave, sys
OUT_SR = 22050
sr = OUT_SR * 4
def pluck(freq, dur, bright, seed):
    rng = np.random.default_rng(seed)
    n = int(sr / freq)
    buf = rng.uniform(-1, 1, n)
    # [CLAUDE] soften the excitation (finger pluck rather than pick)
    for _ in range(bright):
        buf = 0.5 * (buf + np.roll(buf, 1))
    buf -= buf.mean()  # [CLAUDE] no DC: it would never decay
    out = np.zeros(int(sr * dur))
    decay = 0.99912  # [CLAUDE] per-sample loss at 4x rate
    for i in range(len(out)):
        j = i % n
        out[i] = buf[j]
        nxt = buf[(j + 1) % n]
        buf[j] = decay * 0.5 * (buf[j] + nxt)
    return out
def note(mood):
    f = 440 * 2 ** ((72 - 69) / 12)
    dur = 3.0
    bright = 24 if mood == 'day' else 40  # [CLAUDE] smoothing passes at the 4x render rate
    s = pluck(f, dur, bright, 1) + 0.12 * pluck(f * 2.0006, dur, bright + 8, 2) + 0.25 * pluck(f * 1.0015, dur, bright, 3)
    t = np.arange(len(s)) / sr
    s *= np.minimum(1, t / 0.003) * np.exp(-t * (1.1 if mood == 'day' else 1.4))
    # [CLAUDE] tiny room: a few soft echoes
    out = s.copy()
    for d, g in [(0.031, 0.18), (0.047, 0.14), (0.073, 0.10), (0.11, 0.07)]:
        k = int(d * sr); out[k:] += g * s[:-k]
    out = out[: len(out) // 4 * 4].reshape(-1, 4).mean(axis=1)  # [CLAUDE] decimate to 22.05 kHz
    # [CLAUDE] Measure the pitch and resample so the note is exactly C5 (Karplus-Strong lands a few cents off).
    N = 65536
    seg = np.zeros(N); L = min(40000, len(out) - 1000)
    seg[:L] = out[1000:1000 + L] * np.hanning(L)
    F = np.abs(np.fft.rfft(seg)); F[:100] = 0; k = int(np.argmax(F))
    a_, b_, c_ = np.log(F[k - 1:k + 2]); peak = (k + 0.5 * (a_ - c_) / (a_ - 2 * b_ + c_)) * OUT_SR / N
    ratio = f / peak  # [CLAUDE] step < 1 lowers the pitch
    pos = np.arange(0, len(out) - 1, ratio)
    out = np.interp(pos, np.arange(len(out)), out)
    out /= np.max(np.abs(out)) * 1.15
    return out
for mood in ['day', 'night']:
    x = note(mood)
    with wave.open(f'{sys.argv[1]}/pen-harp-{mood}.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(OUT_SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())
print('ok')
