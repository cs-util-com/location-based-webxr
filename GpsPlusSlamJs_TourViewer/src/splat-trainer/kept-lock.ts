/**
 * The way to a kept job: the browser's storage and the job's
 * lock, taken together. Whoever holds it is the only one, in any tab, who
 * reads, writes or deletes that job for as long.
 *
 * @see kept-lock.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";
import type { FolderLocks } from "gps-plus-slam-app-framework/storage/folder-locks";
import { holdLock } from "gps-plus-slam-app-framework/storage/save-target";

import {
  type DraftStoreNavigator,
  openDraftStore,
} from "../draft-store-root.js";

/** The parts of `navigator` a kept job needs. */
export interface KeptNavigator extends DraftStoreNavigator {
  readonly locks?: FolderLocks | undefined;
}

/** The store of `namespace`, or undefined where nothing can be kept: no
 *  storage, or no locks to keep two tabs from writing one job. */
export const openKeptStore = async (
  nav: KeptNavigator,
  namespace: string,
): Promise<CheckedDraftFileStore | undefined> =>
  nav.locks === undefined ? undefined : openDraftStore(nav, namespace);

export type TakenJob =
  | {
      readonly kind: "taken";
      readonly store: CheckedDraftFileStore;
      /** Resolves once the job can be taken again. */
      readonly letGo: () => Promise<void>;
    }
  /** `held`: somebody has it. `unavailable`: nothing can be kept here.
   *  `unanswered`: the browser refused to say who has it. */
  | { readonly kind: "held" | "unavailable" | "unanswered" };

/** Take the job `name`, never waiting for another holder. Each `namespace` has
 *  a store and locks of its own. */
export async function takeJob(
  nav: KeptNavigator,
  name: string,
  namespace: string,
): Promise<TakenJob> {
  const store = await openKeptStore(nav, namespace);
  if (store === undefined) return { kind: "unavailable" };
  const hold = await holdLock(nav.locks, name, {
    prefix: `${namespace}/`,
    withoutLocks: "refuse",
  });
  if (hold.unanswered === true) return { kind: "unanswered" };
  if (!hold.granted) return { kind: "held" };
  return {
    kind: "taken",
    store,
    letGo: () => {
      hold.release();
      return hold.released;
    },
  };
}
