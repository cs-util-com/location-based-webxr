# camera-lens.ts

## Purpose

The bend of a phone camera's lens, and freeing photos from it. The recorded
projection is a plain pinhole, but the photos bend towards their edges.
Corrected camera positions are solved together with that bend, and Splat.js draws
with a pinhole only, so a photo trained on them must first look as a pinhole
would have taken it.

## Public API

A place at (x, y) of the straight view, over depth, lies in the photo at (x, y)
times `1 + k r^2 + k2 r^4`.

- `Pinhole` - `{ fx, fy, cx, cy }` in pixels; `LensBend` - `{ k, k2 }`.
- `bentPosition(K, bend, u, v) -> [u, v]` - where a pixel position of the straight
  view lies in the photo.
- `whyLensUnusable(K, bend, width, height) -> string | null` - a lens with a value
  that is no number, or one that folds back inside the picture (two places of the
  view at one place of the photo). Call it before `freePhoto`, which does not check.
- `freePhoto(rgb, width, height, K, bend, tall = 1) -> Float32Array` - the photo as the
  pinhole would have taken it, same size, 0 to 1, and -1 where the photo shows
  nothing.
- `freeFrames(frames, cameras, bend) -> string | null` - frees the photos a
  Splat.js session has loaded, in place, or says why it cannot. Called after the
  load and before the seeding (`worker-train.ts`).

## Invariants and assumptions

- **Pixel x covers [x, x + 1] and its centre is x + 0.5,** as in Splat.js and in
  `pinholeFromProjection`. The pose worker counts whole pixels instead; whoever
  brings its lens here adds 0.5 to `cx` and `cy` (`corrected-job.ts`).
- **-1 is how the pinned Splat.js reads "no photo here":** it leaves the pixel out
  of the training and of its scores. No other value is ever below 0, although the
  sampling overshoots at edges: it is cut to 0 to 1.
- Sampled with Catmull-Rom weights, which are exact on pixel centres: without a bend
  nothing changes, not even by rounding.
- **What is written to is checked at run time,** since the library comes from a CDN
  and no type covers it: each photo's `name`, `tw`, `th` and `rgb` (a
  `Float32Array` of three channels). All are checked before the first is changed.
  After an answer other than null the photos must not be trained with the corrected
  cameras.
- **Written into the library's own array.** Splat.js holds on to it in each photo's
  `sampleColor`, so a new array in its place would keep every photo twice.
- **Splat.js scales a camera by the photo's width alone,** although it rounds width
  and height apart. The freed photo is laid out as that camera sees it (`tall`),
  else its lower edge would be off by up to half a pixel.
- On one core of a cloud machine a photo takes 45 ms at 432 x 960 pixels and 179 ms at
  864 x 1920; it grows with the pixels, whose number the photo memory bounds.
- **Freed photos are a little smoother than the originals,** so a run on them reaches
  slightly higher sharpness numbers for the same splat. The numbers of a first
  version and of a sharper one on corrected positions are not strictly comparable.

## Tests

`camera-lens.test.ts`: a bent line comes out straight, spots return to their place
within 0.05 pixels, nothing changes without a bend, the mark for no photo, unusable
lenses, and a session's photos: freed in place, at a rounded size, and every form it
refuses.
`camera-lens.property.test.ts`: for any accepted lens, further out stays further out,
and a pixel has three colours from 0 to 1 or none.
`worker-train.test.ts` runs it inside a stretch.
