/**
 * The splats a live run begins with: discs from the depth readings with the
 * library's far shell round them, or, where there is no depth to use or the
 * discs are switched off, the library's own start. The scene's size, which
 * the trainer's step sizes hang on, is taken from the same points either way.
 *
 * @see start-model.ts.md
 */

import type { LensBend } from "../splat-trainer/camera-lens.js";
import { LIBRARY_MAX_SPLATS } from "../splat-trainer/sharper-settings.js";
import type { SeedPoint } from "../splat-trainer/splat-js.js";
import { seedsWithin, voxelThin } from "../splat-trainer/splat-inputs.js";
import type { WindowJob } from "../splat-trainer/splat-inputs.js";
import {
  colourSampler,
  type DecodedPhoto,
  photoSeeds,
} from "../splat-trainer/worker-train.js";
import { evenlySpaced } from "gps-plus-slam-app-framework/utils/spacing";
import { initGaussians } from "./splat-js/init.js";
import { ROW, startDiscs } from "./start-discs.js";

export interface StartModel {
  /** {@link ROW} numbers a splat, as the trainer takes them. */
  readonly data: Float32Array;
  readonly n: number;
  readonly radius: number;
  /** How many of them are discs; 0 for the library's own start. */
  readonly discs: number;
}

/** What the library makes of `points` (its `seed()`): so many round splats for
 *  each that there are about eight times as many, 60,000 at least and 250,000
 *  at most. */
function clonesOf(points: number): number {
  const target = Math.min(250_000, Math.max(60_000, points * 8));
  const most = points < 5000 ? 200 : 24;
  return Math.min(most, Math.max(2, Math.round(target / points) - 1));
}

/** Rows `keep` of `data`, in that order. */
function rowsOf(data: Float32Array, keep: readonly number[]): Float32Array {
  const out = new Float32Array(keep.length * ROW);
  keep.forEach((i, at) => {
    out.set(data.subarray(i * ROW, (i + 1) * ROW), at * ROW);
  });
  return out;
}

const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/**
 * The start of `job`. `images` has each photo of the job at the size it is
 * trained at, as it was taken; `bend` is its lens when the job's cameras are
 * for photos freed from it. Throws when the recording gives nothing to start
 * from.
 */
export function startModel(
  job: WindowJob,
  images: readonly DecodedPhoto[],
  options: { readonly discs: boolean; readonly bend?: LensBend },
): StartModel {
  const { bend } = options;
  // More than the trainer takes would be cut off at the end: the whole shell.
  const most = job.maxSplats ?? LIBRARY_MAX_SPLATS;
  const depth: SeedPoint[] = [];
  const shell: SeedPoint[] = [];
  const pairs = job.photos.flatMap((photo, i) => {
    const image = images[i];
    return image === undefined ? [] : [{ photo, image }];
  });
  for (const { photo, image } of pairs) {
    const { width, height } = photo.camera;
    const seeds = photoSeeds(
      photo,
      job,
      colourSampler(image, width, height),
      bend,
    );
    depth.push(...seeds.depth);
    shell.push(...seeds.shell);
  }
  const near = voxelThin(depth, job.seedVoxelM);
  const far = voxelThin(shell, job.shellVoxelM);
  const all = [...near, ...far];
  if (all.length === 0) {
    throw new Error("The recording gives nothing to start from.");
  }
  if (options.discs) {
    const discs = startDiscs(
      pairs
        .filter(({ photo }) => photo.train)
        .map(({ photo, image }) => ({ ...photo, image })),
      bend,
    );
    if (discs.n > 0) {
      const clones = clonesOf(all.length);
      const own = initGaussians(all, clones, Infinity);
      // The shell's splats follow those of the depth points.
      const shellRows = own.data.subarray(near.length * (1 + clones) * ROW);
      const shellCount = shellRows.length / ROW;
      const kept = evenlySpaced(upTo(discs.n), Math.max(1, most - shellCount));
      const keptShell = evenlySpaced(
        upTo(shellCount),
        Math.max(1, most - kept.length),
      );
      const data = new Float32Array((kept.length + keptShell.length) * ROW);
      data.set(rowsOf(discs.data, kept));
      data.set(rowsOf(shellRows, keptShell), kept.length * ROW);
      return {
        ...{ data, n: data.length / ROW, radius: own.radius },
        discs: kept.length,
      };
    }
  }
  const points = seedsWithin(all, job.maxSplats);
  const own = initGaussians(points, clonesOf(points.length));
  const kept = evenlySpaced(upTo(own.n), Math.max(1, most));
  return {
    ...{ data: rowsOf(own.data, kept), n: kept.length, radius: own.radius },
    discs: 0,
  };
}
