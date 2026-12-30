/** Test-only: what the tests of the run's preparation share. */
import {
  TRAINER_DEFAULTS,
  type TrainerSettings,
} from "../splat-trainer/trainer-defaults.js";

/** The page's settings with pieces so short that a test's walk, which takes
 *  long to build, has several. */
export const SHORT_PIECES: TrainerSettings = {
  ...TRAINER_DEFAULTS,
  windowM: 30,
  overlapFraction: 0.25,
};
