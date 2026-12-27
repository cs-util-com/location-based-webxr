/**
 * How large the figures of a play are drawn side by side: all to one scale,
 * as large as they fit.
 *
 * Sidecar: `cast-fit.ts.md`.
 */

/** One figure on the stage. */
interface Standing {
  /** Of its whole picture, metres. */
  readonly tallM: number;
  /** Its picture's width as a part of its height. */
  readonly ratio: number;
}

/** What the figures have, px. */
interface Room {
  readonly wide: number;
  readonly high: number;
  /** Beside each of them. */
  readonly gap: number;
  /** A name takes at least so much of the width. */
  readonly least: number;
}

/** The tallest one is never smaller than this, px or a part of the stage: then
 *  the stage scrolls. */
const SMALLEST = { px: 96, part: 0.45 } as const;
/** A stage on which only a small figure stands is as high as for this one,
 *  metres: it is seen that it is small. */
const LOWEST_STAGE_M = 1.36;
/** Halving so often finds a scale to less than a pixel. */
const STEPS = 24;

/** Pixels for a metre. */
export function scaleOf(all: readonly Standing[], room: Room): number {
  const highestM = Math.max(LOWEST_STAGE_M, ...all.map((one) => one.tallM));
  const tallest = Math.max(0, room.high) / highestM;
  const widthAt = (k: number): number =>
    all.reduce(
      (sum, { tallM, ratio }) =>
        sum + Math.max(room.least, tallM * ratio * k) + room.gap,
      0,
    );
  if (widthAt(tallest) <= room.wide) return tallest;
  let [fits, isTooWide] = [
    Math.min(
      tallest,
      Math.max(SMALLEST.px, SMALLEST.part * room.high) / highestM,
    ),
    tallest,
  ];
  if (widthAt(fits) > room.wide) return fits;
  for (let i = 0; i < STEPS; i++) {
    const middle = (fits + isTooWide) / 2;
    if (widthAt(middle) <= room.wide) fits = middle;
    else isTooWide = middle;
  }
  return fits;
}
