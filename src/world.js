import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Model } from './assets.js';

// Small seeded RNG so a level's layout is identical every time it loads.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Lighting keyframes. world.setDaylight(k) blends them: k = 0 day, 0.5 dusk, 1 night.
const DAY = {
  sky: '#9fd8ff', fogNear: 60, fogFar: 140,
  hemiSky: '#fff6e0', hemiGround: '#5c8a3e', hemi: 1.9,
  sun: '#fff0d0', sunI: 2.8, ground: '#ffffff', sunY: 40,
};
const DUSK = {
  sky: '#f2a27a', fogNear: 45, fogFar: 120,
  hemiSky: '#ffc8a0', hemiGround: '#4f5a3c', hemi: 1.45,
  sun: '#ffa868', sunI: 2.0, ground: '#e6c8b4', sunY: 14,
};
const NIGHT = {
  sky: '#0b1030', fogNear: 30, fogFar: 85,
  hemiSky: '#5a72c8', hemiGround: '#10101c', hemi: 0.9,
  sun: '#b8c8ff', sunI: 1.0, ground: '#6f88b8', sunY: 40,
};

const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function mix(a, b, t) { return a + (b - a) * t; }
function mixColor(out, a, b, t) { return out.copy(_c1.set(a)).lerp(_c2.set(b), t); }

// Shepherd's walking route for the trail map: winds gently up the field toward -Z.
export function trailPath() {
  const pts = [];
  for (let z = 0; z >= -118; z -= 2) pts.push({ x: Math.sin(z * 0.045) * 8 + Math.sin(z * 0.11) * 2, z });
  return pts;
}

// Builds the scene for one level and returns the world: bounds, colliders, pen test, shepherd, lights.
// level.map: 'farm' (fenced field with the pen) or 'trail' (long walk, no pen).
export function buildWorld(level) {
  const map = level.map || 'farm';
  const rand = rng(level.seed || 1);
  const { halfW, halfD } = CONFIG.field;
  const bounds = map === 'trail'
    ? { minX: -18, maxX: 18, minZ: -126, maxZ: 12 }
    : { minX: -halfW, maxX: halfW, minZ: -halfD, maxZ: halfD };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 1, 2);

  const hemi = new THREE.HemisphereLight();
  scene.add(hemi);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -40; sc.right = 40; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 140;
  sun.shadow.bias = -0.0015;
  scene.add(sun, sun.target);

  const path = map === 'trail' ? trailPath() : null;
  const ground = makeGround(bounds, rand, map, path);
  scene.add(ground);

  const world = {
    scene,
    map,
    bounds,
    segments: [],   // fence colliders: { ax, az, bx, bz, perimeter }
    circles: [],    // round colliders: { x, z, r }
    corners: [],    // fence corners sheep avoid: { x, z, sx, sz }, sx/sz (+1/-1) point into the open side
    props: [],
    path,
    pen: null,
    // Level switches read by the agents.
    penAttract: level.penAttract !== false,   // calm sheep in the pen drift to its middle
    wolvesJumpPen: !!level.wolvesJumpPen,     // wolves hop the pen fence (night watch)
    hasBackEdge: map === 'farm',              // wolves may enter/leave over the back fence
    daylight: 0,
  };

  world.inPen = (x, z, margin = 0.4) => !!world.pen &&
    x > world.pen.minX + margin && x < world.pen.maxX - margin &&
    z > world.pen.minZ + margin && z < world.pen.maxZ - margin;

  const addFence = (ax, az, bx, bz, perimeter = false) => {
    world.segments.push({ ax, az, bx, bz, perimeter });
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(len / 2));
    const ux = dx / len, uz = dz / len;
    const step = len / n;
    const yaw = Math.atan2(-uz, ux);
    for (let i = 0; i < n; i++) {
      const m = new Model('fence_section');
      m.root.position.set(ax + ux * step * (i + 0.5), 0, az + uz * step * (i + 0.5));
      m.root.rotation.y = yaw;
      m.root.scale.x = step / 2;
      scene.add(m.root);
    }
    for (const [x, z] of [[ax, az], [bx, bz]]) {
      const post = new Model('fence_post');
      post.root.position.set(x, 0, z);
      scene.add(post.root);
    }
  };

  // Perimeter. Wolves ignore these segments (they slip under/over).
  const B = bounds;
  addFence(B.minX, B.minZ, B.maxX, B.minZ, true);
  addFence(B.maxX, B.minZ, B.maxX, B.maxZ, true);
  addFence(B.maxX, B.maxZ, B.minX, B.maxZ, true);
  addFence(B.minX, B.maxZ, B.minX, B.minZ, true);

  const addCorners = (r) => {
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      world.corners.push({ x: sx > 0 ? r.minX : r.maxX, z: sz > 0 ? r.minZ : r.maxZ, sx, sz });
    }
  };
  addCorners(B);

  // Keep-clear spots for obstacle scattering.
  const keepClear = [];

  if (map === 'farm') {
    const P = CONFIG.pen;
    world.pen = { minX: P.x - P.halfW, maxX: P.x + P.halfW, minZ: P.z - P.halfD, maxZ: P.z + P.halfD };
    const { minX, maxX, minZ, maxZ } = world.pen;
    const g = P.gateHalf;
    // Pen: three solid sides, front side split by the gate opening. Tagged so night wolves can hop them.
    const penFence = (ax, az, bx, bz) => { addFence(ax, az, bx, bz); world.segments[world.segments.length - 1].pen = true; };
    penFence(minX, minZ, maxX, minZ);
    penFence(minX, minZ, minX, maxZ);
    penFence(maxX, minZ, maxX, maxZ);
    penFence(minX, maxZ, P.x - g, maxZ);
    penFence(P.x + g, maxZ, maxX, maxZ);

    // Invisible bar across the gate that only wolves collide with, so they can't walk into the pen.
    world.segments.push({ ax: P.x - g, az: maxZ, bx: P.x + g, bz: maxZ, wolfOnly: true, pen: true });

    addCorners(world.pen);
    // The pen's back corners nearly touch the field fence. That's a corner too, and a bar keeps sheep
    // from squeezing into the gap behind the pen (one-way, in case a wolf drops one in there).
    for (const side of [-1, 1]) {
      const x = side < 0 ? minX : maxX;
      world.corners.push({ x, z: B.minZ, sx: side, sz: 1 });
      world.segments.push({ ax: x, az: B.minZ, bx: x, bz: minZ, sheepSide: side });
    }

    for (const sx of [-1, 1]) {
      const gp = new Model('gate_post');
      gp.root.position.set(P.x + sx * g, 0, maxZ);
      scene.add(gp.root);
      world.circles.push({ x: P.x + sx * g, z: maxZ, r: 0.25 });
    }

    placeProp(world, 'trough', P.x - 2.5, minZ + 1, 0, 0.8);
    placeProp(world, 'hay_bale', minX - 2.2, maxZ - 1, 0.3, 0.7);
    placeProp(world, 'hay_bale', minX - 2.4, maxZ - 2.6, -0.2, 0.7);
    placeProp(world, 'sign', P.x - g - 1.2, maxZ + 0.6, 0.2, 0);

    // Shepherd stands beside the gate, leaning on the fence (flush, so sheep can't wedge behind him).
    const shepherd = new Model('shepherd');
    shepherd.root.position.set(P.x + g + 2.6, 0, maxZ + 0.65);
    shepherd.root.rotation.y = -0.35;
    scene.add(shepherd.root);
    world.shepherdCircle = { x: shepherd.root.position.x, z: shepherd.root.position.z, r: 0.6 };
    world.circles.push(world.shepherdCircle);
    world.shepherd = shepherd;

    const lantern = new Model('lantern');
    lantern.root.position.set(P.x - g, 1.58, maxZ);
    scene.add(lantern.root);
    const lamp = new THREE.PointLight('#ffc766', 0, 16, 1.6);
    lamp.position.set(P.x - g, 2, maxZ + 0.6);
    scene.add(lamp);
    world.lamp = lamp;

    keepClear.push({ minX: minX - 5, maxX: maxX + 5, minZ: B.minZ, maxZ: maxZ + 6 });
  } else {
    // Trail: the shepherd walks the path, so he isn't a static collider. A sign marks the end.
    const start = path[0];
    const shepherd = new Model('shepherd');
    shepherd.root.position.set(start.x, 0, start.z);
    shepherd.root.rotation.y = Math.PI;
    scene.add(shepherd.root);
    world.shepherd = shepherd;
    const end = path[path.length - 1];
    placeProp(world, 'sign', end.x + 2.5, end.z - 1, 0.3, 0);
    placeProp(world, 'hay_bale', end.x - 3, end.z - 3, 0.6, 0.7);
    placeProp(world, 'hay_bale', end.x + 4, end.z - 4, -0.4, 0.7);
    world.lamp = null;
  }

  // Obstacles. Kept clear of the pen approach, the shepherd's path and the field edge.
  const placed = [];
  const clearOf = (x, z, d) => placed.every((p) => Math.hypot(p.x - x, p.z - z) > d);
  const nearPath = (x, z) => path && path.some((p) => Math.hypot(p.x - x, p.z - z) < 5);
  const blocked = (x, z) => keepClear.some((k) => x > k.minX && x < k.maxX && z > k.minZ && z < k.maxZ);
  const scatter = (count, keys, r) => {
    let tries = 0;
    while (count > 0 && tries++ < 600) {
      const x = mix(B.minX + 4, B.maxX - 4, rand());
      const z = mix(B.minZ + 4, B.maxZ - 4, rand());
      if (blocked(x, z) || nearPath(x, z) || !clearOf(x, z, 5)) continue;
      placed.push({ x, z });
      placeProp(world, keys[Math.floor(rand() * keys.length)], x, z, rand() * 6.28, r);
      count--;
    }
  };
  scatter(level.obstacles?.bushes || 0, ['bush'], 1.0);
  scatter(level.obstacles?.rocks || 0, ['rock_a', 'rock_b'], 0.7);
  world.obstacles = placed;

  // Ground clutter (no collision), density scaled to the map's area.
  const area = (B.maxX - B.minX + 40) * (B.maxZ - B.minZ + 28);
  for (let i = 0; i < Math.round(area / 50); i++) {
    const x = mix(B.minX - 20, B.maxX + 20, rand());
    const z = mix(B.minZ - 14, B.maxZ + 14, rand());
    const m = new Model(rand() < 0.75 ? 'grass_tuft' : 'flowers');
    m.root.position.set(x, 0, z);
    m.root.rotation.y = rand() * 6.28;
    scene.add(m.root);
  }

  // Tree line around the back and sides. Skipped in front so it never blocks the camera.
  const depth = B.maxZ - B.minZ;
  const nTrees = Math.round(46 * Math.max(1, depth / 32));
  for (let i = 0; i < nTrees; i++) {
    const side = rand();
    let x, z;
    if (side < 0.3) { x = mix(B.minX - 18, B.maxX + 18, rand()); z = B.minZ - 3 - rand() * 16; }
    else { x = side < 0.65 ? B.minX - 3 - rand() * 14 : B.maxX + 3 + rand() * 14; z = mix(B.minZ, B.maxZ, rand()); }
    const m = new Model(rand() < 0.5 ? 'tree_a' : 'tree_b');
    m.root.position.set(x, 0, z);
    m.root.rotation.y = rand() * 6.28;
    m.root.scale.setScalar(0.8 + rand() * 0.6);
    scene.add(m.root);
  }

  world.motes = makeMotes(scene, rand, B);

  // Blend lighting between day (0), dusk (0.5) and night (1).
  world.setDaylight = (k) => {
    k = Math.max(0, Math.min(1, k));
    world.daylight = k;
    const [a, b, t] = k < 0.5 ? [DAY, DUSK, k * 2] : [DUSK, NIGHT, (k - 0.5) * 2];
    mixColor(scene.background, a.sky, b.sky, t);
    scene.fog.color.copy(scene.background);
    scene.fog.near = mix(a.fogNear, b.fogNear, t);
    scene.fog.far = mix(a.fogFar, b.fogFar, t);
    mixColor(hemi.color, a.hemiSky, b.hemiSky, t);
    mixColor(hemi.groundColor, a.hemiGround, b.hemiGround, t);
    hemi.intensity = mix(a.hemi, b.hemi, t);
    mixColor(sun.color, a.sun, b.sun, t);
    sun.intensity = mix(a.sunI, b.sunI, t);
    world.sunY = mix(a.sunY, b.sunY, t);
    mixColor(ground.material.color, a.ground, b.ground, t);
    const night = Math.max(0, (k - 0.5) * 2);
    const mm = world.motes.material;
    mixColor(mm.color, '#fff8e6', '#f5e88a', night);
    mm.size = mix(0.12, 0.22, night);
    mm.opacity = mix(0.6, 0.9, night);
    world.lampOn = k > 0.55;
  };
  world.setDaylight(level.daylight ?? 0);

  // Keep the shadow-casting sun centered on the action (the trail map is long).
  world.focus = (x, z) => {
    sun.target.position.set(x, 0, z);
    sun.position.set(x - 22, world.sunY, z + 18);
  };
  world.focus(0, map === 'trail' ? path[0].z - 10 : 0);

  world.update = (dt, time) => {
    const pos = world.motes.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const seedv = world.motes.userData.seeds[i];
      pos.setY(i, seedv.y + Math.sin(time * seedv.s + seedv.p) * 0.4);
      pos.setX(i, seedv.x + Math.sin(time * 0.3 + seedv.p) * 0.8);
    }
    pos.needsUpdate = true;
    if (world.lamp) world.lamp.intensity = world.lampOn ? 24 + Math.sin(time * 7) * 1.5 + Math.sin(time * 13) * 1 : 0;
  };

  return world;
}

function placeProp(world, key, x, z, rot, colliderR) {
  const m = new Model(key);
  m.root.position.set(x, 0, z);
  m.root.rotation.y = rot;
  world.scene.add(m.root);
  if (colliderR > 0) world.circles.push({ x, z, r: colliderR });
  world.props.push(m);
  return m;
}

function makeGround(B, rand, map, path) {
  const w = B.maxX - B.minX + 130, d = B.maxZ - B.minZ + 100;
  const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
  const geo = new THREE.PlaneGeometry(w, d, Math.round(w / 2), Math.round(d / 2));
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, 0, cz);
  const pos = geo.attributes.position;
  const colors = [];
  // Day colors; night is done by tinting the material in setDaylight.
  const inside = new THREE.Color('#7cc94f');
  const outside = new THREE.Color('#4fa03d');
  const dirt = new THREE.Color('#d9a35a');
  const c = new THREE.Color();
  const pen = CONFIG.pen;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const inField = x > B.minX && x < B.maxX && z > B.minZ && z < B.maxZ;
    // Gentle hills outside the fence only; the play area stays flat.
    const dOut = Math.max(B.minX - x, x - B.maxX, B.minZ - z, z - B.maxZ, 0);
    if (dOut > 1) pos.setY(i, Math.sin(x * 0.15) * Math.cos(z * 0.13) * Math.min(dOut * 0.25, 3) + dOut * 0.05);
    c.copy(inField ? inside : outside);
    c.offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.05);
    if (map === 'farm') {
      // Worn dirt path leading to the pen gate.
      if (Math.abs(x - pen.x) < 1.6 + Math.sin(z * 0.4) * 0.3 && z > pen.z + pen.halfD - 1 && z < pen.z + pen.halfD + 9) c.lerp(dirt, 0.7);
    } else if (path && z < path[0].z + 2 && z > path[path.length - 1].z - 2) {
      // Dirt track along the shepherd's route.
      const i0 = Math.max(0, Math.min(path.length - 1, Math.round((path[0].z - z) / 2)));
      if (Math.abs(x - path[i0].x) < 1.3 + Math.sin(z * 0.37) * 0.3) c.lerp(dirt, 0.6);
    }
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.receiveShadow = true;
  return mesh;
}

function makeMotes(scene, rand, B) {
  const n = Math.round(((B.maxX - B.minX + 20) * (B.maxZ - B.minZ + 20)) / 45);
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(n * 3);
  const seeds = [];
  for (let i = 0; i < n; i++) {
    const s = { x: mix(B.minX - 10, B.maxX + 10, rand()), y: 0.6 + rand() * 2.5, z: mix(B.minZ - 10, B.maxZ + 10, rand()), s: 0.5 + rand(), p: rand() * 6.28 };
    seeds.push(s);
    arr.set([s.x, s.y, s.z], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({ color: '#fff8e6', size: 0.12, transparent: true, opacity: 0.6, fog: false });
  const pts = new THREE.Points(geo, mat);
  pts.userData.seeds = seeds;
  scene.add(pts);
  return pts;
}
