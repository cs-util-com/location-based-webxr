/**
 * What the warped figure needs to know of its picture: where its outline
 * runs, row by row, and how it looks from behind. Works on plain pixels.
 *
 * Sidecar: `figure-picture.ts.md`.
 */

import { MathUtils } from "three";

/** As `getImageData` gives them. */
export type Pixels = Pick<ImageData, "data" | "width" | "height">;

/** One row of an outline, pixels from the picture's middle. */
export interface OutlineRow {
  readonly mid: number;
  readonly half: number;
}

// All lengths are parts of the picture's height.
/** The drawn line around the figure stays as it is. */
const INK = 0.009;
/** The colour that is carried on is taken this far inside the outline. */
const DEEP = 0.018;
/** Rows this far away vote on that colour: a line or a cuff that only a few
 *  rows have would become a stripe across the back. */
const COLOUR_REACH = 0.055;
/** Rows this far away belong to one outline: the points of a crown are one
 *  shape to the warp. */
const OUTLINE_REACH = 0.045;

export interface Run {
  readonly y: number;
  readonly from: number;
  /** Excluded. */
  readonly to: number;
}

/** Every stretch of opaque pixels of every row. */
export function runsOf({ data, width, height }: Pixels): Run[] {
  const runs: Run[] = [];
  for (let y = 0; y < height; y++) {
    let from = -1;
    for (let x = 0; x <= width; x++) {
      const isSolid = x < width && data[(y * width + x) * 4 + 3]! > 127;
      if (isSolid && from < 0) from = x;
      if (isSolid || from < 0) continue;
      runs.push({ y, from, to: x });
      from = -1;
    }
  }
  return runs;
}

/** Of `list`, places in `data`, the one whose brightness is the middle one. */
function middlePixel(data: Pixels["data"], list: readonly number[]): number {
  const light = (o: number): number =>
    data[o]! * 0.3 + data[o + 1]! * 0.6 + data[o + 2]! * 0.1;
  const sorted = [...list].sort((a, b) => light(a) - light(b));
  return sorted[sorted.length >> 1]!;
}

/** Which of `runs`, up to `reach` of them before and after the one at `i`,
 *  lie over or under it: a torch beside a head has no say in the colour of
 *  the hair. */
function nearRuns(runs: readonly Run[], i: number, reach: number): number[] {
  const { from, to } = runs[i]!;
  const near: number[] = [];
  const end = Math.min(runs.length - 1, i + reach);
  for (let k = Math.max(0, i - reach); k <= end; k++) {
    if (runs[k]!.from < to && from < runs[k]!.to) near.push(k);
  }
  return near;
}

/**
 * Turns the front of a figure into its back, in place: what wraps round the
 * outline (hair, crown, robe) is carried on across the inside, which takes
 * the face and the front of the clothes away.
 */
export function paintBackOver(picture: Pixels): void {
  const { data, width, height } = picture;
  const front = data.slice();
  const ink = Math.round(height * INK);
  const deep = Math.round(height * DEEP);
  const reach = Math.round(height * COLOUR_REACH);
  const runs = runsOf(picture).filter((run) => run.to - run.from > 2 * deep);
  const lefts = runs.map(({ y, from }) => (y * width + from + deep) * 4);
  const rights = runs.map(({ y, to }) => (y * width + to - 1 - deep) * 4);
  runs.forEach(({ y, from, to }, i) => {
    const near = nearRuns(runs, i, reach);
    const left = middlePixel(
      front,
      near.map((k) => lefts[k]!),
    );
    const right = middlePixel(
      front,
      near.map((k) => rights[k]!),
    );
    for (let x = from + ink; x < to - ink; x++) {
      const part = (x - from) / (to - from);
      for (let c = 0; c < 3; c++) {
        data[(y * width + x) * 4 + c] = MathUtils.lerp(
          front[left + c]!,
          front[right + c]!,
          part,
        );
      }
    }
  });
}

/** Turns the picture the other way round, in place: what is on its left is on
 *  its right. */
export function mirror({ data, width, height }: Pixels): void {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  for (let y = 0; y < height; y++) {
    pixels.subarray(y * width, (y + 1) * width).reverse();
  }
}

/** The outline at `y` pixels from the top; `half` is 0 where nothing is.
 *  `within` says which stretch of a row counts: all of it unless given. */
export function outlineOf(
  picture: Pixels,
  within?: (y: number) => readonly [from: number, to: number],
): (y: number) => OutlineRow {
  const { width, height } = picture;
  const rows = Array.from({ length: height }, () => ({ from: width, to: 0 }));
  for (const { y, from, to } of runsOf(picture)) {
    const [left, right] = within?.(y) ?? [0, width];
    if (to <= left || from >= right) continue;
    const row = rows[y]!;
    row.from = Math.min(row.from, Math.max(from, left));
    row.to = Math.max(row.to, Math.min(to, right));
  }
  const reach = height * OUTLINE_REACH;
  return (y) => {
    const near = rows.slice(
      Math.max(0, Math.round(y - reach)),
      Math.max(1, Math.round(y + reach)),
    );
    const from = Math.min(...near.map((row) => row.from));
    const to = Math.max(...near.map((row) => row.to));
    return to > from
      ? { mid: (from + to - width) / 2, half: (to - from) / 2 }
      : { mid: 0, half: 0 };
  };
}
