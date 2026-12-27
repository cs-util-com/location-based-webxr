// The way of the squirrel, drawn into the room: a soft ribbon with paw prints
// where it walks, a pool of light where it stands, beads where it hops.
import * as THREE from "three";

const GOLD = "#f3be4a";
/** Above the ground, so that it does not flicker into it. */
const LIFT_M = 0.012;
const RIBBON_M = 0.075;
const PAW_STEP_M = 0.085;

const glow = (opacity, extra) =>
  new THREE.MeshBasicMaterial({
    color: GOLD,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...extra,
  });

function pawPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d");
  c.fillStyle = "#fff";
  // Two small feet, toes towards the way ahead (the picture's top).
  for (const [x, y] of [[20, 40], [46, 26]]) {
    c.beginPath();
    c.ellipse(x, y, 8, 11, 0, 0, 7);
    for (const toe of [-7, 0, 7]) c.ellipse(x + toe, y - 15 + Math.abs(toe) / 3, 3.4, 5, 0, 0, 7);
    c.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

/** @returns the drawing; `draw(runs)` takes `pathOf(...).runs`, `acted(points)`
 *  shows the recording's own way as a pale dotted line, or hides it */
export function createTrail(scene) {
  const made = new THREE.Group();
  const old = new THREE.Group();
  scene.add(made, old);
  const ribbonLook = glow(0.42);
  const poolLook = glow(0.34);
  const rimLook = glow(0.9);
  const beadLook = glow(0.95);
  const pawLook = glow(0.95, { map: pawPicture(), color: "#fff0c8" });
  const oldLook = new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.42, depthWrite: false });
  const pool = new THREE.CircleGeometry(0.115, 40).rotateX(-Math.PI / 2);
  const rim = new THREE.RingGeometry(0.115, 0.123, 48).rotateX(-Math.PI / 2);
  const paw = new THREE.PlaneGeometry(0.075, 0.075).rotateX(-Math.PI / 2);
  const bead = new THREE.SphereGeometry(0.0115, 10, 8);
  const oldDot = new THREE.CircleGeometry(0.009, 10).rotateX(-Math.PI / 2);
  const shared = new Set([pool, rim, paw, bead, oldDot]);

  const clear = (group) => {
    for (const mesh of group.children) if (!shared.has(mesh.geometry)) mesh.geometry.dispose();
    group.clear();
  };
  const put = (group, geometry, look, { x, y, z }, yaw = 0) => {
    const mesh = new THREE.Mesh(geometry, look);
    mesh.position.set(x, y + LIFT_M, z);
    mesh.rotation.y = yaw;
    group.add(mesh);
  };
  /** Calls `visit(point, yaw)` every `stepM` along `points`. */
  function along(points, stepM, visit) {
    let left = stepM / 2;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const way = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      let at = left;
      for (; at < way; at += stepM) {
        const k = at / way;
        const spot = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
        visit(spot, Math.atan2(a.x - b.x, a.z - b.z));
      }
      left = at - way;
    }
  }
  function ribbon(points) {
    const corners = [];
    const faces = [];
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [sx, sz] = [((b.z - a.z) / long) * (RIBBON_M / 2), (-(b.x - a.x) / long) * (RIBBON_M / 2)];
      corners.push(p.x + sx, p.y + LIFT_M, p.z + sz, p.x - sx, p.y + LIFT_M, p.z - sz);
      if (i > 0) faces.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    geometry.setIndex(faces);
    made.add(new THREE.Mesh(geometry, ribbonLook));
  }

  return {
    draw(runs) {
      clear(made);
      for (const { kind, points } of runs) {
        if (kind === "stand") {
          put(made, pool, poolLook, points[0]);
          put(made, rim, rimLook, points[0]);
        } else if (kind === "walk") {
          ribbon(points);
          along(points, PAW_STEP_M, (spot, yaw) => put(made, paw, pawLook, spot, yaw));
        } else {
          along(points, 0.052, (spot) => put(made, bead, beadLook, spot));
        }
      }
    },
    acted(points) {
      clear(old);
      if (points) along(points, 0.045, (spot) => put(old, oldDot, oldLook, spot));
    },
  };
}

/** A ring and a wedge on the ground: which figure is held, and its front. */
export function createMark(scene) {
  const group = new THREE.Group();
  const look = glow(1, { depthTest: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.165, 0.182, 56).rotateX(-Math.PI / 2), look);
  const nose = new THREE.Mesh(new THREE.CircleGeometry(0.042, 3, Math.PI / 2).rotateX(-Math.PI / 2), look);
  nose.position.z = -0.215;
  group.add(ring, nose);
  group.renderOrder = 1;
  scene.add(group);
  return {
    show(pose, pinned, pulse) {
      group.visible = pose !== null;
      if (!pose) return;
      group.position.set(pose.x, pose.y + LIFT_M, pose.z);
      group.rotation.y = pose.yaw;
      group.scale.setScalar(pose.size * (1 + 0.5 * pulse));
      look.color.set(pinned ? GOLD : "#fff6e0");
      look.opacity = (pinned ? 1 : 0.75) * (1 - 0.4 * pulse);
    },
  };
}
