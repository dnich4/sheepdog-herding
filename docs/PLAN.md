# One-week plan (Tue Dec 15 – Mon Dec 21, 2026)

Scope agreed on Dec 15:

- **Must:** mouse-follow dog, click bark with stamina, flocking sheep, one pen, timer, win screen.
- **Should:** night level with one wolf, 3-star scoring, 3–4 levels, lofi music and SFX.
- **Stretch:** sheep personalities, stream/bridge, shepherd whistle goals.
- **Cut:** a walking shepherd. He's a static prop by the pen.
- **Changed Dec 16:** the bark stamina meter was cut. Barking now costs you through sheep wariness, which builds with each bark and fades slowly. The lead ewe (and her bell) was cut too: not readable enough to matter.

**Status after night 1:** every Must and Should is in, with placeholder art. Sheep personalities (stretch) are in too. The CRT filter, the speed-based gait system and the auto-stalk are done. That leaves the rest of the week for your art, feel tuning and polish.

| Day | Dave (art) | Code |
|---|---|---|
| **Tue 15** | Play the test field and tune the feel with **[t]**. Write down what feels off | ✅ Prototype: all Musts and Shoulds, CRT, gaits, stalk |
| **Wed 16** | Dog model + rig. Start the gait clips (idle, walk, trot, stalk) | Apply your feel notes. Touch/trackpad check. Tune the pen gate width and how sheep settle in the pen |
| **Thu 17** | Finish the dog's canter and gallop, and record stride lengths. Make the sheep (separate parts) | Drop in the dog and sheep. Fill stride lengths into `GAITS`. Fix anything that's off in scale or facing |
| **Fri 18** | Fence section, fence post, gate post | Wolf tuning, so night is tense but fair. Balance par times and par barks per level |
| **Sat 19** | Wolf (copy of the dog rig and clips) | 4th level. Title screen polish, music mix |
| **Sun 20** | Shepherd, then tree, rock, bush | Stretch only if everything else is solid: a stream sheep won't cross plus a bridge, or a shepherd whistle goal ("hold the flock here 5 s") |
| **Mon 21** | Any remaining props | Bug bash, performance check, make the repo public, turn on GitHub Pages |

## Rules of thumb for the week

- Feel first. If flocking or barking feels wrong, fix that before adding anything.
- Art drops in one file at a time. Nothing has to be finished to keep testing.
- Cut stretch goals freely. A smaller, polished game is better than a bigger, rough one.

## Backlog

- **Procedural turn curl (pending Dave's rigged dog and wolf; Dave approves once they're in the game).** After the AnimationMixer update each frame, measure the yaw rate, smooth and clamp it, and add a sideways bend across the spine chain on top of the gait clip. The bend spreads from hips to head with the head leading most, and the tail bends the opposite way. At higher speeds the body can also roll into the turn. Bone names get confirmed when the rig exists. Not to be built against the placeholders.
