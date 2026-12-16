import { CONFIG } from './config.js';
import { Model } from './assets.js';

// [CLAUDE] Agents keep their own x/z/vx/vz and copy them into the model each frame.
// [CLAUDE] Movement is plain 2D on the ground plane, which keeps the flocking math simple.

const TAU = Math.PI * 2;

// [CLAUDE] Push a circle out of fence segments and round obstacles, and cancel velocity into the wall.
// [CLAUDE] isWolf: wolves slip through the perimeter fence, but a wolf-only bar across the gate keeps them out of the pen.
export function collide(a, r, world, isWolf = false) {
  for (const s of world.segments) {
    if (isWolf ? s.perimeter : s.wolfOnly) continue;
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

// [CLAUDE] Smoothly turn a model to face its velocity.
function face(agent, dt, rate = 10) {
  const sp = Math.hypot(agent.vx, agent.vz);
  if (sp < 0.2) return;
  const target = Math.atan2(agent.vx, agent.vz);
  let d = target - agent.yaw;
  d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
  agent.yaw += d * Math.min(1, dt * rate);
}

// [CLAUDE] Does the segment (ax,az)-(bx,bz) pass through the axis-aligned box? (Liang-Barsky clip)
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
    // [CLAUDE] Auto-stalk: slow and close to an unpenned sheep.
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
    this.wary = 0;          // [CLAUDE] 0..1, built up by barks, fades slowly (see CONFIG.wary)
    this.lost = false;      // [CLAUDE] taken off the field by a wolf
    this.carried = null;    // [CLAUDE] the wolf currently carrying this sheep
    this.penned = false;
    this.rand = rand;
    this.wanderAngle = rand() * TAU;
    this.wanderTimer = rand() * 4;
    this.grazing = rand() < 0.5;
    this.baaTimer = 4 + rand() * 20;
  }

  // [CLAUDE] Merge base sheep config with this sheep's personality overrides.
  get cfg() {
    if (!this._cfg) this._cfg = { ...CONFIG.sheep, spookMul: 1, waryMul: 1, ...CONFIG.personalities[this.personality] };
    return this._cfg;
  }

  // [CLAUDE] Called by the tuning panel so slider changes reach every sheep.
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

  update(dt, ctx) {
    const { flock, dog, wolves, world, audio } = ctx;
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

    // [CLAUDE] Boids: gather neighbor center, average heading, and separation.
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

    // [CLAUDE] Fear: only matters inside the flee radius, ramps up quadratically as the dog closes in.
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

    // [CLAUDE] Spooked sheep mostly ignore the flock (that is the scatter cost of barking).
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

    // [CLAUDE] Calm behaviour: graze in place, sometimes amble a few steps.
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

    // [CLAUDE] Inside the pen: settle down and drift toward the middle so they stay in.
    const inPen = world.inPen(this.x, this.z, 0.2);
    if (inPen && !spooked) {
      const p = world.pen;
      ax += ((p.minX + p.maxX) / 2 - this.x) * 0.25;
      az += ((p.minZ + p.maxZ) / 2 - this.z) * 0.35;
    }

    // [CLAUDE] Soft push away from the field edge so sheep do not pile into the perimeter fence.
    const { halfW, halfD } = CONFIG.field;
    const m = C.edgeMargin;
    if (this.x > halfW - m) ax -= (this.x - (halfW - m)) * 3;
    if (this.x < -halfW + m) ax += (-halfW + m - this.x) * 3;
    if (this.z > halfD - m) az -= (this.z - (halfD - m)) * 3;
    if (this.z < -halfD + m) az += (-halfD + m - this.z) * 3;

    this.vx += ax * dt;
    this.vz += az * dt;
    const drag = spooked ? 0.6 : fear > 0 ? C.fleeDrag : C.calmDrag * (inPen ? 1.6 : 1);
    const damp = Math.exp(-drag * dt);
    this.vx *= damp; this.vz *= damp;

    // [CLAUDE] Speed cap scales with fear: calm sheep amble, scared sheep run.
    let cap = spooked ? C.spookedSpeed : C.grazeSpeed + (C.maxSpeed - C.grazeSpeed) * Math.min(1, fear * 1.4);
    cap *= 1 + W.speedBoost * wary;
    // [CLAUDE] A stalking dog moves sheep at a calm walk instead of a run.
    if (dog.stalking && !spooked) cap = Math.max(C.grazeSpeed, cap * CONFIG.dog.stalkCalm);
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > cap) { this.vx *= cap / sp; this.vz *= cap / sp; }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    collide(this, C.radius, world);

    this.spook = Math.max(0, this.spook - dt);
    this.wary = Math.max(0, this.wary - W.decay * dt);
    this.penned = world.inPen(this.x, this.z);

    // [CLAUDE] Occasional baa, more likely when scared.
    this.baaTimer -= dt * (1 + fear * 4);
    if (this.baaTimer <= 0) { this.baaTimer = 8 + this.rand() * 25; audio?.baa(this.personality); }

    face(this, dt, 6);
    const s2 = Math.hypot(this.vx, this.vz);
    this.model.setBase(spooked && s2 > 3 ? 'spooked' : s2 > 3 ? 'run' : s2 > 0.35 ? 'walk' : this.grazing ? 'graze' : 'idle');
    this.model.update(dt, s2);
    sync(this);
  }
}

// [CLAUDE] Wolf states: away (off field, waiting) -> stalk -> chase -> carry (has a sheep) / flee (driven off) -> away.
export class Wolf {
  // [CLAUDE] spawnOffset: how far outside the fence it appears (manual test spawns use 1 m so you see it at once).
  constructor(delay, rand = Math.random, spawnOffset = 5) {
    this.spawnOffset = spawnOffset;
    this.model = new Model('wolf');
    this.model.root.visible = false;
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.yaw = 0;
    this.state = 'away';
    this.timer = delay;
    this.prey = null;
    this.rand = rand;
    this.active = false;
  }

  scare(sheepList) {
    if (this.state === 'away' || this.state === 'flee') return false;
    if (this.prey && this.state === 'carry') {
      // [CLAUDE] Rescued: the sheep drops and bolts.
      const s = this.prey;
      s.carried = null;
      s.spook = 2.5;
      s.vx = -this.vx; s.vz = -this.vz;
    }
    this.prey = null;
    this.state = 'flee';
    return true;
  }

  _edgeTarget() {
    const { halfW, halfD } = CONFIG.field;
    const opts = [
      { x: -halfW - 6, z: this.z, d: this.x + halfW },
      { x: halfW + 6, z: this.z, d: halfW - this.x },
      { x: this.x, z: -halfD - 6, d: this.z + halfD },
    ];
    opts.sort((a, b) => a.d - b.d);
    return opts[0];
  }

  _outside() {
    const { halfW, halfD } = CONFIG.field;
    return Math.abs(this.x) > halfW + 4 || this.z < -halfD - 4 || this.z > halfD + 4;
  }

  // [CLAUDE] If the straight line to the target crosses the pen, head for the best pen corner first.
  _route(tx, tz, world) {
    const p = world.pen;
    // [CLAUDE] Shrink the avoid-margin when the wolf is already hugging the pen, or every path would "hit" it.
    const gapX = Math.max(p.minX - this.x, this.x - p.maxX, 0), gapZ = Math.max(p.minZ - this.z, this.z - p.maxZ, 0);
    const m = Math.max(0, Math.min(1.2, Math.hypot(gapX, gapZ) - 0.05));
    const box = { minX: p.minX - m, maxX: p.maxX + m, minZ: p.minZ - m, maxZ: p.maxZ + m };
    if (!segHitsBox(this.x, this.z, tx, tz, box)) return { x: tx, z: tz };
    const c = 2.2;
    const corners = [
      { x: p.minX - c, z: p.minZ - c }, { x: p.maxX + c, z: p.minZ - c },
      { x: p.minX - c, z: p.maxZ + c }, { x: p.maxX + c, z: p.maxZ + c },
    ];
    let best = null, bestCost = Infinity;
    for (const k of corners) {
      if (Math.hypot(k.x - this.x, k.z - this.z) < 0.8) continue;
      if (segHitsBox(this.x, this.z, k.x, k.z, box)) continue;
      const cost = Math.hypot(k.x - this.x, k.z - this.z) + Math.hypot(tx - k.x, tz - k.z);
      if (cost < bestCost) { bestCost = cost; best = k; }
    }
    return best || { x: tx, z: tz };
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
      if (this.timer <= 0 && flock.some((s) => !s.lost && !s.penned && !s.carried)) {
        // [CLAUDE] Enter from the side or back edge farthest from the dog.
        const { halfW, halfD } = CONFIG.field;
        const spots = [
          { x: -halfW - this.spawnOffset, z: (this.rand() * 2 - 1) * halfD * 0.8 },
          { x: halfW + this.spawnOffset, z: (this.rand() * 2 - 1) * halfD * 0.8 },
          { x: (this.rand() * 2 - 1) * halfW * 0.8, z: -halfD - this.spawnOffset },
        ];
        spots.sort((a, b) => Math.hypot(b.x - dog.x, b.z - dog.z) - Math.hypot(a.x - dog.x, a.z - dog.z));
        Object.assign(this, spots[0]);
        this.vx = this.vz = 0;
        this.state = 'stalk';
        this.active = true;
        // [CLAUDE] Move the model before showing it, or it flashes at its old spot (0,0) for a frame.
        this.yaw = Math.atan2(-this.x, -this.z);
        sync(this);
        this.model.root.visible = true;
        audio?.howl();
      }
      return;
    }

    // [CLAUDE] The dog getting right up close drives the wolf off without a bark.
    if (this.state !== 'flee' && Math.hypot(dog.x - this.x, dog.z - this.z) < CONFIG.dog.wolfScareDist) {
      this.scare(flock);
    }

    if (this.state === 'stalk' || this.state === 'chase') {
      if (!this.prey || this.prey.lost || this.prey.penned || this.prey.carried) {
        let best = null, bd = Infinity;
        for (const s of flock) {
          if (s.lost || s.penned || s.carried) continue;
          // [CLAUDE] Prefer stragglers: sheep far from the dog score better.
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
      const t = this._edgeTarget();
      this._moveTo(t.x, t.z, W.carrySpeed, dt, world);
      if (this._outside()) {
        this.prey.lost = true;
        this.prey.carried = null;
        this.prey.model.root.visible = false;
        onLost?.(this.prey);
        this.prey = null;
        this.state = 'away';
        this.timer = W.respawn;
      }
    } else if (this.state === 'flee') {
      const t = this._edgeTarget();
      this._moveTo(t.x, t.z, W.fleeSpeed, dt, world);
      if (this._outside()) { this.state = 'away'; this.timer = W.respawn; }
    }

    // [CLAUDE] Wolves slip through the perimeter fence but not the pen or its gate.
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
