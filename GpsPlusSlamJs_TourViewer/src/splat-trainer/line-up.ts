/**
 * Lines up a stretch's photos before it trains: asks the pose
 * worker for corrected camera positions and the lens, and turns the answer into
 * the job to train. Whatever goes wrong comes back as the
 * reason, and the stretch trains on the recorded positions as it would have
 * without this. Loaded only when it is needed (`../splat-live/live-making.ts`).
 *
 * @see line-up.ts.md
 */

import {
  calculatePiece,
  type PieceCalculationDeps,
  type PieceCalculationHooks,
  type PieceResult,
} from "gps-plus-slam-app-framework/ar/photo-poses-piece";

import type { LensBend } from "./camera-lens.js";
import { correctedJob } from "./corrected-job.js";
import type { WindowJob } from "./splat-inputs.js";

/** A stretch about to train: its planned job, one photo per `job.photos`
 *  entry, and the projection they were taken with. */
interface LineUpInput {
  readonly job: WindowJob;
  readonly photos: readonly Blob[];
  readonly projection: ArrayLike<number>;
}

type LinedUp =
  | {
      readonly kind: "corrected";
      /** The stretch on corrected positions: its photos are some of the given
       *  job's, by name, and belong to a lens with this bend. */
      readonly corrected: { readonly job: WindowJob; readonly bend: LensBend };
      /** What was calculated, to be kept. */
      readonly result: CalculatedPiece;
    }
  /** The recorded positions stay. */
  | { readonly kind: "recorded"; readonly why: string };

/** The photos are numbered by their place in the job. */
export type CalculatedPiece = Pick<
  Extract<PieceResult, { readonly used: true }>,
  "photos" | "lens" | "photoSize"
>;

/** Never rejects. A stop ends the pose worker at once. */
export type LineUp = (
  input: LineUpInput,
  hooks: PieceCalculationHooks,
) => Promise<LinedUp>;

export function createLineUp(deps: PieceCalculationDeps): LineUp {
  return async ({ job, photos, projection }, hooks) => {
    const piece = { shots: job.photos, photos, projection };
    const result = await calculatePiece(piece, deps, hooks);
    if (!result.used) return { kind: "recorded", why: result.why };
    try {
      const made = correctedJob(job, result, result.photoSize);
      return made.kind === "unusable"
        ? { kind: "recorded", why: made.why }
        : {
            kind: "corrected",
            corrected: { job: made.job, bend: made.bend },
            result,
          };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      return { kind: "recorded", why };
    }
  };
}
