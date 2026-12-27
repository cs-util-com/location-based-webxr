/**
 * Whether what was cut from a picture is one character in several poses: a
 * sheet, and not four people who stand beside each other. Where nobody is
 * asked, only a sure yes may cut.
 *
 * @see pose-sheet.ts.md
 */

import type { RgbaImage } from "./rgba-image.js";
import type { SheetAnalysis } from "./sheet-analyze.js";
import { SOLID } from "./sheet-pieces.js";

/** The most that two pictures of one may differ, a share of the figure: head
 *  and body of those that talk, and all of the one that points, whose arm
 *  moves and may put down what it held. */
const DIFFERS = { talking: 0.3, pointing: 0.4 } as const;
/** So much of the colours one has in every pose. */
const COLOURS = 0.75;
/** Every so many pixels are looked at, either way. */
const STEP = 4;
/** Levels of a channel; a colour between two counts for both. */
const LEVELS = 4;

/** How much of `picture` has which colour; all together 1. */
function coloursOf({ data, width, height }: RgbaImage): Float64Array {
  const shares = new Float64Array(LEVELS ** 3);
  let seen = 0;
  for (let y = 0; y < height; y += STEP) {
    for (let x = 0; x < width; x += STEP) {
      const p = (y * width + x) * 4;
      if (data[p + 3]! < SOLID) continue;
      seen += 1;
      let parts: [at: number, share: number][] = [[0, 1]];
      for (const c of [0, 1, 2]) {
        const level = (data[p + c]! / 255) * (LEVELS - 1);
        const low = Math.min(LEVELS - 2, Math.floor(level));
        parts = parts.flatMap(([at, share]) => [
          [at * LEVELS + low, share * (low + 1 - level)],
          [at * LEVELS + low + 1, share * (level - low)],
        ]);
      }
      for (const [at, share] of parts) shares[at] = shares[at]! + share;
    }
  }
  return shares.map((share) => share / Math.max(1, seen));
}

const inCommon = (a: Float64Array, b: Float64Array): number =>
  a.reduce((sum, share, i) => sum + Math.min(share, b[i]!), 0);

/** Nothing lies across the middle half of the figure: it may be two, one
 *  above the other. */
function isInTwo({ data, width, height }: RgbaImage): boolean {
  const rows: boolean[] = [];
  for (let y = 0; y < height; y++) {
    let isAny = false;
    for (let x = 0; x < width && !isAny; x++) {
      isAny = data[(y * width + x) * 4 + 3]! >= SOLID;
    }
    rows.push(isAny);
  }
  const [top, bottom] = [rows.indexOf(true), rows.lastIndexOf(true)];
  const quarter = Math.round((bottom - top) / 4);
  return rows.slice(top + quarter, bottom - quarter + 1).includes(false);
}

/** Whether all of `cut` is surely the same character. */
export function isOneCharacter({
  frames,
  check,
  bottom,
}: Pick<SheetAnalysis, "frames" | "check" | "bottom">): boolean {
  const { bodyDiff, headDiff, beckonDiff } = check;
  if (Math.max(bodyDiff, headDiff) > DIFFERS.talking) return false;
  if (beckonDiff > DIFFERS.pointing) return false;
  if (bottom === undefined) return !frames.some(isInTwo);
  const colours = coloursOf(frames[0]!);
  // Not the back: hair or a cape can hide all that is seen from the front.
  return bottom.frames
    .slice(1)
    .every((one) => inCommon(colours, coloursOf(one)) >= COLOURS);
}
