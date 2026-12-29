// The view: the drawn photo, then the garden as soft blobs that get finer. A
// round of light goes once about the garden for each finer level; what it has
// passed is sharper. Only variant c lets the light be seen.
import * as THREE from "three";
import { CENTRE, colourOf, drawPhoto, LEVELS, makeBlobs, SKY } from "./garden.js";

const WIDTH = 768; // texels in a row, three to a blob
const VERTEX = `
  uniform highp sampler2D uData;
  uniform float uFront, uGlow;
  attribute float aBlob;
  varying vec2 vAt; varying vec3 vColour; varying float vAlpha, vHard;
  vec4 texel(int i) { return texelFetch(uData, ivec2(i % ${WIDTH}, i / ${WIDTH}), 0); }
  void main() {
    int i = int(aBlob) * 3;
    vec4 a = texel(i), b = texel(i + 1), c = texel(i + 2);
    float level = b.w;
    float gone = max(0.0, uFront - c.w);
    float reached = min(floor(gone) + smoothstep(0.0, 0.14, fract(gone)), ${LEVELS.length - 1}.0);
    float comes = level < 0.5 ? 1.0 : smoothstep(level - 1.0, level - 0.45, reached);
    float goes = 1.0 - smoothstep(level + 0.45, level + 1.0, reached);
    vAlpha = comes * goes;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 n = b.xyz;
    vec3 s = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
    vec3 t = cross(n, s);
    // The same way round as the screen, or the mix of both would cancel out.
    s *= dot(s, right) < 0.0 ? -1.0 : 1.0;
    t *= dot(t, up) < 0.0 ? -1.0 : 1.0;
    float flatness = smoothstep(0.5, 3.0, level) * 0.9;
    vec3 at = a.xyz + (mix(right, s, flatness) * position.x + mix(up, t, flatness) * position.y) * a.w * 2.0;
    vAt = position.xy * 2.0;
    vHard = level / ${LEVELS.length - 1}.0;
    float near = fract(gone);
    float beam = gone > 0.0 ? exp(-near * 11.0) : 0.0;
    vColour = c.rgb + uGlow * beam * (vec3(0.5, 0.31, 0.06) + c.rgb * 0.7);
    gl_Position = vAlpha < 0.01 ? vec4(2, 2, 2, 1) : projectionMatrix * viewMatrix * vec4(at, 1.0);
  }`;
const FRAGMENT = `
  varying vec2 vAt; varying vec3 vColour; varying float vAlpha, vHard;
  void main() {
    float r = dot(vAt, vAt);
    if (r > 4.0) discard;
    float soft = exp(-r * 1.3);
    float hard = exp(-r * r * 0.9);
    gl_FragColor = vec4(vColour, mix(soft * 0.8, hard, vHard) * vAlpha);
  }`;

const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;

/** `onTurn(true/false)` while a finger turns the view, `onTap()` for a tap. */
export function createScene(host, { onTurn, onTap }) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const photo = document.createElement("canvas");
  photo.className = "photo";
  host.append(renderer.domElement, photo);

  const blobs = makeBlobs();
  const data = new Float32Array(WIDTH * 4 * Math.ceil((blobs.length * 3) / WIDTH));
  const texture = new THREE.DataTexture(data, WIDTH, data.length / 4 / WIDTH, THREE.RGBAFormat, THREE.FloatType);
  blobs.forEach((b, i) => {
    data.set([...b.p, b.size, ...b.n, b.level, 0, 0, 0, b.turn], i * 12);
  });
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const order = new THREE.InstancedBufferAttribute(new Float32Array(blobs.length), 1).setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute("aBlob", order);
  const material = new THREE.ShaderMaterial({
    ...{ vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide },
    uniforms: { uData: { value: texture }, uFront: { value: 0 }, uGlow: { value: 0 } },
  });
  const mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 80);

  const state = { night: false, showsPhoto: true, inset: { right: 0, bottom: 0 }, dirty: true };
  const view = { yaw: 0.1, pitch: 0.09, far: 6.6, spin: 0 };

  function place() {
    const cp = Math.cos(view.pitch);
    camera.position.set(
      CENTRE[0] + Math.sin(view.yaw) * cp * view.far,
      1.15 + Math.sin(view.pitch) * view.far,
      CENTRE[2] + Math.cos(view.yaw) * cp * view.far,
    );
    camera.lookAt(CENTRE[0], 1.15, CENTRE[2]);
    camera.updateMatrixWorld();
    state.dirty = true;
  }

  // Back to front, by counting: quick enough to do while a finger turns the view.
  const BINS = 4096;
  const key = new Uint16Array(blobs.length);
  const bins = new Uint32Array(BINS + 1);
  function sort() {
    const e = camera.matrixWorldInverse.elements;
    const front = material.uniforms.uFront.value;
    bins.fill(0);
    let shown = 0;
    for (let i = 0, at = 0; i < blobs.length; i++, at += 12) {
      const gone = Math.max(0, front - data[at + 11]);
      const level = data[at + 7];
      if (level > gone + 1 || level < Math.min(LEVELS.length - 1, Math.floor(gone)) - 0.5) {
        key[i] = 65535;
        continue;
      }
      const depth = -(e[2] * data[at] + e[6] * data[at + 1] + e[10] * data[at + 2] + e[14]);
      const bin = Math.min(BINS - 1, Math.max(0, Math.floor((1 - depth / 24) * BINS)));
      key[i] = bin;
      bins[bin + 1]++;
      shown++;
    }
    for (let i = 0; i < BINS; i++) bins[i + 1] += bins[i];
    for (let i = 0; i < blobs.length; i++) if (key[i] !== 65535) order.array[bins[key[i]]++] = i;
    order.needsUpdate = true;
    quad.instanceCount = shown;
  }

  let drawnFor = "";
  function takePhoto() {
    const [w, h] = [host.clientWidth, host.clientHeight];
    const wanted = [w, h, state.night, state.inset.right, state.inset.bottom].join();
    if (!state.showsPhoto || drawnFor === wanted || w * h === 0) return;
    drawnFor = wanted;
    const k = Math.min(1.4, Math.sqrt(330000 / (w * h)));
    photo.width = Math.round(w * k);
    photo.height = Math.round(h * k);
    const corner = (x, y) => new THREE.Vector3(x, y, 0.9).unproject(camera).toArray();
    drawPhoto(photo, camera.position.toArray(), corner, state.night);
    for (const copy of host.querySelectorAll(".ghost")) {
      copy.width = photo.width;
      copy.height = photo.height;
      copy.getContext("2d").drawImage(photo, 0, 0);
    }
  }

  function fit() {
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (w * h === 0) return;
    const { right, bottom } = state.inset;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w < h ? 66 : 50;
    // What lies under a panel is not the middle of the picture.
    camera.setViewOffset(w, h, right / 2, bottom / 2, w, h);
    place();
    if (drawnFor !== "") takePhoto();
  }
  new ResizeObserver(fit).observe(host);

  function setNight(night) {
    state.night = night;
    blobs.forEach((b, i) => data.set(colourOf(b, night), i * 12 + 8));
    texture.needsUpdate = true;
    const sky = night ? SKY.night : SKY.day;
    host.style.background = `linear-gradient(${css(sky.high)}, ${css(sky.low)} 50%)`;
    state.dirty = true;
    takePhoto();
  }

  // One finger turns, two come closer, a short touch is a tap.
  const fingers = new Map();
  let began = null;
  let movedAt = 0;
  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const turnBy = (dx, dy) => {
    view.yaw -= dx * 0.0055;
    view.pitch = Math.min(1.1, Math.max(0.02, view.pitch + dy * 0.004));
    place();
  };
  const zoomBy = (k) => {
    view.far = Math.min(9, Math.max(2.6, view.far * k));
    place();
  };
  host.addEventListener("pointerdown", (e) => {
    host.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) began = { x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
    else began.moved = true;
    view.spin = 0;
  });
  host.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const gap = fingers.size === 2 ? apart() : 0;
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!began.moved && Math.hypot(e.clientX - began.x, e.clientY - began.y) < 9) return;
    began.moved = true;
    if (state.showsPhoto) return;
    onTurn(true);
    if (fingers.size === 2) zoomBy(gap / Math.max(1, apart()));
    else {
      turnBy(dx, dy);
      view.spin = dx;
      movedAt = performance.now();
    }
  });
  const up = (e) => {
    if (!fingers.delete(e.pointerId) || fingers.size > 0) return;
    if (performance.now() - movedAt > 80) view.spin = 0; // held still, then let go
    onTurn(false);
    if (e.type === "pointerup" && !began.moved && performance.now() - began.at < 500) onTap();
  };
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", up);
  let wheelRest = 0;
  host.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (state.showsPhoto) return;
      onTurn(true);
      clearTimeout(wheelRest);
      wheelRest = setTimeout(() => onTurn(false), 300);
      zoomBy(Math.exp(e.deltaY * 0.001));
    },
    { passive: false },
  );

  fit();
  setNight(false);
  let sortedAt = 0;
  let stale = true; // the run went on since the blobs were last put in order
  return {
    setNight,
    setInset(right, bottom) {
      if (state.inset.right === right && state.inset.bottom === bottom) return;
      state.inset = { right, bottom };
      fit();
    },
    showPhoto(yes) {
      if (state.showsPhoto === yes) return;
      state.showsPhoto = yes;
      photo.classList.toggle("away", !yes);
      if (yes) {
        Object.assign(view, { yaw: 0.1, pitch: 0.09, far: 6.6, spin: 0 });
        place();
        takePhoto();
      }
    },
    /** `sharp` 0 to 1; `glow` 0 to 1 lets the light of the round be seen. */
    draw(sharp, glow, now) {
      const front = sharp * (LEVELS.length - 1 + 0.15);
      const u = material.uniforms;
      if (fingers.size === 0 && Math.abs(view.spin) > 0.05) {
        view.spin *= 0.85;
        turnBy(view.spin, 0);
      }
      if (u.uFront.value !== front) stale = true;
      if (!stale && u.uGlow.value === glow && !state.dirty) return;
      u.uFront.value = front;
      u.uGlow.value = glow;
      if (state.dirty || now - sortedAt > 180) {
        sort();
        sortedAt = now;
        stale = false;
      }
      state.dirty = false;
      renderer.render(scene, camera);
    },
  };
}
