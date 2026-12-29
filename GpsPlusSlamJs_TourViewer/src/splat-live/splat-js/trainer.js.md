# trainer.js - a changed copy of Splat.js's trainer

## Purpose

The live page needs changes inside the trainer. This folder holds what it needs of
Splat.js (https://github.com/arrival-space/splat.js, commit
`a84620c05f210a304b2d8de1d5c9f19d3657126f`, MIT License, `LICENSE.txt` here; served
with the site through the package's `NOTICE`). The trainer page keeps loading the
original. The files keep their authors' layout and comments, so that they can be
compared with it; Prettier and ESLint leave them alone.

## What is here

- `trainer.js` (120 KB) and `shaders.js` (100 KB; a person's name taken out of one
  comment, and one change, below).
- `init.js`, `ply.js`, `context.js`: unchanged but for an import path.
- `geometry.js`: three functions of the original.
- Not here: the session, the search for camera positions, the photo loader. The page
  has its own (`live-trainer.ts`, `live-photos.ts`).

## Changes in trainer.js, each marked CHANGED

- **Step sizes** (`opts.stepSizes = { until, scale, turn, opacity }`): that many times
  the usual step size, from the first value to the last, falling evenly in the
  logarithm until step `until`; the last value after it.
- **Small photos** (`opts.halfUntil`): the steps before it train on photos of half the
  width and height, from a buffer of their own, because both sizes together can
  exceed one binding (128 MiB on some devices). It is freed after the last such step.
  A pixel with a part outside the photo gets no loss.
- **`raiseShDegree(degree)`**: goes on with more colour terms. Values and both running
  averages are moved into wider rows by the card, one buffer after the other; the
  new terms start at 0, which is what they are in a run that has them from the start
  and has not reached them. Everything else stays untouched. Throws for a degree that is not higher.
- **Photos come packed** (`images[].packed`) and go to the card one by one.
- **`dispose()`** frees what `setup()` made; the graphics programs stay and `setup()`
  can be called again.
- **`readGaussians()`** copies the splats there are, not the whole buffer, which has
  room for up to four times as many: at 250,000 splats of room and 60,000 there,
  3.8 MB instead of 16 MB for each renewal of the picture.
- For these, the graphics programs that depend on the colour degree
  (`_buildColourPipelines`) and the bind groups (`_bindGroups`) are methods of their
  own. The options `ssimWeight` and `ssaa` are refused: their bind groups were left out.

- Five doc comments that belong to no declaration are plain comments here.

## Change in shaders.js, marked CHANGED

- **Tiles beyond the entry budget** (`SCAN_SRC`): the first tile that does not fit
  drops itself and all after it; each of them starts and ends where the last tile that
  fits ends. In the original a dropped tile moved the starts of its own group of 64
  only. The last tile of a group could then get a range that reached to the next
  group's start: with old entries in it, not a power of two long, and possibly
  ending beyond the buffer.

## Public API

`trainer.d.ts` types what the page uses, `shaders.d.ts` what the tests use. `halved(packed, width, height)` makes a small photo.

## Invariants & assumptions

- Without the options above a step is the original's.
- Colour degree 2 costs 24 numbers a splat in each of four buffers, degree 3 costs 45:
  84 MB less for 250,000 splats. A first round of 3,000 steps never reaches degree 3.

## Tests

`tile-scan.property.test.ts` (runs the scan program's own text as JavaScript),
`read-gaussians.test.ts`, `live-photos.test.ts` (`halved`), `live-trainer.test.ts` (the options handed over). The
trainer itself runs only on a graphics card: checked in the browser with a processor in
its place, two rounds with the raise between them.
