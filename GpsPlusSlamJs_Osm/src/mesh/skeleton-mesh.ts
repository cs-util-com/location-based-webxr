/**
 * A skeleton roof as triangles: heights from `t`, a normal per face from its
 * plane, and no T-junction cracks.
 *
 * Simultaneous events leave corners a hair apart on a ridge, and a corner of
 * one face that ends on the middle of another face's edge (a T-junction).
 * Either shows as a pinhole of sky along the ridge. So the triangles are
 * STITCHED: corners within `WELD_M` become one corner, and a triangle with a
 * corner lying on one of its edges (within `ON_EDGE_M`) takes that corner in. The eave corners are
 * registered first and are never moved or merged with each other: they are
 * the wall tops, exactly.
 *
 * The roof's own surfaces (slopes and caps) are emitted first and the vertical
 * gables after them, so a caller can colour the first block as roof and the
 * rest as wall without looking at normals.
 *
 * @see skeleton-mesh.ts.md
 */

import type { MeshData } from "./mesh-data.js";
import { MeshBuilder } from "./mesh-data.js";
import type { SkeletonRoof } from "./roof-skeleton.js";
import {
  capTriangles,
  faceTriangles,
  SkeletonFailure,
} from "./roof-skeleton.js";

/**
 * Two corners nearer than this are one corner. Swept with `ON_EDGE_M` on 4,000
 * random stars (2026-11-08): from 1 to 4 mm no star failed both nudges, at
 * 6 mm 2 did; see `skeleton-mesh.ts.md`. Exported for the invented roofs'
 * property test, whose drawn-top bound is this distance.
 */
export const WELD_M = 0.003;
/**
 * The furthest the cluster weld may move a corner: a few weld distances,
 * room for the several-millimetre apex a nudge spreads, and no more. A chain
 * of nearby corners is otherwise unbounded, and a corner pulled centimetres
 * away would draw a shape the skeleton never had.
 */
const MAX_CLUSTER_MOVE_M = 4 * WELD_M;
/** A corner this near a triangle's edge lies on that edge. */
const ON_EDGE_M = 0.002;
/** The 27 cells around a cell, as (dx, dy, dz) offsets. */
const NEIGHBOUR_OFFSETS: readonly (readonly [number, number, number])[] = [
  -1, 0, 1,
].flatMap((dx) =>
  [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dz) => [dx, dy, dz] as const)),
);

export interface SkeletonHeights {
  /** The height of `t = 0`, metres. */
  readonly eaveM: number;
  /** Metres of height per unit of `t`. */
  readonly slope: number;
}

export interface SkeletonMesh {
  readonly mesh: MeshData;
  /** The vertices `[0, surfaceVertices)` are slopes and caps; the rest are gables. */
  readonly surfaceVertices: number;
}

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A corner of the stitched roof; `pinned` corners are wall tops and never move. */
interface Corner extends Vec3 {
  readonly pinned: boolean;
}

interface Triangle {
  readonly a: Corner;
  readonly b: Corner;
  readonly c: Corner;
  /** The face's outward unit normal, in the builder's (east, up, north) frame. */
  readonly normal: Vec3;
  readonly surface: boolean;
}

/** The roof's triangles, stitched, in the builder's (east, up, north) frame. */
export function skeletonMesh(
  roof: SkeletonRoof,
  heights: SkeletonHeights,
): SkeletonMesh {
  const triangles = roofTriangles(roof, heights);
  try {
    return stitched(triangles, heights, "nearest");
  } catch (error) {
    if (!(error instanceof SkeletonFailure)) throw error;
    // A second chance, for the apex a nudge spread wider than the weld; see
    // `Corners.cluster`. Only a roof the first stitch refused takes it, so
    // every roof that closed before is drawn exactly as before.
    return stitched(triangles, heights, "cluster");
  }
}

/** How raised corners weld: onto the nearest earlier one, or in clusters. */
type WeldMode = "nearest" | "cluster";

/** The triangles, welded and stitched by `mode`, checked closed. */
function stitched(
  triangles: readonly Triangle[],
  heights: SkeletonHeights,
  mode: WeldMode,
): SkeletonMesh {
  const corners = new Corners();
  const raised: Corner[] = [];
  for (const t of triangles) {
    for (const p of [t.a, t.b, t.c]) {
      if (p.pinned) corners.pin(p);
      else raised.push(p);
    }
  }
  if (mode === "cluster") corners.cluster(raised);
  const welded = triangles.map((t) => ({
    ...t,
    a: corners.weld(t.a),
    b: corners.weld(t.b),
    c: corners.weld(t.c),
  }));
  const builder = new MeshBuilder();
  for (const t of welded) if (t.surface) emitStitched(builder, corners, t);
  const surfaceVertices = builder.vertexCount;
  for (const t of welded) if (!t.surface) emitStitched(builder, corners, t);
  const mesh = builder.build(0);
  assertClosed(mesh, heights.eaveM);
  return { mesh, surfaceVertices };
}

/**
 * Throws `SkeletonFailure` unless every edge above the eaves is shared by
 * exactly two triangles, wound against each other.
 *
 * Stitching closes the T-junctions and near-coincident events it can see; a
 * face with three corners on one line can still fold when its corners are
 * welded (about one roof in 4,000 random stars). The caller then tries the
 * next rung, so a fold never reaches the screen.
 */
function assertClosed(mesh: MeshData, eaveM: number): void {
  const { positions, indices } = mesh;
  // An edge is one number, `from * count + to` over position ids.
  const count = positions.length / 3;
  const id = positionIds(positions);
  // The positions are float32 and `eaveM` a float64, so the eave is compared
  // as float32 too: rounded up by more than the 1e-6 (from |eave| >= 32 m),
  // every eave vertex read as raised and no roof up there closed.
  const eave = Math.fround(eaveM);
  const raised = (i: number): boolean =>
    (positions[i * 3 + 1] as number) > eave + 1e-6;
  const edges = new Map<number, { count: number; raised: boolean }>();
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const p = indices[i + k] as number;
      const q = indices[i + ((k + 1) % 3)] as number;
      const edge = (id[p] as number) * count + (id[q] as number);
      const seen = edges.get(edge);
      edges.set(edge, {
        count: (seen?.count ?? 0) + 1,
        raised: raised(p) || raised(q),
      });
    }
  }
  for (const [edge, { count: uses, raised: up }] of edges) {
    const from = Math.floor(edge / count);
    const to = edge - from * count;
    const open = up && !edges.has(to * count + from);
    if (uses > 1 || open) {
      throw new SkeletonFailure("the stitched roof is not closed");
    }
  }
}

/**
 * One id per distinct position: the builder repeats a corner once per face.
 * NUMBERS AS KEYS, no text per corner: this runs for every roof that is tried.
 * Each value gets a number, and three of them make one below 2^53 for up to
 * 69,000 corners. A `Map` takes -0 and 0 for one key, as they are one place.
 */
function positionIds(positions: Float32Array): Int32Array {
  const idIn = (ids: Map<number, number>, key: number): number => {
    const known = ids.get(key) ?? ids.size;
    if (known === ids.size) ids.set(key, known);
    return known;
  };
  const values = new Map<number, number>();
  const ids = new Map<number, number>();
  const id = new Int32Array(positions.length / 3);
  const valueAt = (i: number) => idIn(values, positions[i] as number);
  for (let i = 0; i < id.length; i++) {
    const [x, y, z] = [valueAt(3 * i), valueAt(3 * i + 1), valueAt(3 * i + 2)];
    id[i] = idIn(ids, (x * positions.length + y) * positions.length + z);
  }
  return id;
}

function roofTriangles(
  roof: SkeletonRoof,
  heights: SkeletonHeights,
): Triangle[] {
  const out: Triangle[] = [];
  const lift = (p: { x: number; y: number; t: number }): Corner => ({
    x: p.x,
    y: heights.eaveM + p.t * heights.slope,
    z: p.y,
    pinned: p.t === 0,
  });
  for (const face of roof.faces) {
    const normal = face.vertical
      ? { x: -face.nx, y: 0, z: -face.ny }
      : unit({
          x: (-heights.slope * face.nx) / face.weight,
          y: 1,
          z: (-heights.slope * face.ny) / face.weight,
        });
    for (const [a, b, c] of faceTriangles(face)) {
      out.push({
        a: lift(a),
        b: lift(b),
        c: lift(c),
        normal,
        surface: !face.vertical,
      });
    }
  }
  const capT = roof.ridgeT;
  for (const cap of roof.caps) {
    for (const [a, b, c] of capTriangles(cap)) {
      out.push({
        a: lift({ ...a, t: capT }),
        b: lift({ ...b, t: capT }),
        c: lift({ ...c, t: capT }),
        normal: { x: 0, y: 1, z: 0 },
        surface: true,
      });
    }
  }
  return out;
}

function unit(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

const gap = (a: Vec3, b: Vec3): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The registered corners, bucketed by `WELD_M` cells for the weld lookup. */
class Corners {
  readonly all: Corner[] = [];
  private readonly cells = new Map<number, Corner[]>();
  /** Each raised corner's cluster corner, set by `cluster`. */
  private readonly representative = new Map<Corner, Corner>();

  /** Registers a wall-top corner as it is; equal ones are one. */
  pin(p: Corner): void {
    if (this.same(p) === undefined) this.add(p);
  }

  /**
   * Welds the raised corners in CLUSTERS and registers one corner per
   * cluster: two corners nearer than `WELD_M` are one corner, and so,
   * transitively, is every chain of such pairs. A cluster is drawn at its
   * highest corner (the first in face order among equally high ones).
   *
   * TRANSITIVE, because a nearest-corner weld is not. Where many walls meet
   * in one apex (a star, any roof symmetric about a point), the
   * half-millimetre nudge of `roof-skeleton.ts` spreads that one apex into a
   * cluster of events several millimetres wide, wider than `WELD_M`. Welding
   * each corner onto the nearest one registered before it split the cluster
   * into a few corners, depending on the order the faces came in; faces
   * crossed between them and the closure check refused the roof at every
   * eave height (71 of 555 random 4- to 9-pointed stars, 2026-11-16).
   *
   * The highest corner keeps the apex at the roof's top, and nothing is
   * drawn above it: a cluster's corners move at most its width. A corner
   * that would move more than `MAX_CLUSTER_MOVE_M` refuses the roof
   * (`SkeletonFailure`): the caller's next rung follows.
   */
  cluster(raised: readonly Corner[]): void {
    const parent = raised.map((_, i) => i);
    const root = (i: number): number => {
      let r = i;
      while (parent[r] !== r) r = parent[r] as number;
      while (parent[i] !== r) {
        const next = parent[i] as number;
        parent[i] = r;
        i = next;
      }
      return r;
    };
    // The lower index stays the root, so the result is the same however the
    // grid below is walked.
    const join = (i: number, j: number): void => {
      const a = root(i);
      const b = root(j);
      if (a < b) parent[b] = a;
      else if (b < a) parent[a] = b;
    };
    const grid = new Map<number, number[]>();
    raised.forEach((p, i) => {
      const cx = cellOf(p.x);
      const cy = cellOf(p.y);
      const cz = cellOf(p.z);
      for (const [dx, dy, dz] of NEIGHBOUR_OFFSETS) {
        for (const j of grid.get(cellKey(cx + dx, cy + dy, cz + dz)) ?? []) {
          if (gap(p, raised[j] as Corner) < WELD_M) join(i, j);
        }
      }
      const key = cellKey(cx, cy, cz);
      const list = grid.get(key);
      if (list === undefined) grid.set(key, [i]);
      else list.push(i);
    });
    const top = new Map<number, Corner>();
    raised.forEach((p, i) => {
      const r = root(i);
      const best = top.get(r);
      if (best === undefined || p.y > best.y) top.set(r, p);
    });
    raised.forEach((p, i) => {
      const drawnAt = top.get(root(i)) as Corner;
      if (gap(p, drawnAt) > MAX_CLUSTER_MOVE_M) {
        throw new SkeletonFailure(
          "a weld cluster is wider than the weld allows",
        );
      }
      this.representative.set(p, drawnAt);
    });
    for (const p of top.values()) this.add(p);
  }

  /**
   * The corner `p` is drawn as: a wall top as it is (the equal registered
   * one); a raised corner as its cluster's after `cluster`, else as the
   * registered raised corner within `WELD_M` of it, or itself, now
   * registered. A raised corner never welds onto a wall top: near a sharp
   * eave corner the two faces' copies of one event would otherwise land one
   * on the wall top and one beside it, and the faces would no longer share
   * an edge.
   */
  weld(p: Corner): Corner {
    if (p.pinned) return this.same(p) ?? p;
    const clustered = this.representative.get(p);
    if (clustered !== undefined) return clustered;
    const known = this.nearRaised(p, WELD_M);
    if (known !== undefined) return known;
    this.add(p);
    return p;
  }

  private add(p: Corner): void {
    this.all.push(p);
    const key = cellKey(cellOf(p.x), cellOf(p.y), cellOf(p.z));
    const list = this.cells.get(key);
    if (list === undefined) this.cells.set(key, [p]);
    else list.push(p);
  }

  /** The registered corner at exactly `p`: it can only be in `p`'s own cell. */
  private same(p: Vec3): Corner | undefined {
    const list = this.cells.get(cellKey(cellOf(p.x), cellOf(p.y), cellOf(p.z)));
    if (list === undefined) return undefined;
    for (const q of list) if (gap(p, q) === 0) return q;
    return undefined;
  }

  /**
   * The nearest registered raised corner within `reach`, from the 27 cells
   * around `p`. Numeric cell keys and no intermediate arrays: this is the
   * stitch's hot path (string keys here were about half of all roof time,
   * measured 2026-11-08).
   */
  private nearRaised(p: Vec3, reach: number): Corner | undefined {
    let best: Corner | undefined;
    let bestGap = reach;
    const cx = cellOf(p.x);
    const cy = cellOf(p.y);
    const cz = cellOf(p.z);
    for (const [dx, dy, dz] of NEIGHBOUR_OFFSETS) {
      const list = this.cells.get(cellKey(cx + dx, cy + dy, cz + dz));
      for (const q of list ?? []) {
        if (q.pinned) continue;
        const d = gap(p, q);
        if (d < bestGap || (d === 0 && best === undefined)) {
          best = q;
          bestGap = d;
        }
      }
    }
    return best;
  }
}

function cellOf(v: number): number {
  return Math.floor(v / WELD_M);
}

/**
 * One number per cell. Two cells may share a key; that only adds candidates,
 * which the distance check then rejects, so a collision is never a wrong weld.
 */
function cellKey(x: number, y: number, z: number): number {
  return ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
}

/** True when `p` lies strictly inside edge a-b, within `ON_EDGE_M` of it. */
function onEdge(p: Vec3, a: Vec3, b: Vec3): boolean {
  const length = gap(a, b);
  if (length === 0) return false;
  const along =
    ((p.x - a.x) * (b.x - a.x) +
      (p.y - a.y) * (b.y - a.y) +
      (p.z - a.z) * (b.z - a.z)) /
    length;
  if (along <= WELD_M || along >= length - WELD_M) return false;
  const k = along / length;
  const q = {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    z: a.z + (b.z - a.z) * k,
  };
  return gap(p, q) < ON_EDGE_M;
}

/** True when `p` is outside the box around `t`, grown by `ON_EDGE_M`. */
function outsideBox(p: Vec3, t: Triangle): boolean {
  const m = ON_EDGE_M;
  const { a, b, c } = t;
  return (
    p.x < Math.min(a.x, b.x, c.x) - m ||
    p.x > Math.max(a.x, b.x, c.x) + m ||
    p.y < Math.min(a.y, b.y, c.y) - m ||
    p.y > Math.max(a.y, b.y, c.y) + m ||
    p.z < Math.min(a.z, b.z, c.z) - m ||
    p.z > Math.max(a.z, b.z, c.z) + m
  );
}

/** Of `candidates`, the corners strictly inside edge `a`-`b`, from `a` to `b`. */
function cornersOn(
  candidates: readonly Corner[],
  a: Corner,
  b: Corner,
): Corner[] {
  return candidates
    .filter((p) => onEdge(p, a, b))
    .map((p) => ({ p, along: gap(a, p) }))
    .sort((x, y) => x.along - y.along)
    .map(({ p }) => p);
}

/**
 * Emits a triangle, with every corner that sits on one of its edges made a
 * corner of the mesh too.
 *
 * In ONE pass, not by splitting recursively: two corners a few millimetres
 * apart and each within `ON_EDGE_M` of the line through the other can each
 * lie on an edge of the other's half, and a recursive split then never ends.
 * Here the triangle becomes the polygon of its corners and the corners on its
 * edges, fanned from its centre, so every polygon edge belongs to exactly one
 * new triangle and the neighbour across it sees the same corners.
 */
function emitStitched(
  builder: MeshBuilder,
  corners: Corners,
  t: Triangle,
): void {
  const { a, b, c } = t;
  if (gap(a, b) === 0 || gap(b, c) === 0 || gap(c, a) === 0) return;
  // The box test once per triangle, not once per edge.
  const near = corners.all.filter((p) => !outsideBox(p, t));
  const ring = withoutSpikes([
    a,
    ...cornersOn(near, a, b),
    b,
    ...cornersOn(near, b, c),
    c,
    ...cornersOn(near, c, a),
  ]);
  if (ring.length < 3) return;
  if (ring.length === 3) {
    emit(builder, {
      ...t,
      a: ring[0] as Corner,
      b: ring[1] as Corner,
      c: ring[2] as Corner,
    });
    return;
  }
  const centre: Corner = {
    x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length,
    y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length,
    z: ring.reduce((sum, p) => sum + p.z, 0) / ring.length,
    pinned: false,
  };
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] as Corner;
    emit(builder, { ...t, a: centre, b: p, c: q });
  });
}

/**
 * The ring with every out-and-back spike `x, p, x` cut to `x`.
 *
 * A corner a few millimetres from a triangle corner, inside the angle there,
 * lies on both edges that meet at it; the ring then runs out to the triangle
 * corner and back. The sliver between the two runs has no area, and the
 * neighbours across those two edges carry its two edges in opposite
 * directions, so they close it between themselves. A sliver triangle whose
 * corner lies on its opposite edge reduces to two corners and is dropped.
 */
function withoutSpikes(ring: Corner[]): Corner[] {
  const out = [...ring];
  let i = 0;
  while (out.length >= 3 && i < out.length) {
    const before = out[(i + out.length - 1) % out.length];
    const after = out[(i + 1) % out.length];
    if (before === after) {
      const drop = [i, (i + 1) % out.length].sort((x, y) => y - x);
      for (const k of drop) out.splice(k, 1);
      i = 0;
    } else i++;
  }
  return out;
}

/** Appends one triangle, wound so its geometric normal agrees with the face's. */
function emit(builder: MeshBuilder, t: Triangle): void {
  const { a, normal: n } = t;
  const ux = t.b.x - a.x;
  const uy = t.b.y - a.y;
  const uz = t.b.z - a.z;
  const vx = t.c.x - a.x;
  const vy = t.c.y - a.y;
  const vz = t.c.z - a.z;
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  const [b, c] = cx * n.x + cy * n.y + cz * n.z >= 0 ? [t.b, t.c] : [t.c, t.b];
  builder.triangle(
    builder.vertex(a.x, a.y, a.z, n.x, n.y, n.z),
    builder.vertex(b.x, b.y, b.z, n.x, n.y, n.z),
    builder.vertex(c.x, c.y, c.z, n.x, n.y, n.z),
  );
}
