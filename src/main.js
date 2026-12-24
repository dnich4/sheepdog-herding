import * as THREE from 'three';
import { CONFIG, MODELS } from './config.js';
import { LEVELS, SANDBOX } from './levels.js';
import { MODES } from './modes.js';
import { loadAssets, Model } from './assets.js';
import { buildWorld, rng } from './world.js';
import { Dog, Sheep, Wolf, collide } from './agents.js';
import { AudioEngine } from './audio.js';
import { Post } from './crt.js';
import { buildTuner } from './tuner.js';

// [CLAUDE] Entry point: renderer, input, game state machine (title -> playing -> result), HUD.

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const post = new Post(renderer, CONFIG.lowResHeight);
const audio = new AudioEngine();

const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 300);
const camLook = new THREE.Vector3(0, 0, 0.8);

const $ = (id) => document.getElementById(id);
const overlay = $('overlay');
const hud = $('hud');

// [CLAUDE] The sandbox is a dev tool: listed only with ?dev in the URL.
const DEV = new URLSearchParams(location.search).has('dev');
const LIST = DEV ? [...LEVELS, SANDBOX] : LEVELS;

// [CLAUDE] Save data. Keys are prefixed with the repo name: GitHub Pages sites on one account share localStorage.
const SAVE = 'sheepdog-herding.';
const unlockedCount = () => Math.max(1, Number(localStorage.getItem(SAVE + 'unlocked') || 1));
const unlockUpTo = (n) => { if (n > unlockedCount()) localStorage.setItem(SAVE + 'unlocked', String(n)); };
const isUnlocked = (i) => DEV || LIST[i].kind === 'sandbox' || i < unlockedCount();

const G = {
  mode: 'loading',  // [CLAUDE] loading | title | playing | paused | result | viewer
  level: null,
  levelIndex: 0,
  world: null,
  dog: null,
  flock: [],
  wolves: [],
  elapsed: 0,
  barks: 0,
  lostCount: 0,
  winHold: 0,
  effects: [],
  bubble: { text: '', t: 0 },
  lastPenned: 0,
  clock: 0,
};

// ---------------------------------------------------------------- [CLAUDE] layout

// [CLAUDE] The camera always looks down the same angle; only its target point and distance change.
const CAM_DIR = new THREE.Vector3(0, 36, 26).normalize();
const CAM_PITCH = Math.atan2(36, 26);
const camState = { center: new THREE.Vector3(0, 0, 0.8), dist: 44, fixedDist: 44, snap: true };

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // [CLAUDE] Pull the camera back on narrow screens so the whole field stays in view.
  const k = Math.max(1, 1.65 / camera.aspect);
  camera.position.set(0, 36 * k, 26 * k);
  camera.lookAt(camLook);
  camera.updateProjectionMatrix();
  camState.fixedDist = camera.position.distanceTo(camLook);
  post.resize(w, h);
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- [CLAUDE] input

const pointer = { ndc: new THREE.Vector2(), has: false };
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  pointer.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointer.has = true;
});
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect();
  pointer.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointer.has = true;
  if (G.mode === 'playing' && e.button === 0) tryBark();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'm') { const on = audio.toggleMusic(); say(on ? 'music on' : 'music off', 1); }
  if (k === 'p') { post.pixelated = !post.pixelated; resize(); }
  if (k === 'c') post.crtOn = !post.crtOn;
  if (k === 'v') { CONFIG.camera.dynamic = !CONFIG.camera.dynamic; tuner.sync(); say(CONFIG.camera.dynamic ? 'camera: dynamic' : 'camera: fixed', 1.2); }
  if (k === 'escape') {
    if (G.mode === 'playing') pause();
    else if (G.mode === 'paused') resume();
  }
  if (k === 'r' && (G.mode === 'playing' || G.mode === 'paused')) startLevel(G.levelIndex);
  // [CLAUDE] Dev tools: tuning panel and test wolves, in the sandbox or with ?dev.
  const dev = DEV || G.level?.kind === 'sandbox';
  if (k === 't' && G.mode === 'playing' && dev) tuner.toggle();
  if (k === 'w' && G.mode === 'playing' && dev) spawnWolf(0, {}, 1);
  if (k === ' ' && G.mode === 'playing') { e.preventDefault(); tryBark(); }
});

// ---------------------------------------------------------------- [CLAUDE] level setup

function startLevel(index) {
  const level = LIST[index];
  G.levelIndex = index;
  G.level = level;
  G.modeRules = MODES[level.kind];
  G.world = buildWorld(level);
  G.rand = rng((level.seed || 1) * 97);
  G.flock = [];
  G.wolves = [];
  G.elapsed = 0;
  G.barks = 0;
  G.lostCount = 0;
  G.grabs = 0;
  G.winHold = 0;
  G.effects = [];
  G.lastPenned = 0;
  G.shepherdWalking = false;
  G.sheepFollow = null;
  G.walk = undefined;
  G.dog = new Dog(0, 0);
  G.world.scene.add(G.dog.model.root);

  // [CLAUDE] Ground marker under the cursor.
  G.marker = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.5, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.8, depthWrite: false }),
  );
  G.marker.position.y = 0.05;
  G.world.scene.add(G.marker);

  card(null);
  G.modeRules.setup(G, api);
  for (const s of G.flock) for (let k = 0; k < 3; k++) collide(s, 0.6, G.world);

  audio.setMood(level.daylight > 0.6 ? 'night' : 'day');
  audio.resetPenMelody();

  hideOverlay();
  hud.classList.remove('hidden');
  $('hud-level').textContent = level.name;
  G.mode = 'playing';
  camState.snap = true;
  tuner.onRebuild(G);

  setTimeout(() => {
    if (G.level !== level || G.mode !== 'playing') return;
    G.world.shepherd.trigger('whistle', 1);
    audio.whistle();
    const lines = { tutorial: 'easy now. let\'s learn.', unpen: 'out to pasture!', follow: 'walk on! stay with me.', pen: 'bring \'em home.', watch: 'wolves about tonight. keep watch till dawn.', sandbox: 'come bye!' };
    say(lines[level.kind] || 'come bye!');
  }, 600);
}

function spawnWolf(delay, opts = {}, spawnOffset = 5) {
  const w = new Wolf(delay, Math.random, spawnOffset, opts);
  G.wolves.push(w);
  G.world.scene.add(w.model.root);
}

// [CLAUDE] Helpers the level rules (modes.js) use.
const api = {
  placeDog(x, z) { Object.assign(G.dog, { x, z, vx: 0, vz: 0, target: null }); },
  // [CLAUDE] Spawn the level's flock (level.sheep counts) scattered in a rectangle, in `groups` loose clumps.
  spawnFlock(rect, groups = 1) {
    const rand = G.rand;
    const list = [];
    for (const [kind, count] of Object.entries(G.level.sheep)) for (let i = 0; i < count; i++) list.push(kind);
    const centers = [];
    for (let g = 0; g < groups; g++) centers.push({ x: rect.minX + (rect.maxX - rect.minX) * ((g + 0.5) / groups + (rand() - 0.5) * 0.15), z: rect.minZ + (rect.maxZ - rect.minZ) * (0.3 + rand() * 0.4) });
    list.forEach((kind, i) => {
      const c = centers[i % groups];
      const spanX = groups > 1 ? 7 : rect.maxX - rect.minX, spanZ = groups > 1 ? 6 : rect.maxZ - rect.minZ;
      const x = groups > 1 ? c.x + (rand() - 0.5) * spanX : rect.minX + rand() * spanX;
      const z = groups > 1 ? c.z + (rand() - 0.5) * spanZ : rect.minZ + rand() * spanZ;
      const s = new Sheep(x, z, kind, rand);
      G.flock.push(s);
      G.world.scene.add(s.model.root);
    });
  },
  spawnWolf: (delay, opts) => spawnWolf(delay, opts),
  say: (t, d) => say(t, d),
  get audio() { return audio; },
  chime: () => audio.chime(true),
  note: () => safeAudio(() => audio.penNote()),
  win: () => finish(true),
  fail: (reason) => finish(false, reason),
  loseSheep(s) {
    if (s.lost) return;
    s.lost = true;
    s.model.root.visible = false;
    if (s.mark) s.mark.visible = false;
    G.lostCount++;
  },
  // [CLAUDE] A pulsing "!" over a sheep that's straying (follow level).
  strayMark(s, on) {
    if (!s.mark) {
      s.mark = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.5, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ff5a3c', fog: false }));
      s.mark.position.y = 1.7;
      s.model.root.add(s.mark);
    }
    s.mark.visible = on && Math.sin(G.clock * 12) > -0.3;
  },
  // [CLAUDE] Glowing ring on the ground (tutorial targets).
  ring(x, z) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.35, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#7ff0ff', transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
    );
    m.position.set(x, 0.06, z);
    G.world.scene.add(m);
    const r = { x, z, mesh: m, done: false };
    G.effects.push({ pulse: m });
    return r;
  },
  removeRing(r) { G.world.scene.remove(r.mesh); },
  // [CLAUDE] Translucent goal area with a bright border (level 1's meadow).
  zone(rect) {
    const w = rect.maxX - rect.minX, d = rect.maxZ - rect.minZ;
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#fff3a0', transparent: true, opacity: 0.3, depthWrite: false }));
    fill.position.set((rect.minX + rect.maxX) / 2, 0.04, (rect.minZ + rect.maxZ) / 2);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(rect.minX, 0.08, rect.minZ), new THREE.Vector3(rect.maxX, 0.08, rect.minZ),
      new THREE.Vector3(rect.maxX, 0.08, rect.maxZ), new THREE.Vector3(rect.minX, 0.08, rect.maxZ),
    ]), new THREE.LineBasicMaterial({ color: '#ffe066' }));
    G.world.scene.add(fill, edge);
    G.effects.push({ pulse: fill, base: 0.3 });
  },
  card: (step, i, n, progress) => card(step, i, n, progress),
  cardProgress: (t) => { const el = document.getElementById('tut-progress'); if (el) el.textContent = t; },
};

// ---------------------------------------------------------------- [CLAUDE] tutorial card
// [CLAUDE] Little drawn control icons so the controls are shown, not just described.
const ICONS = {
  mouse: `<svg viewBox="0 0 60 60" width="60" height="60"><rect x="18" y="8" width="24" height="38" rx="12" fill="none" stroke="#f4ead5" stroke-width="3"/><line x1="30" y1="8" x2="30" y2="22" stroke="#f4ead5" stroke-width="3"/><path d="M6 52 l10 -6 M54 52 l-10 -6 M30 58 v-8" stroke="#f2b86b" stroke-width="3" class="wiggle"/></svg>`,
  creep: `<svg viewBox="0 0 60 60" width="60" height="60"><rect x="18" y="8" width="24" height="38" rx="12" fill="none" stroke="#f4ead5" stroke-width="3"/><line x1="30" y1="8" x2="30" y2="22" stroke="#f4ead5" stroke-width="3"/><text x="30" y="58" fill="#f2b86b" font-size="11" text-anchor="middle" font-family="monospace">slow</text></svg>`,
  click: `<svg viewBox="0 0 120 60" width="120" height="60"><rect x="8" y="8" width="24" height="38" rx="12" fill="none" stroke="#f4ead5" stroke-width="3"/><path d="M8 20 a12 12 0 0 1 12 -12 v12 z" fill="#f2b86b" class="blink"/><text x="47" y="34" fill="#c9bda3" font-size="12" font-family="monospace">or</text><rect x="66" y="22" width="48" height="16" rx="3" fill="none" stroke="#f4ead5" stroke-width="3" class="blink"/><text x="90" y="54" fill="#c9bda3" font-size="10" text-anchor="middle" font-family="monospace">space</text></svg>`,
  pen: `<svg viewBox="0 0 80 60" width="80" height="60"><path d="M10 10 h60 v30 h-22 M32 40 h-22 v-30" fill="none" stroke="#c0703a" stroke-width="3"/><circle cx="40" cy="52" r="4" fill="#fff"/><circle cx="30" cy="50" r="4" fill="#fff"/><path d="M40 46 v-8" stroke="#f2b86b" stroke-width="3" class="wiggle"/></svg>`,
};

function card(step, i, n, progress = '') {
  const el = $('tutcard');
  if (!step) { el.classList.add('hidden'); return; }
  el.innerHTML = `<div class="tut-step">step ${i + 1} of ${n}</div>
    <div class="tut-body"><div class="tut-icon">${ICONS[step.icon]}</div>
    <div><div class="tut-title">${step.title}</div><div class="tut-text">${step.text}</div>
    <div id="tut-progress">${progress}</div></div></div>`;
  el.classList.remove('hidden');
}

// ---------------------------------------------------------------- [CLAUDE] barking

function tryBark() {
  const dog = G.dog;
  if (!dog.canBark()) return;
  dog.bark();
  audio.bark();
  G.barks++;
  const B = CONFIG.bark;
  let hit = false;
  for (const s of G.flock) {
    if (s.lost || s.carried) continue;
    const d = Math.hypot(s.x - dog.x, s.z - dog.z);
    if (d < B.radius) { s.spookFrom(dog.x, dog.z, B.impulse * (1 - (d / B.radius) * 0.5), B.scatterDeg); hit = true; }
  }
  G.modeRules.onBark?.(G, hit);
  for (const w of G.wolves) {
    if (Math.hypot(w.x - dog.x, w.z - dog.z) < B.wolfRadius && w.scare()) say('go on, get!');
  }
  barkRing(dog.x, dog.z);
}

function barkRing(x, z) {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#fff4d6', transparent: true, opacity: 0.9, depthWrite: false }),
  );
  m.position.set(x, 0.1, z);
  G.world.scene.add(m);
  G.effects.push({ mesh: m, t: 0, dur: 0.35, r: CONFIG.bark.radius });
}

// ---------------------------------------------------------------- [CLAUDE] shepherd speech bubble

function say(text, dur = 2.4) {
  G.bubble.text = text;
  G.bubble.t = dur;
  const b = $('bubble');
  b.textContent = text;
  b.classList.remove('hidden');
}

const tmpV = new THREE.Vector3();
function updateBubble(dt) {
  const b = $('bubble');
  if (G.bubble.t <= 0 || !G.world?.shepherd.root.visible) { b.classList.add('hidden'); return; }
  G.bubble.t -= dt;
  const s = G.world.shepherd.root.position;
  tmpV.set(s.x, 2.4, s.z).project(camera);
  b.style.left = ((tmpV.x + 1) / 2) * window.innerWidth + 'px';
  b.style.top = ((1 - tmpV.y) / 2) * window.innerHeight + 'px';
}

// [CLAUDE] Run an audio call without letting an exception stop the game loop.
function safeAudio(fn) {
  try { fn(); } catch (e) { console.error('[audio]', e); }
}

// ---------------------------------------------------------------- [CLAUDE] dynamic camera

function updateCamera(dt) {
  const C = CONFIG.camera;
  let cx, cz, dist;
  const trail = G.world?.map === 'trail';
  if ((!C.dynamic && !trail) || !G.dog) {
    cx = camLook.x; cz = camLook.z; dist = camState.fixedDist;
  } else {
    // [CLAUDE] Bounding box of the dog and every loose sheep. Wolves (and sheep they carry) are left out on
    // [CLAUDE] purpose: the howl warns you, but you have to go find them.
    let minX = G.dog.x, maxX = G.dog.x, minZ = G.dog.z, maxZ = G.dog.z;
    const add = (x, z) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
    for (const s of G.flock) if (!s.lost && !s.penned && !s.carried) add(s.x, s.z);
    if (C.includePen && G.world.pen) add(CONFIG.pen.x, CONFIG.pen.z + CONFIG.pen.halfD);
    for (const p of G.modeRules?.camPoints?.(G) || []) add(p.x, p.z);
    const pad = C.padding;
    minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
    cx = (minX + maxX) / 2;
    cz = (minZ + maxZ) / 2;
    // [CLAUDE] Distance needed to fit the box: width against the horizontal FOV, depth against the vertical
    // [CLAUDE] FOV foreshortened by the view pitch.
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const dW = (maxX - minX) / (2 * Math.tan(hHalf));
    const dD = ((maxZ - minZ) * Math.sin(CAM_PITCH)) / (2 * Math.tan(vHalf));
    dist = Math.max(dW, dD);
    if (G.dog.stalking) dist *= C.stalkZoom;
    dist = THREE.MathUtils.clamp(dist, C.minDist, Math.min(C.maxDist, camState.fixedDist));
    // [CLAUDE] Don't waste the frame on space outside the field: keep the view's edges near the fence.
    const B = G.world.bounds;
    const visW = dist * Math.tan(hHalf), visD = (dist * Math.tan(vHalf)) / Math.sin(CAM_PITCH);
    const slack = 3;
    const midX = (B.minX + B.maxX) / 2, midZ = (B.minZ + B.maxZ) / 2;
    cx = (B.maxX - B.minX) / 2 + slack > visW ? THREE.MathUtils.clamp(cx, B.minX - slack + visW, B.maxX + slack - visW) : midX;
    cz = (B.maxZ - B.minZ) / 2 + slack > visD ? THREE.MathUtils.clamp(cz, B.minZ - slack + visD, B.maxZ + slack - visD) : midZ + camLook.z;
  }
  if (camState.snap) {
    camState.center.set(cx, 0, cz);
    camState.dist = dist;
    camState.snap = false;
  } else {
    const kp = 1 - Math.exp(-C.panRate * dt);
    camState.center.x += (cx - camState.center.x) * kp;
    camState.center.z += (cz - camState.center.z) * kp;
    const rate = dist > camState.dist ? C.zoomOutRate : C.zoomInRate;
    camState.dist += (dist - camState.dist) * (1 - Math.exp(-rate * dt));
  }
  camera.position.copy(camState.center).addScaledVector(CAM_DIR, camState.dist);
  camera.lookAt(camState.center);
  G.world?.focus(camState.center.x, camState.center.z);
}

// ---------------------------------------------------------------- [CLAUDE] main update

function update(dt) {
  const { world, dog, flock, wolves, level } = G;
  G.elapsed += dt;
  updateCamera(dt);

  if (pointer.has) {
    raycaster.setFromCamera(pointer.ndc, camera);
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      const B = world.bounds;
      hit.x = THREE.MathUtils.clamp(hit.x, B.minX, B.maxX);
      hit.z = THREE.MathUtils.clamp(hit.z, B.minZ, B.maxZ);
      dog.target = { x: hit.x, z: hit.z };
      G.marker.position.x = hit.x;
      G.marker.position.z = hit.z;
    }
  }
  G.marker.visible = pointer.has;

  dog.update(dt, world, flock);
  const ctx = {
    flock, dog, wolves, world, audio, shepherd: G.sheepFollow,
    onLost: () => { G.lostCount++; say('oh no...'); },
  };
  for (const s of flock) s.update(dt, ctx);
  for (const w of wolves) {
    const was = w.state;
    w.update(dt, ctx);
    // [CLAUDE] No spoken warning: the howl at spawn is the only cue, so the player has to look.
    if (was === 'away' && w.state === 'stalk' && !w.opts.silent && CONFIG.music.wolfSting) safeAudio(() => audio.wolfSting());
    if (was !== 'carry' && w.state === 'carry') G.grabs++;
  }

  // [CLAUDE] A standing shepherd turns to watch the dog (the follow level walks him itself).
  const sh = world.shepherd;
  if (!G.shepherdWalking) {
    const want = Math.atan2(dog.x - sh.root.position.x, dog.z - sh.root.position.z);
    let d = want - sh.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    sh.root.rotation.y += d * Math.min(1, dt * 1.5);
    sh.update(dt, 0);
  }
  world.update(dt, G.clock);

  for (const fx of G.effects) {
    if (fx.pulse) { fx.pulse.material.opacity = (fx.base ?? 0.7) * (0.75 + 0.25 * Math.sin(G.clock * 4)); continue; }
    fx.t += dt;
    const k = fx.t / fx.dur;
    fx.mesh.scale.setScalar(1 + k * (fx.r - 1));
    fx.mesh.material.opacity = 0.9 * (1 - k);
  }
  G.effects = G.effects.filter((fx) => {
    if (fx.pulse || fx.t < fx.dur) return true;
    world.scene.remove(fx.mesh);
    return false;
  });

  // [CLAUDE] Harp note per sheep newly penned (levels that are about the pen only).
  const nPenned = flock.filter((s) => !s.lost && s.penned && !s.carried).length;
  if (level.kind === 'pen' || level.kind === 'tutorial' || level.kind === 'sandbox') {
    const fresh = nPenned - G.lastPenned;
    if (fresh > 0 && Math.random() < 0.5 && nPenned < flock.length) say(['good dog', 'that\'s it', 'steady now'][Math.floor(Math.random() * 3)], 1.6);
    for (let i = 0; i < fresh; i++) safeAudio(() => audio.penNote());
  }
  G.lastPenned = nPenned;

  G.modeRules.update(G, api, dt);
  if (G.mode !== 'playing') return;

  updateHud();
  updateBubble(dt);
}

function fmtTime(t) {
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${Math.floor(t % 60).toString().padStart(2, '0')}`;
}

function updateHud() {
  const h = G.modeRules.hud(G);
  $('hud-time-label').textContent = h.time[0];
  $('hud-time').textContent = fmtTime(h.time[1]);
  $('hud-goal-label').textContent = h.goal[0];
  $('hud-goal').textContent = h.goal[1];
  $('hud-lost').textContent = G.lostCount;
  $('hud-barks').textContent = G.barks;
}

// ---------------------------------------------------------------- [CLAUDE] results and scoring

function bestStars(id) { return Number(localStorage.getItem(SAVE + 'stars.' + id) || 0); }

function finish(won, reason) {
  if (G.mode !== 'playing') return;
  G.mode = 'result';
  tuner.hide();
  card(null);
  const level = G.level;
  const next = G.levelIndex + 1 < LEVELS.length && level.kind !== 'sandbox' ? G.levelIndex + 1 : null;
  if (won) {
    G.world.shepherd.trigger('cheer', 2);
    say('that\'ll do.', 3);
    audio.chime(true);
    if (level.kind !== 'sandbox') unlockUpTo(G.levelIndex + 2);
    const rows = G.modeRules.stars?.(G);
    let starHtml = '';
    if (rows) {
      const n = rows.filter((r) => r.ok).length;
      if (n > bestStars(level.id)) localStorage.setItem(SAVE + 'stars.' + level.id, n);
      starHtml = `<div class="big-stars stars">${starString(n)}</div>
        ${rows.map((r) => `<div class="result-row ${r.ok ? 'ok' : ''}">${r.ok ? '★' : '·'} ${r.label}</div>`).join('')}
        <p class="help">time ${fmtTime(G.elapsed)} · barks ${G.barks} · lost ${G.lostCount}</p>`;
    }
    const last = next === null && level.kind !== 'sandbox';
    showPanel(`
      <h2>${level.kind === 'tutorial' ? 'tutorial complete' : level.name + ' cleared'}</h2>
      ${level.kind === 'tutorial' ? '<p class="sub">level 1 unlocked.</p>' : ''}
      ${starHtml}
      ${last ? '<p class="sub">dawn breaks. the flock is safe. thanks for playing.</p>' : ''}
      <div>
        <button data-act="retry">retry</button>
        <button data-act="levels">levels</button>
        ${next !== null ? `<button class="primary" data-act="next">next</button>` : ''}
      </div>`, true);
  } else {
    audio.chime(false);
    showPanel(`
      <h2>not quite</h2>
      <p class="sub">${reason}</p>
      <div><button data-act="levels">levels</button><button class="primary" data-act="retry">retry</button></div>`, true);
  }
}

function starString(n) {
  return [0, 1, 2].map((i) => (i < n ? '★' : '<span class="off">★</span>')).join('');
}

// ---------------------------------------------------------------- [CLAUDE] menus

function showPanel(html, dim = false) {
  overlay.innerHTML = `<div class="panel">${html}</div>`;
  overlay.classList.remove('hidden');
  overlay.style.background = dim ? 'rgba(10, 8, 16, 0.55)' : '';
  overlay.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.start();
    const act = b.dataset.act;
    if (act === 'retry') startLevel(G.levelIndex);
    if (act === 'next') startLevel(G.levelIndex + 1);
    if (act === 'levels') showTitle();
    if (act === 'resume') resume();
    if (act.startsWith('level:') && isUnlocked(Number(act.slice(6)))) startLevel(Number(act.slice(6)));
  }));
}
function hideOverlay() { overlay.classList.add('hidden'); }

function showTitle() {
  G.mode = 'title';
  resize();
  audio.setMood('day');
  tuner.hide();
  hud.classList.add('hidden');
  card(null);
  // [CLAUDE] A calm backdrop for the menu: the farm in daylight, idling.
  G.world = buildWorld(LEVELS[1]);
  G.flock = []; G.wolves = []; G.dog = null;
  camState.snap = true;
  updateCamera(0);
  // [CLAUDE] The next level to play is highlighted; locked ones are greyed out.
  const nextUp = Math.min(unlockedCount(), LEVELS.length) - 1;
  const items = LIST.map((l, i) => {
    const open = isUnlocked(i);
    const right = !open ? '🔒' : l.kind === 'sandbox' ? 'sandbox' : l.kind === 'tutorial' ? '' : starString(bestStars(l.id));
    return `<button data-act="level:${i}" class="${i === nextUp ? 'primary' : ''} ${open ? '' : 'locked'}" ${open ? '' : 'disabled'}>
      <span>${l.name}</span><span class="stars">${right}</span></button>`;
  }).join('');
  showPanel(`
    <h1>sheepdog</h1>
    <p class="sub">a small lofi herding game</p>
    <div class="levels">${items}</div>
    <p class="help">
      the dog follows your mouse · click or space to bark<br>
      sheep move away from you, so steer by where you stand<br>
      barking pushes hard but scatters the flock<br>
      [m] music · [c] crt · [p] pixels · [v] camera · [r] restart · [esc] pause
    </p>`);
}

function pause() {
  G.mode = 'paused';
  showPanel(`<h2>paused</h2>
    <p class="help">[r] restart</p>
    <div><button data-act="levels">levels</button><button class="primary" data-act="resume">resume</button></div>`, true);
}
function resume() { hideOverlay(); G.mode = 'playing'; }

// ---------------------------------------------------------------- [CLAUDE] model viewer (?viewer)
// [CLAUDE] Shows every model on a 1 m grid with a +Z arrow, to check scale, facing and pivot on import.

function startViewer() {
  G.mode = 'viewer';
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2a2633');
  scene.add(new THREE.HemisphereLight('#ffffff', '#555566', 2));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(5, 10, 7);
  scene.add(sun);
  scene.add(new THREE.GridHelper(40, 40, '#777', '#444'));
  const keys = Object.keys(MODELS);
  const cols = 7;
  const models = [];
  keys.forEach((k, i) => {
    const m = new Model(k);
    m.root.position.set((i % cols - (cols - 1) / 2) * 3, 0, Math.floor(i / cols) * 3.5 - 4);
    scene.add(m.root);
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), m.root.position.clone().setY(0.02), 1, '#ffcc33', 0.25, 0.15);
    scene.add(arrow);
    models.push(m);
  });
  const names = document.createElement('div');
  names.className = 'panel';
  names.style.cssText = 'position:fixed;left:10px;bottom:10px;font-size:12px;text-align:left;min-width:0;padding:10px';
  names.innerHTML = 'model viewer · yellow arrow = +z (forward) · grid = 1 m<br>rows left to right: ' + keys.join(', ');
  document.body.appendChild(names);
  hideOverlay();
  G.viewer = { scene, models, anims: ['idle', 'walk', 'run', 'bark', 'graze'], ai: 0, at: 0 };
}

// ---------------------------------------------------------------- [CLAUDE] loop

const tuner = buildTuner(CONFIG, () => G);
let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  G.clock += dt;

  if (G.mode === 'viewer') {
    const v = G.viewer;
    v.at += dt;
    if (v.at > 2.5) { v.at = 0; v.ai = (v.ai + 1) % v.anims.length; }
    for (const m of v.models) { m.setBase(v.anims[v.ai] === 'bark' ? 'idle' : v.anims[v.ai]); if (v.anims[v.ai] === 'bark' && v.at < dt * 2) m.trigger('bark', 0.4); m.update(dt, 3); }
    const a = G.clock * 0.2;
    camera.position.set(Math.sin(a) * 26, 12, Math.cos(a) * 26);
    camera.lookAt(0, 0.5, 0);
    post.render(v.scene, camera, G.clock);
    return;
  }

  if (G.mode === 'playing') update(dt);
  else if (G.world && G.mode !== 'paused') {
    G.world.update(dt, G.clock);
    if (G.mode === 'result') { G.world.shepherd.update(dt, 0); updateBubble(dt); }
  }
  if (G.world) post.render(G.world.scene, camera, G.clock);
}

// ---------------------------------------------------------------- [CLAUDE] boot

async function boot() {
  resize();
  await loadAssets();
  document.addEventListener('pointerdown', () => audio.start(), { once: true });
  if (new URLSearchParams(location.search).has('viewer')) startViewer();
  else showTitle();
  requestAnimationFrame(frame);
}

boot();

// [CLAUDE] Exposed for debugging and automated smoke tests.
window.__game = { G, startLevel, tryBark, CONFIG, cam: camState, audio, LIST };
// [CLAUDE] Advance the simulation one step without rendering (used by automated playtest bots).
window.__step = (dt) => { G.clock += dt; if (G.mode === 'playing') update(dt); };
