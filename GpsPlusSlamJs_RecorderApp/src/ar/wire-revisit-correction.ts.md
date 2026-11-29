# wire-revisit-correction.ts

## Purpose

The RecorderApp's revisit correction for one live AR session. It runs the framework's revisit correction feed ([revisit-correction-feed.ts.md](../../../GpsPlusSlamJs_AppFramework/src/ar/revisit-correction-feed.ts.md)) on the library's worker. The feed takes the session's captures, depth samples and render poses, and records each correction into the store as `revisitCorrectionReceived`. The framework's revisit correction registry then re-places the frame tiles placed before the correction. Built once per Enter AR by [wire-ar-scene.ts](wire-ar-scene.ts.md); off by default.

## Public API

- `wireRevisitCorrection({ arWorldGroup, storeRef, enabled, licenseKey?, createWorker? })` returns a `RevisitCorrectionWiring`:
  - `onPlaced(object, capturedAt?)`: register a frame tile whose raw pose was just written, dated by its capture time. It is `undefined` when off. A call without `capturedAt` is ignored. A tile the registry refuses (not under the group, for example) is skipped with one warning per wiring.
  - `onCapture(image)`: offer a captured image (`timestamp`, `blob`, raw `position` and `rotation`) to the worker. The image goes with the last render frame's view projection, and with the latest depth sample when that sample pairs with it.
  - `onDepth(sample)`: keep the latest depth sample.
  - `logText()`: the feed's log, for the copy button. It stays readable after `dispose`; it is `''` when the switch is off, and gives the reason when the worker did not start.
  - `dispose()`: the session end. It stops following store swaps, terminates the worker (the feed logs `session end`) and freezes the tiles. It is idempotent.
- `createRevisitWorker()`: the module worker from `../workers/revisit-correction.worker.ts`, or `null` where `Worker` is undefined. This is the default `createWorker`.
- `DEPTH_PAIR_WINDOW_MS` (500): a depth sample further than this from a capture is not passed with it.
- `licenseKey` defaults to the bundled community key.

## Invariants & assumptions

- **Off costs nothing.** With `enabled: false` there is no worker, no XR frame hook and no registry, and `onPlaced` is `undefined`, so `wire-ar-scene.ts` passes the frame tiles exactly as before.
- **No worker means off, never synchronous.** If `createWorker` throws or returns `null`, or if the client refuses to start, the feed is off and is disposed at once. `onPlaced` is then `undefined` and the log says why.
- **One clock.** Captures and depth samples carry `performance.timeOrigin + rAF time`. The feed's XR frame hook dates render poses the same way, so the depth pairing and the correction's node times compare like for like.
- **Depth pairing.** A sample is passed only when it lies within `DEPTH_PAIR_WINDOW_MS` of the capture and carries its view's `projectionMatrix`. It is shaped as the library's `RevisitDepth` (`cameraPosition`, `cameraRotation`, `projection`, `points`). The window parameter rests on the default of about one sample a second for both images and depth. A capture with no pairing sample is still offered, without depth.
- **Store swaps are followed.** A new recording's store is attached to both the feed (which resets the segment: `new recording`) and the registry (which freezes the tiles of the old one).
- **What is routed.** Only frame tiles are re-placed. The QR debug objects and the fused GPS markers are not.
- **Imperative state outside the store.** The feed (a worker), the registry (three.js objects) and the last depth sample (a sensor reading) are per-session handles. The corrections themselves are store actions, recorded with the session.

## Examples

```ts
const revisit = wireRevisitCorrection({
  arWorldGroup,
  storeRef,
  enabled: options.revisitCorrection.enabled,
});
// frame tiles: wireFrameTileStack({ ..., onPlaced: revisit.onPlaced })
revisit.onCapture(capturedImage);
revisit.onDepth(depthSample);
// session end
revisit.dispose();
```

## Tests

- `wire-revisit-correction.test.ts` drives the real recorder store, the real framework feed and registry, and a fake worker. It checks:
  - off makes no worker and routes nothing;
  - with no worker, the feature is off and the log says so;
  - depth goes along only within the window and with a projection;
  - a correction is recorded into the action log and replays into the same correction;
  - it moves the tile placed before it, but not the one placed after its last node;
  - an origin reset freezes the tiles;
  - a store swap is followed;
  - dispose terminates the worker and keeps the log;
  - a tile the registry refuses is skipped without a throw.
