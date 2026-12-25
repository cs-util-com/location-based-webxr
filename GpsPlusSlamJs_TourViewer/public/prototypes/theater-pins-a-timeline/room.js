// The drawn room, the camera in it, and what a finger on it means. It moves
// no figure itself: it says who is dragged where, turned or sized.
import * as THREE from "three";

import { addTwist, distancePx, twistPastDeadZone } from "../ar-move-1/gesture-math.js";
import { createFigure } from "./figures.js";
import { FIGURES } from "./performance.js";
import { FLOOR, TOPS, landingOf } from "./set.js";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** Air around the small figure that still counts as the figure, px. */
const GRAB_PX = 20;
/** Two fingers around this place mean the figure, further off the camera, px. */
const PINCH_NEAR_PX = 120;
const TWIST_DEAD_RAD = 0.12;
const LENS_DEG = 50;
/** What the camera shows at the start: the middle, and how much of it. */
const VIEW = Object.freeze({ x: 0.08, y: 0.6, z: 0, wide: 2.95, tall: 2.4 });
const DOTS = 220;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function buildSet() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#2a1c22");
  scene.fog = new THREE.Fog("#2a1c22", 9, 16);
  scene.add(new THREE.HemisphereLight("#ffe9cf", "#5b3a33", 1.7));
  const lamp = new THREE.DirectionalLight("#ffd9a0", 2.4);
  lamp.position.set(-2.2, 4.5, 3);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  Object.assign(lamp.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5 });
  lamp.shadow.radius = 5;
  scene.add(lamp);
  const add = (geometry, colour, x, y, z, parent = scene) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, colour, x, y, z) => add(new THREE.BoxGeometry(w, h, d), colour, x, y + h / 2, z);
  // Boards, a round rug, a panelled wall behind and a curtain on each side.
  const backZ = FLOOR.z - FLOOR.d / 2;
  for (let i = 0; i < 26; i++) box(0.39, 0.04, 5.4, i % 2 ? "#8d5c39" : "#855433", -5 + i * 0.4, -0.04, 0.3);
  add(new THREE.CylinderGeometry(1.75, 1.75, 0.008, 64), "#7c2f38", 0.1, 0.001, 0.05);
  add(new THREE.CylinderGeometry(1.6, 1.6, 0.008, 64), "#d9b27a", 0.1, 0.003, 0.05);
  add(new THREE.CylinderGeometry(1.53, 1.53, 0.008, 64), "#93404a", 0.1, 0.005, 0.05);
  box(10.4, 3.2, 0.1, "#b98466", 0, 0, backZ - 0.1);
  box(10.4, 0.95, 0.06, "#6d3b34", 0, 0, backZ - 0.04);
  box(10.4, 0.05, 0.1, "#8d5148", 0, 0.95, backZ - 0.03);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      add(new THREE.CylinderGeometry(0.11, 0.13, 3.2, 12), i % 2 ? "#8e2437" : "#a12c41", s * 2.55 - s * 0.17 * i, 1.6, backZ + 0.12 - 0.05 * (i % 2));
    }
  }
  // A picture and a lamp on the wall, so that turning the view is seen.
  box(0.62, 0.78, 0.04, "#d8a84a", -0.6, 1.35, backZ);
  box(0.5, 0.66, 0.05, "#44607a", -0.6, 1.41, backZ);
  const [table, chair, sofa] = TOPS;
  const leg = (x, z, h, colour, r = 0.028) => add(new THREE.CylinderGeometry(r, r * 0.7, h, 12), colour, x, h / 2, z);
  const legs = (top, h, colour) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(top.x + sx * (top.w / 2 - 0.07), top.z + sz * (top.d / 2 - 0.07), h, colour);
  };
  box(table.w, 0.05, table.d, "#c08a55", table.x, table.y - 0.05, table.z);
  box(table.w - 0.12, 0.07, table.d - 0.12, "#9a6a3e", table.x, table.y - 0.12, table.z);
  legs(table, table.y - 0.05, "#8a5b34");
  // The chair looks at the table: its back is on the far side.
  box(chair.w, 0.07, chair.d, "#4d7f78", chair.x, chair.y - 0.07, chair.z);
  legs(chair, chair.y - 0.07, "#5d3b25");
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 10), "#5d3b25", chair.x + chair.w / 2 - 0.02, chair.y + 0.25, chair.z + s * 0.19);
  box(0.035, 0.22, 0.42, "#5d3b25", chair.x + chair.w / 2 - 0.02, chair.y + 0.28, chair.z);
  box(sofa.w, sofa.y - 0.06, sofa.d, "#7f5a86", sofa.x, 0.06, sofa.z);
  box(sofa.w, 0.42, 0.2, "#8d6795", sofa.x, sofa.y, sofa.z - sofa.d / 2 + 0.02);
  for (const s of [-1, 1]) box(0.2, 0.62, sofa.d, "#8d6795", sofa.x + s * (sofa.w / 2 + 0.08), 0.06, sofa.z);
  return scene;
}

const flat = (inner, outer, colour, opacity = 1) => {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false }),
  );
  ring.renderOrder = 2;
  return ring;
};

/** A way as dots, equally far apart in time: where they crowd, it stands. */
function dotted(scene, colour, opacity, sizeM) {
  const dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(sizeM, 8, 6),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity }),
    DOTS,
  );
  dots.frustumCulled = false;
  scene.add(dots);
  const at = new THREE.Matrix4();
  return (points) => {
    dots.count = Math.min(DOTS, points.length);
    for (let i = 0; i < dots.count; i++) dots.setMatrixAt(i, at.makeTranslation(points[i].x, points[i].y + 0.02, points[i].z));
    dots.instanceMatrix.needsUpdate = true;
  };
}

/**
 * @param {{ tap(who: string | null), grab(who), drag(point), drop(),
 *   pinch(), size(factor: number, turn: number), pinched(), canPinch(): string | null,
 *   selected(): string }} on what fingers mean; `canPinch` names the figure
 *   that two fingers may size and turn now
 */
export function mountRoom(on) {
  const canvas = document.createElement("canvas");
  canvas.className = "room";
  canvas.setAttribute("aria-label", "The stage. Drag a figure to move it, drag beside it to look around.");
  document.body.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = buildSet();
  const camera = new THREE.PerspectiveCamera(LENS_DEG, 1, 0.1, 30);
  const view = { turn: 0.16, down: 0.44, near: 1 };
  let covered = 0; // px at the bottom that controls cover

  const cast = Object.fromEntries(Object.keys(FIGURES).map((who) => [who, createFigure(who)]));
  for (const { object3d } of Object.values(cast)) scene.add(object3d);
  const shown = {};

  // Under the figure at hand: gold on a pin, white where none is yet.
  const ring = flat(0.15, 0.175, "#ffffff");
  const wideRing = flat(0.21, 0.222, "#ffffff", 0.6);
  scene.add(ring, wideRing);
  const drawWay = dotted(scene, "#ffd98a", 0.95, 0.011);
  const drawActed = dotted(scene, "#ffffff", 0.35, 0.007);
  const marks = [];

  function aim() {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h, false);
    const free = Math.max(120, h - covered);
    const tan = Math.tan((LENS_DEG / 2) * (Math.PI / 180));
    const away = Math.max(VIEW.wide / (w / h), (VIEW.tall * h) / free) / (2 * tan);
    const far = away * view.near;
    camera.aspect = w / h;
    camera.position.set(
      VIEW.x + far * Math.sin(view.turn) * Math.cos(view.down),
      VIEW.y + far * Math.sin(view.down),
      VIEW.z + far * Math.cos(view.turn) * Math.cos(view.down),
    );
    camera.lookAt(VIEW.x, VIEW.y, VIEW.z);
    // The middle of the picture is the middle of what the controls leave.
    camera.setViewOffset(w, h, 0, covered / 2, w, h);
    camera.updateMatrixWorld();
  }

  const spot = new THREE.Vector3();
  /** Where a point is on the screen, px. */
  function onScreen(x, y, z) {
    spot.set(x, y, z).project(camera);
    return { x: ((spot.x + 1) / 2) * innerWidth, y: ((1 - spot.y) / 2) * innerHeight };
  }
  /** The part of the screen a figure takes: its feet, its top, half its width. */
  function frameOf(who) {
    const at = shown[who];
    const { sizeM } = FIGURES[who];
    const feet = onScreen(at.x, at.y + at.rise, at.z);
    const top = onScreen(at.x, at.y + at.rise + sizeM * at.size, at.z);
    const tall = feet.y - top.y;
    return { feet, top, half: tall * (who === "squirrel" ? 0.42 : 0.2) };
  }
  function pick(x, y) {
    // The small one first: it is the one that is hard to hit.
    return (
      ["squirrel", "king"].find((who) => {
        const { feet, top, half } = frameOf(who);
        const air = who === "squirrel" ? GRAB_PX : 0;
        return Math.abs(x - feet.x) < half + air && y > top.y - air && y < feet.y + air;
      }) ?? null
    );
  }
  const ray = new THREE.Raycaster();
  function landingAt(x, y) {
    ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
    return landingOf(ray.ray.origin, ray.ray.direction);
  }

  // ---- fingers ----
  const fingers = new Map();
  let act = null;
  const pair = () => [...fingers.values()];
  const endAct = () => {
    if (act?.kind === "move") on.drop();
    if (act?.kind === "pinch") on.pinched();
    act = null;
  };
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) {
      act = { kind: "press", who: pick(e.clientX, e.clientY), x: e.clientX, y: e.clientY };
    } else if (fingers.size === 2) {
      const first = act;
      endAct();
      const [a, b] = pair();
      const who = on.canPinch();
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const f = who && frameOf(who);
      const isNear = f && distancePx(middle, { x: f.feet.x, y: (f.feet.y + f.top.y) / 2 }) < Math.max(PINCH_NEAR_PX, f.feet.y - f.top.y);
      act = { kind: isNear || (who && first?.who === who) ? "pinch" : "zoom", a, b, apart: distancePx(a, b), twist: 0, near: view.near };
      if (act.kind === "pinch") on.pinch();
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last || !act) return;
    const now = { x: e.clientX, y: e.clientY };
    fingers.set(e.pointerId, now);
    if (fingers.size >= 2) {
      const [a, b] = pair();
      const factor = distancePx(a, b) / Math.max(1, act.apart);
      if (act.kind === "zoom") view.near = clamp(act.near / factor, 0.45, 1.5);
      if (act.kind === "pinch") {
        act.twist = addTwist(act.twist, act.a, act.b, a, b);
        on.size(factor, -twistPastDeadZone(act.twist, TWIST_DEAD_RAD));
      }
      Object.assign(act, { a, b });
      return;
    }
    if (act.kind === "press" && Math.hypot(now.x - act.x, now.y - act.y) >= TAP_PX) {
      if (act.who) {
        // The feet stay where they are under the finger, so nothing jumps.
        on.grab(act.who);
        const { feet } = frameOf(act.who);
        act = { ...act, kind: "move", dx: feet.x - act.x, dy: feet.y - act.y };
      } else act = { kind: "orbit" };
    }
    if (act.kind === "orbit") {
      view.turn = clamp(view.turn - (now.x - last.x) * 0.006, -1.2, 1.2);
      view.down = clamp(view.down + (now.y - last.y) * 0.005, 0.12, 1.25);
    }
    if (act.kind === "move") {
      const at = landingAt(now.x + act.dx, now.y + act.dy);
      if (at) on.drag(at);
    }
  });
  const up = (e, isTap) => {
    if (!fingers.delete(e.pointerId) || !act) return;
    if (act.kind === "press" && isTap) on.tap(act.who);
    endAct();
  };
  canvas.addEventListener("pointerup", (e) => up(e, true));
  canvas.addEventListener("pointercancel", (e) => up(e, false));
  canvas.addEventListener(
    "wheel",
    (e) => {
      const who = on.canPinch();
      if (who && pick(e.clientX, e.clientY) === who) {
        on.pinch();
        const step = -(e.deltaY || e.deltaX) * 0.001;
        if (e.shiftKey) on.size(1, step * 2);
        else on.size(Math.exp(step), 0);
        on.pinched();
      } else view.near = clamp(view.near * Math.exp(e.deltaY * 0.001), 0.45, 1.5);
    },
    { passive: true },
  );

  return {
    camera,
    canvas,
    headY: (who) => cast[who].headY,
    /** Where a figure is on the screen now, for what is laid over it. */
    frameOf,
    /** The controls' height at the bottom, px. */
    setCovered: (px) => void (covered = px),
    showFigure(who, figure, level, dt) {
      shown[who] = figure;
      cast[who].update(figure, level, dt, camera.position);
    },
    /** The ring under the figure at hand: "pin", "free", "ask" (tap this one) or null. */
    showRing(who, look, pulse) {
      ring.visible = look !== null;
      wideRing.visible = look === "free" || look === "ask";
      if (!look) return;
      const at = shown[who];
      const wide = who === "king" ? 2.1 : 1;
      ring.material.color.set(look === "free" ? "#ffffff" : "#ffc13d");
      ring.position.set(at.x, at.y + 0.012, at.z);
      ring.scale.setScalar(wide * at.size);
      wideRing.position.copy(ring.position);
      wideRing.scale.setScalar(wide * at.size * (1 + 0.16 * pulse));
      wideRing.material.opacity = 0.7 * (1 - pulse);
    },
    /** The way as dots, how it was acted, and where the pins put it. */
    showWay(way, acted, pins) {
      drawWay(way);
      drawActed(acted);
      while (marks.length < pins.length) {
        const mark = flat(0, 0.042, "#ffc13d");
        mark.add(flat(0.042, 0.054, "#3a2410"));
        scene.add(mark);
        marks.push(mark);
      }
      marks.forEach((mark, i) => {
        mark.visible = i < pins.length;
        if (mark.visible) mark.position.set(pins[i].x, pins[i].y + 0.014, pins[i].z);
      });
    },
    draw(run) {
      let last = performance.now();
      renderer.setAnimationLoop(() => {
        const now = performance.now();
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        aim();
        run(dt);
        renderer.render(scene, camera);
      });
    },
    lookFromFront: () => void Object.assign(view, { turn: 0.16, down: 0.44, near: 1 }),
  };
}
