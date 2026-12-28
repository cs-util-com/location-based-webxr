# walk-lens.ts

## Purpose

The lens a walk's photos were taken with, as its depth samples recorded it. The
photos carry none, so the first usable depth sample gives it, for every app the
same one: calculated photo positions depend on it.

## Public API

- `lensSampleOf(action) -> LensSample | null`: the depth sample a recorded action
  holds, when it carries a projection of 16 finite numbers, a camera pose and a point
  list. Null for every other action, and for an entry that is `null` or no object.
  Never throws.
- `lensSpread(ref, m) -> number`: how far two projections' lenses lie apart: the
  largest `|a - b| / max(|a|, |b|, 1)` over the lens elements. The floor of 1 makes
  elements near zero compare in absolute terms.
- `lensFor(projection, frame) -> LensFit`: the pinhole lens for photos of the size
  `frame`, or why it is none for them: `no-lens` (`pinholeFromProjection` refuses the
  projection or the size) or `stretched`, with how far its pixels are from square.
  Never throws.
- `ASPECT_TOL`: 0.02, the `|fx / fy - 1|` up to which a lens fits the photos' shape.
- `PROJ_TOL`: 1e-4, the spread up to which two samples have one lens.

## Invariants & assumptions

- **The lens elements** are 0 and 5 (focal) and 8 and 9 (centre): what
  `pinholeFromProjection` reads. The clip planes (10 and 14) may move without a
  change of lens.
- **`PROJ_TOL`.** A session's matrix is constant up to float round-off (about 1e-7
  in float32), while a real change of lens moves the focal terms by percent; 1e-4
  sits between. A value that would change it: a device whose matrix drifts by more
  than 1e-4 within one session (none is known). One device measured: its spread was
  exactly 0 on two recordings.
- **`ASPECT_TOL`.** Real lenses show a fraction of a percent; a frustum for another
  frame shape is off by tens of percent. A value that would change it: a device whose
  genuine pixel aspect is off by more than 2 %, or a mismatch under 2 % that visibly
  stretches a splat.
- What to do with a walk whose lens changed or does not fit is the caller's decision.

## Example

```ts
const samples = actions.flatMap((a) => lensSampleOf(a) ?? []);
const projection = samples[0]?.projectionMatrix;
```

## Tests

- `walk-lens.test.ts`: what counts as a sample, the elements that matter, the
  tolerance, and a lens that fits, is none or stretches the photos.
- The Tour Viewer's `recording-reader.test.ts` and its property test run it on whole
  recordings.
