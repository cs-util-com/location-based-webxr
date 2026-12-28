# fake-guard-env.ts

## Purpose

Test only: the page and the screen wake lock `guardRun` (`utils/run-guard.ts`) works on, for the guard's own tests and for those of what starts it.

## Public API

- `fakeGuardEnv({ refuse?, noApi?, slow? })`: `e` (the `RunGuardEnv`), `flip(state)` (hides or shows the page; hiding drops the lock, as a browser does), `grant()` (answers the requests a `slow` lock holds back), `requests()`, `held()`, `lines` (what was logged) and `listeners`.

## Invariants & assumptions

- A second release rejects, as a real lock's may.

## Example

```ts
const t = fakeGuardEnv();
const guard = guardRun(t.e);
t.flip('hidden');
```

## Tests

Used by `utils/run-guard.test.ts` and by the Tour Viewer's tests of a training.
