# `run-all-then-throw.ts`

## Purpose

The one teardown helper that runs every step of a dispose chain even when a
step throws, then rethrows the first error. A chain written as plain
statements stops at its first throw and leaves the later releases behind: a
visualizer scene source pointing into a disposed scene, a rAF loop that
outlives its owner, a module-wide replay scene that is never torn down.

## Public API

- `runAllThenThrow(steps: ReadonlyArray<() => void>): void`
  - Calls each step in order.
  - A throwing step does not stop the chain; the steps after it still run.
  - After the last step, rethrows the first error, unchanged. Later errors
    are dropped.
  - No steps, or no throw: returns normally.

## Invariants & assumptions

- **The first error wins.** It is usually the cause; later failures are
  often its consequences.
- **Any thrown value counts**, including `undefined` and other falsy values:
  the failure is boxed, not compared against a sentinel.
- Steps are synchronous. An async step's rejection is not awaited.

## Examples

```ts
import { runAllThenThrow } from 'gps-plus-slam-app-framework/utils/run-all-then-throw';

runAllThenThrow([
  () => engine.dispose(),
  unsubscribe,
  () => visualizer.setSceneSource(null),
  disposeScene,
]);
```

## Tests

- [run-all-then-throw.test.ts](run-all-then-throw.test.ts): in-order runs,
  steps after a throw still run with the first error rethrown, a thrown
  `undefined` still propagates, and an empty list is a no-op.
- Used by the replay session's dispose and failed-start paths
  ([composition/replay-session.ts](../composition/replay-session.ts.md)) and
  by the RecorderApp's replay layers.
