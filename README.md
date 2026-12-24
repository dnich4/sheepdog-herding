# sheepdog

A small lofi herding game. You're a sheepdog: the dog follows your mouse, sheep move away from you, and you click to bark. Get every sheep into the pen before time runs out.

Built with Three.js, which is vendored in `lib/`. There's no build step, so it's a static site that runs straight from GitHub Pages.

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

(The VS Code "Live Server" extension works too.)

## Controls

| Input | Action |
|---|---|
| mouse | the dog runs to the cursor |
| click / space | bark. Each bark makes nearby sheep warier for a while |
| t | tuning sliders (`?dev` or test field only) |
| w | spawn a wolf at the field edge (`?dev` or test field only) |
| r | restart level |
| v | toggle dynamic / fixed camera |
| c | toggle CRT filter |
| p | toggle low-res pixels |
| m | toggle music |
| esc | pause |

Move slowly near sheep and the dog drops into a stalk, which moves the flock at a calm walk instead of a run.

## Levels

- **tutorial**: shows each control with an icon and waits until you do it: visit three rings, bark at a sheep, pen three sheep.
- **1 · morning: out to pasture**: get the flock out of the pen and into the glowing pasture.
- **2 · the long walk**: the shepherd walks a 90 second trail and won't wait. Keep the flock with him while day turns to night. Wolves show up near the end, each with a howl. A sheep left too far behind for too long is lost.
- **3 · nightfall: bring them home**: pen a mixed flock at night. A wolf turns up partway through.
- **4 · night watch**: 45 seconds until dawn. The shepherd warns you, says goodnight and leaves. The flock starts penned and 8 wolves come from 10 s on, each announced by a howl. If a wolf has a sheep in its mouth at dawn, overtime starts: play continues until no wolf is carrying a sheep. Wolves already out can still grab, but no new ones come. They can hop the fence. Lose no more than 3.

Finishing a level unlocks the next one for good (saved in localStorage under `sheepdog-herding.*`). Each level has three stars.

Add `?dev` to the URL to unlock everything and get the **test field** sandbox, the tuning panel and the wolf key.

## Models

The game ships with the code-built placeholder models. `.glb` loading is still there but off: add `?models` to the URL (or set `CONFIG.loadModels`) to look for files in `assets/models/` named as in [docs/ART_SPEC.md](docs/ART_SPEC.md).

## Where things are

```
index.html, style.css     page, HUD, menus
src/config.js             every tuning number, the model manifest, the gait table
src/levels.js             level definitions
src/modes.js              per-level rules (tutorial, unpen, follow, pen, watch)
src/main.js               game loop, input, scoring, menus, model viewer
src/agents.js             dog, sheep (boids), wolf
src/world.js              field, fences, pen, props, lighting
src/assets.js             glb loading, placeholder fallback, animation and gaits
src/placeholders.js       primitive stand-in models
src/crt.js                low-res render target + CRT shader
src/audio.js              music playback (loops, riffs, wolf sting, pen bells) + synthesized SFX
assets/music/             music WAVs and their playback spec
src/tuner.js              live tuning panel
docs/PLAN.md              the one-week plan
docs/ART_SPEC.md          model requirements
```

## Publishing on GitHub Pages

Once the repo is public: Settings → Pages → Source: "Deploy from a branch" → `main` / root. It's live at `https://dnich4.github.io/sheepdog-herding/` a minute later.
