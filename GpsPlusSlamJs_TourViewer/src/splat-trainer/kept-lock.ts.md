# kept-lock.ts

## Purpose

The browser's storage and one recording's lock, taken together.

## Public API

- `KeptNavigator` - the parts of `navigator` used: `storage` and `locks`.
- `openKeptStore(nav, namespace?)` - the draft store of the namespace
  (`splat-trainer` if absent), or undefined where nothing can be kept.
- `takeJob(nav, contentKey, namespace?)` - `taken` with the store and `letGo`, `held`
  when somebody has the job, or `unavailable`: no storage, no locks, a
  content key that is empty or holds a slash (`isContentKey`), or the
  browser refused the request for the lock. Never waits for a holder. The
  live page takes its one run with a namespace of its own
  (`../splat-live/run-keeper.ts`).
- `withJob(nav, contentKey, action)` - the same around one action; lets go
  also when the action throws, and passes its error on.
- `heldJobs(nav)` - the recordings whose job somebody has now, asked
  without taking a lock.

## Invariants & assumptions

- **The lock is the only guard.** Asking who holds it and acting after is
  not enough: another tab can take it in between. `heldJobs` is for
  showing only.
- **Without Web Locks nothing is kept** (`unavailable`): two tabs could
  write one job. Every browser that has this storage in a page has them.
- A lock belongs to its request, not to the tab: a tab that holds a job is
  refused a second hold of it.
- `letGo` resolves once the job can be taken again, so a tab that closed a
  job can delete it at once.
- The browser lets go when the page goes, also in a crash.

## Example

```ts
const bytes = await withJob(navigator, contentKey, async (store) => {
  const found = await readJob(store, contentKey);
  return found === "unreadable" ? null : found.bytes;
});
```

## Tests

Through `kept-stretches.test.ts` (held, closed, blocked, without locks, a
refused request, a content key with a slash) and
`playwright-tests/splat-kept-stretches.spec.js` (real locks, two tabs, a
reload).
