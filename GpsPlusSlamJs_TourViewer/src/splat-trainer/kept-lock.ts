/**
 * The way to one recording's kept job: the browser's storage and the job's
 * lock, taken together. Whoever holds it is the only one, in any tab, who
 * reads, writes or deletes that job for as long.
 *
 * @see kept-lock.ts.md
 */

import type { CheckedDraftFileStore } from "gps-plus-slam-app-framework/storage";
import {
  type FolderLocks,
  heldFolderLocks,
} from "gps-plus-slam-app-framework/storage/folder-locks";
import { holdLock } from "gps-plus-slam-app-framework/storage/save-target";

import {
  type DraftStoreNavigator,
  openDraftStore,
} from "../draft-store-root.js";
import { isContentKey } from "./kept-keys.js";

/** The parts of `navigator` the kept stretches need. */
export interface KeptNavigator extends DraftStoreNavigator {
  readonly locks?: FolderLocks | undefined;
}

/** One namespace for all recordings: a store lists its keys, but nothing
 *  lists the namespaces. Also the lock names' family. */
const NAMESPACE = "splat-trainer";
const lockPrefix = (namespace: string): string => `${namespace}/`;

/** The store all jobs lie in, or undefined where nothing can be kept: no
 *  storage, or no locks to keep two tabs from writing one job. */
export const openKeptStore = async (
  nav: KeptNavigator,
  namespace: string = NAMESPACE,
): Promise<CheckedDraftFileStore | undefined> =>
  nav.locks === undefined ? undefined : openDraftStore(nav, namespace);

/** The recordings whose job somebody has now, in this tab or another. Only
 *  to show: another tab can take one right after. */
export const heldJobs = (nav: KeptNavigator): Promise<Set<string>> =>
  heldFolderLocks(nav.locks, lockPrefix(NAMESPACE));

export type TakenJob =
  | {
      readonly kind: "taken";
      readonly store: CheckedDraftFileStore;
      /** Resolves once the job can be taken again. */
      readonly letGo: () => Promise<void>;
    }
  /** `held`: somebody has it. `unavailable`: nothing can be kept here or
   *  under this content key, or the browser refused to say who has it. */
  | { readonly kind: "held" | "unavailable" };

/** Take one recording's job, never waiting for another holder. Another page's
 *  `namespace` has a store and locks of its own. */
export async function takeJob(
  nav: KeptNavigator,
  contentKey: string,
  namespace: string = NAMESPACE,
): Promise<TakenJob> {
  if (!isContentKey(contentKey)) return { kind: "unavailable" };
  const store = await openKeptStore(nav, namespace);
  if (store === undefined) return { kind: "unavailable" };
  const hold = await holdLock(nav.locks, contentKey, {
    prefix: lockPrefix(namespace),
    withoutLocks: "refuse",
  });
  if (hold.unanswered === true) return { kind: "unavailable" };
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

/** Run `action` with the job taken, and let it go whatever happens. */
export async function withJob<T>(
  nav: KeptNavigator,
  contentKey: string,
  action: (store: CheckedDraftFileStore) => Promise<T>,
): Promise<T | "held" | "unavailable"> {
  const taken = await takeJob(nav, contentKey);
  if (taken.kind !== "taken") return taken.kind;
  try {
    return await action(taken.store);
  } finally {
    await taken.letGo();
  }
}
