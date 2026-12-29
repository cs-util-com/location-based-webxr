/**
 * The splats of a live run as a splat file: what the view shows and the page
 * saves. As in Splat.js's own export the opacities carry the trainer's
 * correction for thin splats and the invisible ones are left out; with a
 * `keepM` those far from every camera are too, as in the trainer page.
 *
 * @see splat-file.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";

import { shellCrop } from "../splat-trainer/splat-ownership.js";
import { bakeOpacityCompensation, gaussiansToPly } from "./splat-js/ply.js";
import { ROW } from "./start-discs.js";

/** The logit of the smallest opacity a picture can show, 1 of 255. */
const INVISIBLE = Math.log(1 / 254);

export interface SplatValues {
  /** {@link ROW} numbers a splat. */
  readonly data: Float32Array;
  readonly n: number;
  /** `shK` colour values for each of three channels a splat, or null. */
  readonly sh: Float32Array | null;
  readonly shK: number;
}

/** What the file needs to know of the run. */
export interface FileFrame {
  /** Focal length of a photo as trained, px. */
  readonly f: number;
  /** Where every photo was taken. */
  readonly cameras: readonly Readonly<Vector3>[];
  readonly dilate: number;
  /** Splats farther than this from all of `trained` are left out; null keeps
   *  them all. */
  readonly keepM: number | null;
  readonly trained: readonly Vector3[];
}

export function splatFile(
  { data, n, sh, shK }: SplatValues,
  frame: FileFrame,
): { readonly ply: Blob; readonly splats: number } {
  const eyes = Float32Array.from(frame.cameras.flat());
  const baked = bakeOpacityCompensation(data, n, frame.f, eyes, frame.dilate);
  const at = (i: number): Vector3 => [
    baked[i * ROW] ?? NaN,
    baked[i * ROW + 1] ?? NaN,
    baked[i * ROW + 2] ?? NaN,
  ];
  const near =
    frame.keepM === null
      ? null
      : shellCrop(
          Array.from({ length: n }, (_, i) => at(i)),
          frame.trained,
          frame.keepM,
        );
  const perSh = shK * 3;
  let kept = 0;
  // Moved to the front in place: both arrays are this call's own.
  for (let i = 0; i < n; i++) {
    if (
      (near !== null && near[i] !== true) ||
      !((baked[i * ROW + 13] ?? -99) > INVISIBLE)
    ) {
      continue;
    }
    baked.copyWithin(kept * ROW, i * ROW, (i + 1) * ROW);
    sh?.copyWithin(kept * perSh, i * perSh, (i + 1) * perSh);
    kept++;
  }
  return { ply: gaussiansToPly(baked, kept, sh, shK), splats: kept };
}
