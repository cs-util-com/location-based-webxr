/**
 * What a figure meets in the mesh of the room: the surface below it, a wall
 * before it, a ceiling above it. Each side of a triangle counts only from
 * outside, so that whoever is inside something gets out.
 *
 * Sidecar: `room-mesh.ts.md`.
 */

export type Point = readonly [x: number, y: number, z: number];

export interface Triangles {
  /** x, y, z of each corner, y upwards, metres. */
  readonly positions: ArrayLike<number>;
  /** Three corners for each triangle, against the clock seen from outside. */
  readonly indices: ArrayLike<number>;
}

export interface Room {
  /** The highest surface that faces up at this place and is not above
   *  `reachY`; `null` where none is known. */
  topAt(x: number, z: number, reachY: number): number | null;
  /** Whoever is at `point` inside of something: how high its top is. `null`
   *  when that is nothing, or further up than `farM`. */
  insideTop(point: Point, farM: number): number | null;
  /** How high the first surface above `point` is, whichever way it faces;
   *  `null` when there is none up to `farM`. */
  firstAbove(point: Point, farM: number): number | null;
  /** Which way the first wall between two points of one height faces, on the
   *  ground, of length one; `null` for none. */
  wallBetween(from: Point, to: Point): readonly [x: number, z: number] | null;
  /** Whether something is over this place between two heights. */
  hasCeiling(x: number, z: number, fromY: number, toY: number): boolean;
}

/** Side of the boxes in which triangles are looked up, metres: about that of
 *  a cell of the mesh. */
const BOX_M = 0.15;
/** More boxes in a row than any room has. */
const KEY_STEP = 1e6;
/** A corner that two triangles share belongs to both. */
const EDGE = 1e-7;
/** The mesh of a surface seen from one side only is a skin: its two sides are
 *  no further apart than this, metres. */
const SKIN_M = 0.005;
/** What is less level than this has no height at a place. */
const LEVEL = 1e-4;

/** A place with no mesh. */
export const EMPTY_ROOM: Room = {
  topAt: () => null,
  insideTop: () => null,
  firstAbove: () => null,
  wallBetween: () => null,
  hasCeiling: () => false,
};

/** Reads `triangles` once. One with a corner that is no number is left out. */
export function createRoomMesh({ positions, indices }: Triangles): Room {
  const boxes = new Map<number, number[]>();
  /** Nine numbers for each triangle, then its normal. */
  const all = new Float64Array(12 * Math.floor(indices.length / 3));
  const boxOf = (v: number): number => Math.floor(v / BOX_M);
  const keyOf = (p: number, q: number): number => p * KEY_STEP + q;

  /** Puts a triangle into each box that it reaches into. */
  function file(id: number): void {
    const o = 12 * id;
    const least = (k: number): number =>
      Math.min(all[o + k]!, all[o + k + 3]!, all[o + k + 6]!) - EDGE;
    const most = (k: number): number =>
      Math.max(all[o + k]!, all[o + k + 3]!, all[o + k + 6]!) + EDGE;
    const [lastP, firstQ, lastQ] = [
      boxOf(most(0)),
      boxOf(least(2)),
      boxOf(most(2)),
    ];
    for (let p = boxOf(least(0)); p <= lastP; p++) {
      for (let q = firstQ; q <= lastQ; q++) {
        const box = boxes.get(keyOf(p, q));
        if (box === undefined) boxes.set(keyOf(p, q), [id]);
        else box.push(id);
      }
    }
  }

  // Numbers one by one: this runs between two frames, each time that the mesh
  // was built anew.
  for (let id = 0; id < all.length / 12; id++) {
    const o = 12 * id;
    for (let k = 0; k < 9; k++) {
      const corner = indices[3 * id + Math.floor(k / 3)]!;
      all[o + k] = positions[3 * corner + (k % 3)] ?? NaN;
    }
    const ux = all[o + 3]! - all[o]!;
    const uy = all[o + 4]! - all[o + 1]!;
    const uz = all[o + 5]! - all[o + 2]!;
    const vx = all[o + 6]! - all[o]!;
    const vy = all[o + 7]! - all[o + 1]!;
    const vz = all[o + 8]! - all[o + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!Number.isFinite(length) || length === 0) continue;
    all[o + 9] = nx / length;
    all[o + 10] = ny / length;
    all[o + 11] = nz / length;
    file(id);
  }

  /** Hears the height of each triangle at this place, and whether it faces
   *  up. */
  function column(
    x: number,
    z: number,
    hear: (y: number, isUp: boolean) => void,
  ): void {
    for (const id of boxes.get(keyOf(boxOf(x), boxOf(z))) ?? []) {
      const o = 12 * id;
      const ny = all[o + 10]!;
      if (Math.abs(ny) < LEVEL) continue;
      const side = ny > 0 ? 1 : -1;
      let isIn = true;
      for (let k = 0; k < 3 && isIn; k++) {
        const [a, b] = [o + 3 * k, o + 3 * ((k + 1) % 3)];
        const [ex, ez] = [all[b]! - all[a]!, all[b + 2]! - all[a + 2]!];
        const cross = ez * (x - all[a]!) - ex * (z - all[a + 2]!);
        isIn = side * cross >= -EDGE;
      }
      if (!isIn) continue;
      const [nx, nz] = [all[o + 9]!, all[o + 11]!];
      const y =
        all[o + 1]! - (nx * (x - all[o]!) + nz * (z - all[o + 2]!)) / ny;
      hear(y, ny > 0);
    }
  }

  return {
    topAt(x, z, reachY) {
      let top: number | null = null;
      column(x, z, (y, isUp) => {
        if (isUp && y <= reachY && (top === null || y > top)) top = y;
      });
      return top;
    },
    insideTop([x, y, z], farM) {
      let top = Infinity;
      let under = Infinity;
      column(x, z, (at, isUp) => {
        if (at <= y + EDGE) return;
        if (isUp) top = Math.min(top, at);
        else under = Math.min(under, at);
      });
      return top + SKIN_M < under && top - y <= farM ? top : null;
    },
    firstAbove([x, y, z], farM) {
      let first = Infinity;
      column(x, z, (at) => {
        if (at > y + EDGE) first = Math.min(first, at);
      });
      return first - y <= farM ? first : null;
    },
    wallBetween(from, to) {
      const [px, py, pz] = from;
      const [dx, dz] = [to[0] - px, to[2] - pz];
      let nearest = Infinity;
      let wall: readonly [number, number] | null = null;
      const seen = new Set<number>();
      for (
        let p = boxOf(Math.min(px, to[0]));
        p <= boxOf(Math.max(px, to[0]));
        p++
      ) {
        for (
          let q = boxOf(Math.min(pz, to[2]));
          q <= boxOf(Math.max(pz, to[2]));
          q++
        ) {
          for (const id of boxes.get(keyOf(p, q)) ?? []) seen.add(id);
        }
      }
      for (const id of seen) {
        const o = 12 * id;
        const [nx, nz] = [all[o + 9]!, all[o + 11]!];
        const against = nx * dx + nz * dz;
        const flat = Math.hypot(nx, nz);
        if (against >= 0 || flat < LEVEL) continue;
        const off =
          nx * (all[o]! - px) +
          all[o + 10]! * (all[o + 1]! - py) +
          nz * (all[o + 2]! - pz);
        const share = off / against;
        if (share < 0 || share > 1 || share >= nearest) continue;
        if (!holds(o, [px + share * dx, py, pz + share * dz])) continue;
        nearest = share;
        wall = [nx / flat, nz / flat];
      }
      return wall;
    },
    hasCeiling(x, z, fromY, toY) {
      let is = false;
      column(x, z, (y, isUp) => {
        if (!isUp && y >= fromY && y <= toY) is = true;
      });
      return is;
    },
  };

  /** Whether a point on the plane of a triangle is within it. */
  function holds(o: number, [x, y, z]: Point): boolean {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [o + 3 * k, o + 3 * ((k + 1) % 3)];
      const e = [0, 1, 2].map((i) => all[b + i]! - all[a + i]!);
      const r = [x - all[a]!, y - all[a + 1]!, z - all[a + 2]!];
      const inwards =
        (e[1]! * r[2]! - e[2]! * r[1]!) * all[o + 9]! +
        (e[2]! * r[0]! - e[0]! * r[2]!) * all[o + 10]! +
        (e[0]! * r[1]! - e[1]! * r[0]!) * all[o + 11]!;
      if (inwards < -EDGE) return false;
    }
    return true;
  }
}
