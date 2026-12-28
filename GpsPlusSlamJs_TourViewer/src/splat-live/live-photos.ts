/**
 * The photos of a live run at the size they are trained at, each as one
 * number a pixel, the way the graphics card holds them. The size is the one
 * Splat.js picks for as many photos within the same memory.
 *
 * @see live-photos.ts.md
 */

import { freeFrames, type LensBend } from "../splat-trainer/camera-lens.js";
import {
  SPLAT_JS_MIN_TRAIN_DIM,
  type SplatCameraEntry,
} from "../splat-trainer/splat-js.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import type { DecodedPhoto } from "../splat-trainer/worker-train.js";
import type { TrainerCamera, TrainerPhoto } from "./splat-js/trainer.js";

/** The longest side Splat.js trains at (`TRAIN_MAX_DIM`). */
const MOST_PX = 1600;

/** The size `photos` photos of `width` x `height` are trained at. */
export function trainSize(
  photos: number,
  width: number,
  height: number,
  budgetBytes: number = TRAINER_DEFAULTS.targetMemoryBytes,
): { readonly width: number; readonly height: number } {
  const long = Math.max(width, height);
  const fit = (most: number) => {
    const s = Math.min(1, most / long);
    return {
      width: Math.max(2, Math.round(width * s)),
      height: Math.max(2, Math.round(height * s)),
    };
  };
  const full = Math.min(long, MOST_PX);
  const whole = fit(full);
  const bytes =
    photos * whole.width * whole.height * TRAINER_DEFAULTS.bytesPerPixel;
  if (bytes <= budgetBytes) return whole;
  const smaller = Math.floor(full * Math.sqrt(budgetBytes / bytes));
  return fit(Math.max(SPLAT_JS_MIN_TRAIN_DIM, smaller));
}

/**
 * `image` (opaque RGBA, as decoded) for the trainer; freed from the lens's
 * `bend` when the camera is for a freed photo, with 0 where it then shows
 * nothing. Throws where it cannot be freed: with such a camera a bent photo
 * would train worse than with none.
 */
export function packedPhoto(
  image: DecodedPhoto,
  camera: SplatCameraEntry,
  bend?: LensBend,
): TrainerPhoto {
  const { width: tw, height: th, data } = image;
  if (bend === undefined) {
    // The bytes are the number already: red lowest, as every device that runs
    // a browser orders them.
    return {
      ...{ tw, th },
      packed: new Uint32Array(data.buffer, data.byteOffset, tw * th),
    };
  }
  const rgb = new Float32Array(tw * th * 3);
  for (let i = 0; i < tw * th; i++) {
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (data[i * 4 + c] ?? 0) / 255;
  }
  const why = freeFrames([{ name: camera.image, tw, th, rgb }], [camera], bend);
  if (why !== null) throw new Error(why);
  const packed = new Uint32Array(tw * th);
  const byte = (at: number): number => Math.round((rgb[at] ?? 0) * 255);
  for (let i = 0; i < tw * th; i++) {
    if ((rgb[i * 3] ?? -1) < 0) continue;
    packed[i] =
      ((255 << 24) |
        (byte(i * 3 + 2) << 16) |
        (byte(i * 3 + 1) << 8) |
        byte(i * 3)) >>>
      0;
  }
  return { tw, th, packed };
}

/** `c` for a photo trained `tw` pixels wide. As Splat.js does, the height is
 *  scaled by the width's factor too. */
export function trainerCamera(
  c: SplatCameraEntry,
  tw: number,
  imgIdx: number,
): TrainerCamera {
  const s = tw / c.width;
  return {
    R: c.R_w2c_rowmajor,
    t: c.t_w2c,
    ...{ f: c.fx * s, fy: c.fy * s, cx: c.cx * s, cy: c.cy * s, imgIdx },
  };
}
