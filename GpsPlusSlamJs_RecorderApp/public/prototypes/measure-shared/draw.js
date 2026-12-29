// Draws the view of the model into the scene: rays, points, lines, lengths and
// areas. Points, labels and line widths keep their size on the screen.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

import {
  formatArea,
  formatLength,
  lengthOf,
  middleOf,
  planeOf,
} from './shape.js';
import { plus, unit } from './vec.js';

export const LOOK = {
  line: '#ffffff',
  uncertain: '#fbbf24',
  area: '#38bdf8',
  ray: '#22d3ee',
  badRay: '#f87171',
  point: '#ffffff',
  good: '#4ade80',
  weak: '#fbbf24',
  conflict: '#f87171',
  lineWidthPx: 4,
  pointPx: 18,
  openPointPx: 26,
  labelPx: 26,
  /** A single ray ends here; later ones end a little behind the point. */
  firstRayM: 4,
};

/**
 * @returns `{ group, show(view), update(camera, size), dispose() }`. Call
 *   `show` after each change and `update` in every frame.
 */
export function createDrawing(scene, look = {}) {
  const style = { ...LOOK, ...look };
  const group = new THREE.Group();
  scene.add(group);
  /** Sprites and their height on the screen in pixels. */
  let sized = [];

  function clear() {
    group.traverse((thing) => {
      // All sprites share one geometry of three.js.
      if (!thing.isSprite) thing.geometry?.dispose();
      thing.material?.map?.dispose();
      thing.material?.dispose();
    });
    group.clear();
    sized = [];
  }

  function addSprite(sprite, position, px) {
    sprite.position.set(...position);
    sized.push({ sprite, px });
    group.add(sprite);
  }
  const addDot = (position, color, px, isHollow = false) =>
    addSprite(makeDot(color, isHollow), position, px);
  const addLabel = (text, position, color) =>
    addSprite(makeLabel(text, color), position, style.labelPx);

  function drawMeasurement({ points, segments, area, isUncertain }) {
    if (area) {
      const color = isUncertain ? style.uncertain : style.area;
      const positions = points.map((p) => p.position);
      group.add(makeFill(positions, color));
      if (!area.crosses) {
        const m2 = area.headline === 'level' ? area.levelM2 : area.planeM2;
        addLabel(
          `${isUncertain ? '? ' : ''}${formatArea(m2)}`,
          middleOf(positions),
          color
        );
      }
    }
    for (const isDoubtful of [false, true]) {
      const some = segments.filter((s) => s.isUncertain === isDoubtful);
      const color = isDoubtful ? style.uncertain : style.line;
      if (some.length) {
        group.add(
          makeLines(
            some.map((s) => [s.from, s.to]),
            color,
            style.lineWidthPx
          )
        );
      }
      for (const s of some) {
        const text = `${isDoubtful ? '? ' : ''}${formatLength(s.lengthM)}`;
        addLabel(text, middleOf([s.from, s.to]), color);
      }
    }
    for (const p of points) {
      const color = p.acceptedAs === 'weak' ? style.weak : style.point;
      addDot(p.position, color, style.pointPx, p.isRetaken);
    }
  }

  function drawOpen({ rays, quality }, before) {
    const { point, badRay, state } = quality;
    const pairs = rays.map((ray) => {
      const far = point ? lengthOf(ray.origin, point) + 0.3 : style.firstRayM;
      return [ray.origin, plus(ray.origin, unit(ray.direction), far)];
    });
    const fine = pairs.filter((_, i) => i !== badRay);
    if (fine.length) group.add(makeLines(fine, style.ray, 1.5));
    if (badRay !== null) {
      group.add(makeLines([pairs[badRay]], style.badRay, 2.5));
    }
    if (!point) return;
    if (before) group.add(makeLines([[before, point]], style.line, 1.5));
    addDot(point, style[state], style.openPointPx, true);
  }

  return {
    group,
    show({ measurements, active, open }) {
      clear();
      measurements.forEach(drawMeasurement);
      const last = open?.isRetake ? null : active?.points.at(-1)?.position;
      if (open) drawOpen(open, last);
    },
    update(camera, { height }) {
      // What one pixel is at one metre, from the live projection.
      const perPixel = 2 / (height * camera.projectionMatrix.elements[5]);
      for (const { sprite, px } of sized) {
        const { ratio = 1 } = sprite.userData;
        sprite.scale.set(px * ratio * perPixel, px * perPixel, 1);
      }
    },
    dispose() {
      clear();
      scene.remove(group);
    },
  };
}

/**
 * The thing closest to a place on the screen, the middle when none is given.
 * @param items anything with a `position`, such as the points of a view
 * @returns the item, or null when none is within `radiusPx`
 */
export function nearestOnScreen(
  items,
  camera,
  { width, height },
  { x = width / 2, y = height / 2, radiusPx = 28 } = {}
) {
  let best = null;
  let bestPx = radiusPx;
  for (const item of items) {
    const at = new THREE.Vector3(...item.position).applyMatrix4(
      camera.matrixWorldInverse
    );
    if (at.z >= 0) continue;
    at.applyMatrix4(camera.projectionMatrix);
    const px = Math.hypot(
      ((at.x + 1) / 2) * width - x,
      ((1 - at.y) / 2) * height - y
    );
    if (px <= bestPx) [best, bestPx] = [item, px];
  }
  return best;
}

function makeLines(pairs, color, widthPx) {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(pairs.flat(2));
  const material = new LineMaterial({
    color,
    linewidth: widthPx,
    depthTest: false,
    transparent: true,
  });
  const lines = new LineSegments2(geometry, material);
  lines.renderOrder = 2;
  lines.frustumCulled = false;
  return lines;
}

function makeFill(positions, color) {
  const plane = planeOf(positions);
  const geometry = new THREE.BufferGeometry();
  if (plane) {
    geometry.setFromPoints(positions.map((p) => new THREE.Vector3(...p)));
    const outline = positions.map(
      (p) => new THREE.Vector2(...plane.flatten(p))
    );
    geometry.setIndex(THREE.ShapeUtils.triangulateShape(outline, []).flat());
  }
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const fill = new THREE.Mesh(geometry, material);
  fill.renderOrder = 1;
  return fill;
}

function makeSprite(canvas, renderOrder) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      sizeAttenuation: false,
      depthTest: false,
      transparent: true,
    })
  );
  sprite.renderOrder = renderOrder;
  sprite.frustumCulled = false;
  return sprite;
}

function makeDot(color, isHollow) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d');
  const circle = (radius, width, stroke) => {
    c.beginPath();
    c.arc(32, 32, radius, 0, 2 * Math.PI);
    c.lineWidth = width;
    c.strokeStyle = stroke;
    c.stroke();
  };
  if (!isHollow) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(32, 32, 22, 0, 2 * Math.PI);
    c.fill();
  }
  // A dark rim keeps it visible on a white wall.
  circle(24, 14, 'rgba(15, 23, 42, 0.85)');
  circle(24, 7, color);
  return makeSprite(canvas, 3);
}

function makeLabel(text, color) {
  const canvas = document.createElement('canvas');
  const font = '600 44px system-ui, sans-serif';
  let c = canvas.getContext('2d');
  c.font = font;
  canvas.width = Math.ceil(c.measureText(text).width) + 40;
  canvas.height = 72;
  // A new size resets the context.
  c = canvas.getContext('2d');
  c.font = font;
  c.fillStyle = 'rgba(15, 23, 42, 0.85)';
  c.beginPath();
  c.roundRect(0, 0, canvas.width, canvas.height, 24);
  c.fill();
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const sprite = makeSprite(canvas, 4);
  sprite.userData.ratio = canvas.width / canvas.height;
  // Above the line, not on it.
  sprite.center.set(0.5, -0.35);
  return sprite;
}
