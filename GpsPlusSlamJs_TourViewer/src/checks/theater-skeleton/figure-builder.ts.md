# figure-builder.ts

## Purpose

Makes the mesh and the movements anew when a skeleton changes.

## Public API

- `createFigureBuilder(pixels, look, onLimits) -> FigureBuilder`: `want(skeleton, strength, isMoving)` says what is needed, `work(ms)` goes on with it and gives what is new.

## Invariants & assumptions

- While a finger moves a point, the mesh is made of 80 rows of the picture, and the figure bears what it bore before. When the finger leaves, the fine mesh comes at once and its limits are measured between the frames.
- After a coarse mesh comes a rest as long as it took, so that the point stays with the finger on a slow phone.
- Until the limits of a new figure are known, `player` is `null` and the copies stand still.

## Tests

`figure-builder.test.ts`; `playwright-tests/theater-skeleton.spec.js` in the page.
