/**
 * The picture: three.js and Spark, the drawn splats, a quiet sky with a
 * level horizon, and the walked line that shows when the view is lifted.
 * It knows nothing about the walk's rules; viewer.js tells it what to show.
 */
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';

export function hasWebGl2() {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

const SKY = `
  varying vec3 way;
  void main() {
    way = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.9999;
  }`;
const SKY_COLOUR = `
  varying vec3 way;
  uniform vec3 high, low, ground;
  void main() {
    float h = normalize(way).y;
    vec3 c = h > 0.0 ? mix(low, high, smoothstep(0.0, 0.55, h)) : mix(low, ground, smoothstep(0.0, 0.12, -h));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

export class Stage {
  /** @param host the element the canvas goes into
   *  @param onDirty called when a new picture is worth drawing
   *  @param onLost called when the graphics context is gone */
  constructor(host, { pixelRatio, onDirty, onLost }) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(pixelRatio);
    this.canvas = this.renderer.domElement;
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      if (!this.gone) onLost();
    });
    host.append(this.canvas);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000);
    this.camera.rotation.order = 'YXZ';
    this.spark = new SparkRenderer({ renderer: this.renderer, onDirty });
    this.scene.add(this.spark);
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY,
        fragmentShader: SKY_COLOUR,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { high: { value: new THREE.Color() }, low: { value: new THREE.Color() }, ground: { value: new THREE.Color() } },
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.walk = new THREE.Group();
    this.walk.visible = false;
    this.scene.add(this.walk);
    this.meshes = new Map();
    this.gone = false;
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // The photos were upright: a tall screen may see as much height as
    // they did, a wide one must not stretch at its sides.
    this.camera.fov = w < h ? 72 : 56;
    this.camera.updateProjectionMatrix();
  }

  setSky({ high, low, ground }) {
    const u = this.sky.material.uniforms;
    u.high.value.set(high);
    u.low.value.set(low);
    u.ground.value.set(ground);
  }

  async add(key, ply) {
    const mesh = new SplatMesh({ fileBytes: new Uint8Array(ply), fileName: `${key}.ply` });
    this.meshes.set(key, mesh);
    mesh.visible = false;
    this.scene.add(mesh);
    await mesh.initialized;
  }

  remove(key) {
    const mesh = this.meshes.get(key);
    if (mesh === undefined) return;
    this.scene.remove(mesh);
    mesh.dispose();
    this.meshes.delete(key);
  }

  setOpacity(key, opacity) {
    const mesh = this.meshes.get(key);
    if (mesh === undefined) return;
    mesh.visible = opacity > 0.01;
    mesh.opacity = opacity;
  }

  /** @param lines [{ points: [[x, y, z]], colour, dashed }] */
  setWalk(lines, accent) {
    this.walk.clear();
    const paint = (colour) =>
      new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthTest: false, depthWrite: false });
    for (const { points, colour, dashed } of lines) {
      const vectors = points.map((p) => new THREE.Vector3(p[0], p[1] - 1.2, p[2]));
      if (vectors.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(vectors);
      if (dashed) {
        for (let i = 0; i <= 12; i++) {
          const bead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), paint(colour));
          bead.position.copy(curve.getPoint(i / 12));
          bead.renderOrder = 10;
          this.walk.add(bead);
        }
      } else {
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.24, 6), paint(colour));
        tube.renderOrder = 10;
        this.walk.add(tube);
      }
    }
    const rim = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), paint('#ffffff'));
    rim.renderOrder = 11;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.78, 20, 14), paint(accent));
    dot.renderOrder = 12;
    this.person = new THREE.Group();
    this.person.add(rim, dot);
    this.walk.add(this.person);
  }

  /** How far back from `centre` the camera must stand for every point to
   *  fall inside the part of the picture the controls leave free. */
  overviewFor(points, yaw, pitch) {
    const c = this.camera;
    const kept = [c.position.clone(), c.rotation.clone()];
    const box = new THREE.Box3().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
    const centre = box.getCenter(new THREE.Vector3());
    c.rotation.set(pitch, yaw, 0);
    const back = new THREE.Vector3(0, 0, 1).applyEuler(c.rotation);
    const up = new THREE.Vector3(0, 1, 0).applyEuler(c.rotation);
    // In a tall picture the button and the words stand above the line.
    const low = this.host.clientHeight < 500 ? -0.15 : -0.3;
    let best = null;
    for (let far = 6; far < 900 && best === null; far *= 1.06) {
      for (const lift of [0.12, 0.2, 0.28, 0.05]) {
        c.position.copy(centre).addScaledVector(back, far).addScaledVector(up, -lift * far * 0.6);
        c.updateMatrixWorld();
        const fits = points.every((p) => {
          const v = new THREE.Vector3(...p).project(c);
          return Math.abs(v.x) < 0.8 && v.y > low && v.y < 0.72 && v.z < 1;
        });
        if (fits) {
          best = c.position.toArray();
          break;
        }
      }
    }
    c.position.copy(kept[0]);
    c.rotation.copy(kept[1]);
    return best ?? centre.addScaledVector(back, 200).toArray();
  }

  /** @param pose { p, yaw, pitch }: the horizon is always level */
  draw({ p, yaw, pitch }, { lift, person }) {
    this.camera.position.set(...p);
    this.camera.rotation.set(pitch, yaw, 0);
    const shown = Math.min(1, Math.max(0, (lift - 0.12) * 2.5));
    this.walk.visible = shown > 0;
    if (shown > 0) {
      for (const part of this.walk.children) if (part.material) part.material.opacity = shown;
      this.person.position.set(person[0], person[1] - 1, person[2]);
      this.person.scale.setScalar(this.camera.position.distanceTo(this.person.position) * 0.014 * shown);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Whether splats are really on the screen: the first frames are empty
   *  until Spark has sorted once. */
  get settled() {
    return this.spark.activeSplats > 0 && !this.spark.sorting && !this.spark.sortDirty;
  }

  lose() {
    this.renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext();
  }

  dispose() {
    this.gone = true;
    for (const key of [...this.meshes.keys()]) this.remove(key);
    this.spark.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
