/**
 * What a stretch's sharper version trains with: the first version's settings
 * with more steps, and a time limit that grows with them. It trains from the
 * start; the trainer cannot go on from a finished splat. Pure.
 *
 * @see sharper-settings.ts.md
 */

import type { TrainRequest } from "./trainer-adapter.js";
import {
  FIRST_STEPS,
  TRAINER_DEFAULTS,
  type TrainerSettings,
} from "./trainer-defaults.js";
import { iterationBudget } from "./training-budget.js";
import type { PlannedWindow } from "./window-plan.js";

/** Fewest steps of a sharper version, and all of them on a phone. */
const SHARPER_STEPS = 8000;
/** Most steps of a sharper version on a computer. */
const SHARPER_STEPS_MOST = 30_000;

/** How many times its expected time a sharper version may take: its later
 *  steps can train more splats than any step that was measured. */
const EXPECTED_TIME_MARGIN = 2;

/** Most photos of a try with less memory. */
const LESS_MEMORY_PHOTOS = 150;
/** What the library grows a model to at most when nobody says (`maxSplats`). */
export const LIBRARY_MAX_SPLATS = 600_000;

/** `s` for the second try of a piece that failed. The steps and the time
 *  stay: less memory makes a step cheaper, not worth less. */
const withLessMemory = (s: TrainerSettings): TrainerSettings => ({
  ...s,
  photoMemoryShare: 0.5,
  maxSplats: (s.maxSplats ?? LIBRARY_MAX_SPLATS) / 2,
  maxFrames: Math.min(s.maxFrames, LESS_MEMORY_PHOTOS),
});

/** The settings of a stretch's two versions. */
export interface VersionSettings {
  readonly first: TrainerSettings;
  readonly sharper: TrainerSettings;
}

/** `first` with a sharper version's steps: the same for every stretch on a
 *  phone, `itersPerFrame` for each photo on a computer. */
export const sharperSettings = (
  profile: "phone" | "computer",
  first: TrainerSettings,
): TrainerSettings => ({
  ...first,
  minIterations: SHARPER_STEPS,
  maxIterations: profile === "phone" ? SHARPER_STEPS : SHARPER_STEPS_MOST,
});

const stepsOf = (w: PlannedWindow, settings: TrainerSettings): number =>
  iterationBudget(w.window.train.length, settings);

/** How many times the first version's steps the sharper one of `w` trains;
 *  1 or less when the first has as many already. */
export const stepGainOf = (w: PlannedWindow, v: VersionSettings): number =>
  stepsOf(w, v.sharper) / stepsOf(w, v.first);

/** The settings `request` trains with. A sharper version gets the time per
 *  step that the first version's plain steps get, and more on a device whose
 *  own steps were slower. A second try after a failure gets less memory. */
export function runSettings(
  request: Pick<
    TrainRequest,
    "window" | "version" | "expectedS" | "lessMemory"
  >,
  v: VersionSettings,
): TrainerSettings {
  const settings = versionSettings(request, v);
  return request.lessMemory === true ? withLessMemory(settings) : settings;
}

function versionSettings(
  request: Pick<TrainRequest, "window" | "version" | "expectedS">,
  v: VersionSettings,
): TrainerSettings {
  if (request.version === "first") return v.first;
  // The steps the person was told, also when fewer photos train.
  const steps = stepsOf(request.window, v.sharper);
  return {
    ...v.sharper,
    minIterations: steps,
    maxIterations: steps,
    deadlineS: Math.ceil(
      Math.max(
        (TRAINER_DEFAULTS.deadlineS * steps) / FIRST_STEPS,
        (request.expectedS ?? 0) * EXPECTED_TIME_MARGIN,
      ),
    ),
  };
}
