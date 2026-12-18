import * as THREE from 'three';
import { CONFIG, MODELS } from './config.js';
import { LEVELS } from './levels.js';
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
  if (k === 't' && G.mode === 'playing') tuner.toggle();
  if (k === 'w' && G.mode === 'playing') spawnWolf(0, 1);
  if (k === ' ' && G.mode === 'playing') { e.preventDefault(); tryBark(); }
});

// ---------------------------------------------------------------- [CLAUDE] level setup

function startLevel(index) {
  const level = LEVELS[index];
  G.levelIndex = index;
  G.level = level;
  G.world = buildWorld(level);
  const scene = G.world.scene;
  const rand = rng((level.seed || 1) * 97);
  const P = CONFIG.pen;

  G.dog = new Dog(P.x - 4, P.z + P.halfD + 4);
  scene.add(G.dog.model.root);
  G.dog.target = null;

  // [CLAUDE] Sheep spawn in two or three loose groups in the front half of the field.
  G.flock = [];
  const list = [];
  for (const [kind, count] of Object.entries(level.sheep)) for (let i = 0; i < count; i++) list.push(kind);
  const { halfW, halfD } = CONFIG.field;
  const groups = list.length > 7 ? 3 : 2;
  const centers = [];
  for (let gi = 0; gi < groups; gi++) {
    centers.push({ x: (gi / (groups - 1 || 1) - 0.5) * (halfW * 1.3) + (rand() - 0.5) * 6, z: 2 + rand() * (halfD - 8) });
  }
  list.forEach((kind, i) => {
    const c = centers[i % groups];
    const s = new Sheep(c.x + (rand() - 0.5) * 7, c.z + (rand() - 0.5) * 6, kind, rand);
    for (let k = 0; k < 3; k++) collide(s, 0.6, G.world);
    G.flock.push(s);
    scene.add(s.model.root);
  });

  G.wolves = [];
  for (let i = 0; i < (level.wolves || 0); i++) spawnWolf((level.wolfDelay || 15) + i * 20);

  // [CLAUDE] Ground marker under the cursor, and a reusable bark ring.
  G.marker = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.5, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.8, depthWrite: false }),
  );
  G.marker.position.y = 0.05;
  scene.add(G.marker);

  G.elapsed = 0;
  G.barks = 0;
  G.lostCount = 0;
  G.winHold = 0;
  G.effects = [];
  G.lastPenned = 0;
  G.sandboxCelebrated = false;
  audio.setMood(level.night ? 'night' : 'day');
  audio.resetPenMelody();

  hideOverlay();
  hud.classList.remove('hidden');
  $('hud-level').textContent = level.name;
  G.mode = 'playing';
  camState.snap = true;
  tuner.onRebuild(G);

  setTimeout(() => {
    if (G.level !== level) return;
    G.world.shepherd.trigger('whistle', 1);
    audio.whistle();
    say(level.night ? 'stay close, the wolves are about' : 'come bye!');
  }, 600);
}

function spawnWolf(delay, spawnOffset = 5) {
  const w = new Wolf(delay, Math.random, spawnOffset);
  G.wolves.push(w);
  G.world.scene.add(w.model.root);
}

// ---------------------------------------------------------------- [CLAUDE] barking

function tryBark() {
  const dog = G.dog;
  if (!dog.canBark()) return;
  dog.bark();
  audio.bark();
  G.barks++;
  const B = CONFIG.bark;
  for (const s of G.flock) {
    if (s.lost || s.carried) continue;
    const d = Math.hypot(s.x - dog.x, s.z - dog.z);
    if (d < B.radius) s.spookFrom(dog.x, dog.z, B.impulse * (1 - (d / B.radius) * 0.5), B.scatterDeg);
  }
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
  if (G.bubble.t <= 0) { b.classList.add('hidden'); return; }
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
  if (!C.dynamic || !G.dog) {
    cx = camLook.x; cz = camLook.z; dist = camState.fixedDist;
  } else {
    // [CLAUDE] Bounding box of the dog, every sheep not yet penned, and any wolf on the field.
    let minX = G.dog.x, maxX = G.dog.x, minZ = G.dog.z, maxZ = G.dog.z;
    const add = (x, z) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
    for (const s of G.flock) if (!s.lost && (!s.penned || s.carried)) add(s.x, s.z);
    for (const w of G.wolves) if (w.active) add(w.x, w.z);
    if (C.includePen) add(CONFIG.pen.x, CONFIG.pen.z + CONFIG.pen.halfD);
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
    const { halfW, halfD } = CONFIG.field;
    const visW = dist * Math.tan(hHalf), visD = (dist * Math.tan(vHalf)) / Math.sin(CAM_PITCH);
    const slack = 3;
    cx = halfW + slack > visW ? THREE.MathUtils.clamp(cx, -halfW - slack + visW, halfW + slack - visW) : 0;
    cz = halfD + slack > visD ? THREE.MathUtils.clamp(cz, -halfD - slack + visD, halfD + slack - visD) : camLook.z;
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
}

// ---------------------------------------------------------------- [CLAUDE] main update

function update(dt) {
  const { world, dog, flock, wolves, level } = G;
  G.elapsed += dt;
  updateCamera(dt);

  if (pointer.has) {
    raycaster.setFromCamera(pointer.ndc, camera);
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      const { halfW, halfD } = CONFIG.field;
      hit.x = THREE.MathUtils.clamp(hit.x, -halfW, halfW);
      hit.z = THREE.MathUtils.clamp(hit.z, -halfD, halfD);
      dog.target = { x: hit.x, z: hit.z };
      G.marker.position.x = hit.x;
      G.marker.position.z = hit.z;
    }
  }
  G.marker.visible = pointer.has;

  dog.update(dt, world, flock);
  const ctx = {
    flock, dog, wolves, world, audio,
    onLost: () => { G.lostCount++; say('oh no...'); },
  };
  for (const s of flock) s.update(dt, ctx);
  for (const w of wolves) {
    const wasAway = w.state === 'away';
    w.update(dt, ctx);
    if (wasAway && w.state === 'stalk') { say('wolf!'); if (CONFIG.music.wolfSting) safeAudio(() => audio.wolfSting()); }
  }

  // [CLAUDE] Shepherd turns to watch the dog.
  const sh = world.shepherd;
  const want = Math.atan2(dog.x - sh.root.position.x, dog.z - sh.root.position.z);
  let d = want - sh.root.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  sh.root.rotation.y += d * Math.min(1, dt * 1.5);
  sh.update(dt, 0);
  world.update(dt, G.clock);

  for (const fx of G.effects) {
    fx.t += dt;
    const k = fx.t / fx.dur;
    fx.mesh.scale.setScalar(1 + k * (fx.r - 1));
    fx.mesh.material.opacity = 0.9 * (1 - k);
  }
  G.effects = G.effects.filter((fx) => {
    if (fx.t < fx.dur) return true;
    world.scene.remove(fx.mesh);
    return false;
  });

  // [CLAUDE] Win / lose checks.
  const alive = flock.filter((s) => !s.lost);
  const penned = alive.filter((s) => s.penned && !s.carried).length;
  if (penned > G.lastPenned && penned < alive.length && Math.random() < 0.5) say(['good dog', 'that\'s it', 'steady now'][Math.floor(Math.random() * 3)], 1.6);
  // [CLAUDE] One climbing harp note per newly penned sheep (rolled if several at once).
  // [CLAUDE] lastPenned is updated first, and audio errors are caught, so a sound bug can never freeze the game.
  const newlyPenned = penned - G.lastPenned;
  G.lastPenned = penned;
  for (let i = 0; i < newlyPenned; i++) safeAudio(() => audio.penNote());
  const allIn = alive.length > 0 && penned === alive.length;

  if (level.sandbox) {
    if (allIn && !G.sandboxCelebrated) { G.sandboxCelebrated = true; say('all in! [r] to reset'); world.shepherd.trigger('cheer', 1.5); audio.chime(true); }
    if (!allIn) G.sandboxCelebrated = false;
  } else {
    G.winHold = allIn ? G.winHold + dt : 0;
    const minPenned = level.minPenned ?? Math.ceil(flock.length / 2);
    if (G.winHold > 0.6) finish(true);
    else if (alive.length < minPenned) finish(false, 'the wolves got too many');
    else if (level.time > 0 && G.elapsed >= level.time) finish(false, 'out of time');
  }

  updateHud(penned, alive.length);
  updateBubble(dt);
}

function updateHud(penned) {
  const { level } = G;
  const t = level.time > 0 ? Math.max(0, level.time - G.elapsed) : G.elapsed;
  const mm = Math.floor(t / 60), ss = Math.floor(t % 60).toString().padStart(2, '0');
  $('hud-time').textContent = `${mm}:${ss}`;
  $('hud-penned').textContent = `${penned}/${G.flock.length}`;
  $('hud-lost').textContent = G.lostCount;
  $('hud-barks').textContent = G.barks;
}

// ---------------------------------------------------------------- [CLAUDE] results and scoring

function starsFor(level, elapsed, barks, lost) {
  return [
    { ok: elapsed <= level.parTime, label: `under ${level.parTime}s` },
    { ok: barks <= level.parBarks, label: `${level.parBarks} barks or fewer` },
    { ok: lost === 0, label: 'no sheep lost' },
  ];
}

function bestStars(id) { return Number(localStorage.getItem('sheepdog.stars.' + id) || 0); }

function finish(won, reason) {
  G.mode = 'result';
  tuner.hide();
  const level = G.level;
  if (won) {
    G.world.shepherd.trigger('cheer', 2);
    say('that\'ll do.', 3);
    audio.chime(true);
    const rows = starsFor(level, G.elapsed, G.barks, G.lostCount);
    const n = rows.filter((r) => r.ok).length;
    if (n > bestStars(level.id)) localStorage.setItem('sheepdog.stars.' + level.id, n);
    localStorage.setItem('sheepdog.cleared.' + level.id, '1');
    const next = G.levelIndex + 1 < LEVELS.length ? G.levelIndex + 1 : null;
    showPanel(`
      <h2>${level.name} cleared</h2>
      <div class="big-stars stars">${starString(n)}</div>
      ${rows.map((r) => `<div class="result-row ${r.ok ? 'ok' : ''}">${r.ok ? '★' : '·'} ${r.label}</div>`).join('')}
      <p class="help">time ${G.elapsed.toFixed(1)}s · barks ${G.barks} · lost ${G.lostCount}</p>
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
    if (act.startsWith('level:')) startLevel(Number(act.slice(6)));
  }));
}
function hideOverlay() { overlay.classList.add('hidden'); }

function showTitle() {
  G.mode = 'title';
  resize();
  audio.setMood('day');
  tuner.hide();
  hud.classList.add('hidden');
  if (!G.world) {
    // [CLAUDE] A pretty backdrop for the menu: the first real level, idling.
    G.world = buildWorld(LEVELS[1]);
  }
  const items = LEVELS.map((l, i) => `
    <button data-act="level:${i}" ${i === 0 ? 'class="primary"' : ''}>
      <span>${l.name}</span>
      <span class="stars">${l.sandbox ? 'sandbox' : starString(bestStars(l.id))}</span>
    </button>`).join('');
  showPanel(`
    <h1>sheepdog</h1>
    <p class="sub">a small lofi herding game</p>
    <div class="levels">${items}</div>
    <p class="help">
      the dog follows your mouse · click or space to bark<br>
      sheep move away from you, so steer by where you stand<br>
      barking pushes hard but scatters the flock<br>
      [m] music · [c] crt · [p] pixels · [v] camera · [esc] pause
    </p>`);
}

function pause() {
  G.mode = 'paused';
  showPanel(`<h2>paused</h2>
    <p class="help">[r] restart · [t] tuning (in level)</p>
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
window.__game = { G, startLevel, tryBark, CONFIG, cam: camState, audio };
