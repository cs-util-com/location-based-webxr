/**
 * What of a sheet's lower row is saved after the author left some of its
 * drawings out.
 *
 * @see maker-bottom.ts.md
 */

import type { BottomSizes } from "./character-record.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import type { BottomRow } from "./sheet-align.js";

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
