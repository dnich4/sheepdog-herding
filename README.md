# sheepdog

A browser game where you play a sheepdog. The dog runs to your mouse, sheep run from the dog, and clicking barks. There's a tutorial and four levels.

It uses Three.js (included in `lib/`) and has no build step.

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

- **tutorial**: run through three rings, bark at a sheep, then pen three sheep. Each step waits until you've done it.
- **1. out to pasture**: get the flock out of the pen and into the marked pasture.
- **2. follow the shepherd**: he walks a 90 second trail and won't wait. Keep the flock with him while day turns to night. Wolves show up near the end. A sheep left too far behind for too long is lost.
- **3. back to the pen**: pen the flock at night. A wolf turns up partway through.
- **4. night watch**: guard the penned flock for 45 seconds, until dawn. Eight wolves come, and they can jump the fence. If a wolf is carrying a sheep at dawn, play goes on until none are. Losing more than 3 sheep fails the level.

Every wolf howls when it arrives. Finishing a level unlocks the next one, and progress is saved in the browser (localStorage, under `sheepdog-herding.*`). Levels 1 to 4 have three stars each.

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
