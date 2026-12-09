/**
 * The forests' rung ladder: what the woods governor's rung index
 * (`woods-governor.ts`) means for the forest renderer (`setRung`).
 *
 * WHY THESE FOUR. Every step cuts a comparable share of the trees each ring
 * draws, at least 45 % for a wood spread evenly around the eye (the trees
 * of a ring in proportion to its area), so a phone bound by the stand-ins
 * and one bound by the near crowns both see each step buy time. A first step that shrank only
 * the near ring would save nothing on a stand-in-bound phone (the trees it
 * moves out of the near ring become stand-ins), the worthwhile test would
 * rest the governor at full forests, and it would never try the lower rungs.
 * The ladder ends above zero: a slow phone gets fewer trees, never no
 * forest.
 *
 * @see forest-rungs.ts.md
 */

import { FOREST_NEAR_M, type ForestRung } from "./forest-renderer.js";

/** The ladder, from full forests (rung 0) to the fewest. */
export const FOREST_RUNGS: readonly ForestRung[] = Object.freeze(
  [
    { nearM: FOREST_NEAR_M, farDensity: 1, share: 1 },
    { nearM: 250, farDensity: 0.5, share: 1 },
    { nearM: 250, farDensity: 0.5, share: 0.5 },
    { nearM: 250, farDensity: 0.25, share: 0.25 },
  ].map((rung) => Object.freeze(rung)),
);

/** The setting of `rung`; RangeError for an index off the ladder. */
export function forestRung(rung: number): ForestRung {
  const setting = Number.isInteger(rung) ? FOREST_RUNGS[rung] : undefined;
  if (setting === undefined) {
    throw new RangeError(
      `forest rung ${rung} is not one of 0..${FOREST_RUNGS.length - 1}`,
    );
  }
  return setting;
}
