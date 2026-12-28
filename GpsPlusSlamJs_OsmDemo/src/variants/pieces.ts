/**
 * Small things put together from a few shared models: what the looks of
 * `statues=`, `signs=` and `roofdetails=` place. Plain data, built in the
 * worker and drawn by `piece-objects.ts`.
 *
 * @see pieces.ts.md
 */

import type { PoiMarker } from "osm-h3";

/** One model, placed from the place of the thing it belongs to (its bearer) and ground height. */
export interface Piece {
  /** A name of `piece-models.ts`, or `symbol:<kind>` for a marker's symbol. */
  readonly model: string;
  /** Metres east, north and up from the bearer. */
  readonly x: number;
  readonly y: number;
  readonly up: number;
  /** The yaw of its front, 0 being north, as a marker's `rotationY`. */
  readonly yaw: number;
  /** Width, height and depth, as factors on the model's own size. */
  readonly size: readonly [number, number, number];
  /** Packed sRGB laid over the model's unpainted faces; absent is white. */
  readonly colour?: number;
}

/** Something that stands on the map and is drawn as pieces. */
export interface Assembly {
  /** Metres east and north of the frame's origin. */
  readonly position: { readonly x: number; readonly y: number };
  readonly groundHeightM: number;
  readonly pieces: readonly Piece[];
  readonly cutM?: number;
}

/** A marker with a look on trial: drawn as `pieces`, clicked as before. */
export type LookMarker = PoiMarker & {
  readonly pieces?: readonly Piece[];
  /** Drawn only within this many metres of the camera; absent is always. */
  readonly cutM?: number;
};

/** An upright model at its bearer's own place, `size` times its size. */
export function standing(
  model: string,
  yaw: number,
  size = 1,
  colour?: number,
): Piece {
  return {
    model,
    x: 0,
    y: 0,
    up: 0,
    yaw,
    size: [size, size, size],
    ...(colour === undefined ? {} : { colour }),
  };
}
