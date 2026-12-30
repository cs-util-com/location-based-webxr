/**
 * The picture of a character with more than one row: its two rows, each a sheet
 * of four cells, one above the other, and under them the eight square drawings
 * of a sheet of 16, four in a row. The library keeps them as pictures of their
 * own; a file that people hand on has them in one, so that who looks at it sees
 * all poses.
 *
 * @see character-rows.ts.md
 */

import { SHEET_H, SHEET_W } from "./character-exchange.js";
import type { CharacterActions } from "./character-library.js";
import type { BottomSizes } from "./character-record.js";
import { pngOf } from "./maker-preview.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";

/** Width and height of one of the eight drawings, and how many are in a row. */
const SQUARE = SHEET_W / 4;

/** Where drawing `i` of the eight is among them. */
const placeOf = (i: number) => ({
  x: (i % 4) * SQUARE,
  y: Math.floor(i / 4) * SQUARE,
});

/** Both rows as one PNG, the lower one below (its place stays empty without
 *  one, and the cell of a drawing that is `null` in `lowerSizes`), and under them the drawings of `actions`, where there are any. Drawn
 *  straight from the decoder into one canvas, one picture at a time: the only
 *  large thing held is that canvas (16 MB, with `actions` 24). Rejects when one
 *  of them does not decode. */
export async function stackRows(
  upper: Blob,
  lower: Blob | undefined,
  actions?: CharacterActions,
  lowerSizes: BottomSizes = [],
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_W;
  canvas.height = (actions ? 3 : 2) * SHEET_H;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("this device cannot draw the picture");
  const draw = async (
    from: Blob | undefined,
    cell: readonly [w: number, h: number],
    x: number,
    y: number,
  ): Promise<void> => {
    if (from === undefined) return;
    // Read as stored, so that a soft edge is rounded once, by this canvas.
    const picture = await createImageBitmap(from, {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    try {
      // One cell of it at most, so that none reaches into another.
      ctx.drawImage(picture, 0, 0, ...cell, x, y, ...cell);
    } finally {
      picture.close();
    }
  };
  await draw(upper, [SHEET_W, SHEET_H], 0, 0);
  await draw(lower, [SHEET_W, SHEET_H], 0, SHEET_H);
  // The library keeps the picture of a drawing that was left out.
  for (const [i, size] of lowerSizes.entries()) {
    if (size === null) ctx.clearRect(i * SQUARE, SHEET_H, SQUARE, SHEET_H);
  }
  for (const [i, one] of (actions ?? []).entries()) {
    const { x, y } = placeOf(i);
    await draw(one?.picture, [SQUARE, SQUARE], x, 2 * SHEET_H + y);
  }
  return pngOf(canvas);
}

/** The `count` rows of `tall`, equally high, on the same bytes. */
export function rowsOf(tall: RgbaImage, count: number): RgbaImage[] {
  const { width, data } = tall;
  const height = tall.height / count;
  const size = width * height * 4;
  return Array.from({ length: count }, (_, i) => {
    return { width, height, data: data.subarray(i * size, (i + 1) * size) };
  });
}

/** Drawing `i` of the eight in `row`, the third of a picture of all 16: a
 *  picture of its own. */
export function squareOf(row: RgbaImage, i: number): RgbaImage {
  const { x, y } = placeOf(i);
  const out = blankImage(SQUARE, SQUARE);
  for (let line = 0; line < SQUARE; line++) {
    const from = ((y + line) * row.width + x) * 4;
    out.data.set(row.data.subarray(from, from + SQUARE * 4), line * SQUARE * 4);
  }
  return out;
}
