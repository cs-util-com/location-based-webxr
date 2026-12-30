# spz-file.ts

## Purpose

Writes a splat file (PLY) as an SPZ, about an eighth of the size. The one place that
knows the settings, and that names the library (`@adobe/spz`).

## Public API

- `plyToSpz(ply, createLibrary?) -> Promise<Uint8Array>` - rejects for a file that is no
  splat PLY (`readPly`'s reasons), for one with a splat over 2,047 m from the origin or
  at no place at all, and when the result does not read back with as many splats.
  `createLibrary` is for tests.

## Invariants & assumptions

- **The settings:** version 4, 6 bits for every view-dependent colour number, all colour
  degrees the PLY has (0 to 3), coordinate system unspecified: the frame stays the
  recording's, y up.
  - Measured on one recording after 8,000 steps: 2.4 MB in place of 21.5, 0.04 dB lost,
    no photo more than 0.12. 8 bits take 3.3 MB for 0.03 dB. After 3,000 steps the
    differences are smaller: the longer the run, the more colour a coarse file loses.
  - Spark's own writer lost 0.62 dB there, seen as flatter gloss, so it is not used.
- **What the format rounds:** places to 0.25 mm (24 bits, 12 below the metre, hence the
  limit), sizes by 3 %, opacities by 1 of 255, turns to about a tenth of a degree.
- **What the format cuts off:** view-dependent colour numbers over 1 either way, and sizes
  under e^-10 (0.045 mm). A splat trained for 8,000 steps came near neither: its largest
  colour number was 0.28, its smallest size e^-9.13.
- It runs in a worker only (`src/splat-live/spz.worker.ts.md` says why).

Example: `const spz = await plyToSpz(await ply.arrayBuffer());`

## Tests

`spz-file.property.test.ts`: every value within the format's steps, Spark's reader sees
the SPZ where and as it sees the PLY, and what is refused.
