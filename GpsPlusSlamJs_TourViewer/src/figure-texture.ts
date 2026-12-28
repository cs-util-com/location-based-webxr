/**
 * A cut-out figure as a texture whose soft edge keeps the figure's colours.
 *
 * Sidecar: `figure-texture.ts.md`.
 */

import {
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Texture,
} from "three";

/** As `getImageData` gives them. */
export type Pixels = Pick<ImageData, "data" | "width" | "height">;

/** Under this a canvas has rounded the colour of a pixel too far to use it. */
const TRUSTED_ALPHA = 48;

/**
 * Gives every pixel that is clear, or nearly so, the colour of the nearest
 * one with a colour in its row, or else of the nearest such row. Its alpha
 * stays. The graphics chip mixes neighbours, and a clear pixel of a canvas is
 * black: hair would get a dark fringe.
 */
export function bleedColours({ data, width, height }: Pixels): void {
  const copy = (from: number, to: number): void => {
    data[to] = data[from]!;
    data[to + 1] = data[from + 1]!;
    data[to + 2] = data[from + 2]!;
  };
  /** Rows with a colour in them. */
  const filled: number[] = [];
  for (let y = 0; y < height; y++) {
    const start = y * width;
    let last = -1;
    for (let x = 0; x < width; x++) {
      if (data[(start + x) * 4 + 3]! < TRUSTED_ALPHA) continue;
      // Half of the gap each; all of it before the first one.
      const half = last < 0 ? 0 : Math.ceil((last + x) / 2);
      for (let i = last + 1; i < x; i++) {
        copy((start + (i < half ? last : x)) * 4, (start + i) * 4);
      }
      last = x;
    }
    if (last < 0) continue;
    for (let i = last + 1; i < width; i++) {
      copy((start + last) * 4, (start + i) * 4);
    }
    filled.push(y);
  }
  if (filled.length === 0) return;
  let next = 0;
  for (let y = 0; y < height; y++) {
    while (
      next + 1 < filled.length &&
      Math.abs(filled[next + 1]! - y) <= Math.abs(filled[next]! - y)
    ) {
      next++;
    }
    const from = filled[next]!;
    if (from === y) continue;
    for (let x = 0; x < width; x++) {
      copy((from * width + x) * 4, (y * width + x) * 4);
    }
  }
}

/** `canvas` as a texture for a material that blends. Reads all its pixels:
 *  made ahead, never in a frame. */
export function figureTexture(
  canvas: HTMLCanvasElement,
  { anisotropy = 1 }: { readonly anisotropy?: number } = {},
): Texture {
  const pixels = canvas
    .getContext("2d")!
    .getImageData(0, 0, canvas.width, canvas.height);
  bleedColours(pixels);
  // The pixels and not the canvas, which forgets the colour of a clear one.
  const texture = new Texture(pixels);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
