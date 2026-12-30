# worker-train.ts

## Purpose

The start points a photo gives a run: the photo's colours put on its depth readings and
on the far background shell. Pure; the live page's worker decodes the photos and thins
the points (`../splat-live/start-model.ts`).

## Public API

- `DecodedPhoto` - `{ width, height, data }`, RGBA bytes row by row
  (`ImageData` has this shape).
- `colourSampler(photo, width, height) -> ColourAt` - a camera pixel
  scaled to the decoded photo's size; null off the photo.
- `photoSeeds(photo, job, colour, bend?) -> { depth, shell }` - a shell only for a photo
  that grows one.
- `bentColour(colour, K, bend) -> ColourAt` - a photo's colour at a place of the
  straight view its lens would have shown without the bend.

## Invariants & assumptions

- With a `bend` the camera is the one of the photo freed from it, while `colour` reads
  the photo as it was taken.

## Tests

`worker-train.test.ts`: the sampler's scaling and edges, the bend, and what a photo
with and without readings and shell gives.
