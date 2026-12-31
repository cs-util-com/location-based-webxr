/**
 * Where a drawing of a sheet lies over the first one, and how much further it
 * reaches: the arithmetic alone, without a canvas.
 *
 * Sidecar: `drawing-place.ts.md`.
 */

import { BASELINE } from "../../characters/sheet-align";
import type { Box, edgesOf } from "../../theater/library-sheet";
import type { Fit } from "../../theater/stance";

/** Where a picture of its own is against that of the figure, in heights of
 *  that. */
export interface Frame {
  readonly high: number;
  /** How far it reaches up further. */
  readonly above: number;
  /** How far its lower edge is under the line of the feet. */
  readonly under: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Placed {
  /** The canvas that holds the drawing and the box of the figure. */
  readonly canvas: Size;
  /** Where the whole picture is drawn on it. */
  readonly at: { readonly x: number; readonly y: number } & Size;
  readonly frame: Frame;
}

/** The row of the feet in a cell. */
export const feetOf = ({ height }: Pick<Size, "height">): number =>
  Math.round(height * BASELINE);

/** A picture of `size`, opaque within `edges`, a pixel of which is `scale` of
 *  the first drawing's, over the first one, whose figure is in `box` of
 *  `cell`. */
export function placeOver(
  cell: Size,
  box: Box,
  {
    size,
    edges,
    scale,
  }: {
    readonly size: Size;
    readonly edges: ReturnType<typeof edgesOf>;
    readonly scale: number;
  },
  fit: Fit,
): Placed {
  const by = scale * fit.size;
  const feet = feetOf(cell);
  const middle = cell.width / 2;
  const left = middle + fit.right - (size.width / 2) * by;
  const top = feet - fit.up - feetOf(size) * by;
  // The same middle: there the skeleton has its 0.
  const half = Math.ceil(
    Math.max(
      box.w / 2,
      middle - (left + edges.left * by),
      left + edges.right * by - middle,
    ),
  );
  const upper = Math.floor(Math.min(box.y, top + edges.top * by));
  const lower = Math.ceil(Math.max(box.y + box.h, top + edges.bottom * by));
  return {
    canvas: { width: 2 * half, height: lower - upper },
    at: {
      x: left - middle + half,
      y: top - upper,
      width: size.width * by,
      height: size.height * by,
    },
    frame: {
      high: (lower - upper) / box.h,
      above: (box.y - upper) / box.h,
      under: (lower - feet) / box.h,
    },
  };
}
