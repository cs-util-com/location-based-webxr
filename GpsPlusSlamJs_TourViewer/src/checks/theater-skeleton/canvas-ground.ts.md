# canvas-ground.ts

## Purpose

The canvas as a floor seen a little from above, so that a ring lies on it and the handles of the tour editor work.

## Public API

- `toGround(place)`: a place on the canvas as a spot of the 3D scene. `unitsPerPx(view)`. `compassOf(turnDeg)`: a turn as the editor's compass has it, and back.
- `TILT`, `UNITS`.

## Invariants & assumptions

- A place higher on the canvas is further back, but nothing gets smaller: the camera has no perspective, so every copy is as large as the still figure.
- 20 degrees: a ring is then a third as high as wide. A figure's height is 4 units, because the editor's ring is at least 1.25 wide.

## Tests

`playwright-tests/theater-skeleton.spec.js` turns a copy by its ring.
