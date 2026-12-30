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
  const drawn: (CharacterAction | null)[] = [];
  const frames = await rowOf(upper);
  const image = await pngOf(canvasOf(upper[0]!));
  const row = lower && {
    sizes: lower.sizes,
    picture: await rowOf(lower.frames),
  };
  for (const [i, size] of (actions?.sizes ?? []).entries()) {
    const isOut = leftOut.includes(i + 4);
    drawn.push(
      isOut ? null : { size, picture: await pngOf(actions!.pictures[i]!) },
    );
  }
  return {
    ...{ frames, image },
    ...(row && { bottom: row }),
    ...(actions && { actions: drawn }),
  };
}
