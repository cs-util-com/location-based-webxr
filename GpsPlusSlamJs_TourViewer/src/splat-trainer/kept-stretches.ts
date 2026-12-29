/**
 * Keeps the finished stretches of a training run in the browser's own
 * storage, so that a crash or a reload costs only the stretch in training:
 * the one door to the job of an open recording, and to all kept jobs
 * without their recordings.
 *
 * NO PAGE USES THIS DOOR YET. What a page must do before it may is in the
 * sidecar.
 *
 * @see kept-stretches.ts.md
 */

import { openJob, type OpenedJob } from "./kept-job.js";
import {
  deleteJob,
  type DeleteOutcome,
  type HandedOut,
  type HandedPlan,
  handOut,
  type KeptList,
  listJobs,
} from "./kept-list.js";
import type { KeptNavigator } from "./kept-lock.js";

export { stretchKeyOf } from "./kept-keys.js";

export interface KeptStretches {
  /** Take the job of a recording just read, by its `contentKey`. */
  open(contentKey: string): Promise<OpenedJob>;
  /** Every kept job, one entry per plan. */
  list(): Promise<KeptList>;
  /** One plan's stretches and walked line, the job held while `use` runs. */
  handOut<T>(
    contentKey: string,
    planId: string | null,
    use: (plan: HandedPlan) => Promise<T>,
  ): Promise<HandedOut<T>>;
  /** Delete everything kept of a recording. */
  remove(contentKey: string): Promise<DeleteOutcome>;
}

/** The kept stretches of this browser (`navigator` in the page). */
export function keptStretches(
  nav: KeptNavigator,
  now: () => number = Date.now,
): KeptStretches {
  return {
    open: (contentKey) => openJob(nav, contentKey, now),
    list: () => listJobs(nav),
    handOut: (contentKey, planId, use) => handOut(nav, contentKey, planId, use),
    remove: (contentKey) => deleteJob(nav, contentKey),
  };
}
