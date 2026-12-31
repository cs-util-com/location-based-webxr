/** Test-only: somebody in the middle of a step to the picture's right, of plain
 *  shapes, with both feet tipped as asked. */

import type { Pixels } from "../theater/figure-picture";
import type { Spot } from "../theater/skeleton";
import { drawn, oval, rect } from "./figure-pixels";

export const STEP_PICTURE = { w: 300, h: 420 } as const;
/** Where the ankles are drawn, pixels. */
export const DRAWN_ANKLES = { R: [92, 364], L: [204, 364] } as const;

const limb =
  (points: readonly Spot[], half: number) =>
  (x: number, y: number): boolean =>
    points.slice(1).some(([bx, by], n) => {
      const [ax, ay] = points[n]!;
      const [dx, dy] = [bx - ax, by - ay];
      const k = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const at = Math.max(0, Math.min(1, k));
      return Math.hypot(x - ax - at * dx, y - ay - at * dy) <= half;
    });
/** Longer to its toes than to its heel; toes up is more than 0. */
const foot =
  ([ax, ay]: readonly [number, number], tip: number) =>
  (x: number, y: number): boolean => {
    const [c, s] = [Math.cos(tip), Math.sin(tip)];
    const along = (x - ax) * c - (y - ay) * s;
    const down = (x - ax) * s + (y - ay) * c;
    return along >= -16 && along < 46 && down >= -2 && down < 30;
  };

export function stepFigure({
  rear = 0,
  front = 0,
  skirt = 0,
  joined = 0,
  hasStaff = false,
}: {
  readonly rear?: number;
  readonly front?: number;
  /** How far down it hangs over the legs, pixels. */
  readonly skirt?: number;
  /** So high over the ground both feet are one, pixels. */
  readonly joined?: number;
  /** Upright through the front hand. */
  readonly hasStaff?: boolean;
} = {}): Pixels {
  const { w, h } = STEP_PICTURE;
  const { R, L } = DRAWN_ANKLES;
  return drawn(w, h, [
    oval(156, 48, 36, 42),
    rect(142, 84, 26, 24),
    rect(114, 102, 76, 142),
    ...(skirt > 0 ? [rect(100, 230, 104, 14 + skirt)] : []),
    limb(
      [
        [118, 114],
        [84, 168],
        [62, 214],
      ],
      11,
    ),
    limb(
      [
        [186, 114],
        [222, 166],
        [250, 204],
      ],
      11,
    ),
    ...(joined > 0 ? [rect(76, 394 - joined, 174, joined)] : []),
    ...(hasStaff ? [rect(247, 60, 7, 250)] : []),
    limb([[134, 236], [116, 302], R], 15),
    limb([[170, 236], [196, 300], L], 15),
    foot(R, rear),
    foot(L, front),
  ]);
}

/** The same person from the front, standing. */
export const standingFigure = (): Pixels =>
  drawn(STEP_PICTURE.w, STEP_PICTURE.h, [
    oval(150, 48, 36, 42),
    rect(137, 84, 26, 24),
    rect(108, 102, 84, 142),
    limb(
      [
        [112, 114],
        [82, 168],
        [72, 220],
      ],
      11,
    ),
    limb(
      [
        [188, 114],
        [218, 168],
        [228, 220],
      ],
      11,
    ),
    rect(112, 236, 30, 158),
    rect(158, 236, 30, 158),
  ]);
