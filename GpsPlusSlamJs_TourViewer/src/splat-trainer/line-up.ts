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
  requestPhotoPoses,
  type PhotoPosesProgress,
  type PhotoPosesWorkerLike,
} from "gps-plus-slam-app-framework/ar/photo-poses";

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
  /** For the run's log. */
  readonly said: LineUpSaid;
}
type LineUpSaid = Omit<LinedUpNote, "kind" | "seconds">;

/** Never rejects. A stop ends the pose worker at once. */
export type LineUp = (
  input: LineUpInput,
  hooks: {
    readonly signal: AbortSignal;
    /** How far it is, 0 to 1, never less than before. */
    readonly onFraction: (fraction: number) => void;
  },
) => Promise<LinedUp>;

/** The longest it may take: this long, or this long a photo when that is
 *  more. Picked, not measured on a phone: 100 photos of the usual size took
 *  16 to 38 s on one core of a computer. */
const LIMIT_S = { least: 180, perPhoto: 3 } as const;

/** The most pixels of all photos together a phone calculates with. The pose
 *  worker holds every photo in grey, a byte for each, until it ends, and a
 *  phone that runs out of memory takes the page and its unsaved first version
 *  along. 300 photos of 432 x 960 are 124 million. Not measured on a phone. */
export const HANDHELD_PIXELS = 250_000_000;

export const lineUpLimitMs = (photos: number): number =>
  1000 * Math.max(LIMIT_S.least, LIMIT_S.perPhoto * photos);

/** Where each part of the calculation begins and ends on its bar. A guess at
 *  its part of the time: the search for points takes most of it. */
const PART_SPAN: Readonly<
  Record<PhotoPosesProgress["part"], readonly [number, number]>
> = {
  reading: [0, 0.1],
  points: [0.1, 0.65],
  matching: [0.65, 0.8],
  solving: [0.8, 0.95],
  placing: [0.95, 1],
};

function fractionOf({ part, done, total }: PhotoPosesProgress): number {
  const [from, to] = PART_SPAN[part];
  const within = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return from + (to - from) * within;
}

export function createLineUp(deps: {
  /** Starts the pose worker, from an address of its own. */
  readonly spawn: () => PhotoPosesWorkerLike;
  /** The size of a photo as a file. */
  readonly photoSize: (
    photo: Blob,
  ) => Promise<{ readonly width: number; readonly height: number }>;
  /** The most pixels of all photos together; no cap without. */
  readonly maxPixels?: number;
}): LineUp {
  return async ({ job, photos, projection }, { signal, onFraction }) => {
    let report: LineUpSaid["report"] = null;
    try {
      const [one] = photos;
      const size = one === undefined ? null : await deps.photoSize(one);
      const pixels =
        size === null ? 0 : photos.length * size.width * size.height;
      if (pixels > (deps.maxPixels ?? Infinity)) {
        const why = "the photos have too many pixels for this device";
        return notLinedUp(photos.length, why);
      }
      let shown = 0;
      const outcome = await requestPhotoPoses(
        deps.spawn,
        {
          photos: job.photos.map((p, index) => ({
            index,
            image: photos[index] ?? new Blob(),
            position: p.pose.position,
            rotation: p.pose.rotation,
            heldOut: !p.train,
          })),
          projection,
        },
        {
          signal,
          timeLimitMs: lineUpLimitMs(photos.length),
          onProgress: (p) => {
            // A second solve begins its part again.
            shown = Math.max(shown, fractionOf(p));
            onFraction(shown);
          },
        },
      );
      ({ report } = outcome);
      if (!outcome.used) {
        const why = `${outcome.reason} (${outcome.message})`;
        return notLinedUp(photos.length, why, report);
      }
      if (size === null) return notLinedUp(0, "no photos", report);
      const made = correctedJob(job, outcome, size);
      if (made.kind === "unusable") {
        return notLinedUp(photos.length, made.why, report);
      }
      return {
        corrected: { job: made.job, bend: made.bend },
        said: {
          used: true,
          why: null,
          photos: photos.length,
          carried: outcome.photos.filter((p) => p.carried).length,
          heldOutLeft: photos.length - made.job.photos.length,
          report,
          lens: outcome.lens,
        },
      };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      return notLinedUp(photos.length, why, report);
    }
  };
}
