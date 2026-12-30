/**
 * Where water ends at land, and how far a point is from it.
 *
 * @see water-banks.ts.md
 */

import type { EnuPoint } from "./enu.js";

/** From this far on the bank's distance is no longer told, metres. */
export const SHORE_REACH_M = 24;

/**
 * Two pieces of water this close together are one, metres: neighbouring pieces
 * of a river are not always mapped with the same nodes.
 */
const SEAM_M = 0.3;
/** A bank beside other water is asked again in pieces this long, metres. */
const ASKED_M = 4;
/** The squares banks are looked up in, metres: two of them are the reach. */
const SQUARE_M = SHORE_REACH_M / 2;

/** A straight piece of bank, and which way the land lies (a unit vector). */
interface Stretch {
  readonly ax: number;
  readonly ay: number;
  readonly ux: number;
  readonly uy: number;
  readonly outX: number;
  readonly outY: number;
}

const squareOf = (value: number): number => Math.floor(value / SQUARE_M);
const keyOf = (col: number, row: number): number => row * 65_536 + col;

/** Stretches by square, each in every square its box touches. */
class Index {
  private readonly squares = new Map<number, Stretch[]>();

  add(one: Stretch): void {
    const { ax, ay, ux, uy } = one;
    const [west, east] = [Math.min(ax, ax + ux), Math.max(ax, ax + ux)];
    const [south, north] = [Math.min(ay, ay + uy), Math.max(ay, ay + uy)];
    for (let row = squareOf(south); row <= squareOf(north); row += 1) {
      for (let col = squareOf(west); col <= squareOf(east); col += 1) {
        const all = this.squares.get(keyOf(col, row));
        if (all === undefined) this.squares.set(keyOf(col, row), [one]);
        else all.push(one);
      }
    }
  }

  at(col: number, row: number): readonly Stretch[] | undefined {
    return this.squares.get(keyOf(col, row));
  }
}

/** How far along a stretch, 0 to 1, its nearest point to (x, y) lies. */
function nearestAlong(
  { ax, ay, ux, uy }: Stretch,
  x: number,
  y: number,
): number {
  const along = ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy);
  return along < 0 ? 0 : along > 1 ? 1 : along;
}

/** Whether other water begins on the land's side of a stretch's middle. */
function isSeam(one: Stretch, all: Index): boolean {
  const [x, y] = [one.ax + one.ux / 2, one.ay + one.uy / 2];
  for (let row = squareOf(y - SEAM_M); row <= squareOf(y + SEAM_M); row += 1) {
    for (
      let col = squareOf(x - SEAM_M);
      col <= squareOf(x + SEAM_M);
      col += 1
    ) {
      for (const other of all.at(col, row) ?? []) {
        if (one.outX * other.outX + one.outY * other.outY > -0.7) continue;
        const t = nearestAlong(other, x, y);
        const [dx, dy] = [
          other.ax + t * other.ux - x,
          other.ay + t * other.uy - y,
        ];
        // ON THE LAND'S SIDE: the other bank of a ditch lies over the water.
        if (
          Math.hypot(dx, dy) < SEAM_M &&
          dx * one.outX + dy * one.outY > -1e-3
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Cuts a stretch into pieces of at most {@link ASKED_M}. */
function piecesOf(one: Stretch): Stretch[] {
  const count = Math.ceil(Math.hypot(one.ux, one.uy) / ASKED_M);
  const [ux, uy] = [one.ux / count, one.uy / count];
  return Array.from({ length: count }, (_, i) => ({
    ...one,
    ax: one.ax + i * ux,
    ay: one.ay + i * uy,
    ux,
    uy,
  }));
}

/** Collects the ends of the water, then answers how far the nearest bank is. */
export class WaterBanks {
  private readonly ends: Stretch[] = [];
  private banks: Index | undefined;

  /**
   * An end of water from `a` to `b`, with the land in the east or the west. One
   * along a line of equal `y` goes to {@link addLevel}.
   */
  add(a: EnuPoint, b: EnuPoint, isLandEast: boolean): void {
    const [ux, uy] = [b.x - a.x, b.y - a.y];
    const length = Math.hypot(ux, uy);
    if (length < 1e-6) return;
    const side = uy > 0 === isLandEast ? 1 : -1;
    const [outX, outY] = [(side * uy) / length, (-side * ux) / length];
    this.ends.push({ ax: a.x, ay: a.y, ux, uy, outX, outY });
    this.banks = undefined;
  }

  /** An end of water along a line of equal `y`: neither side of it is east. */
  addLevel(west: number, east: number, y: number, isLandNorth: boolean): void {
    if (east - west < 1e-6) return;
    const outY = isLandNorth ? 1 : -1;
    this.ends.push({ ax: west, ay: y, ux: east - west, uy: 0, outX: 0, outY });
    this.banks = undefined;
  }

  /**
   * The ends without the seams: where another piece of water begins within
   * {@link SEAM_M} on the land's side is no bank.
   */
  private settle(): Index {
    const all = new Index();
    for (const end of this.ends) all.add(end);
    const banks = new Index();
    for (const end of this.ends) {
      const pieces = piecesOf(end);
      const open = pieces.filter((piece) => !isSeam(piece, all));
      if (open.length === pieces.length) banks.add(end);
      else for (const piece of open) banks.add(piece);
    }
    return banks;
  }

  /** Metres to the nearest bank, at most {@link SHORE_REACH_M}. */
  distanceM(x: number, y: number): number {
    const banks = (this.banks ??= this.settle());
    const [col, row] = [squareOf(x), squareOf(y)];
    let nearest = SHORE_REACH_M ** 2;
    const look = (c: number, r: number): void => {
      const all = banks.at(c, r);
      if (all === undefined) return;
      for (const one of all) {
        const t = nearestAlong(one, x, y);
        const dx = one.ax + t * one.ux - x;
        const dy = one.ay + t * one.uy - y;
        const d = dx * dx + dy * dy;
        if (d < nearest) nearest = d;
      }
    };
    for (let r = row - 1; r <= row + 1; r += 1) {
      for (let c = col - 1; c <= col + 1; c += 1) look(c, r);
    }
    // THE OUTER SQUARES only where these leave something open.
    if (nearest > SQUARE_M ** 2) {
      for (let r = row - 2; r <= row + 2; r += 1) {
        const step = Math.abs(r - row) === 2 ? 1 : 4;
        for (let c = col - 2; c <= col + 2; c += step) look(c, r);
      }
    }
    return Math.sqrt(nearest);
  }
}
