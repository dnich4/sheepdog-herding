// All tuning numbers live here so the feel can be adjusted without digging through logic.
// Units are meters and seconds. The ground is the XZ plane, +Y is up.

export const CONFIG = {
  // Internal render height in pixels for the chunky N64-era look (240 = original N64 output).
  // The frame is upscaled with nearest filtering, then the CRT shader runs on top.
  lowResHeight: 270,

  // The game uses the code-built models in placeholders.js, so no .glb files are requested.
  // Set true (or add ?models to the URL) to load assets/models/*.glb again.
  loadModels: false,

  field: { halfW: 24, halfD: 16 },

  // Pen sits at the far (back) side of the field. Gate opening faces the player (+Z).
  // Sizes are multiples of 2 so 2 m fence sections fit exactly.
  pen: { x: 0, z: -11, halfW: 6, halfD: 4, gateHalf: 2 },

  // Dynamic camera: frames the dog plus every loose sheep, pushes in when they bunch up or the dog stalks.
  // Distances are along the fixed view angle, in meters. [v] toggles dynamic vs the fixed whole-field view.
  camera: {
    dynamic: true,
    minDist: 14,       // closest the camera gets (bigger = never too close)
    maxDist: 44,       // farthest (about the whole-field view)
    padding: 5,        // meters of margin around the dog and sheep
    stalkZoom: 0.85,   // distance multiplier while stalking (smaller = push in more)
    panRate: 2.2,      // how fast the camera recenters (per second)
    zoomInRate: 0.7,   // how fast it pushes in. Slow, so it never feels twitchy
    zoomOutRate: 2.5,  // how fast it pulls out. Fast, so a bolting sheep never leaves the frame
    includePen: 0,     // 1 = always keep the pen gate in frame too
  },

  // Live music mix settings (also in the [t] panel).
  music: {
    harpLowpass: 2200,   // Hz. Lower = darker, softer pen harp.
    harpVolume: 0.8,
    // Wolf music sting (riff cutoff + duck). Off by default.
    wolfSting: false,
  },

  dog: {
    radius: 0.45,
    maxSpeed: 12,
    // How quickly the dog matches the desired velocity. Higher = snappier.
    response: 7,
    // Dog slows down inside this distance of the cursor so it settles instead of jittering.
    arriveDist: 3,
    // Being this close to a wolf drives it off even without a bark.
    wolfScareDist: 3,
    // Stalk ("eye"): moving slower than stalkSpeed within stalkRange of a sheep plays the crouched
    // creep and calms the sheep's flight speed. Rewards quiet, slow positioning over barking.
    stalkSpeed: 1.2,
    stalkRange: 6,
    stalkCalm: 0.5,
  },

  bark: {
    cooldown: 0.35,      // Minimum seconds between barks (just stops click-spam; no meter).
    radius: 10,          // Sheep inside this radius get pushed and spooked.
    impulse: 8,          // Velocity kick away from the dog, scaled by closeness.
    scatterDeg: 40,      // Random spread added to each sheep's push, so barks scatter.
    spookTime: 1.6,      // Seconds sheep stay spooked (fast, ignore the flock).
    wolfRadius: 14,      // Wolves inside this radius flee.
  },

  // Wariness: the lasting cost of barking. Each bark a sheep hears adds `perBark` (0..1 total),
  // which fades by `decay` per second. A wary sheep notices the dog from farther away, flees harder
  // and runs faster, so a flock that has been barked at a lot is harder to steer.
  wary: {
    perBark: 0.45,
    decay: 0.06,         // 0.06/s = a fully wary sheep calms down in about 17 s
    radiusBoost: 0.6,    // flee radius x (1 + 0.6 * wariness)
    fleeBoost: 0.8,      // flee strength x (1 + 0.8 * wariness)
    speedBoost: 0.3,     // run speed x (1 + 0.3 * wariness)
  },

  sheep: {
    radius: 0.55,
    neighborDist: 6,
    sepDist: 1.5,
    fleeRadius: 7.5,     // The dog only matters inside this radius: loose, calm flocking otherwise.
    wolfFleeRadius: 11,
    grazeSpeed: 0.9,
    maxSpeed: 5.2,
    spookedSpeed: 8.2,
    wFlee: 28,
    wWolf: 34,
    wSep: 14,
    wCoh: 0.55,
    wAli: 1.1,
    wWander: 1.6,
    calmDrag: 2.6,
    fleeDrag: 0.9,
    edgeMargin: 3,
    fenceDist: 2.5,      // Sheep lean away from any fence closer than this...
    wFence: 16,          // ...this hard. Enough that the dog can slip in behind them.
    cornerDist: 3.5,     // How close to a fence corner (field or pen) before a sheep wants out.
    wCorner: 14,         // How badly it wants out.
  },

  // Per-personality overrides on top of the sheep defaults.
  personalities: {
    normal: {},
    flighty: { fleeRadius: 10.5, maxSpeed: 6.2, spookedSpeed: 9.5, wFlee: 36, spookMul: 1.6, waryMul: 1.5 },
    stubborn: { fleeRadius: 3.2, maxSpeed: 4.2, wFlee: 18, spookMul: 1.2, wCoh: 0.2, waryMul: 0.6 },
  },

  wolf: {
    radius: 0.55,
    stalkSpeed: 3.2,
    chaseSpeed: 8.8,
    chaseDist: 9,
    grabDist: 1.1,
    carrySpeed: 5.5,
    fleeSpeed: 12,
    respawn: 16,
  },
};

// Model manifest. Drop a .glb at `url` and it replaces the placeholder automatically.
// scale / rotationY / yOffset let you fix an export without re-exporting.
// `fallback` means: if this file is missing, use that model's .glb before using a placeholder.
export const MODELS = {
  dog:          { url: 'assets/models/dog.glb' },
  sheep:        { url: 'assets/models/sheep.glb' },
  sheep_flighty:{ url: 'assets/models/sheep_flighty.glb', fallback: 'sheep' },
  sheep_stubborn:{ url: 'assets/models/sheep_stubborn.glb', fallback: 'sheep' },
  shepherd:     { url: 'assets/models/shepherd.glb' },
  wolf:         { url: 'assets/models/wolf.glb' },
  fence_section:{ url: 'assets/models/fence_section.glb' },
  fence_post:   { url: 'assets/models/fence_post.glb' },
  gate_post:    { url: 'assets/models/gate_post.glb' },
  tree_a:       { url: 'assets/models/tree_a.glb' },
  tree_b:       { url: 'assets/models/tree_b.glb' },
  bush:         { url: 'assets/models/bush.glb' },
  rock_a:       { url: 'assets/models/rock_a.glb' },
  rock_b:       { url: 'assets/models/rock_b.glb' },
  grass_tuft:   { url: 'assets/models/grass_tuft.glb' },
  flowers:      { url: 'assets/models/flowers.glb' },
  hay_bale:     { url: 'assets/models/hay_bale.glb' },
  trough:       { url: 'assets/models/trough.glb' },
  lantern:      { url: 'assets/models/lantern.glb' },
  sign:         { url: 'assets/models/sign.glb' },
};

// Speed-driven gaits for the dog and wolf (they share a rig and clip names).
// Each clip is exactly one in-place stride starting at left hind foot contact.
// `min` = speed (m/s) where the gait starts. `stride` = meters covered by one cycle of that clip:
// playback runs at (speed / stride) cycles per second.
// Gaits whose clip is missing from the .glb are skipped (e.g. no canter: trot goes straight to gallop).
const QUADRUPED_GAITS = [
  { name: 'idle', min: 0 },
  // stalk is not speed-picked: the dog switches to it by context (see CONFIG.dog.stalk*).
  { name: 'walk', min: 0.15, stride: 0.9 },
  { name: 'trot', min: 1.5, stride: 1.6 },
  { name: 'canter', min: 4.0, stride: 2.4 },
  { name: 'gallop', min: 6.5, stride: 3.4 },
];
export const GAITS = {
  dog: QUADRUPED_GAITS,
  // Stride length for the stalk clip (m per loop); speed range about 0 to 1 m/s.
  stalk: { name: 'stalk', stride: 0.5 },
  wolf: QUADRUPED_GAITS,
  // Multiplies every `min` threshold. Lower it if gameplay speeds end up slower than real collie speeds.
  speedScale: 1,
  // Hysteresis in m/s, so the gait doesn't flicker when speed hovers on a threshold.
  hysteresis: 0.3,
  crossfade: 0.25,
};
