# point-hit.ts

## Purpose

Which point or limb of the skeleton a finger or a mouse has landed on.

## Public API

- `skeletonHit(points, at, isTouch) -> { is: "point" | "limb", name } | null`. Places in pixels of the canvas.

## Invariants & assumptions

- A finger takes a point up to 28 pixels away and a limb up to 16, a mouse 14 and 8. The nearest point comes before any limb.
- `points` holds all of them, those of held things too, or none while there is no figure: then nothing is hit.

## Tests

`point-hit.test.ts`, `point-hit.property.test.ts`.
