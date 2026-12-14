/**
 * The forest's close-up crown shapes: stacked conical skirts for conifers
 * and clusters of lumpy balls for broadleaf trees, each a crown in the
 * forest renderer's unit contract (the one `crownHull` meets): non-indexed,
 * `position`, flat `normal` and a grey `color` shade from 0.86 at the foot to
 * 1.04 at the top; foot at y 0, top at y 1, every point within 0.5 of the y
 * axis; closed and wound outward.
 *
 * Two pairs, one per distance ring of the "detail" crown set
 * (`forest-geometry.ts`): `detailFir` and `detailCrown` for the trees close
 * to the eye, `tieredFir` and `clusterCrown` out to the near ring's edge.
 *
 * @see crown-shapes.ts.md
 */

import * as THREE from "three";

import { mixedUnit } from "../mesh/stable-jitter.js";

type Point = [number, number, number];

/** One skirt of `tieredCrown`: rim height and radius, apex, underside rise. */
interface CrownTier {
  readonly y: number;
  readonly r: number;
  readonly top: number;
  readonly under: number;
}

/** One ball of `lumpyCrown`: centre and radius. */
interface CrownLump {
  readonly c: readonly [number, number, number];
  readonly r: number;
}

/**
 * A seeded draw: the n-th value is the library's mixed stable hash of the
 * seed and n (`stable-jitter.ts` `mixedUnit`), so the same seed gives the
 * same crown. Plain `unit` would not do: its values over salts that differ
 * only in their last characters bunch together, and the jitter would vanish.
 */
function seeded(seed: number): () => number {
  let n = 0;
  return () => mixedUnit(`crown-${seed}`, String(n++));
}

/** Positions to a crown geometry: the shade from the height, flat normals. */
function crownOf(positions: readonly number[]): THREE.BufferGeometry {
  const colours: number[] = [];
  for (let i = 1; i < positions.length; i += 3) {
    const shade = 0.86 + 0.18 * (positions[i] ?? 0);
    colours.push(shade, shade, shade);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Stacked conical skirts, each a closed cone: a rim of `sides` points, an
 * apex above it and a shallow underside rising to the axis (2 x sides
 * triangles a tier). `droop` lowers each rim point by a seeded 0..droop and
 * `jitter` scales its radius by 1 +- jitter, so the rim is uneven.
 * Refitted to the unit box.
 */
function tieredCrown(
  sides: number,
  tiers: readonly CrownTier[],
  jitter: number,
  droop: number,
  seed: number,
): THREE.BufferGeometry {
  const rand = seeded(seed);
  const positions: number[] = [];
  const tri = (a: Point, b: Point, c: Point): void => {
    positions.push(...a, ...b, ...c);
  };
  tiers.forEach(({ y, r, top, under }, k) => {
    const rim = Array.from({ length: sides }, (_, i): Point => {
      const a = ((i + (k % 2) * 0.5) / sides) * Math.PI * 2;
      const rr = r * (1 + jitter * (2 * rand() - 1));
      return [Math.cos(a) * rr, y - droop * rand(), Math.sin(a) * rr];
    });
    const apex: Point = [0, top, 0];
    const centre: Point = [0, y + under, 0];
    for (let i = 0; i < sides; i++) {
      const a = rim[i] as Point;
      const b = rim[(i + 1) % sides] as Point;
      tri(apex, b, a);
      tri(centre, a, b);
    }
  });
  return crownOf(fitToUnit(positions));
}

/**
 * Overlapping low-poly balls (20-triangle icosahedra), every corner moved
 * out or in by a seeded 1 +- jitter. A corner shared by faces moves once, so
 * no ball opens a crack. Refitted to the unit box.
 */
function lumpyCrown(
  lumps: readonly CrownLump[],
  jitter: number,
  seed: number,
): THREE.BufferGeometry {
  const rand = seeded(seed);
  const icosahedron = new THREE.IcosahedronGeometry(1, 0);
  const ball = icosahedron.getAttribute("position");
  const positions: number[] = [];
  for (const { c, r } of lumps) {
    const moved = new Map<string, number>();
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
  }
  icosahedron.dispose();
  return crownOf(fitToUnit(positions));
}

/**
 * Scales positions in place so the foot is at y 0, the top at y 1 and the
 * farthest point 0.5 from the y axis; returns them.
 */
function fitToUnit(positions: number[]): number[] {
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

/** Three stacked skirts, a stepped outline (42 triangles). */
export function tieredFir(seed = 1): THREE.BufferGeometry {
  return tieredCrown(
    7,
    [
      { y: 0.04, r: 0.5, top: 0.52, under: 0.05 },
      { y: 0.34, r: 0.4, top: 0.78, under: 0.05 },
      { y: 0.62, r: 0.27, top: 1, under: 0.04 },
    ],
    0.06,
    0.03,
    seed,
  );
}

/** Four skirts with more sides, for the trees close to the eye (72 triangles). */
export function detailFir(seed = 1): THREE.BufferGeometry {
  return tieredCrown(
    9,
    [
      { y: 0.03, r: 0.5, top: 0.42, under: 0.05 },
      { y: 0.26, r: 0.42, top: 0.62, under: 0.05 },
      { y: 0.47, r: 0.33, top: 0.82, under: 0.04 },
      { y: 0.68, r: 0.22, top: 1, under: 0.03 },
    ],
    0.08,
    0.035,
    seed,
  );
}

/** A broadleaf as three lumpy balls (60 triangles). */
export function clusterCrown(seed = 1): THREE.BufferGeometry {
  return lumpyCrown(
    [
      { c: [0, 0.62, 0], r: 0.36 },
      { c: [-0.2, 0.38, 0.12], r: 0.28 },
      { c: [0.21, 0.4, -0.1], r: 0.27 },
    ],
    0.12,
    seed,
  );
}

/** Five lumpy balls, for the broadleaf trees close to the eye (100 triangles). */
export function detailCrown(seed = 1): THREE.BufferGeometry {
  return lumpyCrown(
    [
      { c: [0, 0.66, 0], r: 0.34 },
      { c: [-0.24, 0.42, 0.1], r: 0.27 },
      { c: [0.22, 0.44, -0.12], r: 0.27 },
      { c: [0.04, 0.4, 0.26], r: 0.25 },
      { c: [0.02, 0.86, -0.04], r: 0.2 },
    ],
    0.12,
    seed,
  );
}
