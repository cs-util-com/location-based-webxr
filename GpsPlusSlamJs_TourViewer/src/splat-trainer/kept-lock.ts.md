# kept-lock.ts

## Purpose

The browser's storage and a kept job's lock, taken together.

## Public API

- `KeptNavigator` - the parts of `navigator` used: `storage` and `locks`.
- `openKeptStore(nav, namespace)` - the draft store of the namespace, or undefined where
  nothing can be kept.
- `takeJob(nav, name, namespace)` - `taken` with the store and `letGo`, `held`
  when somebody has the job, `unanswered` when the browser refused the request
  for the lock (somebody may have it), or `unavailable`: no storage or no locks. Never waits for a holder.

## Invariants & assumptions

- **The lock is the only guard.** Asking who holds it and acting after is
  not enough: another tab can take it in between.
- **Without Web Locks nothing is kept** (`unavailable`): two tabs could
  write one job. Every browser that has this storage in a page has them.
- A lock belongs to its request, not to the tab: a tab that holds a job is
  refused a second hold of it.
- `letGo` resolves once the job can be taken again.
- The browser lets go when the page goes, also in a crash.
- The live page's run is the one user (`../splat-live/run-keeper.ts`, namespace
  `splat-live`).

## Example

```ts
const got = await takeJob(navigator, "run", "splat-live");
if (got.kind === "taken") await got.letGo();
```

## Tests

Through `../splat-live/run-keeper.test.ts` (held, without storage) and
`playwright-tests/splat-live-return.spec.js` (real locks, two tabs, a
reload).
