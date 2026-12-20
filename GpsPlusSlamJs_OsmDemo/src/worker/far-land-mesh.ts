/**
 * The mesh of the land around the city's ground: a ring of coarse squares
 * whose inner edge takes every post of the ground's own edge, so the two
 * meet without a gap, and whose triangles are sorted into land and sea.
 *
 * @see far-land-mesh.ts.md
 */

import { gridOffsets, type HeightfieldData, type OuterRing } from "osm-h3";

/** The ring as buffers: the page draws them without another pass. */
export interface FarLandMesh {
  /** East, north and height (above `datum`) from the ring's centre. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** The land's triangles, then the sea's, all facing up. */
  readonly indices: Uint32Array;
  /** How many of `indices` are land. */
  readonly landIndices: number;
  /** The ring's centre in the scene's frame: the ground's. */
  readonly centreEnu: { readonly x: number; readonly y: number };
  /** The height drawn at 0: the ground's. */
  readonly datum: number;
  /** Half the ring's outer side, metres. */
  readonly extentM: number;
}

/** Vertices as they are added, heights above the source's zero. */
interface Vertices {
  readonly east: number[];
  readonly north: number[];
  readonly height: number[];
  readonly sea: boolean[];
}

type Triangle = readonly [number, number, number];

/**
 * Posts per axis of the ring's lattice, and the squares of it that the
 * ground covers: `[first, end)` on both axes.
 */
export function ringLattice(
  ground: Pick<HeightfieldData, "extentM">,
  ring: OuterRing,
): { readonly side: number; readonly first: number; readonly end: number } {
  const first = (ring.extentM - ground.extentM) / ring.spacingM;
  const across = (ring.extentM * 2) / ring.spacingM;
  if (first < 1 || !Number.isInteger(first) || !Number.isInteger(across)) {
    throw new RangeError(
      `a ring to ${ring.extentM} m every ${ring.spacingM} m does not fit ` +
        `ground to ${ground.extentM} m`,
    );
  }
  return { side: across + 1, first, end: across - first };
}

/**
 * Builds the ring. `heights` and `sea` hold one value per lattice post, row
 * by row from the south-west; the posts on and inside the ground's edge are
 * not read. `seaAt` judges a height of the ground's own edge.
 *
 * Throws a `RangeError` when the lattice does not meet the ground's posts.
 */
export function buildFarLandMesh(
  ground: HeightfieldData,
  ring: OuterRing,
  heights: ArrayLike<number>,
  sea: ArrayLike<boolean>,
  seaAt: (height: number) => boolean,
): FarLandMesh {
  const lattice = ringLattice(ground, ring);
  const { side, first, end } = lattice;
  const vertices: Vertices = { east: [], north: [], height: [], sea: [] };
  const add = (e: number, n: number, height: number, wet: boolean): number => {
    vertices.east.push(e);
    vertices.north.push(n);
    vertices.height.push(height);
    vertices.sea.push(wet);
    return vertices.east.length - 1;
  };
  const edge = edgePosts(ground, ring, (e, n, height) =>
    add(e, n, height, seaAt(height)),
  );
  const ids = new Int32Array(side * side).fill(-1);
  const post = (col: number, row: number): number => {
    const at = row * side + col;
    if (ids[at] === -1) {
      ids[at] = add(
        col * ring.spacingM - ring.extentM,
        row * ring.spacingM - ring.extentM,
        heights[at]!,
        sea[at]!,
      );
    }
    return ids[at]!;
  };
  /** The vertices along one side of a square, without its last. */
  const along = (
    [c0, r0]: readonly [number, number],
    [c1, r1]: readonly [number, number],
  ): number[] =>
    edge(c0, r0, c1, r1) ?? [edge(c0, r0, c0, r0)?.[0] ?? post(c0, r0)];

  const triangles: Triangle[] = [];
  const within = (i: number): boolean => i >= first && i < end;
  for (let row = 0; row < side - 1; row += 1) {
    for (let col = 0; col < side - 1; col += 1) {
      if (within(col) && within(row)) continue;
      const corners = [
        [col, row],
        [col + 1, row],
        [col + 1, row + 1],
        [col, row + 1],
      ] as const;
      const sides = corners.map((corner, i) =>
        along(corner, corners[(i + 1) % 4]!),
      );
      fan(sides, triangles);
    }
  }
  return pack(vertices, triangles, { ground, ring });
}

/**
 * The ground's edge posts as vertices. The returned reader gives those on
 * the way from one lattice post to the next, without the last one, or
 * `undefined` when that way does not run along the ground's edge; from a
 * post to itself it gives that post when it lies on the edge.
 */
function edgePosts(
  ground: HeightfieldData,
  ring: OuterRing,
  add: (east: number, north: number, height: number) => number,
): (c0: number, r0: number, c1: number, r1: number) => number[] | undefined {
  const { first, end } = ringLattice(ground, ring);
  const lines = gridOffsets(ground);
  const last = ground.side - 1;
  // The ground's line at each of the ring's, or the lattice does not fit.
  const lineAt = new Map<number, number>();
  for (const [i, line] of lines.entries()) {
    const at = (line + ring.extentM) / ring.spacingM;
    if (Math.abs(at - Math.round(at)) < 1e-6) lineAt.set(Math.round(at), i);
  }
  if (lineAt.size !== end - first + 1) {
    throw new RangeError(
      `the ground's posts do not lie on a ring every ${ring.spacingM} m`,
    );
  }
  const ids = new Map<number, number>();
  const vertex = (col: number, row: number): number => {
    const at = row * ground.side + col;
    let id = ids.get(at);
    if (id === undefined) {
      id = add(lines[col]!, lines[row]!, ground.heights[at]!);
      ids.set(at, id);
    }
    return id;
  };
  const onEdge = (col: number, row: number): boolean =>
    col === 0 || col === last || row === 0 || row === last;
  return (c0, r0, c1, r1) => {
    const [col, row, toCol, toRow] = [c0, r0, c1, r1].map((i) => lineAt.get(i));
    if (col === undefined || row === undefined) return undefined;
    if (toCol === undefined || toRow === undefined) return undefined;
    if (!onEdge(col, row) || !onEdge(toCol, toRow)) return undefined;
    if (c0 === c1 && r0 === r1) return [vertex(col, row)];
    const step = [Math.sign(toCol - col), Math.sign(toRow - row)] as const;
    const posts: number[] = [];
    for (
      let c = col, r = row;
      c !== toCol || r !== toRow;
      c += step[0], r += step[1]
    ) {
      posts.push(vertex(c, r));
    }
    return posts;
  };
}

/**
 * One square as triangles. Plain squares are split from south-west to
 * north-east, as the ground's are; one that meets the ground has more points
 * on that side, and is fanned out from a corner that does not lie on it.
 */
function fan(sides: readonly number[][], out: Triangle[]): void {
  const ring = sides.flat();
  const many = sides.findIndex((side) => side.length > 1);
  // The corner two sides on is off the long one, and never in line with it.
  const from = many === -1 ? 0 : ring.indexOf(sides[(many + 2) % 4]![0]!);
  for (let i = 1; i < ring.length - 1; i += 1) {
    out.push([
      ring[from]!,
      ring[(from + i) % ring.length]!,
      ring[(from + i + 1) % ring.length]!,
    ]);
  }
}

/** Normals, the cut along the shore, and the buffers. */
function pack(
  vertices: Vertices,
  triangles: readonly Triangle[],
  { ground, ring }: { ground: HeightfieldData; ring: OuterRing },
): FarLandMesh {
  const normals = normalsOf(vertices, triangles);
  const { land, sea } = cutAtShore(vertices, normals, triangles);
  const count = vertices.east.length;
  const positions = new Float32Array(count * 3);
  const unit = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = vertices.east[i]!;
    positions[i * 3 + 1] = vertices.north[i]!;
    positions[i * 3 + 2] = vertices.height[i]! - ground.datum;
    const [x, y, z] = [0, 1, 2].map((k) => normals[i * 3 + k]!) as [
      number,
      number,
      number,
    ];
    const length = Math.hypot(x, y, z);
    unit[i * 3] = x / length;
    unit[i * 3 + 1] = y / length;
    unit[i * 3 + 2] = z / length;
  }
  const indices = new Uint32Array(land.length + sea.length);
  indices.set(land);
  indices.set(sea, land.length);
  return {
    positions,
    normals: unit,
    indices,
    landIndices: land.length,
    centreEnu: { x: ground.centreEnu.x, y: ground.centreEnu.y },
    datum: ground.datum,
    extentM: ring.extentM,
  };
}

/** Per vertex, the sum over its triangles, each weighted by its area. */
function normalsOf(
  { east, north, height }: Vertices,
  triangles: readonly Triangle[],
): number[] {
  const out = new Array<number>(east.length * 3).fill(0);
  for (const triangle of triangles) {
    const [a, b, c] = triangle;
    const [ux, uy, uz] = [
      east[b]! - east[a]!,
      north[b]! - north[a]!,
      height[b]! - height[a]!,
    ];
    const [vx, vy, vz] = [
      east[c]! - east[a]!,
      north[c]! - north[a]!,
      height[c]! - height[a]!,
    ];
    for (const i of triangle) {
      out[i * 3]! += uy * vz - uz * vy;
      out[i * 3 + 1]! += uz * vx - ux * vz;
      out[i * 3 + 2]! += ux * vy - uy * vx;
    }
  }
  return out;
}

/**
 * Sorts the triangles into land and sea. One with both is cut half way
 * between its wet and its dry posts, so a shore runs at an angle instead of
 * in steps; the new points are shared with the neighbour across the side.
 */
function cutAtShore(
  vertices: Vertices,
  normals: number[],
  triangles: readonly Triangle[],
): { land: number[]; sea: number[] } {
  const land: number[] = [];
  const sea: number[] = [];
  const halves = new Map<string, number>();
  const half = (a: number, b: number): number => {
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    let id = halves.get(key);
    if (id === undefined) {
      const { east, north, height } = vertices;
      id = east.length;
      for (const axis of [east, north, height]) {
        axis.push((axis[a]! + axis[b]!) / 2);
      }
      for (let k = 0; k < 3; k += 1) {
        normals.push(normals[a * 3 + k]! + normals[b * 3 + k]!);
      }
      halves.set(key, id);
    }
    return id;
  };
  for (const triangle of triangles) {
    const wet = triangle.filter((i) => vertices.sea[i]).length;
    if (wet === 0 || wet === 3) {
      (wet === 0 ? land : sea).push(...triangle);
      continue;
    }
    // Turned so that the one post unlike the other two comes first.
    const alone = triangle.findIndex((i) => vertices.sea[i] === (wet === 1));
    const [a, b, c] = [0, 1, 2].map((k) => triangle[(alone + k) % 3]!) as [
      number,
      number,
      number,
    ];
    const ab = half(a, b);
    const ac = half(a, c);
    (wet === 1 ? sea : land).push(a, ab, ac);
    (wet === 1 ? land : sea).push(ab, b, c, ab, c, ac);
  }
  return { land, sea };
}
