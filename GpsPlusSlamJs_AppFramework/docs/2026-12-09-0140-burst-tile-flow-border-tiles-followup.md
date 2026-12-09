# Follow-up: count the in-frame samples of a border tile in the burst tile flow

## Context

`GpsPlusSlamJs_AppFramework/src/ar/experimental-burst-photo/burst-tile-flow.ts`
fits a small shift per 64 px tile after the homography. A tile whose window
maps partly off the frame fits against edge-replicated pixels:
`sampleBilinear` clamps an outside point to the nearest edge value instead
of reporting it missing, and nothing counts how many of a tile's samples
landed inside.

The only guard is `rejectOutliers`, whose limit (twice the median tile
residual plus 1) is taken over all tiles. When a frame is shifted a few
pixels the whole outer ring of tiles is affected, and those tiles raise the
median that is meant to catch them.

## Size of the effect

For a 64 px tile and a 3 px shift about 5 % of the samples carry repeated
edge pixels, so the bias is a fraction of a pixel, and the neighbour fill
of `sampleFlow` limits its spread. The synthetic tests (0.1 px RMS) and the
lab scenes did not show it.

## Proposed change

- Count, per tile, the samples whose frame point lies inside the frame
  (the same pass that sums the residual, so no extra pass over the pixels).
- Treat a tile below a share of in-frame samples (for example 90 %) as
  unmeasured, so the neighbour fill gives it a value.
- Pin it with a test: a frame shifted by 3 px, whose outer tiles are then
  either measured within 0.1 px or marked unmeasured, never biased.
