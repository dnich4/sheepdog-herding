import * as THREE from 'three';

// [CLAUDE] Primitive stand-in models, built to the same conventions as the art spec:
// [CLAUDE] origin at the feet (ground contact), facing +Z, 1 unit = 1 meter.
// [CLAUDE] Parts named "head" and "tail" get simple procedural motion when no animation clips exist.

const matCache = new Map();
function mat(color, emissive) {
  const key = color + '|' + (emissive || '');
  if (!matCache.has(key)) {
    const m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = 1.2; }
    matCache.set(key, m);
  }
  return matCache.get(key);
}

function mesh(geo, color, x = 0, y = 0, z = 0, emissive) {
  const m = new THREE.Mesh(geo, mat(color, emissive));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function group(...children) {
  const g = new THREE.Group();
  children.forEach((c) => g.add(c));
  return g;
}

// [CLAUDE] Legs are pivoted at the hip (top) and named leg_fl / leg_fr / leg_bl / leg_br,
// [CLAUDE] the same convention the art spec asks for, so code can swing them.
function legs(g, color, xs, zs, h, r = 0.06) {
  for (const x of xs) for (const z of zs) {
    const pivot = new THREE.Group();
    pivot.name = 'leg_' + (z > 0 ? 'f' : 'b') + (x < 0 ? 'r' : 'l');
    pivot.position.set(x, h, z);
    pivot.add(mesh(new THREE.CylinderGeometry(r, r, h, 5), color, 0, -h / 2, 0));
    g.add(pivot);
  }
}

function dog() {
  const g = new THREE.Group();
  const black = '#14121a', white = '#ffffff';
  legs(g, white, [-0.14, 0.14], [-0.3, 0.3], 0.32);
  g.add(mesh(new THREE.BoxGeometry(0.38, 0.3, 0.85), black, 0, 0.45, 0));
  g.add(mesh(new THREE.BoxGeometry(0.3, 0.22, 0.3), white, 0, 0.38, 0.32)); // [CLAUDE] chest
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.62, 0.45);
  head.add(mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), black, 0, 0, 0));
  head.add(mesh(new THREE.BoxGeometry(0.16, 0.13, 0.2), white, 0, -0.05, 0.22));
  head.add(mesh(new THREE.ConeGeometry(0.07, 0.16, 4), black, -0.1, 0.18, -0.03));
  head.add(mesh(new THREE.ConeGeometry(0.07, 0.16, 4), black, 0.1, 0.18, -0.03));
  g.add(head);
  const tail = new THREE.Group();
  tail.name = 'tail';
  tail.position.set(0, 0.52, -0.42);
  const t = mesh(new THREE.ConeGeometry(0.07, 0.45, 5), white, 0, 0, -0.2);
  t.rotation.x = -Math.PI / 2.4;
  tail.add(t);
  g.add(tail);
  return g;
}

function sheepBase(wool, face, extra) {
  const g = new THREE.Group();
  legs(g, '#2b2830', [-0.18, 0.18], [-0.28, 0.28], 0.35, 0.05);
  const body = mesh(new THREE.IcosahedronGeometry(0.5, 1), wool, 0, 0.62, 0);
  body.scale.set(0.95, 0.8, 1.25);
  g.add(body);
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.72, 0.58);
  head.add(mesh(new THREE.BoxGeometry(0.22, 0.26, 0.3), face, 0, 0, 0.05));
  head.add(mesh(new THREE.IcosahedronGeometry(0.15, 0), wool, 0, 0.14, -0.02));
  head.add(mesh(new THREE.BoxGeometry(0.16, 0.05, 0.08), face, -0.16, 0.05, 0));
  head.add(mesh(new THREE.BoxGeometry(0.16, 0.05, 0.08), face, 0.16, 0.05, 0));
  g.add(head);
  if (extra) extra(g, head);
  return g;
}

const sheep = () => sheepBase('#ffffff', '#1a1820');
const sheepLead = () => sheepBase('#ffffff', '#1a1820', (g) => {
  g.add(mesh(new THREE.SphereGeometry(0.08, 6, 4), '#ffc21a', 0, 0.48, 0.5)); // [CLAUDE] bell
});
const sheepFlighty = () => sheepBase('#fff3d1', '#8a4b22');
const sheepStubborn = () => sheepBase('#a9a4b8', '#1a1820', (g) => {
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.04, 4, 8), '#8f7b5c', -0.15, 0.82, 0.62));
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.04, 4, 8), '#8f7b5c', 0.15, 0.82, 0.62));
});

function shepherd() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.28, 0.38, 1.1, 6), '#2f4fa8', 0, 0.55, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.45, 6), '#d1342f', 0, 1.3, 0));
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 1.68, 0);
  head.add(mesh(new THREE.SphereGeometry(0.18, 6, 5), '#f2c29b', 0, 0, 0));
  head.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 8), '#4a3b2d', 0, 0.12, 0));
  head.add(mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.18, 8), '#4a3b2d', 0, 0.22, 0));
  g.add(head);
  // [CLAUDE] crook in the right hand (character's right is -X when facing +Z)
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), '#8a6a43', -0.42, 0.9, 0.1));
  const hook = mesh(new THREE.TorusGeometry(0.12, 0.03, 4, 8, Math.PI), '#8a6a43', -0.3, 1.8, 0.1);
  g.add(hook);
  return g;
}

function wolf() {
  const g = new THREE.Group();
  const grey = '#5d6680', dark = '#2c3142';
  legs(g, dark, [-0.15, 0.15], [-0.38, 0.38], 0.42, 0.06);
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.36, 1.1), grey, 0, 0.6, 0));
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.78, 0.6);
  head.add(mesh(new THREE.BoxGeometry(0.34, 0.3, 0.32), grey, 0, 0, 0));
  head.add(mesh(new THREE.BoxGeometry(0.18, 0.14, 0.28), dark, 0, -0.06, 0.26));
  head.add(mesh(new THREE.ConeGeometry(0.08, 0.2, 4), dark, -0.11, 0.22, -0.04));
  head.add(mesh(new THREE.ConeGeometry(0.08, 0.2, 4), dark, 0.11, 0.22, -0.04));
  head.add(mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), '#ffd36b', -0.08, 0.05, 0.165, '#ffcf5a'));
  head.add(mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), '#ffd36b', 0.08, 0.05, 0.165, '#ffcf5a'));
  g.add(head);
  const tail = new THREE.Group();
  tail.name = 'tail';
  tail.position.set(0, 0.68, -0.55);
  const t = mesh(new THREE.ConeGeometry(0.1, 0.6, 5), dark, 0, -0.1, -0.25);
  t.rotation.x = -Math.PI / 1.7;
  tail.add(t);
  g.add(tail);
  return g;
}

// [CLAUDE] Fence section spans x = -1..1 (2 m) with its post at the -X end.
function fenceSection() {
  const wood = '#c0703a';
  const g = group(
    mesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), '#7a3e1d', -1, 0.5, 0),
    mesh(new THREE.BoxGeometry(2, 0.1, 0.06), wood, 0, 0.75, 0),
    mesh(new THREE.BoxGeometry(2, 0.1, 0.06), wood, 0, 0.4, 0),
  );
  return g;
}
const fencePost = () => group(mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), '#7a3e1d', 0, 0.52, 0));
const gatePost = () => group(
  mesh(new THREE.BoxGeometry(0.22, 1.5, 0.22), '#6e5139', 0, 0.75, 0),
  mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3), '#5b4330', 0, 1.52, 0),
);

function treeA() {
  return group(
    mesh(new THREE.CylinderGeometry(0.18, 0.25, 1.6, 5), '#6b4f37', 0, 0.8, 0),
    mesh(new THREE.ConeGeometry(1.3, 2.2, 6), '#1f8a3a', 0, 2.4, 0),
    mesh(new THREE.ConeGeometry(1.0, 1.8, 6), '#2fb04c', 0, 3.4, 0),
  );
}
function treeB() {
  return group(
    mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.8, 5), '#6b4f37', 0, 0.9, 0),
    mesh(new THREE.IcosahedronGeometry(1.4, 0), '#3f9e2f', 0, 2.7, 0),
    mesh(new THREE.IcosahedronGeometry(0.9, 0), '#6cc23a', 0.5, 3.3, 0.3),
  );
}
const bush = () => group(
  mesh(new THREE.IcosahedronGeometry(0.8, 0), '#1e7a37', 0, 0.55, 0),
  mesh(new THREE.IcosahedronGeometry(0.55, 0), '#2a9a45', 0.5, 0.45, 0.2),
  mesh(new THREE.IcosahedronGeometry(0.5, 0), '#227f3b', -0.45, 0.4, -0.15),
);
const rockA = () => { const g = group(mesh(new THREE.DodecahedronGeometry(0.7, 0), '#8c8791', 0, 0.35, 0)); g.children[0].scale.y = 0.65; return g; };
const rockB = () => group(
  mesh(new THREE.DodecahedronGeometry(0.45, 0), '#99949c', 0, 0.25, 0),
  mesh(new THREE.DodecahedronGeometry(0.3, 0), '#827d88', 0.45, 0.15, 0.1),
);
function grassTuft() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const c = mesh(new THREE.ConeGeometry(0.05, 0.35, 3), '#a8e05a', (i - 1) * 0.08, 0.17, (i % 2) * 0.06);
    c.rotation.z = (i - 1) * 0.3;
    c.castShadow = false;
    g.add(c);
  }
  return g;
}
function flowers() {
  const g = new THREE.Group();
  const colors = ['#ff5fa2', '#ffe14a', '#8f6bff'];
  for (let i = 0; i < 4; i++) {
    const f = mesh(new THREE.IcosahedronGeometry(0.06, 0), colors[i % 3], Math.cos(i * 2.1) * 0.2, 0.15, Math.sin(i * 2.1) * 0.2);
    f.castShadow = false;
    g.add(f);
  }
  return g;
}
const hayBale = () => { const g = group(mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 8), '#ffd23f', 0, 0.55, 0)); g.children[0].rotation.z = Math.PI / 2; return g; };
const trough = () => group(
  mesh(new THREE.BoxGeometry(1.6, 0.4, 0.6), '#7c5d40', 0, 0.3, 0),
  mesh(new THREE.BoxGeometry(1.45, 0.05, 0.45), '#3fa7ff', 0, 0.48, 0),
);
const lantern = () => group(
  mesh(new THREE.BoxGeometry(0.18, 0.24, 0.18), '#ffd987', 0, 0.12, 0, '#ffc766'),
  mesh(new THREE.ConeGeometry(0.14, 0.1, 4), '#3b3540', 0, 0.29, 0),
);
const sign = () => group(
  mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), '#6e5139', 0, 0.6, 0),
  mesh(new THREE.BoxGeometry(0.8, 0.4, 0.06), '#b48a5e', 0, 1.1, 0.06),
);

export const PLACEHOLDERS = {
  dog,
  sheep,
  sheep_lead: sheepLead,
  sheep_flighty: sheepFlighty,
  sheep_stubborn: sheepStubborn,
  shepherd,
  wolf,
  fence_section: fenceSection,
  fence_post: fencePost,
  gate_post: gatePost,
  tree_a: treeA,
  tree_b: treeB,
  bush,
  rock_a: rockA,
  rock_b: rockB,
  grass_tuft: grassTuft,
  flowers,
  hay_bale: hayBale,
  trough,
  lantern,
  sign,
};
