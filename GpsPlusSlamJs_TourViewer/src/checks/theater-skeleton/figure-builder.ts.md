# figure-builder.ts

## Purpose

Makes the mesh and the movements anew when a skeleton changes.

## Public API

- `createFigureBuilder(pixels, look, onLimits, bent?, walks?) -> FigureBuilder`: `want(skeleton, strength, isMoving)` says what is needed, `work(ms)` goes on with it and gives what is new, `isDone()` whether anything is left, `walkAs(seed)` gives the walk another chance and measures it anew. `bent`: the drawings that take over from the first one in a movement. `walks`: what the walk has of its own (`OwnWalk`), and the drawing of a step if there is one.

## Invariants & assumptions

- While a finger moves a point, the mesh is made of 80 rows of the picture, and the figure bears what it bore before. When the finger leaves, the fine mesh comes at once and its limits are measured between the frames.
- After a coarse mesh comes a rest as long as it took, so that the point stays with the finger on a slow phone.
- The meshes of the bent drawings come last, one after the other, each with its own look at its movement (`measureOwn`). While a finger moves a point there are none, and the movement goes on with the first drawing.
- The mesh of a step comes right after the limits of the figure, before the bent drawings. For another strength alone it stays, and steps no wilder than it is known to bear until it is measured again: else the walk would jump to the first drawing while the slider is moved. That is always worked out from what was measured last, so a slider that goes there and back changes nothing.
- Until the limits of a new figure are known, `player` is `null` and the copies stand still.

## Tests

`figure-builder.test.ts`, `figure-builder-step.test.ts` (the slider and another seed); `playwright-tests/theater-skeleton.spec.js` in the page.
