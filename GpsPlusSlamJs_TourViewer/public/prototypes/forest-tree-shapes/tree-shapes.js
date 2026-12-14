/**
 * Low-poly tree crowns for the instanced forests, as shape variants to
 * compare. Every shape in `TREE_SHAPES` is a crown in the forest renderer's
 * unit contract, the one `crownHull` in osm-h3's `three/crown-hull.ts` meets:
 *
 * - a non-indexed `THREE.BufferGeometry` with `position`, `normal` (flat
 *   facets, from `computeVertexNormals`) and a grey `color` shade from 0.86 at
 *   the foot to 1.04 at the top, which the tree's tone multiplies;
 * - foot at y 0, top at y 1, every point within 0.5 of the y axis;
 * - closed and wound outward, so no crown shows a hole or an inside face.
 *
 * The general builders meet it only for input that keeps to it:
 * `revolvedCrown` does not refit its points, so it expects ring heights
 * rising inside 0..1, every ring's radius times (1 + jitter), plus |lean|
 * times its height, at most 0.5, and |lean| at most 0.5 for the top pole;
 * `revolvedCrown(7, [[0.03, 0.5]], { lean: 0.1 })` already reaches 0.503. `tieredCrown` and `lumpyCrown`
 * refit themselves to the unit box and expect at least one tier or lump.
 *
 * The renderer scales a crown by the tree's width and crown height and turns
 * it by the tree's yaw, so a leaning crown leans a different way per tree.
 * The module imports only `three`, so the chosen builder can move into the
 * library beside `crownHull` with type annotations added and nothing else.
 *
 * @see tree-shapes.js.md
 */

import * as THREE from "three";

/** A small seeded generator (mulberry32): the same seed, the same crown. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Positions to a crown geometry: the shade from the height, flat normals. */
function crownOf(positions) {
  const colours = [];
  for (let i = 1; i < positions.length; i += 3) {
    const shade = 0.86 + 0.18 * (positions[i] ?? 0);
    colours.push(shade, shade, shade);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A closed crown of revolution about +y, from a pole at y 0 to a pole at y 1
 * through `rings` of `[y, radius]`, `sides` around: 2 x sides x rings
 * triangles, in `crownHull`'s order, so with no `jitter` and no `lean` it
 * gives `crownHull(sides, rings)` point for point. `jitter` scales each ring
 * point's radius by a seeded 1 +- jitter; `lean` shifts a point by
 * `lean * y` along x, poles included. The points are not refitted (see the
 * module header for the input that stays in the unit box); throws a
 * `RangeError` for an empty `rings`.
 */
export function revolvedCrown(sides, rings, { jitter = 0, lean = 0, seed = 1 } = {}) {
  if (rings.length < 1) throw new RangeError("a crown needs at least one ring");
  const rand = seeded(seed);
  const ringPoints = rings.map(([y, r], k) =>
    Array.from({ length: sides }, (_, i) => {
      const a = ((i + (k % 2) * 0.5) / sides) * Math.PI * 2;
      const rr = r * (1 + jitter * (2 * rand() - 1));
      return [Math.cos(a) * rr + lean * y, y, Math.sin(a) * rr];
    }),
  );
  const positions = [];
  const tri = (a, b, c) => positions.push(...a, ...b, ...c);
  const at = (ring, i) => ring[i % sides];
  const first = ringPoints[0];
  const last = ringPoints[ringPoints.length - 1];
  const foot = [0, 0, 0];
  const top = [lean, 1, 0];
  for (let i = 0; i < sides; i++) {
    tri(foot, at(first, i), at(first, i + 1));
    tri(top, at(last, i + 1), at(last, i));
  }
  for (let k = 0; k + 1 < ringPoints.length; k++) {
    const lo = ringPoints[k];
    const hi = ringPoints[k + 1];
    for (let i = 0; i < sides; i++) {
      if (k % 2 === 0) {
        tri(at(lo, i), at(hi, i), at(lo, i + 1));
        tri(at(lo, i + 1), at(hi, i), at(hi, i + 1));
      } else {
        tri(at(lo, i), at(hi, i + 1), at(lo, i + 1));
        tri(at(lo, i), at(hi, i), at(hi, i + 1));
      }
    }
  }
  return crownOf(positions);
}

/**
 * Stacked conical skirts, each a closed cone: a rim of `sides` points, an
 * apex above it and a shallow underside rising to the axis (2 x sides
 * triangles a tier). `tiers` lists `{ y, r, top, under }`: the rim's height
 * and radius, the apex height and how far the underside's centre sits above
 * the rim. `droop` lowers each rim point by a seeded 0..droop and `jitter`
 * scales its radius by 1 +- jitter, so the skirts read as branches.
 */
export function tieredCrown(sides, tiers, { jitter = 0, droop = 0, seed = 1 } = {}) {
  const rand = seeded(seed);
  const positions = [];
  const tri = (a, b, c) => positions.push(...a, ...b, ...c);
  tiers.forEach(({ y, r, top, under }, k) => {
    const rim = Array.from({ length: sides }, (_, i) => {
      const a = ((i + (k % 2) * 0.5) / sides) * Math.PI * 2;
      const rr = r * (1 + jitter * (2 * rand() - 1));
      return [Math.cos(a) * rr, y - droop * rand(), Math.sin(a) * rr];
    });
    const apex = [0, top, 0];
    const centre = [0, y + under, 0];
    for (let i = 0; i < sides; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % sides];
      tri(apex, b, a);
      tri(centre, a, b);
    }
  });
  return crownOf(fitToUnit(positions));
}

/**
 * Overlapping low-poly balls (20-triangle icosahedra), each `{ c, r }` a
 * centre and radius, every corner moved out or in by a seeded 1 +- jitter.
 * A corner shared by faces moves once, so no ball opens a crack.
 */
export function lumpyCrown(lumps, { jitter = 0, seed = 1 } = {}) {
  const rand = seeded(seed);
  const ball = new THREE.IcosahedronGeometry(1, 0).getAttribute("position");
  const positions = [];
  lumps.forEach(({ c, r }) => {
    const moved = new Map();
    for (let i = 0; i < ball.count; i++) {
      const x = ball.getX(i);
      const y = ball.getY(i);
      const z = ball.getZ(i);
      const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
      let f = moved.get(key);
      if (f === undefined) {
        f = 1 + jitter * (2 * rand() - 1);
        moved.set(key, f);
      }
      positions.push(c[0] + x * r * f, c[1] + y * r * f, c[2] + z * r * f);
    }
  });
  return crownOf(fitToUnit(positions));
}

/**
 * Scales positions in place so the foot is at y 0, the top at y 1 and the
 * farthest point 0.5 from the y axis; returns them.
 */
function fitToUnit(positions) {
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1] ?? 0;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    maxR = Math.max(maxR, Math.hypot(positions[i] ?? 0, positions[i + 2] ?? 0));
  }
  const sy = 1 / (maxY - minY);
  const sr = 0.5 / maxR;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] ?? 0) * sr;
    positions[i + 1] = ((positions[i + 1] ?? 0) - minY) * sy;
    positions[i + 2] = (positions[i + 2] ?? 0) * sr;
  }
  return positions;
}

/** Today's conifer crown: a 7-sided cone on a nearly flat foot (14 triangles). */
export const referenceFir = () => revolvedCrown(7, [[0.03, 0.5]]);

/** Today's broadleaf crown: a near-sphere, 8 sides by 4 rings (64 triangles). */
export const referenceBroadleaf = () =>
  revolvedCrown(8, [
    [0.14, 0.34],
    [0.38, 0.49],
    [0.64, 0.48],
    [0.87, 0.33],
  ]);

/** A fir with a convex outline and a rounded top (56 triangles). */
export const bluntFir = () =>
  revolvedCrown(7, [
    [0.03, 0.5],
    [0.45, 0.43],
    [0.78, 0.3],
    [0.95, 0.12],
  ]);

/** Three stacked skirts, a stepped outline (42 triangles). */
export const tieredFir = ({ seed = 1 } = {}) =>
  tieredCrown(
    7,
    [
      { y: 0.04, r: 0.5, top: 0.52, under: 0.05 },
      { y: 0.34, r: 0.4, top: 0.78, under: 0.05 },
      { y: 0.62, r: 0.27, top: 1, under: 0.04 },
    ],
    { jitter: 0.06, droop: 0.03, seed },
  );

/** A fuller six-sided fir with a slight lean and uneven sides (36 triangles). */
export const leaningFir = ({ seed = 1 } = {}) =>
  revolvedCrown(
    6,
    [
      [0.03, 0.46],
      [0.5, 0.34],
      [0.85, 0.16],
    ],
    { jitter: 0.05, lean: 0.08, seed },
  );

/** Four skirts with more sides, for the trees close to the eye (72 triangles). */
export const detailFir = ({ seed = 1 } = {}) =>
  tieredCrown(
    9,
    [
      { y: 0.03, r: 0.5, top: 0.42, under: 0.05 },
      { y: 0.26, r: 0.42, top: 0.62, under: 0.05 },
      { y: 0.47, r: 0.33, top: 0.82, under: 0.04 },
      { y: 0.68, r: 0.22, top: 1, under: 0.03 },
    ],
    { jitter: 0.08, droop: 0.035, seed },
  );

/** A broadleaf as three lumpy balls (60 triangles). */
export const clusterCrown = ({ seed = 1 } = {}) =>
  lumpyCrown(
    [
      { c: [0, 0.62, 0], r: 0.36 },
      { c: [-0.2, 0.38, 0.12], r: 0.28 },
      { c: [0.21, 0.4, -0.1], r: 0.27 },
    ],
    { jitter: 0.12, seed },
  );

/** A broadleaf as an uneven six-sided dome (36 triangles). */
export const facetedCrown = ({ seed = 1 } = {}) =>
  revolvedCrown(
    6,
    [
      [0.1, 0.36],
      [0.42, 0.46],
      [0.78, 0.36],
    ],
    { jitter: 0.08, seed },
  );

/** Five lumpy balls, for the broadleaf trees close to the eye (100 triangles). */
export const detailCrown = ({ seed = 1 } = {}) =>
  lumpyCrown(
    [
      { c: [0, 0.66, 0], r: 0.34 },
      { c: [-0.24, 0.42, 0.1], r: 0.27 },
      { c: [0.22, 0.44, -0.12], r: 0.27 },
      { c: [0.04, 0.4, 0.26], r: 0.25 },
      { c: [0.02, 0.86, -0.04], r: 0.2 },
    ],
    { jitter: 0.12, seed },
  );

/**
 * Every shape by name: its leaf form, its triangles per tree, the range its
 * widest point lies in (as a share of the unit radius 0.5 times 2, so 1 is
 * the full crown width) and its builder. Height is always the unit 0..1.
 */
export const TREE_SHAPES = Object.freeze({
  referenceFir: { leaf: "needle", triangles: 14, width: [0.99, 1], build: referenceFir },
  bluntFir: { leaf: "needle", triangles: 56, width: [0.99, 1], build: bluntFir },
  tieredFir: { leaf: "needle", triangles: 42, width: [0.99, 1], build: tieredFir },
  leaningFir: { leaf: "needle", triangles: 36, width: [0.85, 1], build: leaningFir },
  detailFir: { leaf: "needle", triangles: 72, width: [0.99, 1], build: detailFir },
  referenceBroadleaf: { leaf: "broad", triangles: 64, width: [0.95, 1], build: referenceBroadleaf },
  clusterCrown: { leaf: "broad", triangles: 60, width: [0.99, 1], build: clusterCrown },
  facetedCrown: { leaf: "broad", triangles: 36, width: [0.84, 1], build: facetedCrown },
  detailCrown: { leaf: "broad", triangles: 100, width: [0.99, 1], build: detailCrown },
});
