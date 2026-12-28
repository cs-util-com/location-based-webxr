# skeleton-stage.ts

## Purpose

What is drawn in 3D: the still figure, its copies, and the ring at the feet of the one that was tapped.

## Public API

- `createSkeletonStage(canvas) -> SkeletonStage`: `show(look)`, `wear(built)`, `resize(size)`, `frame(now)`, `ring()`. Throws when the browser draws no 3D.
- `isInView(view, size, at, aspect)`: with room for an arm that reaches out.

## Invariants & assumptions

- The ring, its stalk and its knob are those of the tour editor (`editor3d-gizmo.ts`), without dots for a size.
- Copies out of view are not bent. Of the others as many are bent in a frame as fit into 9 ms; those left out come first in the next one.
- The still figure is the picture itself, not the mesh.

## Tests

`playwright-tests/theater-skeleton.spec.js`. How it looks was judged by eye.
