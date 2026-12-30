/**
 * Whether an earlier visit left a run in the browser's storage, asked before
 * any of the code that could go on with it is loaded.
 *
 * @see stored-run.ts.md
 */

import {
  type KeptNavigator,
  openKeptStore,
} from "../splat-trainer/kept-lock.js";
import { within } from "../splat-viewer/time-limit.js";

/** Where this page keeps its run (`run-keeper.ts`). */
export const RUN_NAMESPACE = "splat-live";
/** The start page is held up no longer than this, ms. */
const ANSWER_MS = 5000;

/** True also where the storage does not say: whoever can read it finds out.
 *  Never rejects. */
export async function hasStoredRun(nav: KeptNavigator): Promise<boolean> {
  try {
    const store = await openKeptStore(nav, RUN_NAMESPACE);
    if (store === undefined) return false;
    const keys = await within(store.listKeys(), ANSWER_MS);
    return keys === "late" || (keys?.length ?? 1) > 0;
  } catch {
    return true;
  }
}
