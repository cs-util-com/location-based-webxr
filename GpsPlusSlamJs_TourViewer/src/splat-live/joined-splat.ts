/**
 * The splats of several pieces of a walk as one splat file, for programs that
 * show all of a file at once. Neighbouring pieces both hold what lies between
 * them, so each splat is kept only by the piece that saw its place best. Pure.
 *
 * @see joined-splat.ts.md
 */

import { distance } from "gps-plus-slam-app-framework/utils/spacing";
import {
  CELL_KEY_LIMIT,
  cellCoordsInKeyRange,
  packCellKey,
} from "gps-plus-slam-app-framework/ar/cell-key";
import type { Matrix4, Vector3 } from "gps-plus-slam-app-framework/core";

import { cropPly, readPly } from "../splat-trainer/ply-crop.js";
import { toHundredth } from "../splat-trainer/splat-math.js";
import {
  createOwnership,
  type OwnershipCamera,
} from "../splat-trainer/splat-ownership.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import {
  type PackageStretch,
  stretchAt,
  type WalkedLine,
} from "../splat-view/splat-package-format.js";

/** One piece's splat, and where along the walk it was made. */
export interface JoinPart extends Pick<PackageStretch, "fromM" | "toM"> {
  readonly ply: ArrayBuffer;
}

/** What a place on the line sees: 35 degrees to each side, the wider half of
 *  a phone's photo. How the phone was held the line does not say. */
const HALF_VIEW = (35 * Math.PI) / 180;
const WIDE = 1 / Math.tan(HALF_VIEW);
// prettier-ignore
const VIEW: Matrix4 = [
  WIDE, 0, 0, 0,
  0, WIDE, 0, 0,
  0, 0, -1, -1,
  0, 0, 0, 0,
];

/** The side of a cube whose splats all have one keeper, m: with it a million
 *  splats take seconds, and a seam is nowhere straighter than that anyway. */
const CUBE_M = 1;

/** The shortest turn from straight ahead (-z) to `look`. */
function turnTo([x, y, z]: readonly [
  number,
  number,
  number,
]): OwnershipCamera["rotation"] {
  const long = Math.hypot(x, y, z);
  // Straight back is half a turn about the upright.
  if (long - z < 1e-6 * long) return [0, 1, 0, 0];
  const q = [y, -x, 0, long - z] as const;
  const by = Math.hypot(...q);
  return [q[0] / by, q[1] / by, 0, q[3] / by];
}

/** The line's places as cameras, each of the piece it belongs to. */
function camerasOf(
  line: WalkedLine,
  parts: readonly JoinPart[],
): OwnershipCamera[] {
  const ranges = parts.map(({ fromM, toM }, window) => ({
    ...{ window, fromM: toHundredth(fromM), toM: toHundredth(toM) },
  }));
  return line.flatMap((unbroken) =>
    unbroken.flatMap(({ atM, position, look }) => {
      const part = stretchAt(atM, ranges);
      if (part === undefined) return [];
      return [
        {
          position: [...position],
          rotation: turnTo(look),
          // One place on the walk for all: whoever stood nearest keeps a
          // thing. Told of the way, `createOwnership` would give it to the
          // first who came near, though a floor or a wall was between.
          ...{ window: part.window, along: 0 },
        },
      ];
    }),
  );
}

/** Which piece keeps a splat at a place; null where the line does not know a
 *  place of every piece. */
function keeperOf(
  line: WalkedLine,
  parts: readonly JoinPart[],
): ((at: Vector3) => number) | null {
  const cameras = camerasOf(line, parts);
  if (parts.some((_, i) => !cameras.some((c) => c.window === i))) return null;
  const windows = parts.map(() => ({ segment: 0 }));
  const { ownRangeM } = TRAINER_DEFAULTS;
  const owners = createOwnership(cameras, windows, VIEW, ownRangeM);
  const keeper = (at: Vector3): number => {
    const owner = owners.ownerOf(at);
    if (owner >= 0) return owner;
    // Behind everybody's back: the nearest place keeps it.
    let [nearest, best] = [Infinity, 0];
    for (const c of cameras) {
      const d = distance(c.position, at);
      if (d < nearest) [nearest, best] = [d, c.window];
    }
    return best;
  };
  const known = new Map<number, number>();
  const cube = (v: number): number => Math.floor(v / CUBE_M);
  const middle = (v: number): number => (v + 0.5) * CUBE_M;
  return (at) => {
    const cell: Vector3 = [cube(at[0]), cube(at[1]), cube(at[2])];
    if (!cellCoordsInKeyRange(cell, CELL_KEY_LIMIT)) return keeper(at);
    const key = packCellKey(...cell);
    const had = known.get(key);
    if (had !== undefined) return had;
    const found = keeper([middle(cell[0]), middle(cell[1]), middle(cell[2])]);
    known.set(key, found);
    return found;
  };
}

/** All parts in one file, in their order. Throws for a file that is no splat
 *  PLY, and where the files do not hold the same numbers for a splat. */
export function joinSplats(
  parts: readonly JoinPart[],
  line: WalkedLine,
): ArrayBuffer {
  const keeper = keeperOf(line, parts);
  let head: string | null = null;
  let count = 0;
  const bodies: Uint8Array[] = [];
  for (const [i, { ply }] of parts.entries()) {
    const view = readPly(ply);
    const own = cropPly(
      ply,
      view.positions.map((p) => keeper === null || keeper(p) === i),
      view,
    );
    const cropped = readPly(own);
    const numbers = cropped.header.replace(/^element vertex .*$/m, "");
    if (head !== null && numbers !== head)
      throw new Error("The pieces do not hold the same numbers for a splat.");
    head = numbers;
    count += cropped.count;
    bodies.push(new Uint8Array(own, cropped.headerBytes));
  }
  const first = readPly(parts[0]?.ply ?? new ArrayBuffer(0)).header;
  const header = new TextEncoder().encode(
    first.replace(/^element vertex .*$/m, `element vertex ${String(count)}`),
  );
  const out = new Uint8Array(
    bodies.reduce((sum, b) => sum + b.length, header.length),
  );
  out.set(header);
  let at = header.length;
  for (const body of bodies) {
    out.set(body, at);
    at += body.length;
  }
  return out.buffer;
}
