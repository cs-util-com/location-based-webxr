/**
 * What a sheet that was cut is saved as: the pictures of a `SaveRequest`.
 *
 * @see cut-pictures.ts.md
 */

import type { CharacterAction, SaveRequest } from "./character-library.js";
import { bottomToSave } from "./maker-bottom.js";
import { canvasOf, pngOf } from "./maker-preview.js";
import type { RgbaImage } from "./rgba-image.js";
import { type BottomRow, composeSheet } from "./sheet-align.js";

export interface CutDrawings {
  /** The four of the upper row, as they talk. */
  readonly upper: readonly RgbaImage[];
  readonly bottom?: BottomRow | undefined;
  /** The eight below it. */
  readonly actions?:
    | {
        readonly pictures: readonly HTMLCanvasElement[];
        readonly sizes: readonly number[];
      }
    | undefined;
  /** Those below the upper row that are not taken: 0 (back) to 11. */
  readonly leftOut?: readonly number[];
}

/** Rejects when a picture cannot be written. */
export async function picturesToSave({
  upper,
  bottom,
  actions,
  leftOut = [],
}: CutDrawings): Promise<
  Pick<SaveRequest, "frames" | "image" | "bottom" | "actions">
> {
  const rowOf = (frames: readonly RgbaImage[]): Promise<Blob> =>
    pngOf(canvasOf(composeSheet(frames)));
  const lower = bottomToSave(bottom, leftOut);
  const actionOf = async (
    size: number,
    i: number,
  ): Promise<CharacterAction | null> =>
    leftOut.includes(i + 4)
      ? null
      : { size, picture: await pngOf(actions!.pictures[i]!) };
  // All at once: a browser writes a picture when it is idle, which a page that
  // moves all the time hardly ever is. One after the other, each would wait
  // for a second of its own.
  const [frames, image, row, drawn] = await Promise.all([
    rowOf(upper),
    pngOf(canvasOf(upper[0]!)),
    lower &&
      rowOf(lower.frames).then((picture) => ({ sizes: lower.sizes, picture })),
    Promise.all((actions?.sizes ?? []).map(actionOf)),
  ]);
  return {
    ...{ frames, image },
    ...(row && { bottom: row }),
    ...(actions && { actions: drawn }),
  };
}
