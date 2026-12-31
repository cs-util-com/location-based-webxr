/**
 * A skeleton of a figure whose picture has another edge than before, because
 * its back was left out or its sheet was cut anew.
 *
 * Sidecar: `carried-skeleton.ts.md`.
 */

import type { Pixels } from "./figure-picture";
import { edgesOf } from "./library-sheet";
import { withSpots, type Skeleton } from "./skeleton";

/** Where the resting drawing stands in the picture of its figure, as the points
 *  of a skeleton are counted. */
export interface Rest {
  readonly crown: number;
  readonly feet: number;
  readonly middle: number;
}

/** `idle`: the resting drawing in the picture that the skeleton is made for. */
export function restIn(idle: Pixels): Rest {
  const { left, right, top, bottom } = edgesOf(idle);
  const { width, height } = idle;
  return {
    crown: top / height,
    feet: bottom / height,
    middle: ((left + right) / 2 - width / 2) / height,
  };
}

/** Where a drawing is in its sheet, with its last column and row. */
export interface SheetBox {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** A new cut can give the resting drawing another edge, a sword that it brings
 *  back, while nothing of the body moves in the sheet. `to`: the drawing as it
 *  is cut now, which is at `now` in the sheet. Gives where the edge that it had
 *  at `before` is in that picture. */
export function restOfOldEdge(to: Rest, now: SheetBox, before: SheetBox): Rest {
  const { crown, feet, middle } = to;
  const scale = (feet - crown) / (now.y1 + 1 - now.y0);
  const sideways = (before.x0 + before.x1 - now.x0 - now.x1) / 2;
  return {
    crown: crown + (before.y0 - now.y0) * scale,
    feet: feet + (before.y1 - now.y1) * scale,
    middle: middle + sideways * scale,
  };
}

/** Each point on the same spot of the resting drawing as before; the same
 *  object when that did not move. */
export function carried(skeleton: Skeleton, from: Rest, to: Rest): Skeleton {
  const isSame =
    from.crown === to.crown &&
    from.feet === to.feet &&
    from.middle === to.middle;
  // The sums below could move a point by the last digit.
  if (isSame) return skeleton;
  const scale = (to.feet - to.crown) / (from.feet - from.crown);
  return withSpots(skeleton, ([x, y]) => [
    to.middle + (x - from.middle) * scale,
    to.crown + (y - from.crown) * scale,
  ]);
}
