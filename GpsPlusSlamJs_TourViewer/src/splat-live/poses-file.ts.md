# poses-file.ts

## Purpose

`poses.json` in a saved splat's zip: each photo's camera as the trainer had it, for other
programs.

## Public API

- `POSES_ENTRY` - `poses.json`.
- `posesFile({ photos, folder, positions, bend? }) -> string`. Never throws.
- `joinPoses(files) -> string | null` - the texts of several pieces in one; that of one piece
  as it is, null without any. A text that cannot be read is left out. Never throws.

## The file

`{ "format": "splat-poses", "version": 1, "photos": [...] }`, a photo being:

- `name`: its file in the recording, without the recording's folder.
- `worldToCamera`: 16 numbers, **row by row**, for column vectors: `camera = M * world`.
  - World: the splat's frame, metres, y up.
  - Camera (OpenCV): x right, y down, **z ahead**. For three.js, whose camera looks along
    -z with y up, negate the second and third row, then invert.
- `width`, `height`, `fx`, `fy`, `cx`, `cy`: pixels. Pixel x covers x to x + 1, so its
  centre is at x + 0.5. A point is at `(fx * x / z + cx, fy * y / z + cy)`.
- `distortion` (only with corrected positions): `{ k, k2 }`. In the photo as taken, `x / z`
  and `y / z` are first multiplied by `1 + k r^2 + k2 r^4`, `r` being their length.
  Without it the numbers are those of the photo as a pinhole would have taken it, which is
  what was trained on.
- `use`: `trained` or `held-out` (only scored).
- `position`: `recorded` or `corrected`; the same for a whole piece.
- `stretch` (only in a file of several pieces): the number of the splat it belongs to.
  Neighbouring pieces share photos, so a name can come twice, each with its own place.

## Invariants & assumptions

- Only photos the run used are listed: a card with little memory takes fewer, and a
  held-out photo without a corrected place is left out.
- Numbers have nine digits.

## Tests

`poses-file.test.ts`: a point lands on the trainer's pixel; use, lens and names.
`poses-file.property.test.ts`: the same for any place, turn and lens.
`live-run.test.ts`: the file in the zip.
