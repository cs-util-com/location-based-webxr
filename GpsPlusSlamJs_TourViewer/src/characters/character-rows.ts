/**
 * The picture of a character with a lower row: its two rows, each a sheet of
 * four cells, one above the other. The library keeps them as two pictures; a
 * file that people hand on has them in one, so that who looks at it sees all
 * eight poses.
 *
 * @see character-rows.ts.md
 */

import { SHEET_H, SHEET_W } from "./character-exchange.js";
import { pngOf } from "./maker-preview.js";
import type { RgbaImage } from "./rgba-image.js";

/** Both rows as one PNG, the lower one below. Drawn straight from the decoder
 *  into one canvas, one row at a time: the only large thing held is that
 *  canvas (16 MB). Rejects when one of them does not decode. */
export async function stackRows(upper: Blob, lower: Blob): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_W;
  canvas.height = 2 * SHEET_H;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("this device cannot draw the picture");
  for (const [i, row] of [upper, lower].entries()) {
    // Read as stored, so that a soft edge is rounded once, by this canvas.
    const picture = await createImageBitmap(row, {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    try {
      // One sheet of it at most, so that no row reaches into the other.
      const cell = [SHEET_W, SHEET_H] as const;
      ctx.drawImage(picture, 0, 0, ...cell, 0, i * SHEET_H, ...cell);
    } finally {
      picture.close();
    }
  }
  return pngOf(canvas);
}

/** The upper and the lower half of `tall`, on the same bytes. */
export function rowsOf(tall: RgbaImage): readonly [RgbaImage, RgbaImage] {
  const { width, data } = tall;
  const height = tall.height / 2;
  const half = width * height * 4;
  return [
    { width, height, data: data.subarray(0, half) },
    { width, height, data: data.subarray(half) },
  ];
}
