# `grass-view.ts`

## Purpose

The grass near the camera as the 3D view holds it: which map of the grass is drawn, in
which colours, and when the wind in it asks for a frame. It wraps `GrassField` of `osm-h3`.

## Public API

- `new GrassView(parent, isStill?)`. `isStill` defaults to the device's wish for less
  motion (`prefers-reduced-motion`).
  - `setOrigin(place)`, `setTerrain(field)`, `setTint(tint)`, `setLookWeights(weights)`:
    what it stands on and looks like.
  - `show(cover, shift)`: the cover of a worker reply, moved into the frame of now.
  - `follow(camera, isPainted, atMs)`: once a frame, before the draw.
  - `moves`, `dispose()`.
- No error modes: without paint or cover nothing is drawn.

## Invariants & assumptions

- **Only on painted ground:** not over the camera picture in AR, the bare ground or the
  height ramp.
- **The wind goes on where it stopped:** its clock takes steps of at most 0.1 s.
- A degree of longitude is taken at a whole tenth of a degree of latitude, so that two
  links to places near each other find the same tufts. Across such a line they change.

## Tests

`grass-view.test.ts`: no grass before the paint, the clock, less motion, the origin. The
lines that call it from `building-view.ts`: `building-view-content.test.ts`.
