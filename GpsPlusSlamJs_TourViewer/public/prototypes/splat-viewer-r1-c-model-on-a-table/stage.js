/**
 * The table, the model on it and the camera. The page (app.js) says what
 * should be seen; this file draws it. It draws only when something changed.
 */
import * as THREE from 'three';
import { SparkRenderer, SplatFileType, SplatMesh, dyno } from '@sparkjsdev/spark';
import { END_M, EYE_M } from './walk.js';

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const ease = THREE.MathUtils.smoothstep;
const SLAB_M = 0.9;
const SEAM_M = 0.22;
const TABLE_FOV = 30;
const LOW = THREE.MathUtils.degToRad(22);
const HIGH = THREE.MathUtils.degToRad(82);
const TAU = Math.PI * 2;
const turnTo = (from, to) => from + ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float cloud(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15; }`;

const LOOKS = {
  dark: { wood: '#5a412d', woodDark: '#291c15', far: '#12131a', light: '#ffd9a0', slab: '#4b443d', side: '#2b2622', mist: '#c9c4bd', line: '#f2971f', haze: '#7d8494', sky: '#39435a' },
  light: { wood: '#c7ab8b', woodDark: '#a98a68', far: '#d9cfc0', light: '#fff1d6', slab: '#b9ad9c', side: '#8d8070', mist: '#f5f1ea', line: '#a35a00', haze: '#dfe2e6', sky: '#b9c4d3' },
};

export class Stage {
  constructor(canvas, { onFrame, theme, reduced, pixels }) {
    this.canvas = canvas;
    this.onFrame = onFrame;
    this.reduced = reduced;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pixels);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(TABLE_FOV, 1, 0.1, 3000);
    this.spark = new SparkRenderer({ renderer: this.renderer, enableLod: false, onDirty: () => this.invalidate() });
    this.scene.add(this.spark);

    // One set of values, read by every shader on the table.
    this.u = {
      inside: { value: 0 }, time: { value: 0 }, center: { value: new THREE.Vector2() }, reach: { value: 60 },
      ...Object.fromEntries(Object.keys(LOOKS.dark).map((k) => [k, { value: new THREE.Color() }])),
    };
    this.cut = { height: 2.4, border: 8, soft: 0.5, honest: true, keep: 1 };
    this.parts = [];
    this.line = null;
    this.model = new THREE.Group();
    this.scene.add(this.model);
    this.buildRoom();
    this.buildFigure();
    this.setTheme(theme);

    this.view = { azimuth: 0.6, elevation: 0.85, zoom: 1, m: 0, side: 0 };
    this.goal = { ...this.view };
    this.eye = { m: 0, side: 0, yaw: 0, pitch: 0 };
    this.eyeGoal = { ...this.eye };
    this.dive = 0;
    this.diving = null;
    this.pull = 0;
    this.spinning = false;
    this.still = false;
    this.insets = { top: 64, bottom: 96 };
    // Pixels the picture moves aside for what lies over it.
    this.aside = { x: 0, y: 0 };
    this.asideGoal = { x: 0, y: 0 };
    this.last = performance.now();
    this.invalidate();
  }

  setTheme(theme) {
    for (const [key, value] of Object.entries(LOOKS[theme])) this.u[key].value.setStyle(value, THREE.LinearSRGBColorSpace);
    this.invalidate();
  }

  material(fragment, extra = {}, options = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.u, ...extra },
      vertexShader: `
        attribute vec2 walk; attribute float lift;
        varying vec2 vWalk; varying vec3 vWorld; varying float vLift; varying vec3 vNormalW;
        void main() {
          vWalk = walk; vLift = lift; vNormalW = normal;
          vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float inside, time, reach; uniform vec2 center;
        uniform vec3 wood, woodDark, far, light, slab, side, mist, line, haze, sky;
        varying vec2 vWalk; varying vec3 vWorld; varying float vLift; varying vec3 vNormalW;
        ${NOISE}
        float pool() { return exp(-pow(length(vWorld.xz - center) / (reach * 1.5), 2.0)); }
        ${fragment}`,
      ...options,
    });
  }

  buildRoom() {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1500, 32, 24),
      this.material(
        `void main() {
          float up = normalize(vWorld - cameraPosition).y;
          vec3 outdoors = mix(haze, sky, smoothstep(-0.02, 0.55, up));
          gl_FragColor = vec4(mix(far, outdoors, inside), 1.0);
        }`,
        {},
        { side: THREE.BackSide, depthWrite: false, depthTest: false },
      ),
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.table = new THREE.Mesh(
      new THREE.CircleGeometry(900, 64).rotateX(-Math.PI / 2),
      this.material(`
        void main() {
          // The boards are wide as streets here: that is what makes the walk small.
          vec2 p = vWorld.xz / 34.0;
          float board = floor(p.x + 0.35);
          float seam = smoothstep(0.0, 0.012, abs(fract(p.x + 0.35) - 0.5) * -1.0 + 0.5);
          float grain = cloud(vec2(p.x * 26.0 + board * 9.0, p.y * 1.3 + board * 5.0));
          float fine = noise(vec2(p.x * 130.0, p.y * 6.0 + board));
          vec3 c = mix(woodDark, wood, grain * 0.75 + fine * 0.15 + hash(vec2(board, 3.0)) * 0.12);
          c *= mix(0.55, 1.0, seam);
          float lit = pool();
          c = mix(far, c * mix(vec3(0.7), light * 1.3, lit), smoothstep(0.02, 0.75, lit));
          float away = length(vWorld.xz - cameraPosition.xz);
          c = mix(c, mix(haze * 0.8, haze, smoothstep(10.0, 90.0, away)), inside);
          gl_FragColor = vec4(c, 1.0);
        }`),
    );
    this.scene.add(dome, this.table);
  }

  buildFigure() {
    // Somebody stands on the path, as on an architect's model.
    this.figure = new THREE.Group();
    const paint = new THREE.MeshBasicMaterial({ color: '#f7efe2', transparent: true });
    const coat = new THREE.MeshBasicMaterial({ color: '#f2971f', transparent: true });
    const part = (geometry, material, y) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = y;
      this.figure.add(mesh);
    };
    part(new THREE.CapsuleGeometry(0.17, 0.55, 4, 10), paint, 0.45);
    part(new THREE.CapsuleGeometry(0.25, 0.42, 4, 12), coat, 1.08);
    part(new THREE.SphereGeometry(0.17, 14, 10), paint, 1.62);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.72, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f2971f', transparent: true, opacity: 0.9, depthTest: false }),
    );
    ring.position.y = 0.05;
    ring.renderOrder = 4;
    this.figure.add(ring);
    this.figure.visible = false;
    this.scene.add(this.figure);
  }

  /** A flat band along the walk; `lifts` are heights above the ground. */
  band(from, to, half, lifts, step = 1) {
    const rows = Math.max(1, Math.ceil((to - from) / step));
    const [position, walk, lift, index] = [[], [], [], []];
    for (const y of lifts) {
      const base = position.length / 3;
      for (let r = 0; r <= rows; r++) {
        const m = mix(from, to, r / rows);
        for (const side of [-half, half]) {
          const p = this.line.beside(m, side);
          position.push(p.x, p.ground + y, p.z);
          walk.push(m, side);
          lift.push(y);
        }
        if (r < rows) index.push(base + r * 2, base + r * 2 + 1, base + r * 2 + 2, base + r * 2 + 1, base + r * 2 + 3, base + r * 2 + 2);
      }
    }
    return this.geometry(position, walk, lift, index);
  }

  geometry(position, walk, lift, index) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('walk', new THREE.Float32BufferAttribute(walk, 2));
    g.setAttribute('lift', new THREE.Float32BufferAttribute(lift, 1));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  /** The upright sides of a slab. */
  sides(from, to, half) {
    const outline = [];
    const rows = Math.max(1, Math.ceil(to - from));
    for (let r = 0; r <= rows; r++) outline.push([mix(from, to, r / rows), half]);
    for (let r = rows; r >= 0; r--) outline.push([mix(from, to, r / rows), -half]);
    outline.push(outline[0]);
    const [position, walk, lift, index] = [[], [], [], []];
    for (const [m, side] of outline) {
      const p = this.line.beside(m, side);
      const top = p.ground - 0.08;
      position.push(p.x, top, p.z, p.x, this.table.position.y, p.z);
      walk.push(m, side, m, side);
      lift.push(1, 0);
    }
    for (let i = 0; i < outline.length - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    return this.geometry(position, walk, lift, index);
  }

  clear() {
    for (const part of this.parts) {
      part.splats?.dispose();
      part.measures?.dispose();
    }
    this.parts = [];
    this.disposeBase();
    this.model.clear();
    this.line = null;
    this.figure.visible = false;
    this.spinning = false;
    this.dive = 0;
    this.diving = null;
    this.spark.clearSplats();
    this.invalidate();
  }

  disposeBase() {
    for (const child of [...this.model.children]) {
      if (child instanceof SplatMesh) continue;
      child.geometry.dispose();
      child.material.dispose();
      this.model.remove(child);
    }
  }

  /** Lays out the walk. Every stretch begins as an outline on the table. */
  layOut(line, infos) {
    this.clear();
    this.line = line;
    this.parts = infos.map((info) => ({ info, status: 'waiting', progress: 0, reveal: 0, splats: null, dynos: null }));
    this.table.position.y = Math.min(...line.knots.map((k) => k.ground)) - SLAB_M;
    this.rebuildBase();
    this.placeFigure(line.from + Math.min(7, (line.to - line.from) / 3), 0);
    this.home();
    this.view = { ...this.goal };
    this.invalidate();
  }

  span(part) {
    const first = part === this.parts[0];
    const last = part === this.parts.at(-1);
    return [part.info.fromM + (first ? -END_M : SEAM_M), part.info.toM + (last ? END_M : -SEAM_M)];
  }

  rebuildBase() {
    if (this.line === null) return;
    this.disposeBase();
    const half = this.cut.border;
    const y = this.table.position.y;
    const add = (geometry, material, order) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.model.add(mesh);
      return mesh;
    };
    for (const part of this.parts) {
      const [from, to] = this.span(part);
      const span = { value: new THREE.Vector3(from, to, half) };
      const own = { span, shown: { value: part.reveal }, progress: { value: part.progress }, waiting: { value: 1 }, gone: { value: part.status === 'missing' ? 1 : 0 }, dense: { value: part.info.verdict === 'poor' ? 1 : 0.42 } };
      part.own = own;
      const flat = { side: THREE.DoubleSide };
      const clear = { ...flat, transparent: true, depthWrite: false };
      const shadow = add(
        this.band(from - 9, to + 9, half + 9, [0.02], 2),
        this.material(
          `uniform vec3 span; uniform float shown;
          void main() {
            float dx = max(max(span.x - vWalk.x, vWalk.x - span.y), 0.0), dy = max(abs(vWalk.y) - span.z, 0.0);
            float d = length(vec2(dx, dy));
            gl_FragColor = vec4(vec3(0.03, 0.02, 0.02), exp(-d * 0.42) * 0.62 * shown * (1.0 - inside));
          }`,
          own,
          clear,
        ),
        -3,
      );
      shadow.position.y = 0;
      flatten(shadow.geometry, y + 0.03);
      const outline = add(
        this.band(from, to, half, [0], 1),
        this.material(
          `uniform vec3 span; uniform float shown, progress, waiting, gone;
          void main() {
            float edge = min(min(vWalk.x - span.x, span.y - vWalk.x), span.z - abs(vWalk.y));
            float w = max(fwidth(edge) * 1.6, 0.16);
            float rim = 1.0 - smoothstep(w * 0.6, w, edge);
            float along = (vWalk.x - span.x) / (span.y - span.x);
            float dash = step(0.42, fract((vWalk.x + vWalk.y) / 2.4));
            float done = 1.0 - smoothstep(progress - 0.01, progress + 0.01, along);
            float hatch = gone * step(0.8, fract((vWalk.x + vWalk.y) / 3.0)) * 0.28;
            float a = max(rim * max(dash, done), max(done * 0.24 * (1.0 - gone), hatch));
            gl_FragColor = vec4(mix(line, mist, gone), a * (gone > 0.5 ? 0.75 : 1.0 - shown) * (1.0 - inside));
          }`,
          own,
          clear,
        ),
        -2,
      );
      flatten(outline.geometry, y + 0.06);
      part.slab = [
        add(
          this.band(from, to, half, [-0.08]),
          this.material(
            `void main() {
              float rough = noise(vWorld.xz * 3.0) * 0.08;
              vec3 indoors = slab * (0.92 + rough) * mix(vec3(0.6), light, pool());
              gl_FragColor = vec4(mix(indoors, slab * 0.5 + haze * 0.4, inside), 1.0);
            }`,
            own,
            flat,
          ),
          0,
        ),
        add(
          this.sides(from, to, half),
          this.material(
            `void main() {
              float turn = 0.5 + 0.5 * dot(normalize(vNormalW), normalize(vec3(0.6, 0.0, 0.5)));
              vec3 c = side * mix(0.65, 1.35, turn) * mix(0.75, 1.1, vLift) + light * 0.12 * smoothstep(0.93, 1.0, vLift);
              gl_FragColor = vec4(mix(c * mix(vec3(0.6), light, pool()), haze, inside), 1.0);
            }`,
            own,
            flat,
          ),
          0,
        ),
      ];
      for (const mesh of part.slab) mesh.visible = part.reveal > 0;
      part.mist = null;
      if (part.info.verdict === 'weak' || part.info.verdict === 'poor') {
        const top = Math.min(this.cut.height, 4);
        part.mist = add(
          this.band(from, to, half + 1.2, [0.18, 0.36, 0.55, 0.75, 1].map((k) => k * top + 0.1), 1),
          this.material(
            `uniform vec3 span; uniform float shown, dense;
            void main() {
              vec2 p = vWorld.xz * 0.17 + vec2(vLift * 0.6 + time * 0.03, vLift * 1.7 - time * 0.02);
              float ends = smoothstep(-0.2, 0.7, min(vWalk.x - span.x, span.y - vWalk.x));
              float edge = smoothstep(0.0, 2.6, span.z + 1.2 - abs(vWalk.y));
              float body = mix(0.35, 1.0, smoothstep(0.28, 0.72, cloud(p)));
              float a = body * ends * edge * dense * 0.3;
              vec3 c = mist * mix(vec3(0.72), light, pool() * 0.8);
              gl_FragColor = vec4(c, a * shown * (1.0 - smoothstep(0.0, 0.55, inside)));
            }`,
            own,
            { ...clear, depthTest: true },
          ),
          6,
        );
      }
    }
    this.invalidate();
  }

  setStatus(part, status, progress = 0) {
    part.status = status;
    part.progress = progress;
    if (part.own) {
      part.own.progress.value = progress;
      part.own.gone.value = status === 'missing' ? 1 : 0;
    }
    this.invalidate();
  }

  /** Puts a stretch's splats on the table; they grow out of its outline. */
  async addSplats(part, ply, measures, positions) {
    const count = measures.length / 4;
    const [width, rows] = [2048, Math.ceil(count / 2048)];
    const data = new Float32Array(width * rows * 4);
    data.set(measures);
    part.measures = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
    part.measures.needsUpdate = true;
    part.numbers = measures;
    part.positions = positions;
    part.count = count;
    const [from, to] = this.span(part);
    const values = {
      measures: dyno.dynoSampler2D(part.measures),
      cut: dyno.dynoVec4(new THREE.Vector4()),
      span: dyno.dynoVec4(new THREE.Vector4(from, to, 0, 0)),
      look: dyno.dynoVec4(new THREE.Vector4()),
    };
    part.dynos = values;
    const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
      const shaped = dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, measures: 'sampler2D', cut: 'vec4', span: 'vec4', look: 'vec4' },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: { gsplat, ...values },
        // cut: height, border, soft edge, share kept. span: from, to, seam
        // closed, reveal. look: honest, warmth.
        statements: ({ inputs: i, outputs: o }) =>
          `
            ${o.gsplat} = ${i.gsplat};
            {
              int n = ${i.gsplat}.index;
              vec4 at = texelFetch(${i.measures}, ivec2(n & 2047, n >> 11), 0);
              vec4 cut = ${i.cut}; vec4 span = ${i.span};
              float soft = max(cut.z, 0.01);
              float a = 1.0 - smoothstep(cut.x - soft, cut.x + soft, at.x);
              a *= 1.0 - smoothstep(cut.y - soft, cut.y, at.y);
              float gap = 0.3 * span.z;
              a *= smoothstep(span.x - 0.12 - gap, span.x + 0.12 - gap, at.z);
              a *= 1.0 - smoothstep(span.y - 0.12 + gap, span.y + 0.12 + gap, at.z);
              a *= 1.0 - smoothstep(span.w * 7.0 - 1.0, span.w * 7.0, at.x + 0.6);
              if (at.w < -0.5) a = 0.0;
              if (${i.look}.x > 0.5 && at.w < 0.5) a = 0.0;
              float dice = fract(sin(float(n) * 12.9898) * 43758.5453);
              if (dice > cut.w) a = 0.0;
              ${o.gsplat}.scales *= inversesqrt(max(cut.w, 0.05));
              ${o.gsplat}.rgba.a *= a;
              ${o.gsplat}.rgba.rgb *= mix(vec3(1.0), vec3(1.06, 0.99, 0.88), ${i.look}.y);
              if (${o.gsplat}.rgba.a < 0.01) ${o.gsplat}.flags &= ~GSPLAT_FLAG_ACTIVE;
            }`.split('\n'),
      });
      return { gsplat: shaped.outputs.gsplat };
    });
    // Full precision for the centres: the packed form keeps 16 bits, which
    // is 6 cm at the far end of an 84 m walk.
    const mesh = new SplatMesh({ fileBytes: ply.slice(0), fileType: SplatFileType.PLY, extSplats: true, objectModifier: modifier, editable: false, raycastable: false });
    await mesh.initialized;
    part.splats = mesh;
    part.status = 'ready';
    part.reveal = 0.001;
    part.revealing = 'asked';
    part.drawnBefore = this.spark.activeSplats;
    this.model.add(mesh);
    this.applyCut();
  }

  applyCut() {
    const deep = ease(this.dive, 0.45, 0.95);
    // Looking around from inside, only what is near is drawn.
    const wide = this.dive > 0.98;
    for (const part of this.parts) {
      if (part.dynos === null) continue;
      const { cut, span, look } = part.dynos;
      const next = [
        this.cut.height + deep * deep * 60, this.cut.border + deep * deep * 40, this.cut.soft, mix(this.cut.keep, 1, deep),
        deep, part.reveal * 2 > 1.99 ? 1e3 : part.reveal * 2, this.cut.honest ? 1 : 0, 1 - deep,
      ];
      const far = wide && (this.eye.m < part.info.fromM - 45 || this.eye.m > part.info.toM + 45);
      if (part.splats && part.splats.visible === far) part.splats.visible = !far;
      if (part.applied && next.every((v, i) => v === part.applied[i])) continue;
      part.applied = next;
      cut.value.fromArray(next, 0);
      span.value.z = next[4];
      span.value.w = next[5];
      look.value.set(next[6], next[7], 0, 0);
      part.splats?.updateVersion();
    }
  }

  setCut(change) {
    const base = 'border' in change || 'height' in change;
    Object.assign(this.cut, change);
    if (base) this.rebuildBase();
    this.applyCut();
    this.invalidate();
  }

  // --- the camera -------------------------------------------------------

  aspect() {
    return this.camera.aspect;
  }

  corners(from, to) {
    const out = [];
    for (let m = from; m <= to + 0.01; m += Math.max(1, (to - from) / 24)) {
      for (const side of [-this.cut.border, this.cut.border]) {
        const p = this.line.beside(m, side);
        out.push(new THREE.Vector3(p.x, p.ground, p.z));
      }
    }
    return out;
  }

  /** Where the camera must look, and from how far, to have the whole model
   *  in the free part of the screen, as large as it goes. */
  fit(azimuth, elevation) {
    const forward = new THREE.Vector3(-Math.sin(azimuth) * Math.cos(elevation), -Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
    const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    const up = right.clone().cross(forward);
    const h = this.canvas.clientHeight || 1;
    const tanV = Math.tan(THREE.MathUtils.degToRad(TABLE_FOV / 2));
    const { top, bottom } = this.insets;
    const freeV = tanV * Math.max(0.35, 1 - (top + bottom) / h);
    const freeH = tanV * this.aspect() * (this.canvas.clientWidth < 600 ? 0.9 : 0.86);
    const middle = this.middle();
    const axis = (direction, free) => {
      let [hi, lo] = [-Infinity, Infinity];
      for (const corner of this.outer) {
        const p = corner.clone().sub(middle);
        const [across, deep] = [p.dot(direction), p.dot(forward)];
        hi = Math.max(hi, across - deep * free);
        lo = Math.min(lo, across + deep * free);
      }
      return { distance: (hi - lo) / (2 * free), shift: (hi + lo) / 2 };
    };
    const [x, y] = [axis(right, freeH), axis(up, freeV)];
    const distance = Math.max(8, x.distance, y.distance);
    const target = middle.addScaledVector(right, x.shift).addScaledVector(up, y.shift - ((bottom - top) / h) * tanV * distance);
    return { distance, target };
  }

  middle() {
    return new THREE.Box3().setFromPoints(this.outer).getCenter(new THREE.Vector3());
  }

  /** The view the model opens with: all of it, lying well in the window. */
  home(keepAngle = false) {
    if (this.line === null) return;
    this.outer = this.corners(this.line.from - END_M, this.line.to + END_M);
    const a = this.line.at(this.line.from);
    const b = this.line.at(this.line.to);
    const heading = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    const upright = this.aspect() < 1;
    if (!keepAngle) {
      this.goal.azimuth = turnTo(this.view.azimuth, heading + (upright ? 0.38 : 1.05));
      this.goal.elevation = upright ? 0.95 : 0.72;
    }
    this.goal.zoom = 1;
    this.goal.m = (this.line.from + this.line.to) / 2;
    this.goal.side = 0;
    const middle = this.middle();
    this.u.center.value.set(middle.x, middle.z);
    this.u.reach.value = Math.max(16, (this.line.to - this.line.from) * 0.62);
    this.invalidate();
  }

  get closest() {
    return this.line === null ? 0.5 : clamp(9 / this.fit(this.goal.azimuth, this.goal.elevation).distance, 0.02, 1);
  }

  get isWhole() {
    return this.goal.zoom > 0.93;
  }

  /** Where the camera stands over the table. */
  tablePose(view) {
    const { azimuth, elevation, zoom } = view;
    const near = 1 - ease(zoom, 0.35, 0.95);
    const spot = this.line.beside(view.m, view.side);
    const whole = this.fit(azimuth, elevation);
    const target = whole.target.lerp(new THREE.Vector3(spot.x, spot.ground + 0.6, spot.z), near);
    const distance = whole.distance * zoom;
    const position = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(distance).add(target);
    return { position, target };
  }

  eyePose(eye) {
    const p = this.line.beside(eye.m, eye.side);
    const position = new THREE.Vector3(p.x, p.ground + EYE_M, p.z);
    const forward = new THREE.Vector3(-Math.sin(eye.yaw) * Math.cos(eye.pitch), Math.sin(eye.pitch), -Math.cos(eye.yaw) * Math.cos(eye.pitch));
    return { position, forward };
  }

  placeCamera() {
    if (this.line === null) {
      this.camera.fov = TABLE_FOV;
      this.camera.clearViewOffset();
      this.camera.position.set(0, 70, 70);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateProjectionMatrix();
      return;
    }
    const table = this.tablePose(this.view);
    const t = clamp(this.dive - this.pull * 0.14, 0, 1);
    const eye = this.eyePose(this.eye);
    const flat = eye.forward.clone().setY(0).normalize();
    const over = eye.position.clone().addScaledVector(flat, -7).setY(eye.position.y + 9);
    const behind = eye.position.clone().addScaledVector(flat, -2.2).setY(eye.position.y + 1.4);
    const s = 1 - t;
    this.camera.position.set(0, 0, 0)
      .addScaledVector(table.position, s * s * s)
      .addScaledVector(over, 3 * s * s * t)
      .addScaledVector(behind, 3 * s * t * t)
      .addScaledVector(eye.position, t * t * t);
    const ground = eye.position.clone().setY(eye.position.y - 0.7).addScaledVector(flat, 1);
    const ahead = eye.position.clone().addScaledVector(eye.forward, 8);
    const aim = table.target.lerp(ground, ease(t, 0, 0.5)).lerp(ahead, ease(t, 0.35, 0.92));
    this.camera.lookAt(aim);
    this.camera.fov = mix(TABLE_FOV, this.aspect() < 1 ? 74 : 60, ease(t, 0.15, 1));
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    this.camera.setViewOffset(w, h, this.aside.x * s, this.aside.y * s, w, h);
    this.u.inside.value = ease(t, 0.45, 0.98);
  }

  placeFigure(m, side) {
    const p = this.line.beside(m, side);
    this.figure.position.set(p.x, p.ground, p.z);
    this.figure.userData = { m, side };
    this.invalidate();
  }

  partAt(m) {
    return this.parts.find((p) => m >= p.info.fromM && m <= p.info.toM) ?? (m < this.parts[0].info.fromM ? this.parts[0] : this.parts.at(-1));
  }

  // --- what a finger points at --------------------------------------------

  ray(x, y) {
    const box = this.canvas.getBoundingClientRect();
    const caster = new THREE.Raycaster();
    caster.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.camera);
    return caster.ray;
  }

  /** The place under a point of the screen, or null beside the model. */
  spotAt(x, y, exact = true) {
    if (this.line === null) return null;
    const ray = this.ray(x, y);
    let hit = exact ? this.hitSplats(ray) : null;
    if (hit === null) {
      const near = this.line.at(this.dive > 0.5 ? this.eye.m : this.view.m);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -near.ground);
      hit = ray.intersectPlane(plane, new THREE.Vector3());
    }
    if (hit === null) return null;
    const at = this.line.project(hit.x, hit.z);
    if (at.d > this.cut.border + (this.dive > 0.5 ? 20 : 1.5) || at.m < this.line.from - 5 || at.m > this.line.to + 5) return null;
    return { m: at.m, side: at.side, point: hit };
  }

  hitSplats(ray) {
    const found = [];
    const { origin: o, direction: d } = ray;
    const inside = this.dive > 0.5;
    for (const part of this.parts) {
      if (!part.splats?.visible) continue;
      const p = part.positions;
      const [from, to] = this.span(part);
      for (let i = 0; i < part.count; i++) {
        const n = part.numbers;
        if (n[i * 4 + 3] < (this.cut.honest ? 0.5 : -0.5) || n[i * 4 + 2] < from || n[i * 4 + 2] > to) continue;
        if (!inside && (n[i * 4] > this.cut.height || n[i * 4 + 1] > this.cut.border)) continue;
        const [dx, dy, dz] = [p[i * 3] - o.x, p[i * 3 + 1] - o.y, p[i * 3 + 2] - o.z];
        const t = dx * d.x + dy * d.y + dz * d.z;
        if (t < 0.3) continue;
        const off = dx * dx + dy * dy + dz * dz - t * t;
        const reach = 0.1 + t * 0.004;
        if (off < reach * reach) found.push(t);
      }
    }
    if (found.length < 3) return null;
    found.sort((a, b) => a - b);
    return ray.at(found[Math.min(4, found.length - 1)], new THREE.Vector3());
  }

  // --- moving -------------------------------------------------------------

  /** A place a person can stand: near the line, and in a stretch that is there. */
  standing(m, side) {
    const part = this.partAt(m);
    if (part.status !== 'ready') return null;
    return { m: clamp(m, part.info.fromM + 0.5, part.info.toM - 0.5), side: clamp(side, -1.2, 1.2), part };
  }

  /** Down to eye height at a spot, looking along the walk or at what was tapped. */
  diveTo(spot) {
    const place = this.standing(spot.m, spot.side);
    if (place === null) return false;
    const p = this.line.beside(place.m, place.side);
    const over = { x: -Math.sin(this.view.azimuth), z: -Math.cos(this.view.azimuth) };
    // Never against the way one was already looking: the world would whirl.
    const way = p.tx * over.x + p.tz * over.z >= 0 ? 1 : -1;
    let look = { x: p.tx * way, z: p.tz * way };
    let pitch = -0.06;
    if (Math.abs(spot.side) > 2.2 && spot.point) {
      const to = new THREE.Vector3(spot.point.x - p.x, spot.point.y - p.ground - EYE_M, spot.point.z - p.z);
      const flat = Math.hypot(to.x, to.z);
      if (to.x * over.x + to.z * over.z > flat * 0.05) {
        look = { x: to.x / flat, z: to.z / flat };
        pitch = clamp(Math.atan2(to.y, flat) * 0.6, -0.35, 0.3);
      }
    }
    this.eye = { m: place.m, side: place.side, yaw: Math.atan2(-look.x, -look.z), pitch };
    this.eyeGoal = { ...this.eye };
    this.placeFigure(place.m, place.side);
    this.goal = { ...this.view };
    this.startDive(1);
    return true;
  }

  startDive(to) {
    this.spinning = false;
    this.pull = 0;
    if (to === 0) {
      // Up again to the whole walk, seen the way one was just looking.
      this.view.azimuth = this.eye.yaw;
      this.goal.azimuth = this.eye.yaw;
      this.view.elevation = this.goal.elevation = this.aspect() < 1 ? 0.95 : 0.78;
      this.home(true);
      this.view = { ...this.goal };
      this.placeFigure(this.eye.m, this.eye.side);
    }
    // Who asked for less motion gets a slow dissolve instead of the flight.
    const dissolve = this.reduced && !this.still;
    if (dissolve) this.canvas.style.opacity = '0';
    this.diving = { from: this.dive, to, start: performance.now() + (dissolve ? 320 : 0), ms: this.reduced ? 1 : to === 1 ? 2300 : 1900 };
    this.invalidate();
  }

  /** Along the walk from where one stands; stops where a stretch is not there. */
  walkBy(metres) {
    const next = this.eyeGoal.m + metres;
    const place = this.standing(clamp(next, this.line.from, this.line.to), this.eyeGoal.side);
    if (place === null) return false;
    Object.assign(this.eyeGoal, { m: place.m, side: place.side * 0.6 });
    this.invalidate();
    return Math.abs(next - place.m) < 1;
  }

  /** The direction of the walk one is facing: 1 onwards, -1 back. */
  facing() {
    const p = this.line.at(this.eye.m);
    return -Math.sin(this.eyeGoal.yaw) * p.tx - Math.cos(this.eyeGoal.yaw) * p.tz >= 0 ? 1 : -1;
  }

  turn(dx, dy) {
    const k = this.dive > 0.5;
    if (k) {
      const perPixel = THREE.MathUtils.degToRad(this.camera.fov) / this.canvas.clientHeight;
      this.eyeGoal.yaw += dx * perPixel;
      this.eyeGoal.pitch = clamp(this.eyeGoal.pitch + dy * perPixel, -1.1, 1);
    } else {
      this.goal.azimuth -= dx * 0.006;
      this.goal.elevation = clamp(this.goal.elevation + dy * 0.005, LOW, HIGH);
    }
    this.invalidate();
  }

  /** Closer (below 1) or farther, towards a point of the screen. */
  zoomBy(factor, x, y) {
    const before = this.goal.zoom;
    this.goal.zoom = clamp(before * factor, this.closest, 1);
    if (factor < 1 && x !== undefined) {
      const spot = this.spotAt(x, y, false);
      if (spot !== null) {
        const pull = before > 0.9 ? 1 : 0.35;
        this.goal.m = clamp(mix(this.goal.m, spot.m, pull), this.line.from, this.line.to);
        this.goal.side = clamp(mix(this.goal.side, spot.side, pull), -this.cut.border * 0.6, this.cut.border * 0.6);
      }
    }
    this.invalidate();
    return this.goal.zoom;
  }

  /** Slides the model under the view, never off it. */
  slide(dx, dy) {
    const { position, target } = this.tablePose(this.goal);
    const k = (position.distanceTo(target) * 2 * Math.tan(THREE.MathUtils.degToRad(TABLE_FOV / 2))) / this.canvas.clientHeight;
    const { azimuth: a, elevation: e } = this.goal;
    const x = target.x - Math.cos(a) * dx * k - (Math.sin(a) * dy * k) / Math.sin(e);
    const z = target.z + Math.sin(a) * dx * k - (Math.cos(a) * dy * k) / Math.sin(e);
    const at = this.line.project(x, z);
    this.goal.m = clamp(at.m, this.line.from, this.line.to);
    this.goal.side = clamp(at.side, -this.cut.border * 0.6, this.cut.border * 0.6);
    this.invalidate();
  }

  focus(part) {
    this.spinning = false;
    const length = part.info.toM - part.info.fromM;
    this.goal.m = (part.info.fromM + part.info.toM) / 2;
    this.goal.side = 0;
    this.goal.zoom = clamp((length * 1.7) / (this.line.to - this.line.from), 0.3, 0.8);
    this.invalidate();
  }

  // --- frames -------------------------------------------------------------

  resize() {
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    if (w === 0 || h === 0) return;
    const turned = this.camera.aspect < 1 !== w / h < 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (turned && this.dive === 0 && this.isWhole) this.home();
    this.invalidate();
  }

  invalidate() {
    if (this.asked || this.stopped) return;
    this.asked = requestAnimationFrame(() => {
      this.asked = 0;
      this.frame();
    });
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    let moving = false;
    if (this.spinning && !this.reduced && !this.still) {
      this.goal.azimuth += dt * 0.05;
      this.u.time.value += dt;
      moving = true;
    }
    // Both the table view and the eye follow their goals softly.
    const follow = this.still || this.reduced ? 1 : 1 - Math.exp(-dt * 9);
    const settle = (now_, goal, rate) => {
      for (const key of Object.keys(goal)) {
        const gap = goal[key] - now_[key];
        if (Math.abs(gap) < 1e-4) now_[key] = goal[key];
        else {
          now_[key] += gap * rate;
          moving = true;
        }
      }
    };
    if (this.line !== null) {
      settle(this.view, this.goal, follow);
      settle(this.aside, this.asideGoal, follow);
      const step = this.eyeGoal.m - this.eye.m;
      const slow = Math.min(1, (dt * 4.5) / Math.max(0.01, Math.abs(step)));
      const walk = this.still || this.reduced ? 1 : Math.min(follow, slow);
      const { m, side, ...look } = this.eyeGoal;
      settle(this.eye, look, follow);
      settle(this.eye, { m, side }, walk);
    }
    if (this.diving) {
      const t = clamp((now - this.diving.start) / this.diving.ms, 0, 1);
      const smooth = t * t * t * (t * (t * 6 - 15) + 10);
      this.dive = this.still || t === 1 ? this.diving.to : mix(this.diving.from, this.diving.to, smooth);
      moving = true;
      if (this.dive === this.diving.to) {
        this.diving = null;
        this.canvas.style.opacity = '1';
      }
    }
    for (const part of this.parts) {
      if (part.revealing === undefined || part.revealing === 'done') continue;
      moving = true;
      // The renderer's first frames after a load are empty: the outline
      // stays until splats of this stretch are really on the screen.
      if (part.revealing === 'asked') {
        part.reveal = 0.2;
        if (this.spark.activeSplats > part.drawnBefore) part.revealing = 'growing';
      } else {
        part.reveal = this.still ? 1 : Math.min(1, part.reveal + dt / 1.6);
        if (part.reveal === 1) part.revealing = 'done';
      }
      const shown = part.revealing === 'asked' ? 0 : ease(part.reveal, 0.2, 0.8);
      part.own.shown.value = shown;
      for (const mesh of part.slab) mesh.visible = shown > 0;
    }
    const near = this.dive > 0.35;
    this.figure.visible = this.line !== null && !near && this.parts.some((p) => p.revealing === 'done');
    this.placeCamera();
    this.applyCut();
    this.renderer.render(this.scene, this.camera);
    this.moving = moving;
    this.onFrame(this);
    if (moving) this.invalidate();
  }

  /** A point beside the walk in screen pixels. */
  project(m, side, up = 0) {
    const p = this.line.beside(m, side);
    const v = new THREE.Vector3(p.x, p.ground + up, p.z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight, behind: v.z > 1 };
  }

  loseContext() {
    this.renderer.forceContextLoss();
  }

  dispose() {
    this.stopped = true;
    cancelAnimationFrame(this.asked);
    this.clear();
    this.spark.dispose();
    this.renderer.dispose();
  }
}

function flatten(geometry, y) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, y);
  geometry.computeVertexNormals();
}
