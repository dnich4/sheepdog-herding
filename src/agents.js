import { CONFIG } from './config.js';
import { Model } from './assets.js';

// Agents keep their own x/z/vx/vz and copy them into the model each frame.
// Movement is plain 2D on the ground plane, which keeps the flocking math simple.

const TAU = Math.PI * 2;

// Push a circle out of fence segments and round obstacles, and cancel velocity into the wall.
// isWolf: wolves slip through the perimeter fence, but a wolf-only bar across the gate keeps them out of the pen
// (unless the level lets wolves hop the pen fence, as in the night watch).
export function collide(a, r, world, isWolf = false) {
  for (const s of world.segments) {
    if (isWolf ? s.perimeter || (s.pen && world.wolvesJumpPen) : s.wolfOnly) continue;
    // One-way bar: stops sheep coming from its `side` (+1/-1 on x), lets everyone else through.
    if (s.sheepSide && (!(a instanceof Sheep) || (a.x - s.ax) * s.sheepSide < 0)) continue;
    const ex = s.bx - s.ax, ez = s.bz - s.az;
    const len2 = ex * ex + ez * ez;
    let t = ((a.x - s.ax) * ex + (a.z - s.az) * ez) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.ax + ex * t, cz = s.az + ez * t;
    pushOut(a, cx, cz, r);
  }
  for (const c of world.circles) pushOut(a, c.x, c.z, r + c.r);
}

function pushOut(a, cx, cz, r) {
  let dx = a.x - cx, dz = a.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  const d = Math.sqrt(d2) || 1e-4;
  dx /= d; dz /= d;
  a.x = cx + dx * r;
  a.z = cz + dz * r;
  const vn = a.vx * dx + a.vz * dz;
  if (vn < 0) { a.vx -= vn * dx; a.vz -= vn * dz; }
}

// Smoothly turn a model to face its velocity.
function face(agent, dt, rate = 10) {
  const sp = Math.hypot(agent.vx, agent.vz);
  if (sp < 0.2) return;
  const target = Math.atan2(agent.vx, agent.vz);
  let d = target - agent.yaw;
  d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
  agent.yaw += d * Math.min(1, dt * rate);
}

// Does the segment (ax,az)-(bx,bz) pass through the axis-aligned box? (Liang-Barsky clip)
function segHitsBox(ax, az, bx, bz, b) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax - b.minX], [dx, b.maxX - ax], [-dz, az - b.minZ], [dz, b.maxZ - az]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

function sync(agent) {
  agent.model.root.position.set(agent.x, 0, agent.z);
  agent.model.root.rotation.y = agent.yaw;
}

export class Dog {
  constructor(x, z) {
    this.model = new Model('dog');
    this.x = x; this.z = z; this.vx = 0; this.vz = 0; this.yaw = Math.PI;
    this.target = null;
    this.barkCooldown = 0;
  }

  update(dt, world, flock = []) {
    const C = CONFIG.dog;
    let dvx = 0, dvz = 0;
    if (this.target) {
      const dx = this.target.x - this.x, dz = this.target.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.15) {
        const speed = C.maxSpeed * Math.min(1, d / C.arriveDist);
        dvx = (dx / d) * speed; dvz = (dz / d) * speed;
      }
    }
    const k = 1 - Math.exp(-C.response * dt);
    this.vx += (dvx - this.vx) * k;
    this.vz += (dvz - this.vz) * k;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    collide(this, C.radius, world);

    this.barkCooldown -= dt;

    face(this, dt, 12);
    const sp = Math.hypot(this.vx, this.vz);
    // Auto-stalk: slow and close to an unpenned sheep.
    const nearSheep = flock.some((s) => !s.lost && !s.penned && Math.hypot(s.x - this.x, s.z - this.z) < C.stalkRange);
    this.stalking = sp < C.stalkSpeed && sp > 0.1 && nearSheep && !this.model.oneShot;
    this.model.setGait(sp, this.stalking);
    this.model.update(dt, sp);
    sync(this);
  }

  canBark() {
    return this.barkCooldown <= 0;
  }

  bark() {
    this.barkCooldown = CONFIG.bark.cooldown;
    this.model.trigger('bark', 0.4);
  }
}

export class Sheep {
  constructor(x, z, personality = 'normal', rand = Math.random) {
    const key = personality === 'normal' ? 'sheep' : 'sheep_' + personality;
    this.model = new Model(key);
    this.personality = personality;
    this.x = x; this.z = z; this.vx = 0; this.vz = 0;
    this.yaw = rand() * TAU;
    this.spook = 0;
    this.wary = 0;          // 0..1, built up by barks, fades slowly (see CONFIG.wary)
    this.lost = false;      // taken off the field by a wolf
    this.carried = null;    // the wolf currently carrying this sheep
    this.penned = false;
    this.rand = rand;
    this.wanderAngle = rand() * TAU;
    this.wanderTimer = rand() * 4;
    this.grazing = rand() < 0.5;
    this.baaTimer = 4 + rand() * 20;
    this.cornerExit = null; // which way it's running out of a fence corner: { corner, alongX }
  }

  // Merge base sheep config with this sheep's personality overrides.
  get cfg() {
    if (!this._cfg) this._cfg = { ...CONFIG.sheep, spookMul: 1, waryMul: 1, ...CONFIG.personalities[this.personality] };
    return this._cfg;
  }

  // Called by the tuning panel so slider changes reach every sheep.
  refreshConfig() { this._cfg = null; }

  spookFrom(sx, sz, strength, scatterDeg) {
    const dx = this.x - sx, dz = this.z - sz;
    const d = Math.hypot(dx, dz) || 1;
    const jitter = (this.rand() * 2 - 1) * (scatterDeg * Math.PI / 180);
    const ang = Math.atan2(dz, dx) + jitter;
    this.vx += Math.cos(ang) * strength;
    this.vz += Math.sin(ang) * strength;
    this.spook = Math.max(this.spook, CONFIG.bark.spookTime * this.cfg.spookMul);
    this.wary = Math.min(1, this.wary + CONFIG.wary.perBark * this.cfg.waryMul);
    this.grazing = false;
  }

  // Sheep hate fence corners. A calm one drifts back out; a scared one picks a fence and bolts along it,
  // past whatever is chasing it. fleeX/fleeZ is the push it already feels from the dog and wolves.
  // Returns the extra acceleration, or null when it isn't near a corner.
  _leaveCorner(world, C, fleeX, fleeZ, scared) {
    const R = C.cornerDist;
    for (const c of world.corners) {
      // Distance from the corner along each fence.
      const u = (this.x - c.x) * c.sx, v = (this.z - c.z) * c.sz;
      if (u < 0 || v < 0 || u >= R || v >= R) continue;
      const push = C.wCorner * (1 - Math.max(u, v) / R);
      if (!scared) { this.cornerExit = null; return { x: c.sx * push, z: c.sz * push }; }

      // Run along the fence that leads less toward the threat, and stick with it unless the threat
      // clearly moves to block that way.
      const fx = fleeX * c.sx, fz = fleeZ * c.sz;
      let e = this.cornerExit;
      if (e?.corner !== c) e = this.cornerExit = { corner: c, alongX: fx === fz ? u > v : fx > fz };
      else if (Math.abs(fx - fz) > 6) e.alongX = fx > fz;
      // Turn the push into the corner around, so the harder it's chased the faster it leaves.
      return e.alongX
        ? { x: c.sx * (push + Math.max(0, -fx) * 2), z: 0 }
        : { x: 0, z: c.sz * (push + Math.max(0, -fz) * 2) };
    }
    this.cornerExit = null;
    // Dropped in the narrow gap behind the pen: head for the nearer end.
    const p = world.pen;
    if (p && this.z < p.minZ && this.x > p.minX && this.x < p.maxX) {
      return { x: Math.sign(this.x - (p.minX + p.maxX) / 2 || 1) * C.wCorner - fleeX, z: 0 };
    }
    return null;
  }

  update(dt, ctx) {
    const { flock, dog, wolves, world, audio, shepherd } = ctx;
    if (this.lost) return;
    if (this.carried) {
      const w = this.carried;
      this.x = w.x + Math.sin(w.yaw) * 0.9;
      this.z = w.z + Math.cos(w.yaw) * 0.9;
      this.yaw = w.yaw + Math.PI / 2;
      this.model.setBase('spooked');
      this.model.update(dt, 6);
      sync(this);
      return;
    }

    const C = this.cfg;
    const spooked = this.spook > 0;
    const W = CONFIG.wary, wary = this.wary;
    let ax = 0, az = 0;

    // Boids: gather neighbor center, average heading, and separation.
    let n = 0, cx = 0, cz = 0, avx = 0, avz = 0, sx = 0, sz = 0;
    const nd2 = C.neighborDist * C.neighborDist;
    for (const o of flock) {
      if (o === this || o.lost || o.carried) continue;
      const dx = this.x - o.x, dz = this.z - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < nd2) { cx += o.x; cz += o.z; avx += o.vx; avz += o.vz; n++; }
      if (d2 < C.sepDist * C.sepDist && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const f = (C.sepDist - d) / C.sepDist;
        sx += (dx / d) * f; sz += (dz / d) * f;
      }
    }

    // Fear: only matters inside the flee radius, ramps up quadratically as the dog closes in.
    const ax0 = ax, az0 = az;
    let fear = 0;
    {
      const dx = this.x - dog.x, dz = this.z - dog.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      const R = C.fleeRadius * (spooked ? 1.25 : 1) * (1 + W.radiusBoost * wary);
      if (d < R) {
        const k = 1 - d / R;
        const wf = C.wFlee * (1 + W.fleeBoost * wary);
        ax += (dx / d) * k * k * wf;
        az += (dz / d) * k * k * wf;
        fear = Math.max(fear, k);
      }
    }
    for (const w of wolves) {
      if (!w.active) continue;
      const dx = this.x - w.x, dz = this.z - w.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d < C.wolfFleeRadius) {
        const k = 1 - d / C.wolfFleeRadius;
        ax += (dx / d) * k * C.wWolf;
        az += (dz / d) * k * C.wWolf;
        fear = Math.max(fear, Math.min(1, k * 1.5));
      }
    }
    if (fear > 0) this.grazing = false;
    const fleeX = ax - ax0, fleeZ = az - az0;

    // Spooked sheep mostly ignore the flock (that is the scatter cost of barking).
    const cohMul = spooked ? 0.15 : fear > 0 ? 0.7 : 1;
    if (n > 0) {
      ax += (cx / n - this.x) * C.wCoh * cohMul;
      az += (cz / n - this.z) * C.wCoh * cohMul;
      const aliMul = spooked ? 0.2 : fear > 0 ? 1 : 0.35;
      ax += (avx / n - this.vx) * C.wAli * aliMul;
      az += (avz / n - this.vz) * C.wAli * aliMul;
    }
    ax += sx * C.wSep;
    az += sz * C.wSep;

    // Calm behaviour: graze in place, sometimes amble a few steps.
    if (fear === 0 && !spooked) {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = 2 + this.rand() * 5;
        this.grazing = this.rand() < 0.55;
        this.wanderAngle += (this.rand() * 2 - 1) * 1.6;
      }
      if (!this.grazing) {
        ax += Math.cos(this.wanderAngle) * C.wWander;
        az += Math.sin(this.wanderAngle) * C.wWander;
      }
    }

    // Walking with the shepherd: sheep drift after him when they fall behind, and give him room up close.
    if (shepherd) {
      const dx = shepherd.x - this.x, dz = shepherd.z - this.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d > shepherd.near && !spooked) {
        const k = shepherd.follow * Math.min(1, (d - shepherd.near) / 8) * (fear > 0 ? 0.4 : 1);
        ax += (dx / d) * k; az += (dz / d) * k;
      }
      if (d < 1.8) { ax -= (dx / d) * (1.8 - d) * 12; az -= (dz / d) * (1.8 - d) * 12; }
    }

    // Inside the pen: settle down and drift toward the middle so they stay in.
    const inPen = world.inPen(this.x, this.z, 0.2);
    if (inPen && !spooked && world.penAttract) {
      const p = world.pen;
      ax += ((p.minX + p.maxX) / 2 - this.x) * 0.25;
      az += ((p.minZ + p.maxZ) / 2 - this.z) * 0.35;
    }

    // Soft push away from the field edge so sheep do not pile into the perimeter fence.
    const B = world.bounds;
    const m = C.edgeMargin;
    if (this.x > B.maxX - m) ax -= (this.x - (B.maxX - m)) * 3;
    if (this.x < B.minX + m) ax += (B.minX + m - this.x) * 3;
    if (this.z > B.maxZ - m) az -= (this.z - (B.maxZ - m)) * 3;
    if (this.z < B.minZ + m) az += (B.minZ + m - this.z) * 3;

    // A lighter push off every fence, pen included, that leaves room for the dog to get in behind.
    for (const s of world.segments) {
      if (s.wolfOnly || s.sheepSide) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az;
      const t = ((this.x - s.ax) * ex + (this.z - s.az) * ez) / (ex * ex + ez * ez);
      if (t < 0 || t > 1) continue;
      const dx = this.x - (s.ax + ex * t), dz = this.z - (s.az + ez * t);
      const d = Math.hypot(dx, dz) || 1e-3;
      if (d < C.fenceDist) {
        const k = (1 - d / C.fenceDist) * C.wFence;
        ax += (dx / d) * k; az += (dz / d) * k;
      }
    }

    const out = this._leaveCorner(world, C, fleeX, fleeZ, fear > 0 || spooked);
    if (out) { ax += out.x; az += out.z; }

    this.vx += ax * dt;
    this.vz += az * dt;
    const drag = spooked ? 0.6 : fear > 0 ? C.fleeDrag : C.calmDrag * (inPen && world.penAttract ? 1.6 : 1);
    const damp = Math.exp(-drag * dt);
    this.vx *= damp; this.vz *= damp;

    // Speed cap scales with fear: calm sheep amble, scared sheep run.
    let cap = spooked ? C.spookedSpeed : C.grazeSpeed + (C.maxSpeed - C.grazeSpeed) * Math.min(1, fear * 1.4);
    cap *= 1 + W.speedBoost * wary;
    // A stalking dog moves sheep at a calm walk instead of a run.
    if (dog.stalking && !spooked) cap = Math.max(C.grazeSpeed, cap * CONFIG.dog.stalkCalm);
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > cap) { this.vx *= cap / sp; this.vz *= cap / sp; }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    collide(this, C.radius, world);

    this.spook = Math.max(0, this.spook - dt);
    this.wary = Math.max(0, this.wary - W.decay * dt);
    this.penned = world.inPen(this.x, this.z);

    // Occasional baa, more likely when scared.
    this.baaTimer -= dt * (1 + fear * 4);
    if (this.baaTimer <= 0) { this.baaTimer = 8 + this.rand() * 25; audio?.baa(this.personality); }

    face(this, dt, 6);
    const s2 = Math.hypot(this.vx, this.vz);
    this.model.setBase(spooked && s2 > 3 ? 'spooked' : s2 > 3 ? 'run' : s2 > 0.35 ? 'walk' : this.grazing ? 'graze' : 'idle');
    this.model.update(dt, s2);
    sync(this);
  }
}

// Wolf states: away (off field, waiting) -> stalk -> chase -> carry (has a sheep) / flee (driven off) -> away.
export class Wolf {
  // spawnOffset: how far outside the fence it appears (manual test spawns use 1 m so you see it at once).
  // opts.silent: no howl on arrival. opts.once: doesn't come back after leaving.
  // opts.respawn: seconds before it returns (default CONFIG.wolf.respawn).
  constructor(delay, rand = Math.random, spawnOffset = 5, opts = {}) {
    this.spawnOffset = spawnOffset;
    this.opts = opts;
    this.model = new Model('wolf');
    this.model.root.visible = false;
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.yaw = 0;
    this.state = 'away';
    this.timer = delay;
    this.prey = null;
    this.rand = rand;
    this.active = false;
  }

  // Penned sheep are safe, except on levels where wolves hop the pen fence.
  _isPrey(s, world) {
    return !s.lost && !s.carried && (!s.penned || world.wolvesJumpPen);
  }

  scare(sheepList) {
    if (this.state === 'away' || this.state === 'flee') return false;
    if (this.prey && this.state === 'carry') {
      // Rescued: the sheep drops and bolts.
      const s = this.prey;
      s.carried = null;
      s.spook = 2.5;
      s.vx = -this.vx; s.vz = -this.vz;
    }
    this.prey = null;
    this.state = 'flee';
    return true;
  }

  _edgeTarget(world) {
    const B = world.bounds;
    const opts = [
      { x: B.minX - 6, z: this.z, d: this.x - B.minX },
      { x: B.maxX + 6, z: this.z, d: B.maxX - this.x },
    ];
    if (world.hasBackEdge) opts.push({ x: this.x, z: B.minZ - 6, d: this.z - B.minZ });
    opts.sort((a, b) => a.d - b.d);
    return opts[0];
  }

  _outside(world) {
    const B = world.bounds;
    return this.x < B.minX - 4 || this.x > B.maxX + 4 || this.z < B.minZ - 4 || this.z > B.maxZ + 4;
  }

  _leave() {
    this.state = 'away';
    this.timer = this.opts.once ? Infinity : (this.opts.respawn ?? CONFIG.wolf.respawn);
  }

  // If the straight line to the target crosses the pen, take the shortest path around it:
  // a tiny visibility graph of start, the pen's 4 outer corners and the target, then head for
  // the first waypoint. (A greedy "nearest corner" pick could flip-flop between two corners.)
  _route(tx, tz, world) {
    const p = world.pen;
    if (!p || world.wolvesJumpPen) return { x: tx, z: tz };
    // Margin a bit under the wolf/sheep radius (0.55): neither can stand inside this box,
    // so a sheep pressed against the pen is still a reachable target.
    const m = 0.5;
    const box = { minX: p.minX - m, maxX: p.maxX + m, minZ: p.minZ - m, maxZ: p.maxZ + m };
    if (!segHitsBox(this.x, this.z, tx, tz, box)) { this._side = 0; return { x: tx, z: tz }; }
    // Hugging the pen (inside the margin): step straight out from the nearest side first,
    // so the wolf never grinds along the fence.
    const inX = this.x > box.minX && this.x < box.maxX, inZ = this.z > box.minZ && this.z < box.maxZ;
    if (inX && inZ) {
      const out = [
        { d: this.x - box.minX, x: box.minX - 0.3, z: this.z }, { d: box.maxX - this.x, x: box.maxX + 0.3, z: this.z },
        { d: this.z - box.minZ, x: this.x, z: box.minZ - 0.3 }, { d: box.maxZ - this.z, x: this.x, z: box.maxZ + 0.3 },
      ].sort((a, b) => a.d - b.d)[0];
      return { x: out.x, z: out.z };
    }
    const c = 2.2;
    const nodes = [
      { x: this.x, z: this.z },
      { x: p.minX - c, z: p.minZ - c }, { x: p.maxX + c, z: p.minZ - c },
      { x: p.maxX + c, z: p.maxZ + c }, { x: p.minX - c, z: p.maxZ + c },
      { x: tx, z: tz },
    ];
    const N = nodes.length, dist = Array(N).fill(Infinity), prev = Array(N).fill(-1), done = Array(N).fill(false);
    dist[0] = 0;
    for (let iter = 0; iter < N; iter++) {
      let u = -1;
      for (let i = 0; i < N; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] === Infinity) break;
      done[u] = true;
      for (let v = 0; v < N; v++) {
        if (done[v] || segHitsBox(nodes[u].x, nodes[u].z, nodes[v].x, nodes[v].z, box)) continue;
        let d = dist[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
        // Commitment: once going round one way, switching costs extra, so a target that slides
        // along the far side (a fleeing sheep) doesn't make the wolf dither between two corners.
        if (u === 0 && v >= 1 && v <= 4 && this._side && this._side !== v) d += 6;
        if (d < dist[v]) { dist[v] = d; prev[v] = u; }
      }
    }
    if (prev[N - 1] < 0) return { x: tx, z: tz };
    let v = N - 1;
    while (prev[v] !== 0) v = prev[v];
    this._side = v;
    // Already standing on that corner: aim past it at the following waypoint.
    if (Math.hypot(nodes[v].x - this.x, nodes[v].z - this.z) < 0.4) {
      let w = N - 1;
      while (prev[w] !== v && prev[w] >= 0) w = prev[w];
      if (w >= 1 && w <= 4) this._side = w;
      return nodes[w];
    }
    return nodes[v];
  }

  _moveTo(tx, tz, speed, dt, world) {
    const d = Math.hypot(tx - this.x, tz - this.z) || 1e-3;
    const wp = world ? this._route(tx, tz, world) : { x: tx, z: tz };
    const dx = wp.x - this.x, dz = wp.z - this.z;
    const dw = Math.hypot(dx, dz) || 1e-3;
    const k = 1 - Math.exp(-6 * dt);
    this.vx += ((dx / dw) * speed - this.vx) * k;
    this.vz += ((dz / dw) * speed - this.vz) * k;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    return d;
  }

  update(dt, ctx) {
    const { flock, dog, world, audio, onLost } = ctx;
    const W = CONFIG.wolf;

    if (this.state === 'away') {
      this.active = false;
      this.model.root.visible = false;
      this.timer -= dt;
      if (this.timer <= 0 && flock.some((s) => this._isPrey(s, world))) {
        // Enter from the side or back edge farthest from the dog, level with the flock.
        const B = world.bounds;
        const live = flock.filter((s) => !s.lost);
        const fz = live.reduce((a, s) => a + s.z, 0) / (live.length || 1);
        const zNear = () => Math.max(B.minZ + 3, Math.min(B.maxZ - 3, fz + (this.rand() * 2 - 1) * 10));
        const spots = [
          { x: B.minX - this.spawnOffset, z: zNear() },
          { x: B.maxX + this.spawnOffset, z: zNear() },
        ];
        if (world.hasBackEdge) spots.push({ x: (B.minX + B.maxX) / 2 + (this.rand() * 2 - 1) * (B.maxX - B.minX) * 0.4, z: B.minZ - this.spawnOffset });
        spots.sort((a, b) => Math.hypot(b.x - dog.x, b.z - dog.z) - Math.hypot(a.x - dog.x, a.z - dog.z));
        Object.assign(this, spots[0]);
        this.vx = this.vz = 0;
        this.state = 'stalk';
        this.active = true;
        // Move the model before showing it, or it flashes at its old spot (0,0) for a frame.
        this.yaw = Math.atan2(-this.x, -this.z);
        sync(this);
        this.model.root.visible = true;
        if (!this.opts.silent) audio?.howl();
      }
      return;
    }

    // The dog getting right up close drives the wolf off without a bark.
    if (this.state !== 'flee' && Math.hypot(dog.x - this.x, dog.z - this.z) < CONFIG.dog.wolfScareDist) {
      this.scare(flock);
    }

    if (this.state === 'stalk' || this.state === 'chase') {
      if (!this.prey || !this._isPrey(this.prey, world)) {
        let best = null, bd = Infinity;
        for (const s of flock) {
          if (!this._isPrey(s, world)) continue;
          // Prefer stragglers: sheep far from the dog score better.
          const d = Math.hypot(s.x - this.x, s.z - this.z) - Math.hypot(s.x - dog.x, s.z - dog.z) * 0.5;
          if (d < bd) { bd = d; best = s; }
        }
        this.prey = best;
      }
      if (!this.prey) { this.state = 'flee'; }
      else {
        const chasing = this.state === 'chase';
        const d = this._moveTo(this.prey.x, this.prey.z, chasing ? W.chaseSpeed : W.stalkSpeed, dt, world);
        if (!chasing && d < W.chaseDist) this.state = 'chase';
        if (d < W.grabDist) {
          this.state = 'carry';
          this.prey.carried = this;
          this.prey.spook = 0;
          audio?.baa('panic');
        }
      }
    } else if (this.state === 'carry') {
      const t = this._edgeTarget(world);
      this._moveTo(t.x, t.z, W.carrySpeed, dt, world);
      if (this._outside(world)) {
        this.prey.lost = true;
        this.prey.carried = null;
        this.prey.model.root.visible = false;
        onLost?.(this.prey);
        this.prey = null;
        this._leave();
      }
    } else if (this.state === 'flee') {
      const t = this._edgeTarget(world);
      this._moveTo(t.x, t.z, W.fleeSpeed, dt, world);
      if (this._outside(world)) this._leave();
    }

    // Wolves slip through the perimeter fence but not the pen or its gate.
    collide(this, W.radius, world, true);
    face(this, dt, 8);
    const sp = Math.hypot(this.vx, this.vz);
    if (this.state === 'stalk') this.model.setBase('stalk');
    else if (this.state === 'carry' && (this.model.isPlaceholder || this.model.clips.carry)) this.model.setBase('carry');
    else this.model.setGait(sp);
    this.model.update(dt, sp);
    sync(this);
  }
}
