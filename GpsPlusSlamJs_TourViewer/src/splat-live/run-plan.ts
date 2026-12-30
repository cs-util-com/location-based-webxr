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

/** The steps the address asks for with a phone's settings (`phoneSteps`, as
 *  the trainer page reads them), else the plan's. */
export function plannedSteps(
  search: string,
  phoneSteps: number | undefined,
): number {
  // `steps=0` is a switch, and the trainer page answers a number it does not
  // take with a default of its own: neither is a wish for that many.
  const asked = Number(new URLSearchParams(search).get("steps"));
  return phoneSteps === asked ? asked : RUN_STEPS;
}
