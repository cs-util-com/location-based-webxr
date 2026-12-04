import { describe, expect, it } from 'vitest';
import { heldFolderLocks, holdFolderLock } from './folder-locks';

const PREFIX = 'app/recordings/';

/** A LockManager stand-in: `ifAvailable` requests, a held list, and
 *  optional pending names. */
function fakeLocks(pending: string[] = []): LockManager {
  const held: { name: string }[] = [{ name: 'other-app/recording-a' }];
  return {
    request: (
      name: string,
      _options: LockOptions,
      callback: (lock: Lock | null) => unknown
    ) => {
      if (held.some((l) => l.name === name)) {
        return Promise.resolve(callback(null));
      }
      held.push({ name });
      return Promise.resolve(callback({ name, mode: 'exclusive' }));
    },
    query: () =>
      Promise.resolve({ held, pending: pending.map((name) => ({ name })) }),
  } as unknown as LockManager;
}

describe('folder locks', () => {
  it('a held key is reported under its prefix once granted, and keys of other prefixes are not', async () => {
    // Why this test matters: housekeeping skips exactly these keys; a key
    // of another app's family must not hide one of this app's folders, and
    // a folder this page records into must be reported as live.
    const locks = fakeLocks();
    expect(await holdFolderLock(locks, PREFIX, 'scenarios/a/recording-1')).toBe(
      true
    );
    expect(await heldFolderLocks(locks, PREFIX)).toEqual(
      new Set(['scenarios/a/recording-1'])
    );
  });

  it('a key another page holds is refused at once, without waiting', async () => {
    // Why this test matters: a lock held for a page's whole life would
    // hang a second request that waited for it.
    const locks = fakeLocks();
    await holdFolderLock(locks, PREFIX, 'k');
    expect(await holdFolderLock(locks, PREFIX, 'k')).toBe(false);
  });

  it('a pending request counts as held', async () => {
    // Why this test matters: a pending request belongs to a live page that
    // wants that folder; deleting it would cost that page its recording.
    const locks = fakeLocks([`${PREFIX}recording-x`]);
    expect(await heldFolderLocks(locks, PREFIX)).toEqual(
      new Set(['recording-x'])
    );
  });

  it('without Web Locks, or when the browser refuses, nothing is held and nothing throws', async () => {
    // Why this test matters: the hold must never be reported as granted
    // when nothing coordinates, and housekeeping must still run.
    expect(await holdFolderLock(undefined, PREFIX, 'k')).toBe(false);
    expect(await heldFolderLocks(undefined, PREFIX)).toEqual(new Set());
    const failing = {
      request: () => Promise.reject(new Error('SecurityError')),
      query: () => Promise.reject(new Error('SecurityError')),
    } as unknown as LockManager;
    expect(await holdFolderLock(failing, PREFIX, 'k')).toBe(false);
    expect(await heldFolderLocks(failing, PREFIX)).toEqual(new Set());
  });
});
