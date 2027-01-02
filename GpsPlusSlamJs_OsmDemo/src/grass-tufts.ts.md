# `grass-tufts.ts`

## Purpose

The link key `grass=c` in the 3D view: joins the low-poly tufts of `osm-h3/three` to the
page's ground, its clock and its frames.

## Public API

- `createGrassTufts(parent, { isStill }) -> GrassTufts`. `isStill`: the system asks for
  reduced motion.
  - `paintGround(material, offset)`: once, before the ground's first draw.
  - `show(built, shift)`: a worker reply's tufts; undefined draws none.
  - `follow(camera, atMs, { isPainted, isWanted, colour })`: once per frame.
  - `wantsFrame()`: whether grass that moves is close. `dispose()`.

## Invariants & assumptions

- Only on painted ground, never in AR.
- **A view at rest goes on drawing,** about 20 frames a second, while a full tuft (22 m) is
  in the picture, and not with reduced motion. Farther off the wind is under a pixel.
- After a pause the wind goes on by at most 0.1 s: no blade jumps.

## Tests

`grass-tufts.test.ts`: when it asks for frames, reduced motion, the clock, the ground's
patches. `city-detail.test.ts`: the key.
