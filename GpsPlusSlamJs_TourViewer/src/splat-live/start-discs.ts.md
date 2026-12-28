# start-discs.ts

## Purpose

Start splats from depth: one flat disc for each place of the measured surface.

## Public API

- `startDiscs(photos, bend?) -> { data, n, views }` - `ROW` (16) numbers a disc.
- `turnTo(n)` - the turn (w, x, y, z) from the z axis to a direction.

## Invariants & assumptions

- A place is a cube about two photo pixels wide (0.4 cm times a power of two),
  twice or four times as wide where the photo is flat. A disc is 0.75 of it wide
  (sigma) and a quarter of that thick, opacity 0.4.
- Turned as the surface between the readings; at an edge it faces the camera.
- None where an earlier photo from about as near (1.5 times) saw the same surface
  (8 %), and none where more of the last four depth maps look through the place
  than end at it.
- Each depth sample is used once, for the photo it was taken with. Readings that
  are no even grid give no discs.
- These values were measured on one indoor recording only. They were better than
  the round start there by about 2 dB after 750 steps and 0.6 dB after 3,000.
- With a `bend` the cameras are for freed photos and the colours are looked up in
  the bent one. The readings keep the recorded lens, as the trainer page's do.

## Tests

`start-discs.test.ts`, on the check scene's exact depth.
