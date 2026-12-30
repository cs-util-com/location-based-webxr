/**
 * The splats of a live run as a splat file, and back: what the view shows, the
 * page saves and an interrupted run goes on from. As in Splat.js's own export the opacities carry the trainer's
 * correction for thin splats and the invisible ones are left out; with a
 * `keepM` those far from every camera are too, as in the trainer page.
 *
 * @see splat-file.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";

import { readPly } from "../splat-trainer/ply-crop.js";
import { shellCrop } from "../splat-trainer/splat-ownership.js";
import {
  bakeOpacityCompensation,
  gaussiansToPly,
  unbakeOpacityCompensation,
} from "./splat-js/ply.js";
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

/** Where the trainer keeps the numbers that a file has under these names. */
const COLUMNS = [
  ...["x", "y", "z", "scale_0", "scale_1", "scale_2"],
  ...["rot_0", "rot_1", "rot_2", "rot_3"],
  ...["f_dc_0", "f_dc_1", "f_dc_2", "opacity"],
] as const;
const COLOUR_AT = 10;
/** The file's colour is a share of full brightness over this constant. */
const SH_C0 = 0.28209479177387814;
/** Colours this near to black and white and no nearer: their logits would be
 *  endless. */
const EDGE = 1e-6;

/** The trainer's form of a colour as the file has it. */
function colourLogit(inFile: number): number {
  const share = Math.min(1 - EDGE, Math.max(EDGE, inFile * SH_C0 + 0.5));
  return Math.log(share / (1 - share));
}

/**
 * The splats of a file that {@link splatFile} wrote, in the trainer's form;
 * `frame` as it was then. A splat with a number that is none is left out.
 * Throws for a file that is no splat file or holds no splat to train.
 */
export function splatValues(
  ply: ArrayBuffer,
  frame: Pick<FileFrame, "f" | "cameras" | "dilate">,
): SplatValues {
  const { count, header, headerBytes, stride } = readPly(ply);
  const names = [...header.matchAll(/^property float (\S+)$/gm)].map(
    (m) => m[1] ?? "",
  );
  const at = COLUMNS.map((name) => {
    const k = names.indexOf(name);
    if (k < 0) throw new Error(`The splat file has no ${name}.`);
    return k;
  });
  const perSh = names.filter((s) => s.startsWith("f_rest_")).length;
  const shAt = names.indexOf("f_rest_0");
  const width = stride / 4;
  // A copy: the header's length need not be a multiple of four.
  const values = new Float32Array(
    ply.slice(headerBytes, headerBytes + count * stride),
  );
  const data = new Float32Array(count * ROW);
  const sh = perSh === 0 ? null : new Float32Array(count * perSh);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const row = values.subarray(i * width, (i + 1) * width);
    if (!row.every(Number.isFinite)) continue;
    at.forEach((from, k) => {
      const v = row[from] ?? 0;
      const isColour = k >= COLOUR_AT && k < COLOUR_AT + 3;
      data[n * ROW + k] = isColour ? colourLogit(v) : v;
    });
    sh?.set(row.subarray(shAt, shAt + perSh), n * perSh);
    n++;
  }
  if (n === 0) throw new Error("The splat file holds no splat.");
  const eyes = Float32Array.from(frame.cameras.flat());
  return {
    data: unbakeOpacityCompensation(
      data.subarray(0, n * ROW),
      ...([n, frame.f, eyes, frame.dilate] as const),
    ),
    ...{ n, sh: sh?.subarray(0, n * perSh) ?? null, shK: perSh / 3 },
  };
}
