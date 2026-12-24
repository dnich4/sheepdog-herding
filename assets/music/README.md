# Music files

The game loads 48 kbps mono MP3s, encoded from 22.05 kHz WAV masters with `tools/encode_music.py`. That script also writes `timing.json`, which the game uses to trim MP3 padding. The masters aren't in this repo.
`manifest.json` holds the BPM, bar count, loop length and chord order for each mood.

| mood  | bpm | chords (bar % 4)        | bar length | loop |
|-------|-----|-------------------------|-----------:|-----:|
| day   | 72  | F, Em, Dm, C   (maj7/m7) | 3.3333 s | 16 bars = 53.333 s |
| night | 62  | Am, F, Dm, Esus (7ths)   | 3.8710 s | 16 bars = 61.935 s |

## Files
- `loop-<mood>.mp3`: the main bed (pad, e-piano, bass, drums, crackle). It holds one 16-bar period plus the first 0.5 s again, so the game loops on an exact one-period window inside the file. There are no riffs or stings in it.
- `riff-<mood>-<chordIndex>-<variant>.mp3`: chordIndex 0-3, variant 0-3. **File t=0 is the downbeat of the bar whose chord is chordIndex.** The riff plays the 1 and 3 of that chord, then the 2 or 7 of the next chord leading into the next downbeat, so it rings into the next bar. Even variants are flute and odd variants are kalimba. On day, only `riff-day-2-1` lands on the root. The others land on the 3 or 5, which is intentional.
- `wolf-<mood>-<chordIndex>.mp3`: the wolf sting. **File t=0 is the beat where the sting hits.** A deep bass hit on the chord root, then bells on the chord's flat 5.
- `pen-harp-<mood>.mp3`: one plucked harp note, made by `tools/make_harp.py`, at MIDI 72 (C5). Repitch it with `playbackRate = 2 ** ((midi - 72) / 12)`.

## Playback rules
- **Clock:** `bar = floor((t - loopStart) / barLen) % 16`, `chordIndex = bar % 4`. On a mood change, crossfade the loops over about a bar, and restart the clock on a bar line.
- **Riffs (occasional):** on each bar line, about 25% chance, and never two bars in a row. Play `riff-<mood>-<chordIndex>-<random 0..3>` exactly at that downbeat.
- **Wolf appears** (off by default, `CONFIG.music.wolfSting`): cut off any riff, then play `wolf-<mood>-<chordIndex>` on the **next beat**, where chordIndex is the chord at that beat. Duck the music (loop and riffs) to about 55% over 30 ms, hold for half a beat, then recover with a time constant of about 1.2 s.
- **Sheep penned:** quantize to the next eighth note. Keep `prev` per level, starting at MIDI 62. Take the chord tones for the current chord from the table below and pick `m` = the smallest MIDI note above `prev` whose pitch class is in the set. If `m > 91`, subtract 24. Then set `prev = m` and play the harp note at `m`. Several sheep penned at once play 70 ms apart.

| chord | pitch classes (1,3,5,7,9) |
|------|---------------------------|
| day F    | 5, 9, 0, 4, 7 |
| day Em   | 4, 7, 11, 2  (no 9) |
| day Dm   | 2, 5, 9, 0, 4 |
| day C    | 0, 4, 7, 11, 2 |
| night Am | 9, 0, 4, 7, 11 |
| night F  | 5, 9, 0, 4, 7 |
| night Dm | 2, 5, 9, 0, 4 |
| night Esus | 4, 9, 11, 2  (sus4, no 9) |
