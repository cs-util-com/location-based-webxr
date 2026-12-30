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
