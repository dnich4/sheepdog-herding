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
| t | tuning sliders (live) |
| w | spawn a wolf right at the field edge (any level) |
| r | restart level |
| v | toggle dynamic / fixed camera |
| c | toggle CRT filter |
| p | toggle low-res pixels |
| m | toggle music |
| esc | pause |

Move slowly near sheep and the dog drops into a stalk, which moves the flock at a calm walk instead of a run.

## Levels

- **test field**: sandbox with no timer, a mixed flock, and the tuning panel. Use it to feel out the mechanics.
- **morning meadow**: 6 calm sheep.
- **bramble field**: flighty and stubborn sheep, plus more bushes.
- **nightfall**: night with a wolf. Bark or get close to drive it off. If it grabs a sheep, bark to make it drop it.

You earn stars for beating the par time, barking no more than the par count, and losing no sheep.

## Swapping in models

Drop `.glb` files into `assets/models/` using the names in [docs/ART_SPEC.md](docs/ART_SPEC.md) and refresh. Anything missing stays a placeholder. Open `?viewer` to check scale and facing.

## Where things are

```
index.html, style.css     page, HUD, menus
src/config.js             every tuning number, the model manifest, the gait table
src/levels.js             level definitions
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
