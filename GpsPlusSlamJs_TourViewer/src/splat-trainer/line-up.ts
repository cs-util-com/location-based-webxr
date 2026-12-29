/**
 * Lines up a stretch's photos before its sharper version trains: asks the pose
 * worker for corrected camera positions and the lens, and turns the answer into
 * the job to train. Whatever goes wrong comes back as "not used" with the
 * reason, and the stretch trains on the recorded positions as it would have
 * without this. Loaded only when it is needed (`splat-main.ts`).
 *
 * @see line-up.ts.md
 */

import {
  calculatePiece,
  type PieceCalculationDeps,
  type PieceCalculationHooks,
  type PieceResult,
} from "gps-plus-slam-app-framework/ar/photo-poses-piece";

import { correctedJob } from "./corrected-job.js";
import type { WindowJob } from "./splat-inputs.js";
import { type LinedUpNote, notLinedUp } from "./trainer-adapter.js";
import type { TrainMessage } from "./worker-train.js";

/** A stretch about to train: its planned job, one photo per `job.photos`
 *  entry, and the projection they were taken with. */
interface LineUpInput {
  readonly job: WindowJob;
  readonly photos: readonly Blob[];
  readonly projection: ArrayLike<number>;
}

interface LinedUp {
  /** What the training worker gets beside the job; absent when the recorded
   *  positions stay. */
  readonly corrected?: TrainMessage["corrected"];
  /** What was calculated, to be kept: there exactly when `corrected` is. */
  readonly result?: CalculatedPiece;
  /** For the run's log. */
  readonly said: LineUpSaid;
}
/** The photos are numbered by their place in the job. */
export type CalculatedPiece = Pick<
  Extract<PieceResult, { readonly used: true }>,
  "photos" | "lens" | "photoSize"
>;
type LineUpSaid = Omit<LinedUpNote, "kind" | "seconds">;

/** Never rejects. A stop ends the pose worker at once. */
export type LineUp = (
  input: LineUpInput,
  hooks: PieceCalculationHooks,
) => Promise<LinedUp>;

export function createLineUp(deps: PieceCalculationDeps): LineUp {
  return async ({ job, photos, projection }, hooks) => {
    const piece = { shots: job.photos, photos, projection };
    const result = await calculatePiece(piece, deps, hooks);
    const { report } = result;
    if (!result.used) return notLinedUp(photos.length, result.why, report);
    try {
      const made = correctedJob(job, result, result.photoSize);
      if (made.kind === "unusable") {
        return notLinedUp(photos.length, made.why, report);
      }
      return {
        corrected: { job: made.job, bend: made.bend },
        result,
        said: {
          used: true,
          why: null,
          photos: photos.length,
          carried: result.photos.filter((p) => p.carried).length,
          heldOutLeft: photos.length - made.job.photos.length,
          report,
          lens: result.lens,
        },
      };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      return notLinedUp(photos.length, why, report);
    }
  };
}
