# wire-frame-tile-subscribers.ts

Connects frame-tile data to the `FrameTileVisualizer` (F3.3).

## Data source

The wirer reads from the framework selector
`selectFrameTilesInWebXR(state)` instead of the recorder-local
`state.framesInScene.frames` mirror. The selector pulls
`state.gpsData.odometryPath.points` (the library's NUE-stored frames)
and converts them back to WebXR coordinates. Step 5.7a-2 deleted
the legacy `framesInScene` slice and its `add-2d-image-listener`
mirror — `selectFrameTilesInWebXR` is now the sole source.

## Responsibilities

- Subscribe to `options.store` and run
  `selectFrameTilesInWebXR` on every dispatch. The selector is
  reselect-memoised over `state.gpsData`, so the subscribe handler is
  cheap when no frame was added.
- Diff the returned `readonly ArImageCapture[]` (aliased as
  `FrameTile` for callers) tail and process each newly observed entry.
- For each new `FrameTile`:
  1. fetch the JPEG blob via the injected `blobSource(imageFile)`,
  2. apply `minFrameBytes` (default `DEFAULT_MIN_FRAME_BYTES = 2000`)
     to reject broken / empty frames,
  3. decode via the injected `decodeTexture(blob)` (caller wires
     `createImageBitmap` in production),
  4. call `visualizer.addTile(frame, texture)`.
- With `nearestFirst` (a capped replay) steps 1 to 3 run for the frames the
  visualizer asks for instead (`placeFrame` for each new frame, then
  `nextToLoad` and `showTile` until nothing is missing): one picture at a time,
  chosen anew after each, so a jump decodes only what it will show. A frame
  without a usable picture is skipped for the rest of the recording and takes
  no place under the cap.
- Texture-leak guard: `decodeTexture` is async, so the subscriber may
  be disposed (or a new recording start) while a decode is in flight. If
  `disposed` is true, or the recording counter moved, after the decode resolves, the wirer disposes the
  freshly decoded `THREE.Texture` itself instead of handing it to the
  visualizer — otherwise that texture's GPU resources would leak, since
  only the visualizer disposes the textures it actually receives.
- De-duplicate by `imageFile` within a single recording via an
  internal `Set<string>`. With `nearestFirst` a repeated frame only makes its
  place the current position again.
- Start each recording empty: the wirer follows the recording counter
  (`followRecordings` in `state/recording-counter.ts`); when the one store
  is reset for a new recording it clears the visualizer and the
  processed-set and attaches again. A replay passes its own store.

## Why dependency injection of `blobSource` and `decodeTexture`

The wirer is jsdom-testable and identical in shape between live mode
(blob from OPFS cache populated by `handleImageCaptured`) and replay
mode (blob from the `@zip.js/zip.js` reader). Both flows differ only
in the `blobSource` they pass in. `decodeTexture` is injected so unit
tests can use a `THREE.Texture` stub instead of the real
`createImageBitmap`, which jsdom doesn't implement.

## Out of scope

- The actual `createImageBitmap`-based decoder lives in the F3.5
  wiring (`main.ts` / `replay-mode.ts`).
- Threshold calibration against the corpus is part of F3.6.
