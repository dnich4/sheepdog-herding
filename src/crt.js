import * as THREE from 'three';

// [CLAUDE] Post-process: the scene renders into a small low-res target (N64-ish line count),
// [CLAUDE] then a full-screen shader upscales it with nearest filtering and optional CRT effects:
// [CLAUDE] screen curvature, scanlines, RGB aperture mask, chromatic fringe, vignette, slight flicker.

const vert = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const frag = /* glsl */`
uniform sampler2D tScene;
uniform vec2 lowRes;
uniform float time;
uniform float crt;
varying vec2 vUv;

vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  vec2 off = abs(uv.yx) / vec2(5.5, 4.5);
  uv = uv + uv * off * off;
  return uv * 0.5 + 0.5;
}

void main() {
  vec2 uv = crt > 0.5 ? curve(vUv) : vUv;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 col;
  if (crt > 0.5) {
    float ca = 0.7 / lowRes.x;
    col.r = texture2D(tScene, uv + vec2(ca, 0.0)).r;
    col.g = texture2D(tScene, uv).g;
    col.b = texture2D(tScene, uv - vec2(ca, 0.0)).b;
  } else {
    col = texture2D(tScene, uv).rgb;
  }
  // [CLAUDE] The render target holds linear color; convert to display gamma here.
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  if (crt > 0.5) {
    // [CLAUDE] One dark scanline gap per low-res row.
    float line = sin(uv.y * lowRes.y * 6.28318) * 0.5 + 0.5;
    col *= mix(0.78, 1.1, line);
    // [CLAUDE] RGB stripe mask on real screen pixels.
    float m = mod(gl_FragCoord.x, 3.0);
    col *= vec3(m < 1.0 ? 1.12 : 0.9, (m >= 1.0 && m < 2.0) ? 1.12 : 0.9, m >= 2.0 ? 1.12 : 0.9);
    vec2 v = uv * (1.0 - uv.yx);
    col *= pow(clamp(v.x * v.y * 22.0, 0.0, 1.0), 0.22);
    col *= 1.0 + 0.012 * sin(time * 55.0);
    col = (col - 0.5) * 1.15 + 0.52;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Post {
  constructor(renderer, lowHeight) {
    this.renderer = renderer;
    this.lowHeight = lowHeight;
    this.pixelated = true;
    this.crtOn = true;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      samples: 0,
    });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        tScene: { value: this.rt.texture },
        lowRes: { value: new THREE.Vector2(1, 1) },
        time: { value: 0 },
        crt: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.postScene = new THREE.Scene();
    this.postScene.add(this.quad);
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  resize(w, h) {
    const lh = this.pixelated ? Math.min(this.lowHeight, h) : h * Math.min(window.devicePixelRatio, 2);
    const lw = Math.round(lh * (w / h));
    this.rt.setSize(lw, Math.round(lh));
    this.mat.uniforms.lowRes.value.set(lw, Math.round(lh));
    const f = this.pixelated ? THREE.NearestFilter : THREE.LinearFilter;
    this.rt.texture.minFilter = this.rt.texture.magFilter = f;
    this.rt.texture.needsUpdate = true;
  }

  render(scene, camera, time) {
    const r = this.renderer;
    this.mat.uniforms.time.value = time;
    this.mat.uniforms.crt.value = this.crtOn ? 1 : 0;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
  }
}
