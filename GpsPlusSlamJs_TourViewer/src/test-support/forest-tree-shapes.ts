// Shared by the forest tree shape specs: loads the prototype's crown builders
// (public/prototypes/forest-tree-shapes/tree-shapes.js) and variant catalog
// (variants.js) by URL, the way the no-build page does, and holds the
// geometry measures both specs check them with.
import type { BufferGeometry } from "three";

type Builder = (options?: { seed?: number }) => BufferGeometry;
export interface ShapeEntry {
  leaf: "needle" | "broad";
  triangles: number;
  width: [number, number];
  build: Builder;
}
export interface Ring {
  shape: string;
  untilM: number;
}
export interface Variant {
  id: string;
  name: string;
  note: string;
  needle: Ring[];
  broad: Ring[];
  /** Fir crown widths the data would give, metres; today's when absent. */
  needleWidthM?: [number, number];
}
export interface LeafCost {
  closeTriangles: number;
  perHa: number;
  nearRing: number;
  vertexWorkPerTree: number;
}

const folder = "../../public/prototypes/forest-tree-shapes/";
export const shapes = (await import(
  /* @vite-ignore */ new URL(`${folder}tree-shapes.js`, import.meta.url).href
)) as unknown as {
  TREE_SHAPES: Record<string, ShapeEntry>;
  revolvedCrown: (sides: number, rings: [number, number][]) => BufferGeometry;
};
export const catalog = (await import(
  /* @vite-ignore */ new URL(`${folder}variants.js`, import.meta.url).href
)) as unknown as {
  NEAR_M: number;
  DETAIL_M: number;
  DEFAULT_DENSITY_PER_HA: number;
  VARIANTS: Variant[];
  variantCost: (
    v: Variant,
    density?: number,
  ) => { needle: LeafCost; broad: LeafCost };
  leafCost: (rings: Ring[], density: number) => LeafCost;
};

export const positionsOf = (g: BufferGeometry): number[] =>
  Array.from(g.getAttribute("position").array as ArrayLike<number>);

export function triangleAreas(p: number[]): number[] {
  const areas: number[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    areas.push(0.5 * Math.hypot(nx, ny, nz));
  }
  return areas;
}

/** Counts, per undirected edge, how many triangles use it. */
export function edgeUse(p: number[]): Map<string, number> {
  const key = (i: number) =>
    `${p[i]!.toFixed(5)},${p[i + 1]!.toFixed(5)},${p[i + 2]!.toFixed(5)}`;
  const use = new Map<string, number>();
  for (let t = 0; t < p.length; t += 9) {
    const corners = [key(t), key(t + 3), key(t + 6)];
    for (let e = 0; e < 3; e++) {
      const a = corners[e]!;
      const b = corners[(e + 1) % 3]!;
      const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
      use.set(edge, (use.get(edge) ?? 0) + 1);
    }
  }
  return use;
}

/** Signed volume by the divergence theorem: above 0 when wound outward. */
export function signedVolume(p: number[]): number {
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    v +=
      (ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx)) /
      6;
  }
  return v;
}

/** The unit normal of one triangle's nine coordinates, by its winding. */
export function faceNormal(t: number[]): [number, number, number] {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const ux = bx - ax,
    uy = by - ay,
    uz = bz - az;
  const vx = cx - ax,
    vy = cy - ay,
    vz = cz - az;
  const nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  return [nx / length, ny / length, nz / length];
}

export const entries = Object.entries(shapes.TREE_SHAPES);
export const seeded = new Set([
  "tieredFir",
  "leaningFir",
  "detailFir",
  "clusterCrown",
  "facetedCrown",
  "detailCrown",
]);

/** Height span and widest radius of a crown's corners. */
export function crownBounds(p: number[]): {
  minY: number;
  maxY: number;
  maxR: number;
} {
  let minY = Infinity,
    maxY = -Infinity,
    maxR = 0;
  for (let i = 0; i < p.length; i += 3) {
    minY = Math.min(minY, p[i + 1]!);
    maxY = Math.max(maxY, p[i + 1]!);
    maxR = Math.max(maxR, Math.hypot(p[i]!, p[i + 2]!));
  }
  return { minY, maxY, maxR };
}
