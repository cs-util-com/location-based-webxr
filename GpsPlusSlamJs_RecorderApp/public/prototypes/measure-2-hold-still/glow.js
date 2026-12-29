// The light in the room: a dial around the spot, the places on the floor and
// the views that were taken. The dial turns while the person walks, so an empty
// field comes to the mark at its front: that is where the next view belongs.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

import { distance, plus, sub, toRad, unit } from '../measure-shared/vec.js';
import { PLACE_DEG, PLACES_PER_SIDE } from './hold.js';

export const LIGHT = '#ccff4a';
export const INK = '#0c1410';
const WARN = '#ff8a70';
const COUNT = 2 * PLACES_PER_SIDE + 1;
const DIAL_PX = 96;
/** The dial leans towards the eye, or it would be a line at eye height. */
const LEAN = toRad(42);
const MOST_VIEWS = 6;

export function createGlow(scene) {
  const group = new THREE.Group();
  const lines = new THREE.Group();
  const dial = new THREE.Group();
  dial.matrixAutoUpdate = false;
  group.add(dial);
  scene.add(group, lines);

  const petals = Array.from({ length: COUNT }, () => {
    const turn = new THREE.Group();
    const back = flat(petalShape(0.79, 1.05, PLACE_DEG - 2), INK, 10);
    const light = flat(petalShape(0.83, 1.01, PLACE_DEG - 5), LIGHT, 11);
    turn.add(back, light);
    dial.add(turn);
    return { turn, back, light };
  });
  const front = new THREE.Group();
  front.add(
    flat(arrowShape(1.09, 0.17), INK, 10),
    flat(arrowShape(1.125, 0.1), '#ffffff', 11)
  );
  dial.add(front);

  const discs = { used: discTexture(true), free: discTexture(false) };
  const pad = () => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.62),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 5;
    group.add(mesh);
    return mesh;
  };
  const pads = Array.from({ length: COUNT }, pad);
  const stoodAt = Array.from({ length: MOST_VIEWS }, pad);
  const columnMap = columnTexture();
  const columns = [0, 1].map(() => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 1.7),
      new THREE.MeshBasicMaterial({
        map: columnMap,
        color: LIGHT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    mesh.renderOrder = 6;
    group.add(mesh);
    return mesh;
  });
  let beams = [];

  function placeDial(spot, camera, { width, height }) {
    const eye = camera.position.toArray();
    const v = new THREE.Vector3(...unit(sub(eye, spot)));
    const right = new THREE.Vector3(0, 1, 0).cross(v);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize();
    const up = v.clone().cross(right);
    const near = v
      .clone()
      .multiplyScalar(Math.cos(LEAN))
      .addScaledVector(up, -Math.sin(LEAN));
    const px = Math.min(DIAL_PX, width * 0.27, height * 0.2);
    const perPixel = 2 / (height * camera.projectionMatrix.elements[5]);
    const scale = px * perPixel * distance(eye, spot);
    dial.matrix
      .makeBasis(right, near, right.clone().cross(near))
      .scale(new THREE.Vector3(scale, scale, scale))
      .setPosition(...spot);
    dial.matrixWorldNeedsUpdate = true;
  }

  return {
    /** The dark edge of the measured lines, one chosen line and the views. */
    showLines({ measurements, active, open }, chosen) {
      for (const thing of lines.children) {
        thing.geometry.dispose();
        thing.material.dispose();
      }
      lines.clear();
      const segments = measurements.flatMap((m) => m.segments);
      const add = (pairs, color, px, order, opacity = 1) => {
        if (!pairs.length) return null;
        const line = makeLines(pairs, color, px, order, opacity);
        lines.add(line);
        return line;
      };
      add(
        segments.map((s) => [s.from, s.to]),
        INK,
        8,
        1.5,
        0.7
      );
      if (chosen) add([[chosen.from, chosen.to]], LIGHT, 7, 2.5);
      beams = [];
      const point = open?.quality.point;
      if (!point) return;
      const last = open.isRetake ? null : active?.points.at(-1)?.position;
      if (last) add([[last, point]], '#ffffff', 2, 2, 0.8);
      open.rays.forEach((ray, i) => {
        const isBad = i === open.quality.badRay;
        const way = sub(ray.origin, point);
        const pair = [point, plus(point, way, 0.55)];
        const line = add([pair], isBad ? WARN : LIGHT, 3, 3, 0.75);
        beams.push({ line, origin: ray.origin });
      });
    },
    /** `guide` is `{ spot, places, next, rays, floorY }`, or null for none. */
    update(camera, screen, guide, timeMs) {
      group.visible = Boolean(guide);
      const eye = camera.position.toArray();
      // A view seen from where it was taken would lie over its own target.
      for (const { line, origin } of beams) {
        line.visible = distance(origin, eye) > 0.3;
      }
      if (!guide) return;
      const { spot, places, next, rays, floorY } = guide;
      const pulse = 0.5 + 0.5 * Math.sin(timeMs / 260);
      placeDial(spot, camera, screen);
      places.forEach((place, i) => {
        const isNext = next.includes(place);
        const { turn, back, light } = petals[i];
        turn.rotation.z = -toRad(place.fromMeDeg);
        light.material.color.set(place.isUsed ? LIGHT : '#ffffff');
        light.material.opacity = place.isUsed
          ? 1
          : isNext
            ? 0.45 + 0.55 * pulse
            : 0.22;
        back.material.opacity = place.isUsed || isNext ? 0.75 : 0.3;
        const [x, , z] = place.position;
        pads[i].position.set(x, floorY + 0.012, z);
        pads[i].visible = !place.isUsed;
        pads[i].material.map = discs.free;
        pads[i].material.opacity = isNext ? 0.7 + 0.3 * pulse : 0.55;
      });
      stoodAt.forEach((mesh, i) => {
        mesh.visible = i < rays.length;
        if (!mesh.visible) return;
        mesh.material.map = discs.used;
        mesh.position.set(rays[i].origin[0], floorY + 0.014, rays[i].origin[2]);
      });
      columns.forEach((mesh, i) => {
        mesh.visible = i < next.length;
        if (!mesh.visible) return;
        const [x, , z] = next[i].position;
        mesh.position.set(x, floorY + 0.86, z);
        mesh.rotation.y = Math.atan2(eye[0] - x, eye[2] - z);
        // Standing inside of the light must not dim the picture.
        const wayM = Math.hypot(x - eye[0], z - eye[2]);
        mesh.material.opacity =
          (0.6 + 0.3 * pulse) * THREE.MathUtils.clamp(wayM - 0.35, 0, 1);
      });
    },
  };
}

/** Where a place is on the screen: `{ x, y, isInView, angle }` in pixels. */
export function toScreen(position, camera, { width, height }) {
  const p = new THREE.Vector3(...position).applyMatrix4(
    camera.matrixWorldInverse
  );
  const isAhead = p.z < -0.05;
  const angle = Math.atan2(-p.y, p.x);
  p.applyMatrix4(camera.projectionMatrix);
  const [x, y] = [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
  const isInView = isAhead && x > 0 && x < width && y > 0 && y < height;
  return { x, y, isAhead, isInView, angle };
}

function flat(geometry, color, order) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
}

/** A piece of a ring, its middle on +y. */
const petalShape = (inner, outer, widthDeg) =>
  new THREE.RingGeometry(
    inner,
    outer,
    12,
    1,
    Math.PI / 2 - toRad(widthDeg / 2),
    toRad(widthDeg)
  );
function arrowShape(tip, size) {
  const shape = new THREE.Shape();
  shape.moveTo(0, tip);
  shape.lineTo(-size * 0.8, tip + size * 1.3);
  shape.lineTo(size * 0.8, tip + size * 1.3);
  return new THREE.ShapeGeometry(shape);
}

function makeLines(pairs, color, linewidth, order, opacity) {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(pairs.flat(2));
  const material = new LineMaterial({
    color,
    linewidth,
    opacity,
    transparent: true,
    depthTest: false,
  });
  const line = new LineSegments2(geometry, material);
  line.renderOrder = order;
  line.frustumCulled = false;
  return line;
}

function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A pool of light with a dark rim, so that a pale floor shows it too. */
const discTexture = (isUsed) =>
  paint(256, 256, (c) => {
    const shade = c.createRadialGradient(128, 128, 60, 128, 128, 126);
    shade.addColorStop(0, `rgb(12 20 16 / ${isUsed ? 0.55 : 0.3})`);
    shade.addColorStop(1, 'rgb(12 20 16 / 0)');
    c.fillStyle = shade;
    c.fillRect(0, 0, 256, 256);
    const pool = c.createRadialGradient(128, 128, 8, 128, 128, 90);
    pool.addColorStop(0, isUsed ? '#f4ffd6' : 'rgb(255 255 255 / 0.1)');
    pool.addColorStop(1, isUsed ? LIGHT : 'rgb(255 255 255 / 0.4)');
    c.fillStyle = pool;
    c.beginPath();
    c.arc(128, 128, 84, 0, 2 * Math.PI);
    c.fill();
    c.strokeStyle = isUsed ? LIGHT : '#ffffff';
    c.lineWidth = 9;
    c.stroke();
  });

const columnTexture = () =>
  paint(64, 128, (c) => {
    const across = c.createLinearGradient(0, 0, 64, 0);
    for (let i = 0; i <= 8; i++) {
      const glow = Math.sin((Math.PI * i) / 8) ** 2;
      across.addColorStop(i / 8, `rgb(255 255 255 / ${glow})`);
    }
    c.fillStyle = across;
    c.fillRect(0, 0, 64, 128);
    // Brightest at the floor, gone at the height of the eye.
    const upwards = c.createLinearGradient(0, 0, 0, 128);
    upwards.addColorStop(0, 'rgb(0 0 0 / 0)');
    upwards.addColorStop(1, 'rgb(0 0 0 / 0.95)');
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = upwards;
    c.fillRect(0, 0, 64, 128);
  });
