/**
 * The start points a photo gives: its colours, read at the pixels of its
 * camera, put on its depth readings and on the far background shell. The
 * decoded photo comes in, so all of it is testable without a worker. Pure.
 *
 * @see worker-train.ts.md
 */

import { bentPosition, type LensBend, type Pinhole } from "./camera-lens.js";
import type { SeedPoint } from "./splat-js.js";
import {
  type ColourAt,
  depthSeeds,
  shellSeeds,
  type WindowJob,
  type WindowPhoto,
} from "./splat-inputs.js";

/** A decoded photo: RGBA bytes, row by row. */
export interface DecodedPhoto {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/**
 * The colour of `photo` at pixel (u, v) of a `width` x `height` camera:
 * the photo may be decoded at another size, so (u, v) is scaled to it.
 * Null off the photo.
 */
export function colourSampler(
  photo: DecodedPhoto,
  width: number,
  height: number,
): ColourAt {
  const sx = photo.width / width;
  const sy = photo.height / height;
  return (u, v) => {
    const x = Math.floor(u * sx);
    const y = Math.floor(v * sy);
    if (!(x >= 0 && y >= 0 && x < photo.width && y < photo.height)) {
      return null;
    }
    const i = (y * photo.width + x) * 4;
    return [
      (photo.data[i] ?? 0) / 255,
      (photo.data[i + 1] ?? 0) / 255,
      (photo.data[i + 2] ?? 0) / 255,
    ];
  };
}

/** `colour`, of a photo as it was taken, asked at places of the straight view
 *  its lens `K` would have shown without the bend. */
export const bentColour =
  (colour: ColourAt, K: Pinhole, bend: LensBend): ColourAt =>
  (u, v) =>
    colour(...bentPosition(K, bend, u, v));

/**
 * The start points one photo gives: its depth readings, and the far shell when
 * it grows one. `colour` is the photo as it was taken; with a `bend` the
 * camera is for the photo freed from it.
 */
export function photoSeeds(
  p: WindowPhoto,
  job: Pick<WindowJob, "shellDistanceM" | "shellGridPx">,
  colour: ColourAt,
  bend?: LensBend,
): { readonly depth: SeedPoint[]; readonly shell: SeedPoint[] } {
  const { width, height } = p.camera;
  return {
    depth: depthSeeds(p.depth, width, height, colour),
    shell: p.shell
      ? shellSeeds(
          p.pose,
          p.camera,
          width,
          height,
          { distanceM: job.shellDistanceM, gridPx: job.shellGridPx },
          bend === undefined ? colour : bentColour(colour, p.camera, bend),
        )
      : [],
  };
}
