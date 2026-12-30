/**
 * What of a stretch the graphics card can train, and how good the result is:
 * its job, with fewer photos, spread evenly, where the card cannot hold all of
 * them, and the verdict by the photos held out, against provisional
 * thresholds. Pure.
 *
 * @see gpu-trainer.ts.md
 */

import { evenlySpaced } from "gps-plus-slam-app-framework/utils/spacing";

import { SPLAT_JS_MIN_TRAIN_DIM } from "./splat-js.js";
import type { SplatInputs } from "./recording-reader.js";
import { planWindowJob, type WindowJob } from "./splat-inputs.js";
import type { Verdict } from "./trainer-adapter.js";
import type { TrainerSettings } from "./trainer-defaults.js";
import {
  memoryBudgetBytes,
  photoScale,
  type AdapterLimits,
  type PhotoScale,
} from "./training-budget.js";
import type { PlannedWindow } from "./window-plan.js";

/**
 * The photo memory budget of a card with `limits` for a window of
 * `photos` photos of `width` x `height`, and how many of them it holds at
 * their smallest (all of them when they fit). The smallest size counted is the
 * larger of `minShortSidePx` and the one Splat.js stops shrinking at
 * (for camera photos the library's, see `minShortSidePx`). Null when
 * the limits are not ones the budget can read; sizes it cannot judge keep
 * the budget and refuse nothing (the trainer then meets them itself).
 */
function cardFit(
  photos: number,
  width: number,
  height: number,
  limits: AdapterLimits,
  settings: TrainerSettings,
): { readonly budgetBytes: number; readonly holds: number } | null {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const libraryFloor =
    long > SPLAT_JS_MIN_TRAIN_DIM
      ? Math.round((short * SPLAT_JS_MIN_TRAIN_DIM) / long)
      : short;
  let budgetBytes: number;
  try {
    budgetBytes = memoryBudgetBytes(limits, settings);
  } catch {
    return null;
  }
  // A size the budget cannot judge still leaves the budget to pass on.
  let fit: PhotoScale;
  try {
    fit = photoScale(photos, width, height, budgetBytes, {
      ...settings,
      minShortSidePx: Math.max(settings.minShortSidePx, libraryFloor),
    });
  } catch {
    return { budgetBytes, holds: photos };
  }
  return {
    budgetBytes,
    holds:
      fit.kind === "fits"
        ? photos
        : Math.floor((photos * budgetBytes) / fit.neededBytes),
  };
}

/** `w` with at most `most` photos to train on, and its held-out ones in the
 *  share they had: both lie in the same memory. */
function trainedOn(w: PlannedWindow, most: number): PlannedWindow {
  const { train, holdouts } = w.window;
  if (train.length <= most) return w;
  return thinned(w, most, Math.floor((holdouts.length * most) / train.length));
}

/** `w` with this many photos to train on and at most `heldOut` held out, one
 *  at least where it had any, each spread evenly. */
function thinned(
  w: PlannedWindow,
  train: number,
  heldOut: number,
): PlannedWindow {
  const all = w.window.holdouts;
  const holdouts =
    all.length === 0 ? [] : evenlySpaced(all, Math.max(1, heldOut));
  return {
    ...w,
    window: {
      ...w.window,
      train: evenlySpaced(w.window.train, Math.max(1, train)),
      holdouts,
    },
  };
}

/** `w` with at most `photos` photos in all, trained and held out in the share
 *  they had, each spread evenly. */
function withPhotos(w: PlannedWindow, photos: number): PlannedWindow {
  const { train, holdouts } = w.window;
  const share = photos / (train.length + holdouts.length);
  const heldOut =
    holdouts.length === 0
      ? 0
      : Math.max(1, Math.floor(holdouts.length * share));
  return thinned(w, photos - heldOut, heldOut);
}

/** A stretch's job as this graphics card can train it. */
type CardJob =
  | {
      readonly kind: "fits";
      readonly job: WindowJob;
      /** So many photos are taken instead of all, spread evenly; null when
       *  the card holds them all. */
      readonly fewer: {
        readonly train: number;
        readonly heldOut: number;
      } | null;
    }
  | { readonly kind: "too-small"; readonly detail: string };

/**
 * The job of `planned`, with fewer photos where a card with `limits` cannot
 * hold them all, and the photo memory it allows. A card of unknown limits
 * leaves the library to its own budget.
 */
export function jobForCard(
  inputs: SplatInputs,
  planned: PlannedWindow,
  settings: TrainerSettings,
  limits: AdapterLimits | undefined,
): CardJob {
  const jobOf = (w: PlannedWindow): WindowJob =>
    planWindowJob(inputs, w, settings);
  const window = trainedOn(planned, settings.maxFrames);
  const whole = jobOf(window);
  const { frameWidth, frameHeight } = inputs.census;
  const all = whole.photos.length;
  const fit =
    limits === undefined
      ? null
      : cardFit(all, frameWidth, frameHeight, limits, settings);
  const some =
    fit !== null && fit.holds < all ? withPhotos(window, fit.holds) : null;
  if (
    some !== null &&
    some.window.train.length < Math.min(settings.minFrames, all)
  ) {
    return {
      kind: "too-small",
      detail: "This graphics card allows too little memory for the photos.",
    };
  }
  return {
    kind: "fits",
    // Splat.js shrinks its photos to its own fixed budget unless told
    // the card's, which on a card with small limits is several times less.
    job: {
      ...(some === null ? whole : jobOf(some)),
      ...(fit === null ? {} : { photoBudgetBytes: fit.budgetBytes }),
    },
    fewer:
      some === null
        ? null
        : {
            train: some.window.train.length,
            heldOut: some.window.holdouts.length,
          },
  };
}

/**
 * The provisional verdict on a finished run by its sharpness at the held-out
 * photos (dB), against `goodHeldOutDb` and `weakHeldOutDb`; without any photo
 * to check it on it is weak.
 */
export function judgeGpuRun(
  heldOutDb: number | null,
  settings: Pick<TrainerSettings, "goodHeldOutDb" | "weakHeldOutDb">,
): { readonly verdict: Verdict; readonly reasons: readonly string[] } {
  if (heldOutDb === null) {
    return { verdict: "weak", reasons: ["no photos to check it on"] };
  }
  if (heldOutDb >= settings.goodHeldOutDb) {
    return { verdict: "good", reasons: [] };
  }
  return heldOutDb >= settings.weakHeldOutDb
    ? { verdict: "weak", reasons: ["a little blurry"] }
    : { verdict: "poor", reasons: ["blurry"] };
}
