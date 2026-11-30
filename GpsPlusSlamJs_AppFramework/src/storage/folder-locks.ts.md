# folder-locks.ts

## Purpose

A page holds one Web Lock per recording folder it writes into, for the page's whole life. The browser drops the lock when the page goes, which is exactly "the tab was killed". A folder whose lock is held belongs to a live page, so housekeeping (the Tour Viewer's offer and cleanup, the Recorder's list of unfinished recordings) neither lists nor deletes it. Both apps use this one implementation, each with its own prefix.

## Public API

- `type FolderLocks = Pick<LockManager, "query" | "request">`
- `holdFolderLock(locks, prefix, key): Promise<boolean>`
  - requests `prefix + key` with `ifAvailable`, so it never waits for a lock another page holds for its life;
  - the hold is never released here: the browser releases it with the page;
  - false when another page holds the name, without Web Locks, or when the request fails (`holdLock`'s `withoutLocks: "refuse"`).
- `heldFolderLocks(locks, prefix): Promise<Set<string>>`
  - the keys under `prefix` that are held or pending, with the prefix stripped;
  - empty without Web Locks or when the query fails.

## Invariants

- A page takes the lock BEFORE it creates the folder, so any folder another page can see is already held when its page is alive.
- A pending request counts as held: its page is alive and wants that folder.
- Never throws.

## Example

```ts
const prefix = 'gps-plus-slam/';
if (await holdFolderLock(navigator.locks, prefix, 'scenarios/a/recording-x')) {
  // create the folder
}
const live = await heldFolderLocks(navigator.locks, prefix);
```

## Tests

`folder-locks.test.ts`: a held key reported under its prefix and not under another, a second request refused at once, a pending request counted, and no Web Locks or a refusing browser giving false and an empty set.
