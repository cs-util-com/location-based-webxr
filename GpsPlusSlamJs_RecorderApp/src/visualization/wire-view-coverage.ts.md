# wire-view-coverage.ts

## Purpose

Feeds the framework's [`ViewCoverage`](../../../GpsPlusSlamJs_AppFramework/src/ar/view-coverage.ts.md) from a running recording, for the lines a scan for a splat draws on the measured surface.

## Public API

- `wireViewCoverage({ store, grid, coverage, minConfidence, onChanged, onError }) -> ViewCoverageHandle`
  - `grid`: fed by the same store, wired before this.
  - `minConfidence`: the confidence floor of the drawn surface.
  - `onChanged()`: the levels changed and want to be drawn.
- `ViewCoverageHandle`
  - `onCapture(image)`: a photo of the running recording, with its raw WebXR pose and its time.
  - `dispose()`: stops following the store.
- Error mode: nothing throws. An error goes to `onError` and costs that photo or that jump.

## Invariants and assumptions

- **Photos come from the capture, not from the store.** The store keeps them with the GPS data, which do not exist before the first fix, and a scan works without one.
- **A photo meets the depth of its own moment:** the nearest of the last 6 samples, at most 1 s away. A photo arrives when it is encoded, after later samples. Without such a sample it does not count.
- **After a tracking jump** the counts and directions move with the surface, and photos and samples from before it are not used: their poses belong to a frame that is gone.
- **Each recording starts from nothing** (`followRecordings`).
- It only reads: no action is dispatched, so a recording is the same with and without it.

## Example

```ts
const lines = wireViewCoverage({
  store,
  grid,
  coverage,
  minConfidence: 2,
  onChanged: () => occluder.refreshCellLevels(),
  onError: (err) => log.warn('View coverage update failed', err),
});
lines.onCapture(image);
```

## Tests

- `wire-view-coverage.test.ts`: counting without GPS, the depth nearest in time and none close enough, a jump, photos and depth from before it, a new recording, `dispose`, errors.
- `wire-view-coverage.property.test.ts`: for any order of depth, photos and jumps, only a photo of the current frame with depth within a second counts, once, with the nearest of the last samples.
- `occupancy-stack.test.ts` and `main.splat-scan-wiring.test.ts`: on in a scan for a splat only, and the options of the recording unchanged.
