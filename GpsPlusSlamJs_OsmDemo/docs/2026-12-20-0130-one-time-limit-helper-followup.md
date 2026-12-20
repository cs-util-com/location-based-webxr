# One helper for a wait with a time limit: follow-up

**Status:** filed, not acted on. Nothing is broken; it is the same code five times.

## What is there

A `setTimeout` in a `Promise.race`, with a `clearTimeout` after it, is written
by hand in five places:

- `GpsPlusSlamJs_AppFramework/src/sensors/webxr-support-probe.ts`: gives a
  fallback value at the limit and logs.
- `GpsPlusSlamJs_AppFramework/src/visualization/program-compile-check.ts`:
  resolves to `true` at the limit.
- `GpsPlusSlamJs_Globe/src/landing-ground.ts`: resolves to nothing, and also
  aborts the request.
- `GpsPlusSlamJs_OsmDemo/src/worker/terrain-loads.ts` (`atMost`): resolves.
- `GpsPlusSlamJs_OsmDemo/src/arrives-within.ts`: the only one that rejects.

## What to do

- Put one helper in `GpsPlusSlamJs_AppFramework/src/utils/`, with the tests of
  `arrives-within.test.ts`, and move the places to it one by one.
- Settle first what the limit does: four callers want a value, one a
  rejection. `landing-ground.ts` may stay as it is, since it cancels too.

It touches three packages and the framework's published exports, so it is a
change of its own.
