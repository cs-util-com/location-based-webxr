/**
 * The forests' rung ladder: what the woods governor's rung index
 * (`woods-governor.ts`) means for the forest renderer (`setRung`).
 *
 * WHAT A STEP HAS TO BUY. A frame of the forests is bound by one of several
 * costs: the near crowns' vertices, the draws, the sorting of the crowns
 * while the eye moves, or the pixels of the stand-ins. A step helps a phone
 * only in the share it cuts of the cost that binds it. A wide ring of
 * close-up crowns costs vertices, draws and sorting, so the first step takes
 * that ring away, and with it at least 45 % of each. It cannot cut the
 * stand-ins: the trees that leave the ring join them. So the governor does
 * not judge that step (`judgeRung`), or a phone bound by the stand-ins would
 * rest at full forests and never try the lower rungs. Every step after it
 * cuts at least 45 % of the trees each ring draws, for a wood spread evenly
 * around the eye, so a phone bound by either ring sees it buy time.
 *
 * RUNG 1 IS A WHOLE PICTURE OF ITS OWN, every tree in the small rings, so a
 * phone that cannot hold the wide ring keeps all of its forest. The ladder
 * ends above zero: a slow phone gets fewer trees, never no forest.
 *
 * @see forest-rungs.ts.md
 */

import { FOREST_NEAR_M, type ForestRung } from "./forest-renderer.js";

const LADDER: readonly ForestRung[] = [
  // No close ring of its own: the one the page asked for, however wide.
  { nearM: FOREST_NEAR_M, farDensity: 1, share: 1 },
  { nearM: 400, detailM: 300, farDensity: 1, share: 1 },
  { nearM: 250, farDensity: 0.5, share: 1 },
  { nearM: 250, farDensity: 0.5, share: 0.5 },
  { nearM: 250, farDensity: 0.25, share: 0.25 },
];

/** The ladder, from full forests (rung 0) to the fewest. */
export const FOREST_RUNGS: readonly ForestRung[] = Object.freeze(
  LADDER.map((rung) => Object.freeze(rung)),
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
