# run-guard.ts

## Purpose

Guards a long run of a page, such as the feature matching page's speed test on a phone or the splat trainer's training on any device: it holds the screen wake lock while the run goes, and records whether the page was hidden at any moment. A hidden page, or one whose screen went dark, is throttled by the browser, so its numbers are not the device's; the report must say so.

## Public API

- `HIDDEN_DURING_RUNS` (`"page was hidden during runs"`): the text the page pushes into the report's errors, which `formatTimingReport` prints as `ERROR page was hidden during runs`.
- `ASK_AGAIN_MS` (5000): how long after a lost or refused lock the next one is asked for.
- `RunGuardEnv`: `doc` (visibility state and `visibilitychange` listeners; `document` fits), `wakeLock` (`navigator.wakeLock`, or `undefined` where the browser has none) `log(line)`, and optionally `note(what)`.
- `RunGuardNote`: `held` (the lock was taken), `released` (the browser let go of it; not said for `end()`), `hidden` and `visible` (the page), told to `note` as they happen.
- `guardRun(env): RunGuard`: starts at once.
  - `wasHidden()`: true once the page was hidden since the start, also when it was hidden at the start.
  - `end()`: stops listening and releases the lock; a second call does nothing.

## Invariants and assumptions

- The lock is asked for only while the page is visible, and only the newest request counts; the browser drops it when the page is hidden, and the guard asks anew when the page is visible again, also when an older request is still unanswered (choosing a file hides the page just then).
- A lock the browser takes from a visible page, or refuses, is asked for again every 5 s until it is held: a phone laid down for minutes would go dark otherwise.
- A refused request is logged as `screen wake lock refused: <reason>`, once for each new reason, and the run goes on.
- A lock granted after `end()` is released at once; a release that rejects is swallowed (a sentinel the browser already released may reject).
- A browser without the wake lock gets no line: the caller knows it passed `undefined` and says so where that matters.
- No state outside the returned closure and one timer, stopped by `end()`; the caller calls `end()` in a `finally`.

## Example

```ts
const guard = guardRun({ doc: document, wakeLock: navigator.wakeLock, log });
try {
  results = await runTimingByGroup(arms, { runs }, hooks);
} finally {
  guard.end();
}
if (guard.wasHidden()) errors.push(HIDDEN_DURING_RUNS);
```

## Tests

`run-guard.test.ts` with a fake page and lock: held for the run and released at the end, a hidden page recorded and the lock taken again when visible, a page hidden at the start, a refused lock logged, a lock granted after the end released, no wake lock API, the notes in order, and a lock lost, refused or left unanswered that is asked for again (not while hidden, not after the end). The fake is `test-utils/fake-guard-env.ts`; the Tour Viewer's `during-training.test.ts` uses it too. The Tour Viewer's `playwright-tests/feature-match-check.spec.js` checks the report line for a page hidden during a speed test.
