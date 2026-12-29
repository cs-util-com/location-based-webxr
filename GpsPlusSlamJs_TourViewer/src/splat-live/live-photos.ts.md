# live-photos.ts

## Purpose

The photos at the size they are trained at, one number a pixel.

## Public API

- `trainSize(photos, width, height, budgetBytes?)` - as Splat.js's
  `adaptiveTrainCap`: at most 1,600 px, smaller to fit the memory, 320 at least.
- `packedPhoto(image, camera, bend?) -> TrainerPhoto` - throws where the photo
  cannot be freed from its lens.
- `trainerCamera(camera, tw, imgIdx)`.

## Invariants & assumptions

- Red is the lowest byte; 0 means "no photo here" and gets no loss.
- Without a bend the packed photo shares the decoded one's memory.

## Tests

`live-photos.test.ts`, `live-photos.property.test.ts` (`trainSize`).
