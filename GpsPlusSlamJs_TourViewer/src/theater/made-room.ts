/**
 * A room without a phone: a floor, a chair, a table, a wall, and a hole in
 * the mesh. For the first look in a desktop browser, and for tests.
 *
 * Sidecar: `made-room.ts.md`.
 */

import type { Point, Triangles } from "./room-mesh";

interface Box {
  /** The corner with the smallest and the one with the largest numbers. */
  readonly from: Point;
  readonly to: Point;
}

/** The chair: a block, as a phone sees one whose underside it never saw. */
export const CHAIR: Box = { from: [0.25, 0, -0.6], to: [0.7, 0.45, -0.15] };
const CHAIR_BACK: Box = { from: [0.25, 0.45, -0.68], to: [0.7, 0.95, -0.6] };
/** Only its top: a figure goes below it. */
export const TABLE: Box = { from: [-1.05, 0.68, -1], to: [-0.3, 0.74, -0.4] };
export const HOLE = { from: [-0.75, 0.1], to: [-0.3, 0.55] } as const;
const FLOOR = { from: [-1.5, -1.5], to: [1.5, 1.2] } as const;
const WALL: Box = { from: [-1.5, 0, -1.6], to: [1.5, 1.8, -1.5] };

/** About the side of a triangle in a phone's mesh, metres. */
const CELL_M = 0.15;

/** Triangles, gathered. */
function gather() {
  const positions: number[] = [];
  const indices: number[] = [];
  /** A flat piece from `at` along `u` and `v`; it faces along u x v. */
  function piece(at: Point, u: Point, v: Point): void {
    const [n, m] = [u, v].map((way) =>
      Math.max(1, Math.round(Math.hypot(...way) / CELL_M)),
    ) as [number, number];
    const first = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= m; j++) {
        for (let k = 0; k < 3; k++) {
          positions.push(at[k]! + (u[k]! * i) / n + (v[k]! * j) / m);
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const a = first + i * (m + 1) + j;
        const b = a + m + 1;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }
  function box({ from, to }: Box): void {
    const [x, y, z] = from;
    const [w, h, d] = [to[0] - x, to[1] - y, to[2] - z];
    piece([x, to[1], z], [0, 0, d], [w, 0, 0]);
    piece(from, [w, 0, 0], [0, 0, d]);
    piece([x, y, to[2]], [w, 0, 0], [0, h, 0]);
    piece(from, [0, h, 0], [w, 0, 0]);
    piece([to[0], y, z], [0, h, 0], [0, 0, d]);
    piece(from, [0, 0, d], [0, h, 0]);
  }
  return {
    piece,
    box,
    all: (): Triangles => ({
      positions: new Float32Array(positions),
      indices: new Uint32Array(indices),
    }),
  };
}

/** Triangles of closed boxes. */
export function boxesOf(boxes: readonly Box[]): Triangles {
  const { box, all } = gather();
  boxes.forEach(box);
  return all();
}

export function madeRoom(): Triangles {
  const { piece, box, all } = gather();
  const floor = (x0: number, z0: number, x1: number, z1: number): void =>
    piece([x0, 0, z0], [0, 0, z1 - z0], [x1 - x0, 0, 0]);
  const [[fx, fz], [tx, tz]] = [FLOOR.from, FLOOR.to];
  const [[hx, hz], [ix, iz]] = [HOLE.from, HOLE.to];
  // All around the hole.
  floor(fx, fz, tx, hz);
  floor(fx, iz, tx, tz);
  floor(fx, hz, hx, iz);
  floor(ix, hz, tx, iz);
  [CHAIR, CHAIR_BACK, TABLE, WALL].forEach(box);
  return all();
}
