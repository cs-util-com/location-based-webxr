/**
 * How long a live run trains. The one place for these numbers: the step sizes,
 * the small photos and the places where splats are added all follow from the
 * length of the plan. Pure.
 *
 * @see run-plan.ts.md
 */

/** Steps of the whole run, planned from its start, on every device. */
export const RUN_STEPS = 15000;
/** Steps after "Good enough": enough for most of what a plan made for that
 *  length would give. */
export const FINISH_STEPS = 300;
/** Right after splats were added the picture is worse; so many steps later it
 *  no longer is. */
export const SETTLE_STEPS = 300;

/** The plan of a run of `planned` steps that is made sharper once it is over:
 *  the step sizes go back up to what they are there at the step it reached. */
export const longerPlan = (planned: number): number => 2 * planned;
/** While it is made sharper, the trainer moves splats that show nothing to
 *  where they are needed: every so many steps, at most this share of all, until
 *  this part of the longer plan. */
export const REUSE = { every: 1000, share: 0.2, until: 0.75 } as const;
/** What a step costs then, against one of the first run. */
const REUSE_COST = 1.9;
/** So long the longer run takes from step `at` on, ms, where a step of the
 *  first run took `stepMs` and the renewals of the picture `renewMs` for each
 *  step; 0 where nothing is left of it. */
export const sharpenMs = (
  planned: number,
  at: number,
  stepMs: number,
  renewMs = 0,
): number =>
  Math.max(0, longerPlan(planned) - at) * (REUSE_COST * stepMs + renewMs);

/** The steps the address asks for with a phone's settings (`phoneSteps`,
 *  as `phoneValuesFrom` reads them), else the plan's. */
export function plannedSteps(
  search: string,
  phoneSteps: number | undefined,
): number {
  // `steps=0` is a switch, and a number that is not taken is
  // answered with a default: neither is a wish for that many.
  const asked = Number(new URLSearchParams(search).get("steps"));
  return phoneSteps === asked ? asked : RUN_STEPS;
}
