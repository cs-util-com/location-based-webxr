/**
 * Per-folder Web Locks that a page holds on the recording folder it writes
 * into, for the page's whole life. The browser drops a lock when its page
 * goes, which is exactly "the tab was killed", so a folder whose lock is
 * held belongs to a live page (this one or another tab) and housekeeping
 * neither offers nor deletes it.
 *
 * @see folder-locks.ts.md
 */

import { holdLock } from './save-target';

/** The Web Locks this module needs (`navigator.locks`). */
export type FolderLocks = Pick<LockManager, 'query' | 'request'>;

/**
 * Hold `prefix + key` until the page goes: the framework's `holdLock` with
 * `withoutLocks: "refuse"`, whose hold is never released here. Resolves
 * once the browser answered: true when the lock is now held, false when
 * another page holds the name (the request is `ifAvailable`, so it never
 * waits for a lock held for a page's life), without Web Locks, or when the
 * request fails. A page takes it BEFORE it creates the folder, so a folder
 * another page's housekeeping can see is already held.
 */
export async function holdFolderLock(
  locks: FolderLocks | undefined,
  prefix: string,
  key: string
): Promise<boolean> {
  // Never released: the browser drops the lock with the page.
  const hold = await holdLock(locks, key, { prefix, withoutLocks: 'refuse' });
  return hold.granted;
}

/**
 * The keys under `prefix` a live page holds or waits for (none without Web
 * Locks, or when the query fails). A pending request counts: its page is
 * alive and wants that folder.
 */
export async function heldFolderLocks(
  locks: FolderLocks | undefined,
  prefix: string
): Promise<Set<string>> {
  const held = new Set<string>();
  try {
    const snapshot = await locks?.query();
    for (const lock of [
      ...(snapshot?.held ?? []),
      ...(snapshot?.pending ?? []),
    ]) {
      if (lock.name?.startsWith(prefix) === true) {
        held.add(lock.name.slice(prefix.length));
      }
    }
  } catch {
    // No answer: nothing is known to be held.
  }
  return held;
}
