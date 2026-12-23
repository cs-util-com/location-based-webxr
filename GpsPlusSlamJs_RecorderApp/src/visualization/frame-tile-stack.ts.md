# frame-tile-stack.ts

## Purpose

Builds the frame-tile stack — a `FrameTileVisualizer` under the alignment-riding parent plus the `wire-frame-tile-subscribers.ts` feed that decodes each captured frame into a textured plane — once, for both the live AR scene (`ar/wire-ar-scene.ts`) and the replay scene (`replay/replay-mode.ts`).

## Public API

- `wireFrameTileStack(deps: FrameTileStackDeps): () => void`
  - `deps.arWorldGroup` — the alignment-riding parent, never the scene root (tile poses are raw WebXR).
  - `deps.store`, `deps.blobSource` (live: the capture cache; replay: the ZIP), `deps.divisor` (`frameTileDisplay.divisor`, the display-texture downscale).
  - `deps.maxTiles`: `frameTileDisplay.maxTiles`, the most tiles that hold a picture; `0` = unlimited. Required, so a new scene cannot draw frame tiles without a bound by leaving it out.
  - `deps.keep`: which tiles stay under the cap. `newest` (live) drops the oldest for good; `nearest` (replay) keeps those around the recording's current position and loads a dropped one again, so its `blobSource` must be able to read every frame at any time. Without a cap it makes no difference.
  - Returns the teardown: unsubscribe, then dispose the visualizer.
  - Throws what `wireFrameTileSubscribers` throws, after disposing the visualizer it had already constructed: the call sites treat a wiring failure as best-effort (log and continue) and never receive the teardown, so the disposal has to happen here.

- Dep `onPlaced?`: passed to the `FrameTileVisualizer` as its `onPlaced` option (the AR-space correction hook).

## Invariants & assumptions

- Decode failures are logged and skipped (`Frame tile decode failed for "<file>"`); the feed continues.
- Where the divisor comes from is the call site's decision: live snapshots it at Enter-AR, replay re-reads it per replay.
- No validation of `divisor` here — it arrives clamped from `recording-options.ts`.

## Example

```ts
const dispose = wireFrameTileStack({
  arWorldGroup,
  store,
  blobSource: (imageFile) => Promise.resolve(blobs.get(imageFile) ?? null),
  divisor: options.frameTileDisplay.divisor,
  maxTiles: options.frameTileDisplay.maxTiles,
  keep: 'newest', // a replay passes 'nearest'
});
```

## Tests

- `frame-tile-stack.test.ts` — the visualizer's parent and cap, which tiles stay, the decode divisor, the error log, the disposal on a wiring throw, and the teardown order.
- The call sites are pinned by `main.visualization-toggles-wiring.test.ts` (live) and `replay/replay-mode.test.ts` (replay).
