/**
 * The walked line as a small drawing: the recording's own way, seen from
 * above, turned so that its long side lies flat, and any part of it cut out
 * by its walked metres. Pure.
 *
 * @see walk-picture.ts.md
 */

import type { WalkedLine } from "../splat-view/splat-package-format.js";

/** The drawing's width, and the least and most its height may be. */
const WIDTH = 320;
const HEIGHTS = { min: 24, max: 96 } as const;
/** Room for the line's own thickness and the dot at its start. */
const MARGIN = 8;

export interface WalkPicture {
  readonly width: number;
  readonly height: number;
  /** Where the walk starts. */
  readonly start: readonly [number, number];
  /** The way between two walked metres, as an SVG path; "" for none. */
  path(fromM: number, toM: number): string;
}

interface Place {
  readonly atM: number;
  readonly x: number;
  readonly y: number;
}

/** The direction (radians) in which `points` spread the most. */
function longSide(points: readonly Place[]): number {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let [xx, yy, xy] = [0, 0, 0];
  for (const { x, y } of points) {
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
    xy += (x - mx) * (y - my);
  }
  return Math.atan2(2 * xy, xx - yy) / 2;
}

const between = (a: Place, b: Place, atM: number): Place => {
  const long = b.atM - a.atM;
  const t = long > 0 ? (atM - a.atM) / long : 0;
  return { atM, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

/** The part of one unbroken `piece` between two walked metres. */
function part(piece: readonly Place[], fromM: number, toM: number): Place[] {
  const out: Place[] = [];
  piece.forEach((p, i) => {
    const before = piece[i - 1];
    if (before !== undefined) {
      if (before.atM < fromM && fromM < p.atM)
        out.push(between(before, p, fromM));
      if (before.atM < toM && toM < p.atM) out.push(between(before, p, toM));
    }
    if (p.atM >= fromM && p.atM <= toM) out.push(p);
  });
  return out;
}

const at = (n: number): string => n.toFixed(1);

/** The drawing of `line`; null for a line without a point. */
export function walkPicture(line: WalkedLine): WalkPicture | null {
  const seen = line.map((piece) =>
    piece.map(({ atM, position }): Place => ({
      atM,
      x: position[0],
      y: position[2],
    })),
  );
  const all = seen.flat();
  const [first, last] = [all[0], all.at(-1)];
  if (first === undefined || last === undefined) return null;
  const turn = longSide(all);
  // Of the two ways to lie flat, the one that starts on the left.
  const flip =
    (last.x - first.x) * Math.cos(turn) + (last.y - first.y) * Math.sin(turn) <
    0;
  const angle = -turn + (flip ? Math.PI : 0);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turned = (p: Place): Place => ({
    atM: p.atM,
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  });
  const flat = seen.map((piece) => piece.map(turned));
  const xs = flat.flat().map((p) => p.x);
  const ys = flat.flat().map((p) => p.y);
  const least = (v: readonly number[]): number =>
    v.reduce((a, b) => Math.min(a, b), Infinity);
  const most = (v: readonly number[]): number =>
    v.reduce((a, b) => Math.max(a, b), -Infinity);
  const [left, top] = [least(xs), least(ys)];
  const [wide, high] = [most(xs) - left, most(ys) - top];
  const room = { x: WIDTH - 2 * MARGIN, y: HEIGHTS.max - 2 * MARGIN };
  const scale = Math.min(
    room.x / Math.max(wide, 1e-6),
    room.y / Math.max(high, 1e-6),
    // A walk of a few steps is a short line, not a wide one.
    room.x / 5,
  );
  const height = Math.max(HEIGHTS.min, high * scale + 2 * MARGIN);
  const shift = {
    x: (WIDTH - wide * scale) / 2,
    y: (height - high * scale) / 2,
  };
  const placed = flat.map((piece) =>
    piece.map(({ atM, x, y }): Place => ({
      atM,
      x: (x - left) * scale + shift.x,
      y: (y - top) * scale + shift.y,
    })),
  );
  const start = placed.flat()[0] ?? { x: 0, y: 0 };
  return {
    width: WIDTH,
    height: Math.round(height),
    start: [Number(at(start.x)), Number(at(start.y))],
    path: (fromM, toM) =>
      (toM > fromM ? placed : [])
        .map((piece) => part(piece, fromM, toM))
        .filter((points) => points.length > 1)
        .map(
          (points) =>
            `M${points.map((p) => `${at(p.x)} ${at(p.y)}`).join("L")}`,
        )
        .join(""),
  };
}
