import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Model } from './assets.js';

// [CLAUDE] Small seeded RNG so a level's layout is identical every time it loads.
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

const DAY = {
  sky: '#9fd8ff', fogNear: 60, fogFar: 140,
  hemiSky: '#fff6e0', hemiGround: '#5c8a3e', hemi: 1.9,
  sun: '#fff0d0', sunI: 2.8,
};
const NIGHT = {
  sky: '#0b1030', fogNear: 30, fogFar: 85,
  hemiSky: '#5a72c8', hemiGround: '#10101c', hemi: 0.9,
  sun: '#b8c8ff', sunI: 1.0,
};

// [CLAUDE] Builds the scene for one level and returns the world: colliders, pen test, shepherd, lights.
export function buildWorld(level) {
  const { halfW, halfD } = CONFIG.field;
  const P = CONFIG.pen;
  const rand = rng(level.seed || 1);
  const mood = level.night ? NIGHT : DAY;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(mood.sky);
  scene.fog = new THREE.Fog(mood.sky, mood.fogNear, mood.fogFar);

  const hemi = new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, mood.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(mood.sun, mood.sunI);
  sun.position.set(-22, 40, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -40; sc.right = 40; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 120;
  sun.shadow.bias = -0.0015;
  scene.add(sun);

  scene.add(makeGround(halfW, halfD, rand, level.night));

  const world = {
    scene,
    segments: [],   // [CLAUDE] fence colliders: { ax, az, bx, bz, perimeter }
    circles: [],    // [CLAUDE] round colliders: { x, z, r }
    props: [],      // [CLAUDE] animated/positioned models we may need later
    night: !!level.night,
    pen: { minX: P.x - P.halfW, maxX: P.x + P.halfW, minZ: P.z - P.halfD, maxZ: P.z + P.halfD },
  };

  // [CLAUDE] A sheep counts as penned once its center is fully past the gate line.
  world.inPen = (x, z, margin = 0.4) =>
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

  // [CLAUDE] Field perimeter. Wolves ignore these segments (they slip under/over).
  addFence(-halfW, -halfD, halfW, -halfD, true);
  addFence(halfW, -halfD, halfW, halfD, true);
  addFence(halfW, halfD, -halfW, halfD, true);
  addFence(-halfW, halfD, -halfW, -halfD, true);

  // [CLAUDE] Pen: three solid sides, front side split by the gate opening.
  const { minX, maxX, minZ, maxZ } = world.pen;
  const g = P.gateHalf;
  addFence(minX, minZ, maxX, minZ);
  addFence(minX, minZ, minX, maxZ);
  addFence(maxX, minZ, maxX, maxZ);
  addFence(minX, maxZ, P.x - g, maxZ);
  addFence(P.x + g, maxZ, maxX, maxZ);

  // [CLAUDE] Invisible bar across the gate that only wolves collide with, so they can't get into the pen.
  world.segments.push({ ax: P.x - g, az: maxZ, bx: P.x + g, bz: maxZ, wolfOnly: true });

  for (const sx of [-1, 1]) {
    const gp = new Model('gate_post');
    gp.root.position.set(P.x + sx * g, 0, maxZ);
    scene.add(gp.root);
    world.circles.push({ x: P.x + sx * g, z: maxZ, r: 0.25 });
  }

  // [CLAUDE] Pen dressing: trough inside, hay outside, sign by the gate.
  placeProp(world, 'trough', P.x - 2.5, minZ + 1, 0, 0.8);
  placeProp(world, 'hay_bale', minX - 2.2, maxZ - 1, 0.3, 0.7);
  placeProp(world, 'hay_bale', minX - 2.4, maxZ - 2.6, -0.2, 0.7);
  placeProp(world, 'sign', P.x - g - 1.2, maxZ + 0.6, 0.2, 0);

  // [CLAUDE] Shepherd stands beside the gate, leaning on the fence, looking out over the field.
  // [CLAUDE] He's flush with the fence (gap smaller than a sheep) so sheep can't wedge in behind him.
  const shepherd = new Model('shepherd');
  shepherd.root.position.set(P.x + g + 2.6, 0, maxZ + 0.65);
  shepherd.root.rotation.y = -0.35;
  scene.add(shepherd.root);
  world.circles.push({ x: shepherd.root.position.x, z: shepherd.root.position.z, r: 0.6 });
  world.shepherd = shepherd;

  // [CLAUDE] Lantern on a gate post, lit at night.
  const lantern = new Model('lantern');
  lantern.root.position.set(P.x - g, 1.58, maxZ);
  scene.add(lantern.root);
  if (level.night) {
    const lamp = new THREE.PointLight('#ffc766', 26, 16, 1.6);
    lamp.position.set(P.x - g, 2, maxZ + 0.6);
    scene.add(lamp);
    world.lamp = lamp;
  }

  // [CLAUDE] Obstacles inside the field. Kept clear of the pen approach and the field edge.
  const placed = [];
  const clearOf = (x, z, d) => placed.every((p) => Math.hypot(p.x - x, p.z - z) > d);
  const scatter = (count, keys, r) => {
    let tries = 0;
    while (count > 0 && tries++ < 400) {
      const x = (rand() * 2 - 1) * (halfW - 4);
      const z = (rand() * 2 - 1) * (halfD - 4);
      const nearPen = x > minX - 5 && x < maxX + 5 && z < maxZ + 6;
      if (nearPen || !clearOf(x, z, 5)) continue;
      placed.push({ x, z });
      placeProp(world, keys[Math.floor(rand() * keys.length)], x, z, rand() * 6.28, r);
      count--;
    }
  };
  scatter(level.obstacles?.bushes || 0, ['bush'], 1.0);
  scatter(level.obstacles?.rocks || 0, ['rock_a', 'rock_b'], 0.7);
  world.obstacles = placed;

  // [CLAUDE] Ground clutter (no collision).
  for (let i = 0; i < 90; i++) {
    const x = (rand() * 2 - 1) * (halfW + 20);
    const z = (rand() * 2 - 1) * (halfD + 14);
    const m = new Model(rand() < 0.75 ? 'grass_tuft' : 'flowers');
    m.root.position.set(x, 0, z);
    m.root.rotation.y = rand() * 6.28;
    scene.add(m.root);
  }

  // [CLAUDE] Tree line around the back and sides. Skipped in front so it never blocks the camera.
  for (let i = 0; i < 46; i++) {
    const side = rand();
    let x, z;
    if (side < 0.5) { x = (rand() * 2 - 1) * (halfW + 18); z = -halfD - 3 - rand() * 16; }
    else { x = (side < 0.75 ? -1 : 1) * (halfW + 3 + rand() * 14); z = (rand() * 2 - 1) * halfD; }
    const m = new Model(rand() < 0.5 ? 'tree_a' : 'tree_b');
    m.root.position.set(x, 0, z);
    m.root.rotation.y = rand() * 6.28;
    const s = 0.8 + rand() * 0.6;
    m.root.scale.setScalar(s);
    scene.add(m.root);
  }

  // [CLAUDE] Fireflies at night, a few drifting motes in the day. Cheap mood.
  world.motes = makeMotes(scene, rand, level.night);

  world.update = (dt, time) => {
    const pos = world.motes.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const seedv = world.motes.userData.seeds[i];
      pos.setY(i, seedv.y + Math.sin(time * seedv.s + seedv.p) * 0.4);
      pos.setX(i, seedv.x + Math.sin(time * 0.3 + seedv.p) * 0.8);
    }
    pos.needsUpdate = true;
    if (world.lamp) world.lamp.intensity = 24 + Math.sin(time * 7) * 1.5 + Math.sin(time * 13) * 1;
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

function makeGround(halfW, halfD, rand, night) {
  const geo = new THREE.PlaneGeometry(180, 140, 90, 70);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  const inside = new THREE.Color(night ? '#2f6a4a' : '#7cc94f');
  const outside = new THREE.Color(night ? '#21503a' : '#4fa03d');
  const path = new THREE.Color(night ? '#5a4a36' : '#d9a35a');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const inField = Math.abs(x) < halfW && Math.abs(z) < halfD;
    // [CLAUDE] Gentle hills outside the fence only; the play area stays flat.
    const dOut = Math.max(Math.abs(x) - halfW, Math.abs(z) - halfD, 0);
    if (dOut > 1) pos.setY(i, Math.sin(x * 0.15) * Math.cos(z * 0.13) * Math.min(dOut * 0.25, 3) + dOut * 0.05);
    c.copy(inField ? inside : outside);
    c.offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.05);
    // [CLAUDE] Worn dirt path leading to the pen gate.
    const pen = CONFIG.pen;
    if (Math.abs(x - pen.x) < 1.6 + Math.sin(z * 0.4) * 0.3 && z > pen.z + pen.halfD - 1 && z < pen.z + pen.halfD + 9) c.lerp(path, 0.7);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.receiveShadow = true;
  return mesh;
}

function makeMotes(scene, rand, night) {
  const n = night ? 60 : 30;
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(n * 3);
  const seeds = [];
  for (let i = 0; i < n; i++) {
    const s = { x: (rand() * 2 - 1) * 34, y: 0.6 + rand() * 2.5, z: (rand() * 2 - 1) * 26, s: 0.5 + rand(), p: rand() * 6.28 };
    seeds.push(s);
    arr.set([s.x, s.y, s.z], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({
    color: night ? '#f5e88a' : '#fff8e6', size: night ? 0.22 : 0.12, transparent: true, opacity: night ? 0.9 : 0.6, fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.seeds = seeds;
  scene.add(pts);
  return pts;
}
