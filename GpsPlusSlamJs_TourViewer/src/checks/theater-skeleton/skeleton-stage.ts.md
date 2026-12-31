# skeleton-stage.ts

## Purpose

What is drawn in 3D: the still figure, its copies, and the ring at the feet of the one that was tapped.

## Public API

- `createSkeletonStage(canvas) -> SkeletonStage`: `show(look, own)`, `wear(built)`, `resize(size)`, `frame(now)`, `ring()`. Throws when the browser draws no 3D.

## Invariants & assumptions

- The ring, its stalk and its knob are those of the tour editor (`editor3d-gizmo.ts`), without dots for a size.
- Copies out of view are not bent. Of the others as many are bent in a frame as fit into 9 ms; those left out come first in the next one.
- While a movement shows a drawing of its own (`isOwn` of the player), that takes the place of the first one: bent by the same moment, or flat as it was drawn. No fade. From behind the back of the first drawing stays. A walk to the left shows its own drawing the other way round (`isMirrored`).
- The still figure is the picture itself, not the mesh.

## Tests

`playwright-tests/theater-skeleton.spec.js`. How it looks was judged by eye.
