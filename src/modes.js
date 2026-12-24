import { CONFIG } from './config.js';

// [CLAUDE] Level rules. Each kind has:
// [CLAUDE]   setup(G, api)          place the flock, dog, wolves, goal markers
// [CLAUDE]   update(G, api, dt)     per-frame goals; call api.win() / api.fail(reason)
// [CLAUDE]   hud(G)                 { goal: [label, value], time: [label, seconds] }
// [CLAUDE]   stars(G)               result rows [{ ok, label }] (omit for no stars)
// [CLAUDE]   camPoints(G)           extra points the dynamic camera should keep in frame
// [CLAUDE] api is built in main.js (spawn helpers, speech bubble, audio, markers, tutorial card).

const penned = (G) => G.flock.filter((s) => !s.lost && s.penned && !s.carried).length;
const alive = (G) => G.flock.filter((s) => !s.lost);
const smooth = (t) => t * t * (3 - 2 * t);

// [CLAUDE] Shared win check with a short hold, so a sheep that pops in and straight out doesn't count.
function holdWin(G, ok, dt, api) {
  G.winHold = ok ? G.winHold + dt : 0;
  if (G.winHold > 0.6) api.win();
}

function penInterior() {
  const P = CONFIG.pen;
  return { minX: P.x - P.halfW + 1.2, maxX: P.x + P.halfW - 1.2, minZ: P.z - P.halfD + 1.2, maxZ: P.z + P.halfD - 1.4 };
}

// ---------------------------------------------------------------- [CLAUDE] tutorial

const TUT_STEPS = [
  {
    icon: 'mouse',
    title: 'move',
    text: 'the dog runs to your mouse.<br>visit the three glowing rings.',
  },
  {
    icon: 'click',
    title: 'bark',
    text: '<b>click</b> or press <b>space</b> near a sheep to bark.<br>it shoves hard, but leaves them jumpy for a while.',
  },
  {
    icon: 'pen',
    title: 'herd',
    text: 'sheep move away from the dog, so get behind them.<br>push all three into the pen.',
  },
];

const tutorial = {
  setup(G, api) {
    api.placeDog(-12, 9);
    api.spawnFlock({ minX: 6, maxX: 12, minZ: 2, maxZ: 7 });
    G.tut = { step: 0, rings: [], barked: false };
    const spots = [[-17, 11], [-6, 12], [-14, 1]];
    G.tut.rings = spots.map(([x, z]) => api.ring(x, z));
    api.card(TUT_STEPS[0], 0, TUT_STEPS.length, '0 / 3');
  },
  update(G, api, dt) {
    const T = G.tut, dog = G.dog;
    const next = () => {
      T.step++;
      api.chime();
      if (T.step >= TUT_STEPS.length) { api.card(null); api.win(); return; }
      api.card(TUT_STEPS[T.step], T.step, TUT_STEPS.length, '');
    };
    if (T.step === 0) {
      for (const r of T.rings) {
        if (!r.done && Math.hypot(dog.x - r.x, dog.z - r.z) < 1.6) { r.done = true; api.removeRing(r); api.note(); }
      }
      const n = T.rings.filter((r) => r.done).length;
      api.cardProgress(`${n} / 3`);
      if (n === 3) next();
    } else if (T.step === 1) {
      api.cardProgress(T.barked ? 'woof!' : '');
      if (T.barked) next();
    } else if (T.step === 2) {
      const n = penned(G);
      api.cardProgress(`${n} / 3 in the pen`);
      holdWin(G, n === G.flock.length, dt, { win: () => next() });
    }
  },
  // [CLAUDE] main.js tells the tutorial about barks that reach a sheep.
  onBark(G, hitSheep) { if (G.tut.step === 1 && hitSheep) G.tut.barked = true; },
  hud(G) { return { goal: ['step', `${Math.min(G.tut.step + 1, TUT_STEPS.length)} / ${TUT_STEPS.length}`], time: ['time', G.elapsed] }; },
  camPoints(G) { return G.tut.step === 0 ? G.tut.rings.filter((r) => !r.done) : []; },
};

// ---------------------------------------------------------------- [CLAUDE] level 1: out of the pen

const PASTURE = { minX: -21, maxX: 21, minZ: 3, maxZ: 13.5 };
const inRect = (r, x, z) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;

const unpen = {
  setup(G, api) {
    api.placeDog(0, 10);
    api.spawnFlock(penInterior());
    api.zone(PASTURE);
    G.outCount = 0;
  },
  update(G, api, dt) {
    const live = alive(G);
    const out = live.filter((s) => inRect(PASTURE, s.x, s.z)).length;
    for (let i = G.outCount; i < out; i++) api.note();
    if (out > G.outCount && out < live.length && Math.random() < 0.4) api.say(['that\'s it', 'out you go', 'good dog'][Math.floor(Math.random() * 3)], 1.4);
    G.outCount = out;
    holdWin(G, out === live.length, dt, api);
    if (G.level.time && G.elapsed >= G.level.time) api.fail('out of time');
  },
  hud(G) { return { goal: ['out', `${G.outCount}/${G.flock.length}`], time: ['time', G.level.time - G.elapsed] }; },
  stars(G) {
    const live = alive(G);
    const cx = live.reduce((a, s) => a + s.x, 0) / live.length, cz = live.reduce((a, s) => a + s.z, 0) / live.length;
    const together = live.every((s) => Math.hypot(s.x - cx, s.z - cz) < 9);
    return [
      { ok: G.elapsed <= G.level.parTime, label: `under ${G.level.parTime}s` },
      { ok: G.barks <= G.level.parBarks, label: `${G.level.parBarks} barks or fewer` },
      { ok: together, label: 'flock together at the end' },
    ];
  },
  camPoints() { return [{ x: 0, z: CONFIG.pen.z + CONFIG.pen.halfD }]; },
};

// ---------------------------------------------------------------- [CLAUDE] level 2: follow the shepherd

const follow = {
  setup(G, api) {
    const path = G.world.path;
    // [CLAUDE] Precompute distance along the path for smooth walking.
    let acc = 0;
    G.walk = { path, cum: [0], d: 0, started: false, done: false, endWait: 0, howled: false, night: false };
    for (let i = 1; i < path.length; i++) { acc += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z); G.walk.cum.push(acc); }
    G.walk.len = acc;
    G.walk.speed = acc / G.level.walkTime;
    const p0 = path[0];
    G.walk.x = p0.x; G.walk.z = p0.z;
    api.spawnFlock({ minX: p0.x - 6, maxX: p0.x + 6, minZ: p0.z + 2, maxZ: p0.z + 7 });
    api.placeDog(p0.x, p0.z + 10);
    for (const t of G.level.wolvesAt) api.spawnWolf(t, { once: true });
    for (const s of G.flock) s.strayT = 0;
    G.shepherdWalking = true;
    G.sheepFollow = { near: 4, follow: G.level.follow, x: p0.x, z: p0.z };
    setTimeout(() => { if (G.walk === undefined) return; G.walk.started = true; }, 2500);
  },
  update(G, api, dt) {
    const W = G.walk, L = G.level, sh = G.world.shepherd;
    // [CLAUDE] Shepherd walks the path at a steady pace. He does not wait.
    if (W.started && !W.done) {
      W.d = Math.min(W.len, W.d + W.speed * dt);
      let i = 1;
      while (i < W.cum.length - 1 && W.cum[i] < W.d) i++;
      const a = W.path[i - 1], b = W.path[i];
      const t = (W.d - W.cum[i - 1]) / (W.cum[i] - W.cum[i - 1] || 1);
      W.x = a.x + (b.x - a.x) * t; W.z = a.z + (b.z - a.z) * t;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      let dy = yaw - sh.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      sh.root.rotation.y += dy * Math.min(1, dt * 4);
      sh.setBase('walk');
      if (W.d >= W.len) { W.done = true; sh.setBase('idle'); }
    }
    sh.root.position.set(W.x, 0, W.z);
    sh.update(dt, W.started && !W.done ? W.speed : 0);
    G.sheepFollow.x = W.x; G.sheepFollow.z = W.z;

    // [CLAUDE] Day fades to night over the walk; the music follows.
    const k = smooth(Math.min(1, G.elapsed / (L.walkTime * L.nightAt)));
    G.world.setDaylight(k);
    if (!W.night && k > 0.6) { W.night = true; api.audio.setMood('night'); }

    // [CLAUDE] Sheep that drift too far from the shepherd for too long are left behind.
    let withHim = 0;
    for (const s of G.flock) {
      if (s.lost || s.carried) continue;
      const d = Math.hypot(s.x - W.x, s.z - W.z);
      if (d < L.groupRadius) withHim++;
      s.strayT = d > L.strayRadius ? s.strayT + dt : Math.max(0, s.strayT - dt * 2);
      api.strayMark(s, d > L.strayRadius);
      if (s.strayT > L.strayTime) { api.loseSheep(s); api.say('we lost one...', 2); }
    }
    G.withHim = withHim;

    const live = alive(G).length;
    if (live < L.minSafe) { api.fail('too many sheep lost'); return; }
    if (W.done) {
      W.endWait += dt;
      if (W.endWait > 1.5) {
        // [CLAUDE] Arrival: whoever isn't with him now is left behind.
        for (const s of G.flock) if (!s.lost && Math.hypot(s.x - W.x, s.z - W.z) > L.groupRadius * 1.3) api.loseSheep(s);
        const safe = alive(G).length;
        if (safe >= L.minSafe) api.win(); else api.fail(`only ${safe} made it`);
      }
    }
  },
  hud(G) {
    return { goal: ['with him', `${G.withHim ?? 0}/${G.flock.length}`], time: ['trail', G.walk.started ? (G.walk.len - G.walk.d) / G.walk.speed : G.level.walkTime] };
  },
  stars(G) {
    return [
      { ok: G.lostCount === 0, label: 'every sheep arrived' },
      { ok: G.barks <= G.level.parBarks, label: `${G.level.parBarks} barks or fewer` },
      { ok: G.grabs === 0, label: 'no sheep grabbed by a wolf' },
    ];
  },
  camPoints(G) { return [{ x: G.walk.x, z: G.walk.z }]; },
};

// ---------------------------------------------------------------- [CLAUDE] level 3: into the pen

const pen = {
  setup(G, api) {
    const P = CONFIG.pen;
    api.placeDog(P.x - 4, P.z + P.halfD + 4);
    const { halfW, halfD } = CONFIG.field;
    api.spawnFlock({ minX: -halfW + 4, maxX: halfW - 4, minZ: 1, maxZ: halfD - 4 }, 3);
    G.firstIn = null;
    G.lastIn = null;
    for (const t of G.level.wolvesAt || []) api.spawnWolf(t);
  },
  update(G, api, dt) {
    const n = penned(G), live = alive(G);
    if (n > 0 && G.firstIn === null) G.firstIn = G.elapsed;
    if (n === live.length) G.lastIn = G.lastIn ?? G.elapsed; else G.lastIn = null;
    holdWin(G, live.length > 0 && n === live.length, dt, api);
    if (G.level.time && G.elapsed >= G.level.time) api.fail('out of time');
  },
  hud(G) { return { goal: ['penned', `${penned(G)}/${G.flock.length}`], time: ['time', G.level.time - G.elapsed] }; },
  stars(G) {
    const span = (G.lastIn ?? G.elapsed) - (G.firstIn ?? 0);
    return [
      { ok: G.elapsed <= G.level.parTime, label: `under ${G.level.parTime}s` },
      { ok: G.barks <= G.level.parBarks, label: `${G.level.parBarks} barks or fewer` },
      { ok: span <= 20, label: 'all in within 20s of the first' },
    ];
  },
};

// ---------------------------------------------------------------- [CLAUDE] level 4: night watch

// [CLAUDE] Night watch: after his warning the shepherd says goodnight and walks off the field, leaving the dog alone.
function shepherdLeaves(G, api, dt) {
  const E = G.exit, sh = G.world.shepherd;
  if (E.gone) return;
  if (!E.said && G.elapsed > 3.4) { E.said = true; api.say('goodnight, girls. goodnight, dog.', 2.6); }
  if (!E.walking && G.elapsed > 6) {
    E.walking = true;
    G.shepherdWalking = true;
    const i = G.world.circles.indexOf(G.world.shepherdCircle);
    if (i >= 0) G.world.circles.splice(i, 1);
    sh.setBase('walk');
  }
  if (!E.walking) return;
  // [CLAUDE] Head east along the front of the pen, drifting a little south to clear the fence.
  const p = sh.root.position, v = 1.6;
  const dirX = 0.96, dirZ = 0.28;
  p.x += dirX * v * dt; p.z += dirZ * v * dt;
  let dy = Math.atan2(dirX, dirZ) - sh.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  sh.root.rotation.y += dy * Math.min(1, dt * 4);
  sh.update(dt, v);
  if (p.x > CONFIG.field.halfW + 1.5) { E.gone = true; sh.root.visible = false; }
}

const watch = {
  setup(G, api) {
    const P = CONFIG.pen;
    api.placeDog(P.x + 1, P.z + P.halfD + 3);
    api.spawnFlock(penInterior());
    for (const t of G.level.wolvesAt) api.spawnWolf(t, { once: true });
    G.exit = { said: false, walking: false, gone: false };
    G.overtime = false;
  },
  update(G, api, dt) {
    const L = G.level;
    shepherdLeaves(G, api, dt);
    // [CLAUDE] Dawn creeps in over the last 10 seconds.
    const left = L.time - G.elapsed;
    G.world.setDaylight(left > 10 ? 1 : 0.55 + 0.45 * smooth(Math.max(0, left) / 10));
    if (G.lostCount > L.maxLost) { api.fail('the wolves took too many'); return; }
    if (left <= 0) {
      // [CLAUDE] Overtime: if a wolf has a sheep in its mouth at dawn, play on until no wolf is carrying one
      // [CLAUDE] (rescued or carried off). Wolves already on the field can still grab; no new wolves come.
      const carrying = G.flock.some((s) => s.carried && !s.lost);
      if (carrying) {
        if (!G.overtime) {
          G.overtime = true;
          api.chime();
          for (const w of G.wolves) if (!w.active) w.timer = Infinity;
        }
        return;
      }
      api.win();
    }
  },
  hud(G) {
    const left = G.level.time - G.elapsed;
    return {
      goal: ['in pen', `${penned(G)}/${alive(G).length}`],
      time: G.overtime ? ['overtime', -left] : ['dawn in', left],
    };
  },
  stars(G) {
    return [
      { ok: G.lostCount === 0, label: 'no sheep lost' },
      { ok: G.barks <= G.level.parBarks, label: `${G.level.parBarks} barks or fewer` },
      { ok: penned(G) === alive(G).length, label: 'whole flock in the pen at dawn' },
    ];
  },
  camPoints() { const P = CONFIG.pen; return [{ x: P.x, z: P.z }]; },
};

// ---------------------------------------------------------------- [CLAUDE] sandbox (dev only)

const sandbox = {
  setup(G, api) {
    const P = CONFIG.pen;
    api.placeDog(P.x - 4, P.z + P.halfD + 4);
    const { halfW, halfD } = CONFIG.field;
    api.spawnFlock({ minX: -halfW + 4, maxX: halfW - 4, minZ: 1, maxZ: halfD - 4 }, 3);
    G.celebrated = false;
  },
  update(G, api) {
    const live = alive(G), allIn = live.length > 0 && penned(G) === live.length;
    if (allIn && !G.celebrated) { G.celebrated = true; api.say('all in! [r] to reset'); api.chime(); }
    if (!allIn) G.celebrated = false;
  },
  hud(G) { return { goal: ['penned', `${penned(G)}/${G.flock.length}`], time: ['time', G.elapsed] }; },
};

export const MODES = { tutorial, unpen, follow, pen, watch, sandbox };
