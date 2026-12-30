/**
 * Whether two drawings of one figure have the same stance: how much their
 * outlines share without the head, once a small shift and a small difference
 * in size between them are undone.
 *
 * Sidecar: `stance.ts.md`.
 */

import { runsOf, type Pixels } from "./figure-picture";
import type { FigureLayout } from "./figure-warp";

/** A drawing as the maker's cut keeps it: the legs in the middle of the
 *  picture, the feet on a line. */
export interface CellDrawing {
  readonly picture: Pixels;
  /** The row of the feet. */
  readonly feet: number;
  /** Its pixels are so many of the first drawing's. */
  readonly scale: number;
}

/** What puts a drawing over the first one: so many times larger about the middle
 *  of its feet, then so far to the right and up, pixels of the first one. */
export interface Fit {
  readonly size: number;
  readonly right: number;
  readonly up: number;
}
export const AS_IT_IS: Fit = Object.freeze({ size: 1, right: 0, up: 0 });

interface Stance {
  /** What both cover of what either covers, 0 to 1. */
  readonly share: number;
  readonly fit: Fit;
}

/** From this share on a drawing has the stance of the first one. How it was
 *  chosen: the sidecar. */
export const SAME_STANCE = 0.84;

/** Rows for the figure's height, to look for the fit and to measure. */
const ROWS = { look: 96, measure: 240 } as const;
/** The first and the last step of the search, and how far it goes. */
const STEP = { first: 0.02, last: 0.002, most: 0.05 } as const;
/** Less than this is no better fit: an edge that is rounded another way. */
const GAIN = 0.002;
/** What is tried around the best fit so far, in steps: size, right, up. Larger
 *  and lower goes together: the middle of the body stays then. */
const MOVES = [
  ...([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, -0.5],
  ] as const),
  ...([
    [-1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
    [-1, 0, 0.5],
  ] as const),
] as const;
/** So far around the head of the first drawing nothing counts: another face
 *  has other hair. Part of the height. */
const AROUND_HEAD = 0.03;
/** What is looked at beside the figure and over it, parts of its height. */
const ROOM = { aside: 1, above: 0.5 } as const;
const SOLID = 127;
/** No hand draws a line twice at the same place: parts of the height. */
const SLACK = 0.015;
/** Around a place, near and at the full way. */
const RING = [0.5, 1].flatMap((far) =>
  Array.from({ length: 8 }, (_, n): readonly [number, number] => [
    far * Math.cos((n * Math.PI) / 4),
    far * Math.sin((n * Math.PI) / 4),
  ]),
);

const isAt = ({ data, width, height }: Pixels, x: number, y: number): boolean =>
  x >= 0 &&
  y >= 0 &&
  x < width &&
  y < height &&
  data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3]! > SOLID;

/** How much of the first drawing `other` shares, and what puts it there.
 *  `layout`: where the head of the first one is. */
export function stanceOf(
  first: CellDrawing,
  other: CellDrawing,
  layout: FigureLayout,
): Stance {
  const { picture, feet } = first;
  const { width, height } = picture;
  const crown = layout.crownTop * height;
  const neck = layout.neck * height;
  const tall = Math.max(1, feet - crown);
  const middle = width / 2 + (layout.neckX ?? 0) * height;
  // Of each row only what is nearest to the neck: a staff beside the head is
  // none of it. A hand that touches the hat is not wider than a brim.
  const nearest = new Map<number, number>();
  const half = new Map<number, number>();
  for (const { y, from, to } of runsOf(picture)) {
    if (y < crown || y >= neck) continue;
    const far = Math.max(from - middle, middle - to, 0);
    if (far >= (nearest.get(y) ?? Infinity)) continue;
    nearest.set(y, far);
    half.set(y, Math.max(middle - from, to - middle));
  }
  const wide = Math.min(neck - crown, Math.max(0, ...half.values()));
  const near = AROUND_HEAD * tall;
  const isHead = (x: number, y: number): boolean =>
    y < neck && y > crown - near && Math.abs(x - middle) < wide + near;

  /** Places to look at, from the middle of the feet, and which of them the
   *  first drawing covers. */
  function placesIn(rows: number) {
    const step = tall / rows;
    const xs: number[] = [];
    const ys: number[] = [];
    const own: boolean[] = [];
    for (let y = step / 2; y < (1 + ROOM.above) * tall; y += step) {
      for (let x = step / 2 - ROOM.aside * tall; x < tall; x += step) {
        if (isHead(width / 2 + x, feet - y)) continue;
        xs.push(x);
        ys.push(y);
        own.push(isAt(picture, width / 2 + x, feet - y));
      }
    }
    return { xs, ys, own };
  }
  const hasFirst = (x: number, y: number): boolean =>
    isAt(picture, width / 2 + x, feet - y);
  /** `slack`: what one covers counts as shared when the other covers
   *  something so near to it. */
  function shareOf(
    { xs, ys, own }: ReturnType<typeof placesIn>,
    { size, right, up }: Fit,
    slack = 0,
  ): number {
    const by = size * other.scale;
    const hasOther = (x: number, y: number): boolean =>
      isAt(
        other.picture,
        other.picture.width / 2 + (x - right * tall) / by,
        other.feet - (y - up * tall) / by,
      );
    const isNear = (has: typeof hasOther, x: number, y: number): boolean =>
      slack > 0 &&
      RING.some(([dx, dy]) =>
        has(x + dx * slack * tall, y + dy * slack * tall),
      );
    let [both, either] = [0, 0];
    for (let i = 0; i < own.length; i++) {
      const [x, y] = [xs[i]!, ys[i]!];
      const isOther = hasOther(x, y);
      if (own[i] !== isOther) {
        either++;
        if (isNear(own[i] ? hasOther : hasFirst, x, y)) both++;
        continue;
      }
      if (own[i] && isOther) both++;
      if (own[i] || isOther) either++;
    }
    return either === 0 ? 0 : both / either;
  }

  const rough = placesIn(ROWS.look);
  let fit = AS_IT_IS;
  let best = shareOf(rough, fit);
  for (let step: number = STEP.first; step >= STEP.last; step /= 2) {
    for (let isBetter = true; isBetter;) {
      isBetter = false;
      for (const [size, right, up] of MOVES) {
        const next = {
          size: fit.size + size * step,
          right: fit.right + right * step,
          up: fit.up + up * step,
        };
        const isFar = (["size", "right", "up"] as const).some(
          (key) => Math.abs(next[key] - AS_IT_IS[key]) > STEP.most,
        );
        const share = isFar ? 0 : shareOf(rough, next);
        if (share > best + GAIN) [fit, best, isBetter] = [next, share, true];
      }
    }
  }
  return {
    share: shareOf(placesIn(ROWS.measure), fit, SLACK),
    fit: { ...fit, right: fit.right * tall, up: fit.up * tall },
  };
}
