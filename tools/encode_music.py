#!/usr/bin/env python3
# [CLAUDE] Encode the music WAV masters to small mono MP3s for the game, keeping sample-exact timing.
# [CLAUDE] Usage: python3 tools/encode_music.py <folder with the WAV masters> [bitrate, default 48k]
# [CLAUDE] Writes assets/music/*.mp3 and assets/music/timing.json. Needs ffmpeg with libmp3lame.
#
# [CLAUDE] Why the extra steps: MP3 adds silent padding at the start (1105 samples at 22.05 kHz) and end.
# [CLAUDE] Browsers that read the LAME gapless header trim it; any that don't would play everything late
# [CLAUDE] and click at the loop seam. So:
# [CLAUDE]  1. timing.json stores each file's true length. The game compares it with the decoded length
# [CLAUDE]     and skips `delay` seconds when the padding wasn't trimmed.
# [CLAUDE]  2. Loops get their first `tail` seconds appended, so the game can loop on an exact
# [CLAUDE]     one-period window that starts a little way in and never touches the padding.
import json, os, subprocess, sys, tempfile, wave

src = sys.argv[1]
bitrate = sys.argv[2] if len(sys.argv) > 2 else '48k'
out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'music')
TAIL = 0.5
DELAY_SAMPLES = 1105  # [CLAUDE] LAME encoder delay 576 + decoder delay 529, measured by cross-correlation

# [CLAUDE] Merge into the existing timing.json so encoding one folder doesn't drop the other files.
tpath = os.path.join(out, 'timing.json')
timing = json.load(open(tpath)) if os.path.exists(tpath) else {'files': {}}
timing.update({'delay': DELAY_SAMPLES / 22050, 'tail': TAIL})
for name in sorted(os.listdir(src)):
    if not name.endswith('.wav'):
        continue
    base = name[:-4]
    with wave.open(os.path.join(src, name)) as w:
        params = w.getparams()
        frames = w.readframes(w.getnframes())
    rate, n = params.framerate, params.nframes
    data = frames
    if base.startswith('loop-'):
        data = frames + frames[: int(TAIL * rate) * params.sampwidth * params.nchannels]
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        with wave.open(tmp.name, 'wb') as w:
            w.setparams(params)
            w.writeframes(data)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-ac', '1', '-c:a', 'libmp3lame',
                        '-b:a', bitrate, os.path.join(out, base + '.mp3')], check=True)
        os.unlink(tmp.name)
    timing['files'][base] = round(len(data) / (params.sampwidth * params.nchannels) / rate, 6)
    print(base, timing['files'][base], 's')

with open(tpath, 'w') as f:
    json.dump(timing, f, indent=1)
