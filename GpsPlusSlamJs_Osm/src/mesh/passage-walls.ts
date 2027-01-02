/**
 * The walls of a volume with openings that run through it from face to face,
 * as the tower of a suspension bridge has them for its roads.
 *
 * @see passage-walls.ts.md
 */

import { isCounterClockwise, type EnuPoint } from "./enu.js";
import type { MeshBuilder } from "./mesh-data.js";
import { clipHalf } from "./pedestrian-areas.js";
import { dropClosingPoint, type TriangulationResult } from "./triangulate.js";
import { addWalls } from "./walls.js";

/** An opening's sides, metres to the left of the frame's origin. */
export interface PassageStrip {
  readonly from: number;
  readonly to: number;
}

/** Parallel openings of one volume, all between the same two heights. */
export interface Passage {
  /** The direction they run in, a unit vector. */
  readonly along: EnuPoint;
  /** Apart from each other, in rising order. */
  readonly strips: readonly PassageStrip[];
  readonly floorM: number;
  readonly topM: number;
}

/** Metres to the left of a line through the origin along `along`. */
export const leftOf = (along: EnuPoint, p: EnuPoint): number =>
  along.x * p.y - along.y * p.x;

/** Metres along `along` from the origin. */
export const aheadOf = (along: EnuPoint, p: EnuPoint): number =>
  along.x * p.x + along.y * p.y;

/** `ring` with a corner wherever it crosses a side of a strip. */
function splitAt(
  ring: readonly EnuPoint[],
  { along, strips }: Passage,
): EnuPoint[] {
  const sides = strips.flatMap(({ from, to }) => [from, to]);
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const [la, lb] = [leftOf(along, a), leftOf(along, b)];
    const cuts = sides
      .filter((side) => la < side !== lb < side && la !== side && lb !== side)
      .map((side) => (side - la) / (lb - la))
      .sort((s, t) => s - t);
    return [
      a,
      ...cuts.map((t) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      })),
    ];
  });
}

/** One upright face from `a` to `b`, seen with `a` on the left. */
function addFace(
  builder: MeshBuilder,
  a: EnuPoint,
  b: EnuPoint,
  { floorM, topM }: Passage,
): void {
  const lengthM = Math.hypot(b.x - a.x, b.y - a.y);
  if (lengthM < 1e-6) return;
  const [nx, nz] = [(b.y - a.y) / lengthM, -(b.x - a.x) / lengthM];
  const i0 = builder.vertex(a.x, floorM, a.y, nx, 0, nz);
  const i1 = builder.vertex(b.x, floorM, b.y, nx, 0, nz);
  const i2 = builder.vertex(b.x, topM, b.y, nx, 0, nz);
  const i3 = builder.vertex(a.x, topM, a.y, nx, 0, nz);
  // Reversed for the change of frame, as `addWalls` does.
  builder.triangle(i0, i2, i1);
  builder.triangle(i0, i3, i2);
}

/** Where the line `side` metres to the left runs inside the rings. */
function insideAt(
  rings: readonly (readonly EnuPoint[])[],
  along: EnuPoint,
  side: number,
): [EnuPoint, EnuPoint][] {
  const met = rings
    .flatMap((ring) =>
      ring.flatMap((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const [la, lb] = [leftOf(along, a), leftOf(along, b)];
        if (la < side === lb < side) return [];
        const t = (side - la) / (lb - la);
        return [{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }];
      }),
    )
    .sort((p, q) => aheadOf(along, p) - aheadOf(along, q));
  const pairs: [EnuPoint, EnuPoint][] = [];
  for (let i = 0; i + 1 < met.length; i += 2) {
    pairs.push([met[i]!, met[i + 1]!]);
  }
  return pairs;
}

/** The part of the plan in a strip, level at `heightM`, facing up or down. */
function addLevel(
  builder: MeshBuilder,
  cap: TriangulationResult,
  { along }: Passage,
  { from, to }: PassageStrip,
  heightM: number,
  up: boolean,
): void {
  const corner = (i: number): EnuPoint => cap.vertices[cap.indices[i]!]!;
  for (let t = 0; t + 2 < cap.indices.length; t += 3) {
    const right = clipHalf(
      [corner(t), corner(t + 1), corner(t + 2)],
      (p) => leftOf(along, p) - from,
    );
    const piece = clipHalf(right, (p) => to - leftOf(along, p));
    if (piece.length < 3) continue;
    const at = piece.map((p) =>
      builder.vertex(p.x, heightM, p.y, 0, up ? 1 : -1, 0),
    );
    for (let k = 1; k + 1 < at.length; k += 1) {
      if (up) builder.triangle(at[0]!, at[k + 1]!, at[k]!);
      else builder.triangle(at[0]!, at[k]!, at[k + 1]!);
    }
  }
}

/**
 * Adds the walls of `rings` from `baseM` to `eaveM` with `passage` left open,
 * and the passage's own sides, floor and ceiling.
 */
export function addPassage(
  builder: MeshBuilder,
  rings: readonly (readonly EnuPoint[])[],
  cap: TriangulationResult,
  baseM: number,
  eaveM: number,
  passage: Passage,
): void {
  const { along, strips, floorM, topM } = passage;
  const open = rings.map(dropClosingPoint);
  open.forEach((ring, r) => {
    const split = splitAt(ring, passage);
    addWalls(builder, split, baseM, floorM, r === 0);
    addWalls(builder, split, topM, eaveM, r === 0);
    // `addWalls` takes whole rings; between the two it is wall by wall, each
    // facing away from the plan: outward of an outer ring, into a courtyard.
    const leftTurning = isCounterClockwise(ring) === (r === 0);
    split.forEach((a, i) => {
      const b = split[(i + 1) % split.length]!;
      const middle = (leftOf(along, a) + leftOf(along, b)) / 2;
      if (strips.some(({ from, to }) => middle > from && middle < to)) return;
      if (leftTurning) addFace(builder, a, b, passage);
      else addFace(builder, b, a, passage);
    });
  });
  for (const strip of strips) {
    for (const [a, b] of insideAt(open, along, strip.from)) {
      addFace(builder, b, a, passage);
    }
    for (const [a, b] of insideAt(open, along, strip.to)) {
      addFace(builder, a, b, passage);
    }
    addLevel(builder, cap, passage, strip, floorM, true);
    addLevel(builder, cap, passage, strip, topM, false);
  }
}
