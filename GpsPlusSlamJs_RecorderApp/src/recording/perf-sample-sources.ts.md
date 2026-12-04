# `recording/perf-sample-sources.ts`

## Purpose

Where the perf samples (`perf-sample-window.ts`) read their numbers: each XR
frame's interval and the main render's cost, the JS heap, and the scene's
object counts. The window is pure; this module touches the frame loop,
`renderer.info` and the visualizers.

## Public API

- `readRenderStats(info)`: `{ drawCalls, triangles, programs }` from a
  three.js `renderer.info`, or null without a renderer or with a counter
  that is not a finite, non-negative number.
- `readBrowserHeap(perf)`: Chromium's `performance.memory` in MB, or null
  where the browser has none.
- `readRecorderSceneCounts()`: `gpsMarkers` (raw, fused and snapshot
  marker meshes; 0 while `visualization.gpsAlignmentMarkers` is off, since
  then no mesh is built), `refSpheres` and `occupancyCells` (null without a grid), from
  the visualizers' count getters.
  - `refSpheres` is the number of reference-point spheres in the scene:
    one per H3 cell of the `refPoints` slice, which holds the scenario's
    known reference points (imported from its earlier recordings) as well
    as the points taken in this one. So it is non-zero once the zero reference is
    set in a scenario with earlier reference points, even when none is taken in
    this recording; a point taken in a cell that already has a sphere does
    not add one.
- `RECORDER_PERF_SOURCES`: the two reads above, as the window's `sources`.
- `wirePerfSampleFrames({ getWindow, getRendererInfo, register? })`:
  registers one XR frame callback that feeds `dt * 1000` and the render
  stats into the current window. Returns the unregister.
- Types: `RendererInfoLike`, `PerfSampleFramesDeps`.

## Invariants and defensive measures

- **Count getters, never a scene traversal**: a traversal would cost more
  the more the scene holds, which is what the samples measure.
- **The frame feed outlives single recordings.** `main.ts` wires it once per
  AR session and passes `getWindow`, which returns the current recording's
  window or null; a finished window ignores late frames.
- **`renderer.info` is read before the frame's image and QR captures**
  (registered callbacks run first), so it still holds the previous frame's
  main render, not a capture blit.
- The renderer is read lazily each frame, so a session without one feeds
  null render stats.
- Not counted yet: the live frame tiles, whose count getter is not reachable
  from `wireFrameTileStack`.

## Tests

- `perf-sample-sources.test.ts`: render stats and their null cases, heap in
  MB and its absence, the scene counts with a missing grid, the frame feed
  in ms and its no-recording and dispose paths.
