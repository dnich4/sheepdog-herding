import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { MODELS, GAITS, CONFIG } from './config.js';
import { PLACEHOLDERS } from './placeholders.js';

// [CLAUDE] Loaded glTF data per model key. null = file missing, use placeholder.
const loaded = {};

// [CLAUDE] Try every .glb in the manifest. Missing files are fine: they fall back to placeholders.
// [CLAUDE] With CONFIG.loadModels off (the shipped game uses the placeholders), nothing is fetched.
export async function loadAssets() {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODELS);
  if (!CONFIG.loadModels && !new URLSearchParams(location.search).has('models')) {
    for (const k of keys) loaded[k] = null;
    return [];
  }
  await Promise.all(keys.map(async (key) => {
    try {
      const gltf = await loader.loadAsync(MODELS[key].url);
      gltf.scene.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      loaded[key] = gltf;
    } catch {
      loaded[key] = null;
    }
  }));
  const report = keys.map((k) => ({ model: k, source: sourceFor(k) }));
  console.table(report);
  return report;
}

function sourceFor(key) {
  if (loaded[key]) return MODELS[key].url;
  const fb = MODELS[key].fallback;
  if (fb && loaded[fb]) return MODELS[fb].url + ' (fallback)';
  return 'placeholder';
}

// [CLAUDE] Clip name aliases. Your clip names are matched case-insensitively against these lists, in order.
// [CLAUDE] If none match, the code falls back to a small procedural bob so the model still feels alive.
const CLIP_ALIASES = {
  idle: ['idle'],
  walk: ['walk'],
  run: ['run', 'gallop', 'canter', 'trot', 'walk'],
  trot: ['trot', 'walk'],
  canter: ['canter', 'run', 'gallop', 'trot'],
  gallop: ['gallop', 'run', 'canter'],
  graze: ['graze', 'eat', 'idle'],
  bark: ['bark'],
  crouch: ['crouch', 'stalk', 'walk'],
  stalk: ['stalk', 'crouch', 'walk'],
  carry: ['carry', 'run', 'walk'],
  whistle: ['whistle', 'wave'],
  cheer: ['cheer', 'wave'],
  spooked: ['spooked', 'run'],
};

// [CLAUDE] One-shot clips play once, then return to whatever looping anim the game wants.
const ONE_SHOTS = new Set(['bark', 'whistle', 'cheer']);

// [CLAUDE] A spawned model instance. `root` is what the game moves and rotates.
// [CLAUDE] Inside it, `pivot` applies the manifest's scale/rotation/offset, then the art itself.
export class Model {
  constructor(key) {
    const def = MODELS[key];
    let gltf = loaded[key];
    let useDef = def;
    if (!gltf && def.fallback && loaded[def.fallback]) {
      gltf = loaded[def.fallback];
      useDef = MODELS[def.fallback];
    }
    this.key = key;
    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.root.add(this.pivot);
    this.baseY = useDef.yOffset || 0;
    this.pivot.scale.setScalar(useDef.scale || 1);
    this.pivot.rotation.y = useDef.rotationY || 0;
    this.pivot.position.y = this.baseY;

    if (gltf) {
      this.art = skeletonClone(gltf.scene);
      this.isPlaceholder = false;
      this.mixer = gltf.animations.length ? new THREE.AnimationMixer(this.art) : null;
      this.clips = {};
      for (const clip of gltf.animations) this.clips[clip.name.toLowerCase()] = clip;
      if (this.mixer) this.mixer.addEventListener('finished', () => this._endOneShot());
    } else {
      this.art = PLACEHOLDERS[key]();
      this.isPlaceholder = true;
      this.mixer = null;
      this.clips = {};
    }
    this.pivot.add(this.art);
    this.head = this.art.getObjectByName('head');
    this.tail = this.art.getObjectByName('tail');
    this.headBaseRotX = this.head ? this.head.rotation.x : 0;
    // [CLAUDE] Unrigged models: objects named leg_fl, leg_fr, leg_bl, leg_br (pivot at the hip) swing in code.
    this.legs = [];
    this.art.traverse((o) => {
      const m = /^leg_?([fb])([lr])/i.exec(o.name);
      if (m) this.legs.push({ obj: o, base: o.rotation.x, phase: (m[1].toLowerCase() === 'f') === (m[2].toLowerCase() === 'l') ? 0 : Math.PI });
    });

    this.base = 'idle';
    this.oneShot = null;
    this.oneShotTime = 0;
    this.currentAction = null;
    this.t = Math.random() * 10;
  }

  _findClip(name) {
    for (const alias of CLIP_ALIASES[name] || [name]) {
      if (this.clips[alias]) return this.clips[alias];
    }
    return null;
  }

  _fadeTo(name) {
    if (!this.mixer) return;
    const clip = this._findClip(name);
    if (!clip) { this.currentAction?.fadeOut(0.2); this.currentAction = null; return; }
    const action = this.mixer.clipAction(clip);
    if (action === this.currentAction) return;
    action.reset();
    if (ONE_SHOTS.has(name)) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
    else action.setLoop(THREE.LoopRepeat, Infinity);
    const fade = GAITS.crossfade;
    action.setEffectiveTimeScale(1);
    action.fadeIn(fade).play();
    this.currentAction?.fadeOut(fade);
    this.currentAction = action;
  }

  // [CLAUDE] Set the looping animation (idle/walk/run/graze/stalk/carry).
  setBase(name) {
    if (this.base === name) return;
    this.base = name;
    if (!this.oneShot) this._fadeTo(name);
  }

  // [CLAUDE] Pick a gait from ground speed (see GAITS in config.js), with hysteresis,
  // [CLAUDE] phase-matched crossfades, and playback rate = speed / stride length so feet don't slide.
  setGait(speed, stalking = false) {
    if (stalking && (!this.mixer || this.clips.stalk)) {
      const prev = this.currentAction;
      const phase = prev ? (prev.time / prev.getClip().duration) % 1 : 0;
      if (this.base !== 'stalk') { this.setBase('stalk'); if (prev && this.currentAction && this.currentAction !== prev) this.currentAction.time = phase * this.currentAction.getClip().duration; }
      this.gaitIndex = 1;
      if (this.currentAction && !this.oneShot) {
        const ts = Math.max(speed, 0.15) / GAITS.stalk.stride * this.currentAction.getClip().duration;
        this.currentAction.setEffectiveTimeScale(Math.min(3, Math.max(0.2, ts)));
      }
      return;
    }
    let gaits = GAITS[this.key];
    if (!gaits) { this.setBase(speed < 0.4 ? 'idle' : speed < 5 ? 'walk' : 'run'); return; }
    // [CLAUDE] With real clips, only use gaits the file actually has (idle always stays as the floor).
    if (this.mixer) {
      if (!this._gaits) this._gaits = gaits.filter((g, i) => i === 0 || this.clips[g.name]);
      gaits = this._gaits;
    }
    const k = GAITS.speedScale, h = GAITS.hysteresis;
    let i = Math.min(this.gaitIndex ?? 0, gaits.length - 1);
    while (i + 1 < gaits.length && speed > gaits[i + 1].min * k + h) i++;
    while (i > 0 && speed < gaits[i].min * k - h) i--;
    this.gaitIndex = i;
    const g = gaits[i];
    if (this.base !== g.name) {
      const prev = this.currentAction;
      const phase = prev ? (prev.time / prev.getClip().duration) % 1 : 0;
      this.setBase(g.name);
      // [CLAUDE] Every stride clip starts at left hind contact, so carrying the phase over keeps feet in step.
      if (prev && this.currentAction && this.currentAction !== prev && g.stride) {
        this.currentAction.time = phase * this.currentAction.getClip().duration;
      }
    }
    if (this.currentAction && !this.oneShot) {
      const dur = this.currentAction.getClip().duration;
      const ts = g.stride ? (speed / g.stride) * dur : 1;
      this.currentAction.setEffectiveTimeScale(Math.min(3, Math.max(0.3, ts)));
    }
  }

  // [CLAUDE] Play a one-shot (bark/whistle/cheer). `dur` is used when there is no clip.
  trigger(name, dur = 0.4) {
    this.oneShot = name;
    this.oneShotTime = dur;
    this._fadeTo(name);
  }

  _endOneShot() {
    if (!this.oneShot) return;
    this.oneShot = null;
    this._fadeTo(this.base);
  }

  // [CLAUDE] speed is the current ground speed in m/s, used to pace procedural motion.
  update(dt, speed = 0) {
    this.t += dt;
    if (this.mixer) this.mixer.update(dt);
    if (this.oneShot) {
      this.oneShotTime -= dt;
      const hasClip = this.mixer && this._findClip(this.oneShot);
      if (!hasClip && this.oneShotTime <= 0) this._endOneShot();
    }
    const anim = this.oneShot || this.base;
    if (this.mixer && this._findClip(anim)) {
      this.pivot.position.y = this.baseY;
      return;
    }
    this._procedural(anim, speed);
  }

  // [CLAUDE] Fallback motion for placeholders or models without the needed clip.
  _procedural(anim, speed) {
    const t = this.t;
    let bob = 0, roll = 0, pitch = 0, headPitch = 0, tailYaw = 0, squash = 1, legAmp = 0, legF = 0;
    if (anim === 'trot') anim = 'walk';
    if (anim === 'canter' || anim === 'gallop') anim = 'run';
    if (anim === 'walk' || anim === 'stalk' || anim === 'crouch' || anim === 'carry') {
      const f = 6 + speed * 1.5;
      bob = Math.abs(Math.sin(t * f)) * 0.05;
      roll = Math.sin(t * f) * 0.04;
      tailYaw = Math.sin(t * f) * 0.4;
      legAmp = 0.45; legF = f / 2;
      if (anim !== 'walk') { pitch = 0.08; headPitch = 0.25; bob -= 0.12; }
    } else if (anim === 'run' || anim === 'spooked') {
      const f = 10 + speed;
      bob = Math.abs(Math.sin(t * f)) * 0.14;
      pitch = Math.sin(t * f * 2) * 0.06;
      tailYaw = Math.sin(t * f) * 0.6;
      legAmp = 0.8; legF = f / 2;
    } else if (anim === 'graze') {
      headPitch = 0.7 + Math.sin(t * 2) * 0.08;
    } else if (anim === 'bark') {
      const k = Math.max(0, this.oneShotTime) / 0.4;
      squash = 1 + Math.sin(k * Math.PI) * 0.12;
      headPitch = -0.4 * Math.sin(k * Math.PI);
    } else if (anim === 'cheer') {
      bob = Math.abs(Math.sin(t * 9)) * 0.25;
    } else if (anim === 'whistle') {
      headPitch = -0.2;
    } else {
      bob = Math.sin(t * 2) * 0.01;
      tailYaw = Math.sin(t * 3) * 0.25;
    }
    this.pivot.position.y = this.baseY + bob;
    this.pivot.rotation.z = roll;
    this.pivot.rotation.x = -pitch;
    this.pivot.scale.y = (this.pivot.scale.x) * squash;
    if (this.head) this.head.rotation.x = this.headBaseRotX + headPitch;
    if (this.tail) this.tail.rotation.y = tailYaw;
    for (const leg of this.legs) leg.obj.rotation.x = leg.base + Math.sin(t * legF + leg.phase) * legAmp;
  }
}
