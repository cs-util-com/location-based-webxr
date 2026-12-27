/**
 * The lower row of a sheet on the maker page: what its drawings are called,
 * and what of it is saved after the author left some out.
 *
 * @see maker-bottom.ts.md
 */

import type { BottomSizes } from "./character-record.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import type { BottomRow } from "./sheet-align.js";

/** In the order of the sheet, counted on from its upper row. */
export const BOTTOM_LABELS = [
  "5. Back",
  "6. Step",
  "7. Raised",
  "8. Hurt",
] as const;

/** The cells to be saved, with their sizes; `null` when nothing of the row is
 *  taken. A drawing in `leftOut` (0-3) is an empty cell. */
export function bottomToSave(
  bottom: BottomRow | undefined,
  leftOut: readonly number[],
): { readonly frames: RgbaImage[]; readonly sizes: BottomSizes } | null {
  if (bottom === undefined || leftOut.length >= bottom.frames.length) {
    return null;
  }
  return {
    frames: bottom.frames.map((frame, i) =>
      leftOut.includes(i) ? blankImage(frame.width, frame.height) : frame,
    ),
    sizes: bottom.sizes.map((size, i) => (leftOut.includes(i) ? null : size)),
  };
}
