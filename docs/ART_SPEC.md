# Art spec

Everything the code expects from the models. Any model you haven't made yet shows up as a primitive placeholder, so you can drop files in one at a time.

## The short version

1. Model in Blender at real size, in meters, with unit scale 1.0.
2. Face the model toward **-Y** in Blender, so its face is what you see in Front view (numpad 1). The glTF exporter turns that into +Z, which is the game's forward.
3. Put the origin at the **feet**, centered: where the model touches the ground.
4. Export **glTF Binary (.glb)** with textures packed into the file, +Y Up checked (that's the default; the exporter handles the Z-up to Y-up conversion). The exporter ignores Blender's unit scale, so keep unit scale at 1.0 and model in meters.
5. Save it as `assets/models/<name>.glb` using the names in the table below, then refresh the game.
6. Open `index.html?viewer` to check it. The yellow arrow under each model points forward and the grid is 1 m.

If something comes in wrong, you don't have to re-export. Fix it in `src/config.js` under `MODELS`:

```js
dog: { url: 'assets/models/dog.glb', scale: 1, rotationY: Math.PI, yOffset: 0 },
```

## Style: N64-era low poly

- **Flat colors or tiny textures.** Use vertex colors or one flat-color material per part. If you use textures, keep them 32×32 to 128×128.
- **High contrast.** Saturated colors read best through the low-res + CRT filter: white sheep, black and white dog, blue-grey wolf, red and blue shepherd, bright greens. Muddy midtones disappear.
- **Flat shading.** Shade Flat in Blender (or Auto Smooth at about 30°) and export normals.
- **Read at a distance.** The camera is high and the game renders at 270 lines, so a sheep is about 20 pixels tall. Exaggerate the silhouette: big ears, a big fluffy body, a clear tail.
- Materials: Principled BSDF with Base Color only. Roughness near 1, metallic 0. Emission works and is used for the wolf's eyes and the lantern.

## Triangle budgets

| Model | Tris | Notes |
|---|---|---|
| dog | 600–1,000 | Rigged quadruped, about 15 bones. Gait clips below |
| wolf | 600–1,000 | Reuses the dog's rig and animations, so it needs the same bone names |
| sheep | 300–500 | Not rigged. Separate parts (see below) |
| shepherd | 600–1,000 | Rigged or static. He stands by the pen and never walks |
| fence, posts, sign, trough, hay, lantern | 20–150 each | These repeat a lot, so keep them cheap |
| trees | 100–300 | |
| bush, rocks | 40–150 | |
| grass tuft, flowers | 6–30 | About 90 of these get scattered around |

## Sizes and pivots

All sizes are approximate. Origin goes at ground level, centered, unless noted.

| File | Size | Pivot / notes |
|---|---|---|
| `dog.glb` | about 0.6 m long body, 0.6 m tall at the head | Feet |
| `sheep.glb` | about 1.1 m long, 0.9 m tall | Feet |
| `wolf.glb` | about 1.2 m long, 0.85 m tall | Feet |
| `shepherd.glb` | about 1.8 m tall, holding a crook | Feet. Faces the field and turns to watch the dog |
| `fence_section.glb` | exactly **2 m** long along Blender **X**, about 1 m tall | Origin at the bottom center. Rails run from x = -1 to +1 with one post at the **-X** end. The game repeats it and stretches it slightly along X to fit, so avoid detail that looks wrong stretched |
| `fence_post.glb` | about 1.05 m tall | Bottom center. Placed at every fence end and corner |
| `gate_post.glb` | about 1.5 m tall | Bottom center. Two of them flank the 4 m pen opening |
| `lantern.glb` | about 0.3 m tall | **Bottom** center. It sits on top of a gate post, 1.58 m up. It glows at night |
| `sign.glb` | about 1.3 m tall | Bottom center. Faces +Z (toward the camera) |
| `trough.glb` | about 1.6 × 0.6 m | Inside the pen |
| `hay_bale.glb` | about 1.1 m | Beside the pen |
| `tree_a.glb`, `tree_b.glb` | 3–4.5 m tall | Trunk base. The game scales each one randomly by 0.8–1.4× |
| `bush.glb` | about 1.8 m wide, 1 m tall | Solid obstacle with a 1 m collision radius |
| `rock_a.glb`, `rock_b.glb` | about 1.2 m wide | Solid obstacle with a 0.7 m collision radius |
| `grass_tuft.glb`, `flowers.glb` | 0.2–0.4 m | Decoration, no collision |

Collision is handled with simple circles and lines in code, so the exact mesh shape doesn't matter for gameplay.

## Sheep: separate parts, no rig

The game animates the sheep in code, so the parts just need the right names and pivots:

| Object name | Pivot (origin) at |
|---|---|
| `body` | anywhere (doesn't move on its own) |
| `head` | the neck joint. The code tips it down to graze |
| `leg_fl`, `leg_fr`, `leg_bl`, `leg_br` | the **hip/shoulder**, top of the leg. The code swings them on X |
| `tail` (optional) | the tail base. The code wags it |

`f`/`b` = front/back, `l`/`r` = the sheep's own left/right. Object names are what matter, not mesh data names. Parent everything to one empty or leave it flat, either works.

The same naming also works on the dog, wolf and shepherd. If a rigged model has no clip for an action, the code wiggles any objects named `head`, `tail` and `leg_*` instead.

### Optional sheep variants

You can skip these. Each one falls back to `sheep.glb` when it's missing.

- `sheep_lead.glb`: the lead ewe the flock follows. A bell on her neck works well.
- `sheep_flighty.glb`: bolts early. Maybe a brown face, smaller.
- `sheep_stubborn.glb`: only moves when barked at. Maybe grey wool and curled horns.

## Animations

### Dog and wolf: gait clips (they share a rig and clip names)

Each clip is a separate glTF animation with exactly these names. All of them loop and are animated **in place** (the root doesn't travel). Each clip is **exactly one stride** and **starts at left hind foot contact**, so the game can crossfade between gaits mid-stride without the feet popping.

| Clip | Speed range (m/s) | Notes |
|---|---|---|
| `idle` | 0 | Breathing, ear twitch, tail. Doesn't need to be one stride |
| `stalk` | about 0 to 1 | Low crouched creep. Plays automatically when the dog moves slowly (under 1.2 m/s) within 6 m of a sheep, and it calms the flock |
| `walk` | 0 to 1.5 | |
| `trot` | 1.5 to 4 | |
| `canter` | 4 to 6.5 | Optional. If it's missing, trot goes straight to gallop |
| `gallop` | 6.5 and up | Dog top speed is 12 m/s |
| `bark` | one-shot, about 0.4 s | Optional. Plays over everything when you click |

How the game uses them:

- It picks the fastest gait whose start speed the dog has reached, with a little hysteresis so it doesn't flicker on a threshold.
- It crossfades over 0.25 s and carries the stride phase across, which is why every clip has to start on the same foot.
- Playback rate = speed ÷ stride length, so feet don't slide. **Record each clip's stride length in meters** (how far the dog would travel in one cycle) and either send them over or put them in `GAITS` in `src/config.js`:

```js
{ name: 'walk',   min: 0.15, stride: 0.9 },
{ name: 'trot',   min: 1.5,  stride: 1.6 },
{ name: 'canter', min: 4.0,  stride: 2.4 },
{ name: 'gallop', min: 6.5,  stride: 3.4 },
stalk: { name: 'stalk', stride: 0.5 },
```

The speed thresholds are real border collie numbers. If the game feels better slower, `GAITS.speedScale` scales all of them at once without touching the clips.

The wolf uses the same clips. It plays `stalk` while creeping up on a sheep, then gaits by speed when it chases, flees or carries a sheep off. A separate `carry` clip (trotting with a sheep in its jaws) is optional. Without it, the wolf just uses the gait for its speed.

**Clips have to be inside each .glb.** For the wolf, push the dog's actions onto the wolf armature's NLA (or assign them) before exporting, so they get written into `wolf.glb`.

Export settings for animated models: Animation ✓, Export all actions (or NLA tracks) ✓, Always Sample Animations ✓, Shape Keys off unless you use them.

### Rig request: a clean spine chain (for a possible turn curl later)

Please give the dog (and so the wolf) a single unbranched chain from hips to head and on into the tail, with consistent bone roll along it. Something like `spine1`, `spine2`, `spine3`, `neck`, `head`, `tail1`, `tail2`... (exact names can be confirmed once the rig exists). This leaves room for the turn curl in the backlog (see `docs/PLAN.md`). The curl is **pending your models** and won't be built against the placeholders.

### Shepherd

Idle, plus Whistle (one-shot) and Cheer (one-shot, falls back to `wave`). All optional, since he can be a static prop. If he has a `head` object or bone, the code nods it.

### Sheep

Nothing to animate. The code swings the legs, tips the head to graze, and wags the tail using the named parts above. If you ever rig one instead, the clip names are `idle`, `graze`, `walk` and `run`.

## Full model list, in the order to make them

1. `dog.glb`
2. `sheep.glb`
3. `fence_section.glb`, `fence_post.glb`, `gate_post.glb`
4. `wolf.glb`
5. `shepherd.glb`
6. `tree_a.glb`, `rock_a.glb`, `bush.glb`
7. Nice to have: `tree_b.glb`, `rock_b.glb`, `grass_tuft.glb`, `flowers.glb`, `hay_bale.glb`, `trough.glb`, `lantern.glb`, `sign.glb`, sheep variants

## Checking a model

1. Save it to `assets/models/`.
2. Open `http://localhost:8000/?viewer`.
3. Check that it's the right size against the 1 m grid and next to the placeholders, that it faces along the yellow arrow, and that it sits on the grid instead of floating or sinking.
4. The browser console prints a table of which models loaded from files and which are still placeholders.
