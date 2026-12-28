/**
 * Where a head ends sideways: the line between it and what rises beside it
 * from the body, such as a raised arm with a torch or a tail. Read from the
 * outlines alone. The figure is cut there, so that the head moves without it.
 *
 * Sidecar: `head-cut.ts.md`.
 */

import {
  outlineOf,
  runsOf,
  type OutlineRow,
  type Pixels,
  type Run,
} from "./figure-picture";
import type { FigureLayout } from "./figure-warp";

/** A line from the top of the picture down to `tip`, below which head and
 *  body are one again. */
export interface CutLine {
  /** Pixels from the left at a row. */
  readonly at: (y: number) => number;
  /** The last row, from the top, in which nothing joins the two sides. */
  readonly tip: number;
  /** Where the body's part begins at the neck, pixels from the left. */
  readonly body: number;
}

export interface HeadCut {
  readonly left: CutLine | null;
  readonly right: CutLine | null;
  /** The columns of the neck, pixels from the left. */
  readonly neck: readonly [from: number, to: number];
  /** The row of the neck, from the top. */
  readonly low: number;
  /** The outline of the head alone. */
  readonly outline: (y: number) => OutlineRow;
}

// All lengths are parts of the picture's height.
/** Steps aside of the line in one row, at most: it has to get out from
 *  between a hand and a hat above it. */
const STEEP = 2;
/** What a step aside costs on top, in opaque pixels: on opaque ground, where
 *  a line across a wrist would be shorter than one along a hand; and on clear
 *  ground, only so that it goes straight where it is free to. */
const ASIDE = { solid: 2, clear: 0.01 } as const;
/** It keeps this far away from both sides where there is room: the
 *  picture is bent along the line, and a soft edge would show it. */
const ROOM = 0.03;
const ROOM_COST = 0.3;
/** With more than this to cut through, hand and head are one shape. */
const MOST_CUT = 0.1;
/** What touches the head and rises less than this above the place hangs down
 *  from it, as a plait or an ear does. */
const RISES = 0.03;
/** How far below the neck the line may go on. */
const BELOW = 0.06;

const isIn = (run: Run, x: number): boolean => run.from <= x && x < run.to;
const middleOf = (run: Run): number => (run.from + run.to) / 2;

/** In how many pictures each pixel is opaque. */
function countSolid(pictures: readonly Pixels[]): Uint8Array {
  const [{ width, height }] = pictures as readonly [Pixels];
  const solid = new Uint8Array(width * height);
  for (const picture of pictures) {
    for (const { y, from, to } of runsOf(picture)) {
      for (let x = from; x < to; x++) solid[y * width + x]! += 1;
    }
  }
  return solid;
}

interface Ground {
  readonly solid: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** What it costs to go through each pixel of row `y`, a step aside left out. */
function costsOf({ solid, width, height }: Ground, y: number): Float32Array {
  const room = ROOM * height;
  const costs = new Float32Array(width);
  const rowAt = y * width;
  const sweep = (from: number, by: 1 | -1): void => {
    let far = room;
    for (let x = from; x >= 0 && x < width; x += by) {
      far = solid[rowAt + x]! > 0 ? 0 : far + 1;
      costs[x]! += ROOM_COST * Math.max(0, 1 - far / room);
    }
  };
  sweep(0, 1);
  sweep(width - 1, -1);
  for (let x = 0; x < width; x++) {
    const count = solid[rowAt + x]!;
    if (count > 0) costs[x] = count;
  }
  return costs;
}

/** The cheapest line from the columns `start` of row `low` up to the top:
 *  the column in each row. */
function cheapestLine(
  ground: Ground,
  low: number,
  [first, end]: readonly [number, number],
): Int32Array {
  const { width, solid } = ground;
  const came = new Int8Array((low + 1) * width);
  let sums = new Float32Array(width).fill(Infinity);
  sums.fill(0, first, end);
  const steps = Array.from({ length: 2 * STEEP + 1 }, (_, i) => i - STEEP);
  for (let y = low - 1; y >= 0; y--) {
    const costs = costsOf(ground, y);
    const next = new Float32Array(width).fill(Infinity);
    for (let x = 0; x < width; x++) {
      const own = solid[y * width + x]!;
      const aside = own > 0 ? own * ASIDE.solid : ASIDE.clear;
      for (const step of steps) {
        const sum =
          (sums[x + step] ?? Infinity) + costs[x]! + aside * Math.abs(step);
        if (sum >= next[x]!) continue;
        next[x] = sum;
        came[y * width + x] = step;
      }
    }
    sums = next;
  }
  const line = new Int32Array(low + 1);
  line[0] = sums.indexOf(Math.min(...sums));
  for (let y = 0; y < low; y++) {
    line[y + 1] = line[y]! + came[y * width + line[y]!]!;
  }
  return line;
}

/** Moves the line to the edge of the body's part where it goes through both:
 *  a piece of a brim would stay on the arm. The edge is read from the clear
 *  rows next to it. */
function alongBody(
  { solid, width }: Ground,
  line: Int32Array,
  side: -1 | 1,
): void {
  const isSolid = (x: number, y: number): boolean => solid[y * width + x]! > 0;
  const edgeAt = (y: number): number | null => {
    for (let x = line[y] ?? width; x >= 0 && x < width; x += side) {
      if (isSolid(x, y)) return side > 0 ? x : x + 1;
    }
    return null;
  };
  for (let y = 0; y < line.length; y++) {
    if (!isSolid(line[y]!, y)) continue;
    let end = y;
    while (end + 1 < line.length && isSolid(line[end + 1]!, end + 1)) end += 1;
    const above = edgeAt(y - 1);
    const below = edgeAt(end + 1);
    const [from, to] = [above ?? below, below ?? above];
    for (let k = y; from !== null && to !== null && k <= end; k++) {
      line[k] = from + ((to - from) * (k - y + 1)) / (end - y + 2);
    }
    y = end;
  }
}

/** The highest row of the piece that begins with `seed` and stays on its
 *  side of the line, above row `low`. */
function topOf(
  { solid, width }: Ground,
  low: number,
  seed: number,
  isOwn: (x: number, y: number) => boolean,
): number {
  const seen = new Uint8Array((low + 1) * width);
  const todo = [low * width + seed];
  let top = low;
  while (todo.length > 0) {
    const at = todo.pop()!;
    const [x, y] = [at % width, Math.floor(at / width)];
    if (seen[at] === 1 || solid[at] === 0 || !isOwn(x, y)) continue;
    seen[at] = 1;
    top = Math.min(top, y);
    if (x > 0) todo.push(at - 1);
    if (x < width - 1) todo.push(at + 1);
    if (y > 0) todo.push(at - width);
    if (y < low) todo.push(at + width);
  }
  return top;
}

/**
 * The cut beside the head of `pictures`, which show one figure in one place;
 * `null` when nothing rises beside it from the body, or cannot be told from
 * it. The first picture says where the head is.
 */
export function headCutOf(
  pictures: readonly Pixels[],
  { neck, neckX = 0 }: FigureLayout,
): HeadCut | null {
  const idle = pictures[0]!;
  const { width, height } = idle;
  const low = Math.min(height - 1, Math.round(neck * height));
  const rows = pictures.map((p) => runsOf(p).filter((run) => run.y === low));
  // Most figures have only their neck there.
  if (rows.every((row) => row.length < 2)) return null;
  const middle = width / 2 + neckX * height;
  const far = (run: Run): number =>
    isIn(run, middle) ? 0 : Math.abs(middleOf(run) - middle);
  const necks = rows.flatMap((row) =>
    row.length === 0 ? [] : [row.reduce((a, b) => (far(b) < far(a) ? b : a))],
  );
  const own = necks[0]!;
  const ground = { solid: countSolid(pictures), width, height };

  function lineOn(side: -1 | 1): CutLine | null {
    const beside = rows
      .flat()
      .filter((run) => !necks.includes(run))
      .filter((run) => side * (middleOf(run) - middleOf(own)) > 0);
    if (beside.length === 0) return null;
    // From the outermost neck to the innermost arm of all the pictures.
    const neckEnd = Math[side > 0 ? "max" : "min"](
      ...necks.map((run) => (side > 0 ? run.to : run.from)),
    );
    const body = Math[side > 0 ? "min" : "max"](
      ...beside.map((run) => (side > 0 ? run.from : run.to)),
    );
    const start: [number, number] =
      side > 0 ? [neckEnd, body] : [body, neckEnd];
    if (start[1] <= start[0]) return null;
    const line = cheapestLine(ground, low, start);
    let [cut, touches] = [0, low];
    line.forEach((x, y) => {
      if (y === low || ground.solid[y * width + x] === 0) return;
      cut += 1;
      touches = Math.min(touches, y);
    });
    if (cut > MOST_CUT * height) return null;
    if (cut > 0) {
      const seed = Math.floor(side > 0 ? body : body - 1);
      const top = topOf(
        ground,
        low,
        seed,
        (x, y) => side * (x - line[y]!) >= (side > 0 ? 0 : 1),
      );
      if (top > touches - RISES * height) return null;
      alongBody(ground, line, side);
    }
    // On down between shoulder and neck, as far as there is nothing.
    const x = line[low]!;
    let tip = low;
    const lowest = Math.min(height - 1, low + BELOW * height);
    while (tip < lowest && ground.solid[(tip + 1) * width + x] === 0) tip += 1;
    return {
      at: (y) => line[Math.min(low, Math.max(0, Math.round(y)))]!,
      tip,
      body,
    };
  }

  const [left, right] = [lineOn(-1), lineOn(1)];
  if (left === null && right === null) return null;
  return {
    left,
    right,
    neck: [own.from, own.to],
    low,
    outline: outlineOf(idle, (y) =>
      y > low ? [own.from, own.to] : [left?.at(y) ?? 0, right?.at(y) ?? width],
    ),
  };
}
