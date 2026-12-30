/**
 * Draws a face that two volumes share in one of them only.
 *
 * Two faces in one plane that look the same way flicker in both colours, near
 * and far: their depths are equal but for rounding, so no depth buffer orders
 * them. The map holds many such pairs: a tower flush with its podium, a part
 * on its half-filled outline, a building mapped twice. Of each pair the more
 * special volume keeps the face, and the other loses exactly the piece behind
 * it.
 *
 * @see doubled-faces.ts.md
 */

import type { VertexRange } from "./extrude.js";
import type { MeshData } from "./mesh-data.js";
import { cutFronts, type CutCorner } from "./wall-fronts.js";

/** Faces closer than this lie in one plane, metres. */
const SAME_PLANE_M = 0.02;
/** The cosine of the largest angle between two such faces, 1 degree. */
const SAME_WAY = Math.cos(Math.PI / 180);
/** How far two such faces part per metre, at most. */
const TILT = Math.tan(Math.PI / 180);
/** A smaller overlap is left: nobody sees it, and each cut adds triangles. */
const MIN_OVERLAP_M2 = 0.01;
/** A piece smaller than this is rounding at a cut, not a face. */
const MIN_PIECE_M2 = 1e-4;

/** Who keeps a shared face: the higher tier, then the smaller area. */
interface FaceClaim {
  /** A part ranks above a building, and a building above a barrier. */
  readonly tier: number;
  /** The ground the volume covers: a smaller one is the more special claim. */
  readonly areaM2: number;
  /** Decides between equals, so the answer never hangs on the order. */
  readonly key: string;
}

/** One volume as it is drawn. */
export interface DrawnFaces {
  readonly mesh: MeshData;
  /** The vertices in the roof's colour. */
  readonly roofVertexRanges: readonly VertexRange[];
  readonly claim: FaceClaim;
  /** The mesh's packed windows (`wall-fronts.ts`), if it has any. */
  readonly fronts?: Uint8Array | undefined;
}

type Vec = readonly [number, number, number];

/** A flat convex face: one triangle, or the two of a wall. */
interface Face {
  readonly corners: readonly Vec[];
  /** The vertex of each corner in the mesh. */
  readonly vertices: readonly number[];
  readonly normal: Vec;
  readonly offset: number;
}

interface Box {
  readonly min: Vec;
  readonly max: Vec;
}

/**
 * `items` with every shared face drawn once, in the same order. An item that
 * loses nothing is returned as it is. Colours are not asked: a city painted in
 * several looks has one geometry, and it must be that of each look alone.
 */
export function withoutDoubledFaces<T extends DrawnFaces>(
  items: readonly T[],
): T[] {
  const boxes = items.map(({ mesh }) => boxOfMesh(mesh));
  const known = new Map<number, FaceTable>();
  const facesOf = (index: number): FaceTable => {
    let table = known.get(index);
    if (table === undefined) {
      table = new FaceTable(items[index]!.mesh);
      known.set(index, table);
    }
    return table;
  };
  // Per losing item: what covers each of its faces. READ FROM THE WHOLE faces
  // of the winner, also where that loses them to a third: the order is total,
  // so the highest claim on a spot always draws it.
  const covers = new Map<number, Map<number, Face[]>>();
  for (const [a, b] of touchingPairs(boxes)) {
    const [winner, loser] = keepsBefore(items[a]!.claim, items[b]!.claim)
      ? [a, b]
      : [b, a];
    const own = facesOf(loser);
    const others = facesOf(winner);
    const near = others.within(boxes[loser]!);
    if (near.length === 0) continue;
    for (const i of own.within(boxes[winner]!)) {
      for (const j of near) {
        if (!own.mayDouble(i, others, j)) continue;
        const cover = others.face(j);
        const { shared } = split(own.face(i).corners, cover);
        if (areaOf(shared) < MIN_OVERLAP_M2) continue;
        let byFace = covers.get(loser);
        if (byFace === undefined) {
          byFace = new Map<number, Face[]>();
          covers.set(loser, byFace);
        }
        const covering = byFace.get(i);
        if (covering === undefined) byFace.set(i, [cover]);
        else covering.push(cover);
      }
    }
  }
  return items.map((item, index) => {
    const byFace = covers.get(index);
    return byFace === undefined ? item : cutItem(item, facesOf(index), byFace);
  });
}

/** Whether `a` keeps a face it shares with `b`. */
function keepsBefore(a: FaceClaim, b: FaceClaim): boolean {
  if (a.tier !== b.tier) return a.tier > b.tier;
  if (a.areaM2 !== b.areaM2) return a.areaM2 < b.areaM2;
  return a.key < b.key;
}

/** The pairs of boxes that touch, by a sweep along x. */
function* touchingPairs(boxes: readonly Box[]): Generator<[number, number]> {
  const order = boxes
    .map((_, i) => i)
    .sort((a, b) => boxes[a]!.min[0] - boxes[b]!.min[0]);
  for (let i = 0; i < order.length; i += 1) {
    const a = order[i]!;
    const endX = boxes[a]!.max[0] + SAME_PLANE_M;
    for (let j = i + 1; j < order.length; j += 1) {
      const b = order[j]!;
      if (boxes[b]!.min[0] > endX) break;
      if (touch(boxes[a]!, boxes[b]!)) yield [a, b];
    }
  }
}

function touch(a: Box, b: Box): boolean {
  for (let k = 0; k < 3; k += 1) {
    if (a.min[k]! > b.max[k]! + SAME_PLANE_M) return false;
    if (b.min[k]! > a.max[k]! + SAME_PLANE_M) return false;
  }
  return true;
}

function boxOfMesh({ positions }: MeshData): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const at = positions[i + k]!;
      if (at < min[k]!) min[k] = at;
      if (at > max[k]!) max[k] = at;
    }
  }
  return { min, max };
}

/** Not `Math.hypot`, which is many times slower and is asked per pair. */
const length3 = (x: number, y: number, z: number): number =>
  Math.sqrt(x * x + y * y + z * z);
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Twice the area of a convex polygon times its normal. */
function areaVector(corners: readonly Vec[]): Vec {
  const [first, ...rest] = corners;
  let sum: Vec = [0, 0, 0];
  for (let i = 0; i + 1 < rest.length; i += 1) {
    const c = cross(minus(rest[i]!, first!), minus(rest[i + 1]!, first!));
    sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
  }
  return sum;
}

const areaOf = (corners: readonly Vec[]): number =>
  length3(...areaVector(corners)) / 2;

/** Numbers per face in `FaceTable.planes`: normal, offset, box. */
const STRIDE = 10;

/**
 * The faces of one mesh, the two triangles of a wall as one: a wall cut as a
 * whole takes half the pieces. Every triangle is in exactly one face.
 *
 * FLAT NUMBERS, not an object per face: a dense cell has half a million faces,
 * and all but a few are only looked at to be passed over.
 */
class FaceTable {
  readonly count: number;
  /** First index of each face, negative (-1 - i) for a wall's two triangles. */
  private readonly starts: Int32Array;
  private readonly planes: Float32Array;
  private readonly mesh: MeshData;

  constructor(mesh: MeshData) {
    this.mesh = mesh;
    const { positions: p, indices } = mesh;
    const triangles = indices.length / 3;
    const starts = new Int32Array(triangles);
    const planes = new Float32Array(triangles * STRIDE);
    let count = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i]!;
      const b = 3 * indices[i + 1]!;
      const c = 3 * indices[i + 2]!;
      const at = count * STRIDE;
      const ux = p[b]! - p[a]!;
      const uy = p[b + 1]! - p[a + 1]!;
      const uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!;
      const vy = p[c + 1]! - p[a + 1]!;
      const vz = p[c + 2]! - p[a + 2]!;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const length = length3(nx, ny, nz) || 1;
      planes[at] = nx / length;
      planes[at + 1] = ny / length;
      planes[at + 2] = nz / length;
      planes[at + 3] = (nx * p[a]! + ny * p[a + 1]! + nz * p[a + 2]!) / length;
      for (let k = 0; k < 3; k += 1) {
        planes[at + 4 + k] = Math.min(p[a + k]!, p[b + k]!, p[c + k]!);
        planes[at + 7 + k] = Math.max(p[a + k]!, p[b + k]!, p[c + k]!);
      }
      starts[count] = i;
      count += 1;
      if (!isWallAt(mesh, i, ny / length)) continue;
      const d = 3 * indices[i + 5]!;
      for (let k = 0; k < 3; k += 1) {
        planes[at + 4 + k] = Math.min(planes[at + 4 + k]!, p[d + k]!);
        planes[at + 7 + k] = Math.max(planes[at + 7 + k]!, p[d + k]!);
      }
      starts[count - 1] = -1 - i;
      i += 3;
    }
    this.count = count;
    this.starts = starts;
    this.planes = planes;
  }

  /** The faces whose box touches `box`. */
  within(box: Box): number[] {
    const found: number[] = [];
    const { planes } = this;
    const [x0, y0, z0] = box.min;
    const [x1, y1, z1] = box.max;
    for (let i = 0, at = 0; i < this.count; i += 1, at += STRIDE) {
      if (
        planes[at + 4]! <= x1 + SAME_PLANE_M &&
        planes[at + 7]! >= x0 - SAME_PLANE_M &&
        planes[at + 6]! <= z1 + SAME_PLANE_M &&
        planes[at + 9]! >= z0 - SAME_PLANE_M &&
        planes[at + 5]! <= y1 + SAME_PLANE_M &&
        planes[at + 8]! >= y0 - SAME_PLANE_M
      ) {
        found.push(i);
      }
    }
    return found;
  }

  /**
   * Whether the two can share a piece worth cutting: they look the same way,
   * the common part of their boxes has room for it, and they lie in one plane.
   * Asked before anything is clipped, because in a row of houses every front
   * lies in one plane with the next and shares nothing but an edge.
   */
  mayDouble(i: number, other: FaceTable, j: number): boolean {
    const p = this.planes;
    const q = other.planes;
    const a = i * STRIDE;
    const b = j * STRIDE;
    const nx = q[b]!;
    const ny = q[b + 1]!;
    const nz = q[b + 2]!;
    if (p[a]! * nx + p[a + 1]! * ny + p[a + 2]! * nz < SAME_WAY) return false;
    const x = Math.min(p[a + 7]!, q[b + 7]!) - Math.max(p[a + 4]!, q[b + 4]!);
    const y = Math.min(p[a + 8]!, q[b + 8]!) - Math.max(p[a + 5]!, q[b + 5]!);
    const z = Math.min(p[a + 9]!, q[b + 9]!) - Math.max(p[a + 6]!, q[b + 6]!);
    if (Math.min(x, y, z) < -SAME_PLANE_M) return false;
    // A flat piece in a box is at most this large: its three shadows are.
    const w = Math.max(x, 0);
    const h = Math.max(y, 0);
    const d = Math.max(z, 0);
    if (length3(w * h, h * d, d * w) < MIN_OVERLAP_M2) return false;
    const { positions, indices } = this.mesh;
    const start = this.starts[i]!;
    const v = 3 * indices[start < 0 ? -1 - start : start]!;
    const apart =
      positions[v]! * nx +
      positions[v + 1]! * ny +
      positions[v + 2]! * nz -
      q[b + 3]!;
    const size = length3(
      p[a + 7]! - p[a + 4]!,
      p[a + 8]! - p[a + 5]!,
      p[a + 9]! - p[a + 6]!,
    );
    return Math.abs(apart) <= SAME_PLANE_M + size * TILT;
  }

  /** The corners of a face, as vertices of the mesh. */
  vertices(i: number): number[] {
    const { indices } = this.mesh;
    const start = this.starts[i]!;
    const from = start < 0 ? -1 - start : start;
    const vertices = [indices[from]!, indices[from + 1]!, indices[from + 2]!];
    if (start < 0) vertices.push(indices[from + 5]!);
    return vertices;
  }

  face(i: number): Face {
    const { positions } = this.mesh;
    const vertices = this.vertices(i);
    const at = i * STRIDE;
    return {
      corners: vertices.map((v): Vec => [
        positions[3 * v]!,
        positions[3 * v + 1]!,
        positions[3 * v + 2]!,
      ]),
      vertices,
      normal: [this.planes[at]!, this.planes[at + 1]!, this.planes[at + 2]!],
      offset: this.planes[at + 3]!,
    };
  }
}

/**
 * Whether the triangle at `i` and the next are one wall: `addWalls` writes it
 * as (a, b, c) and (a, c, d), its corners a and d over and under each other,
 * and so b and c, which makes it convex.
 */
function isWallAt(
  { positions: p, indices }: MeshData,
  i: number,
  up: number,
): boolean {
  if (Math.abs(up) > 1e-6) return false;
  const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
  if (indices[i + 3] !== a || indices[i + 4] !== c) return false;
  const d = indices[i + 5]!;
  const over = (v: number, w: number) =>
    p[3 * v] === p[3 * w] && p[3 * v + 2] === p[3 * w + 2];
  return over(a, d) && over(b, c);
}

/** The part of `corners` where `height` is not negative. */
function cutAt(corners: readonly Vec[], height: (p: Vec) => number): Vec[] {
  const kept: Vec[] = [];
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % corners.length]!;
    const [hp, hq] = [height(p), height(q)];
    if (hp >= 0) kept.push(p);
    if ((hp > 0 && hq < 0) || (hp < 0 && hq > 0)) {
      const t = hp / (hp - hq);
      kept.push([
        p[0] + (q[0] - p[0]) * t,
        p[1] + (q[1] - p[1]) * t,
        p[2] + (q[2] - p[2]) * t,
      ]);
    }
  });
  return kept;
}

/**
 * A convex polygon split by the face `by`: `shared` lies on it, `rest` are the
 * convex pieces beside it, or where the two planes part.
 */
function split(
  corners: readonly Vec[],
  by: Face,
): { shared: readonly Vec[]; rest: Vec[][] } {
  const rest: Vec[][] = [];
  let shared: readonly Vec[] = corners;
  const take = (height: (p: Vec) => number) => {
    if (shared.length < 3) return;
    const outside = cutAt(shared, (p) => -height(p));
    if (outside.length >= 3) rest.push(outside);
    shared = cutAt(shared, height);
  };
  by.corners.forEach((from, i) => {
    const to = by.corners[(i + 1) % by.corners.length]!;
    const inward = cross(by.normal, minus(to, from));
    const length = length3(...inward);
    // Corners of the two on one line are equal but for rounding.
    if (length > 0) {
      take((p) => snapped(dot(inward, minus(p, from)) / length));
    }
  });
  const apart = (p: Vec) => dot(by.normal, p) - by.offset;
  take((p) => SAME_PLANE_M - apart(p));
  take((p) => SAME_PLANE_M + apart(p));
  return { shared, rest };
}

const snapped = (m: number): number => (Math.abs(m) < 1e-3 ? 0 : m);

/** `item` without the pieces of its faces that `covers` names. */
function cutItem<T extends DrawnFaces>(
  item: T,
  faces: FaceTable,
  covers: ReadonlyMap<number, readonly Face[]>,
): T {
  const { mesh, roofVertexRanges, fronts } = item;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const isRoof: boolean[] = [];
  // Where each new vertex gets its windows from.
  const origins: CutCorner[] = [];
  // Where each kept vertex went, or -1.
  const moved = new Int32Array(mesh.positions.length / 3).fill(-1);
  const add = (
    x: number,
    y: number,
    z: number,
    face: readonly number[],
  ): number => {
    const from = face[0]!;
    positions.push(x, y, z);
    for (let k = 0; k < 3; k += 1) normals.push(mesh.normals[3 * from + k]!);
    isRoof.push(roofVertexRanges.some((r) => from >= r.start && from < r.end));
    if (fronts !== undefined) origins.push({ at: [x, y, z], face });
    return isRoof.length - 1;
  };
  const keep = (vertex: number): number => {
    if (moved[vertex]! < 0) {
      const [x, y, z] = mesh.positions.subarray(3 * vertex, 3 * vertex + 3);
      moved[vertex] = add(x!, y!, z!, [vertex]);
    }
    return moved[vertex]!;
  };
  const fan = (corners: readonly number[]) => {
    for (let i = 1; i + 1 < corners.length; i += 1) {
      indices.push(corners[0]!, corners[i]!, corners[i + 1]!);
    }
  };
  for (let f = 0; f < faces.count; f += 1) {
    const covering = covers.get(f);
    if (covering === undefined) {
      fan(faces.vertices(f).map(keep));
      continue;
    }
    const face = faces.face(f);
    for (const piece of leftOf(face, covering)) {
      fan(piece.map((p) => add(p[0], p[1], p[2], face.vertices)));
    }
  }
  return {
    ...item,
    mesh: {
      positions: Float32Array.from(positions),
      normals: Float32Array.from(normals),
      indices: Uint32Array.from(indices),
      triangleCount: indices.length / 3,
      forcedEars: mesh.forcedEars,
    },
    roofVertexRanges: rangesOf(isRoof),
    ...(fronts === undefined
      ? {}
      : { fronts: cutFronts(fronts, mesh.positions, origins) }),
  };
}

/** What is left of `face` beside everything that covers it. */
function leftOf(face: Face, covering: readonly Face[]): (readonly Vec[])[] {
  let pieces: (readonly Vec[])[] = [face.corners];
  for (const cover of covering) {
    pieces = pieces.flatMap((piece) => {
      const { shared, rest } = split(piece, cover);
      return areaOf(shared) < MIN_PIECE_M2 ? [piece] : rest;
    });
  }
  return pieces.filter((piece) => areaOf(piece) >= MIN_PIECE_M2);
}

/** The runs of `true`, as vertex ranges. */
function rangesOf(isRoof: readonly boolean[]): VertexRange[] {
  const ranges: VertexRange[] = [];
  let start = -1;
  for (let i = 0; i <= isRoof.length; i += 1) {
    const roof = isRoof[i] === true;
    if (roof && start < 0) start = i;
    if (!roof && start >= 0) {
      ranges.push({ start, end: i });
      start = -1;
    }
  }
  return ranges;
}
