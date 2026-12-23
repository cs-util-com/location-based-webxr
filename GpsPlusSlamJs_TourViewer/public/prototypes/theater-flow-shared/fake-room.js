// A room in place of the AR view: the phone is a camera at eye height that a
// drag or the phone's own tilt turns, and that two fingers, the wheel or the
// arrow keys walk about; it can be lowered to act or to watch a small figure. Metres, radians; the phone starts looking along -Z.
import * as THREE from "three";

import { startTilt } from "../theater-rig-shared/tracks.js";
import { takeFrame } from "./fake-takes.js";
import { BENCH, HALF, lensFor, reviewSpot } from "./room-plan.js";

export { BENCH };

const WALL_M = 2.6;
/** Heights to hold the phone at, for `setEye`: `low` is a small figure's own
 *  head, `crouch` looks a little down on one on the bench. */
export const EYES = Object.freeze({ stand: 1.5, crouch: 0.8, low: 0.3 });
/** A finger that moved less than this is a tap, px. */
const TAP_PX = 10;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const benchBox = new THREE.Box3(
  new THREE.Vector3(BENCH.x - BENCH.w / 2, 0, BENCH.z - BENCH.d / 2),
  new THREE.Vector3(BENCH.x + BENCH.w / 2, BENCH.y, BENCH.z + BENCH.d / 2),
);
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** The height of the ground at (x, z): the bench's top or the floor. */
export function surfaceAt(x, z) {
  return benchBox.containsPoint(new THREE.Vector3(x, 0, z)) ? BENCH.y : 0;
}

/** Where a ray meets the ground, `{ x, y, z }`, or null outside the room. A
 *  look at the bench's side counts as its top. */
export function groundHit(ray) {
  const bench = ray.intersectBox(benchBox, new THREE.Vector3());
  if (bench) {
    // A hair inside, so that the edge itself still counts as the bench.
    const inside = (v, middle, size) => clamp(v, middle - size / 2 + 0.01, middle + size / 2 - 0.01);
    return { x: inside(bench.x, BENCH.x, BENCH.w), y: BENCH.y, z: inside(bench.z, BENCH.z, BENCH.d) };
  }
  const hit = ray.intersectPlane(floorPlane, new THREE.Vector3());
  return hit && Math.abs(hit.x) < HALF.x && Math.abs(hit.z) < HALF.z ? { x: hit.x, y: 0, z: hit.z } : null;
}

function buildRoom() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#cfd8d6");
  scene.add(new THREE.HemisphereLight("#ffffff", "#a8977c", 2.3));
  const sun = new THREE.DirectionalLight("#fff0d2", 1.5);
  sun.position.set(-3, 4, 1);
  scene.add(sun);
  const add = (geometry, colour, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  const box = (w, h, d, colour, x, y, z) => add(new THREE.BoxGeometry(w, h, d), colour, x, y + h / 2, z);
  // Floor boards, four walls, a skirting line's worth of contrast.
  for (let i = 0; i < 12; i++) {
    box(0.49, 0.02, 2 * HALF.z, i % 2 ? "#b48a5c" : "#ab8153", -HALF.x + 0.25 + i * 0.5, -0.02, 0);
  }
  box(2 * HALF.x, WALL_M, 0.1, "#e6e0d3", 0, 0, -HALF.z);
  box(2 * HALF.x, WALL_M, 0.1, "#ddd6c7", 0, 0, HALF.z);
  box(0.1, WALL_M, 2 * HALF.z, "#d9d3c6", -HALF.x, 0, 0);
  box(0.1, WALL_M, 2 * HALF.z, "#e0d9cb", HALF.x, 0, 0);
  // A window, the low wall for a small character, a table, a plant.
  box(1.5, 1.2, 0.06, "#ffffff", -1.2, 1, -HALF.z + 0.06);
  box(1.36, 1.06, 0.06, "#a9d3ea", -1.2, 1.07, -HALF.z + 0.08);
  box(BENCH.w, BENCH.y, BENCH.d, "#9a9a92", BENCH.x, 0, BENCH.z);
  box(BENCH.w - 0.04, 0.004, BENCH.d - 0.04, "#b9b8ae", BENCH.x, BENCH.y - 0.002, BENCH.z);
  box(0.8, 0.05, 1.3, "#8d6a48", -HALF.x + 0.5, 0.7, 1);
  box(0.1, 0.7, 0.1, "#6b4e33", -HALF.x + 0.5, 0, 1);
  add(new THREE.CylinderGeometry(0.2, 0.15, 0.35, 20), "#b5653f", HALF.x - 0.45, 0.175, -1);
  add(new THREE.IcosahedronGeometry(0.42, 1), "#5f8f56", HALF.x - 0.45, 0.75, -1);
  return scene;
}

function floorRing(scene, inner, outer, opacity) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity, depthWrite: false }),
  );
  ring.visible = false;
  scene.add(ring);
  return (point) => {
    ring.visible = point !== null;
    if (point) ring.position.set(point.x, (point.y ?? 0) + 0.006, point.z);
  };
}

/** Puts the room's canvas first in the body and starts drawing it. */
export function mountRoom() {
  const canvas = document.createElement("canvas");
  canvas.className = "room";
  canvas.setAttribute("aria-label", "The room through the phone. Drag to look around.");
  document.body.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 30);
  const scene = buildRoom();
  const frames = [];
  const taps = [];
  const at = { x: 0, z: 2.4, yaw: 0, pitch: -0.18, eye: EYES.stand };
  let tilt = null;
  let watched = null; // the figure looked at, until the phone is moved
  let framed = false; // whether for this screen and the others on stage

  function placeCamera() {
    at.x = clamp(at.x, 0.3 - HALF.x, HALF.x - 0.3);
    at.z = clamp(at.z, 0.3 - HALF.z, HALF.z - 0.3);
    const held = new THREE.Euler();
    if (tilt) held.setFromQuaternion(tilt.quaternion(), "YXZ");
    // Never inside the bench, however low the phone is held.
    camera.position.set(at.x, Math.max(at.eye, surfaceAt(at.x, at.z) + EYES.low), at.z);
    camera.rotation.set(clamp(at.pitch + held.x, -1.5, 1.5), at.yaw + held.y, held.z, "YXZ");
    camera.updateMatrixWorld();
  }
  function stand(frame, others) {
    Object.assign(at, reviewSpot(frame, innerWidth / innerHeight, others));
    tilt?.recentre();
  }
  /** Walks in the view's own directions. */
  function walk(forward, right) {
    watched = null;
    const { yaw } = room.phone();
    at.x += -Math.sin(yaw) * forward + Math.cos(yaw) * right;
    at.z += -Math.cos(yaw) * forward - Math.sin(yaw) * right;
  }
  function groundAt(ndcX, ndcY) {
    placeCamera();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    return groundHit(ray.ray);
  }

  const room = {
    scene,
    camera,
    canvas,
    /** Calls `run(dt)` before every picture. */
    onFrame: (run) => void frames.push(run),
    /** Calls `run(point)` for a tap on the room: `{ x, y, z }` on the
     *  floor or the bench, or null. */
    onTap: (run) => void taps.push(run),
    /** Where the phone is and looks, as a take's `place` wants it: `y` is
     *  the ground below the phone, not the phone. */
    phone() {
      placeCamera();
      return { x: at.x, y: surfaceAt(at.x, at.z), z: at.z, yaw: camera.rotation.y };
    },
    /** The floor or bench in the middle of the screen, or null. */
    groundAhead: () => groundAt(0, 0),
    /** Raises or lowers the phone, metres above the floor: one of `EYES`. */
    setEye(metres) {
      at.eye = metres;
      watched = null;
    },
    /** Shows the ring that a stage would get, or hides it with null. */
    setReticle: floorRing(scene, 0.2, 0.23, 0.9),
    /** Marks the placed stage, or hides it with null. */
    setStage: floorRing(scene, 0.96, 1, 0.55),
    /** Walks the phone to a take's `place`, to act from there. A real person
     *  walks there themselves. The height stays what `setEye` made it. */
    standAt({ x, z, yaw }, pitch = -0.11) {
      Object.assign(at, { x, z, yaw, pitch });
      tilt?.recentre();
      watched = null;
    },
    /** Goes where a figure is seen best (`reviewSpot`), low for a small one,
     *  until `setEye` raises the phone again. Takes what `takeFrame(take)`
     *  gives. The other figures the cast shows are kept out of the way; a
     *  frame without a take's `id` is seen past them all. When the screen
     *  is turned it goes to the best spot for the new shape, until the
     *  phone is moved. */
    watch(frame) {
      stand(frame, []);
      watched = frame;
      // The page may name the other figures only in its next `show`.
      framed = frame.id === undefined;
    },
    /** Turns the view as a finger's step of `dx`, `dy` px on the room does. */
    look(dx, dy) {
      at.yaw += dx * 0.005;
      at.pitch = clamp(at.pitch + dy * 0.005, -1.3, 1.3);
      watched = null;
    },
    /** Lets the phone's tilt turn the view. Rejects with a sentence for the
     *  person when the device has none; call it from a tap. */
    async useTilt() {
      const started = await startTilt();
      tilt?.stop();
      tilt = started;
    },
  };

  // ---- fingers, wheel, keys ----
  const fingers = new Map();
  let moved = 0;
  let mostFingers = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (fingers.size === 0) moved = mostFingers = 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    mostFingers = Math.max(mostFingers, fingers.size);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved += Math.hypot(dx, dy);
    if (moved < TAP_PX) return;
    if (fingers.size > 1) walk(-dy * 0.005, dx * 0.005);
    else room.look(dx, dy);
  });
  canvas.addEventListener("pointerup", (e) => {
    const tapped = fingers.delete(e.pointerId) && mostFingers === 1 && moved < TAP_PX;
    if (!tapped) return;
    const point = groundAt((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    for (const run of taps) run(point);
  });
  canvas.addEventListener("pointercancel", (e) => fingers.delete(e.pointerId));
  canvas.addEventListener("wheel", (e) => walk(-e.deltaY * 0.002, 0), { passive: true });
  const KEYS = { ArrowUp: [0.15, 0], ArrowDown: [-0.15, 0], ArrowLeft: [0, -0.15], ArrowRight: [0, 0.15] };
  addEventListener("keydown", (e) => {
    // Arrow keys on a slider or in a list belong to that control.
    if (KEYS[e.key] && e.target === document.body) walk(...KEYS[e.key]);
  });

  let last = performance.now();
  let drawn = "";
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    // A tab that slept comes back without a jump.
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const size = `${innerWidth}x${innerHeight}`;
    if (size !== drawn) {
      drawn = size;
      renderer.setSize(innerWidth, innerHeight, false);
      camera.aspect = innerWidth / innerHeight;
      camera.fov = lensFor(camera.aspect);
      camera.updateProjectionMatrix();
      framed = false;
    }
    placeCamera();
    for (const run of frames) run(dt);
    if (watched && !framed) {
      const { id } = watched;
      const others = id === undefined ? [] : (scene.userData.takes ?? []).filter((take) => take.id !== id);
      stand(watched, others.map(takeFrame));
      framed = true;
      placeCamera();
    }
    renderer.render(scene, camera);
  });
  return room;
}
