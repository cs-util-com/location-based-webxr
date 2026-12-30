/**
 * What a sheet has below its upper row on the maker page: what the drawings are
 * called, and what of the lower row is saved after the author left some out.
 *
 * @see maker-bottom.ts.md
 */

import { type BottomSizes, POSE_NAMES } from "./character-record.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import type { BottomRow } from "./sheet-align.js";

/** In the order of the sheet, counted on from its upper row: the lower row (0
 *  to 3) and the eight drawings below it (4 to 11). */
export const LOWER_LABELS: readonly string[] = POSE_NAMES.slice(4).map(
  (name, i) => `${i + 5}. ${name.charAt(0).toUpperCase()}${name.slice(1)}`,
);

/** The cells to be saved, with their sizes; `null` when nothing of the row is
 *  taken. A drawing in `leftOut` (0-3; others are none of the row) is an empty
 *  cell. */
export function bottomToSave(
  bottom: BottomRow | undefined,
  leftOut: readonly number[],
): { readonly frames: RgbaImage[]; readonly sizes: BottomSizes } | null {
  if (bottom === undefined) return null;
  if (bottom.frames.every((_, i) => leftOut.includes(i))) return null;
  return {
    frames: bottom.frames.map((frame, i) =>
      leftOut.includes(i) ? blankImage(frame.width, frame.height) : frame,
    ),
    sizes: bottom.sizes.map((size, i) => (leftOut.includes(i) ? null : size)),
  };
}
