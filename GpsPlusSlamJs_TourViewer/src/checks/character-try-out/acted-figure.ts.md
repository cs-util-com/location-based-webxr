# acted-figure.ts

## Purpose

A figure of the small play that is bent by its skeleton, to be compared with the one that the theater draws.

## Public API

- `makeActedFigure(sheet, size, way)`: a generator, to be gone on with between two frames; its value is an `ActedFigure`. It takes about 2 s of work on a desktop computer.
- `ActedSheet`: the pictures, the skeleton that a person chose (`kept`, else it is guessed) and the drawing of a step.
- `ActedWay`: where it goes in one play, and how tall it is there.
- `ActedFigure`: `object`, `update(placed, dt, mouth, viewer, playS)`, `jump()`. Throws what `createFigureLook` throws when the browser draws no canvas.

## Invariants & assumptions

- The head is mapped by `head-body-map.ts` as in the theater, so both drawings get the same movement.
- `bob` of that map is the `rise` of a `Moment`, `lift` its `hop`.
- The steps come from `playS`, the rest from one frame after the other.
- The mesh covers what the back covers as well: on the outline of the front alone the edge of the back was cut in steps.
- It has no shadow: the stage has one for it.

## Tests

`playwright-tests/character-try-out.spec.js` (it needs a graphics device); the parts in `src/theater/` have their own.
