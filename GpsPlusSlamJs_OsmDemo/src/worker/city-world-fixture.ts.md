# `worker/city-world-fixture.ts`

## Purpose

Test fixture: a small made-up city cut into the files of real fetch cells, with
the worker's builder and the page's held city joined as in the app. Not part of
the app's bundle.

## Public API

- `HOME`, `FRAME`: the user's place and the frame's origin.
- `featureMaker()`: `node`, `way` and `box` at metres from `HOME`.
- `fileOf(cell, city, fetchedAt?)`: the cell's file, everything in its bounding
  box. `keysOf(file)`: the feature keys in it.
- `cityWorld({ build, paint, timed, complete, detail, ring }?)`: the world under test.
  - What happens: `arrive` (a neighbour's file), `raiseGround`, `endGroundAt` (how far
    the measured ground reaches), `setScheme`,
    `clearPage` (as after a jump).
  - What the page does: `startUpdate` and `finishUpdate` (the two halves of a
    pass), `next` (one more cell), `settle` (until nothing is owed), and
    `visit` (a move with every file of a city, settled).
  - What can be read: `held` (the page's city), `cells` (those to draw), `position`, `wanted`, `extent`
    (the window and the drawn ground), `request`, `sources`, `ring`, `builder`.

## Invariants & assumptions

- The cells and their boxes are the real ones of `h3-js`, so the overlaps are
  those the app meets.
- The held cells come from the real `createRingCells`; `ring: false` is the
  app's `ring=off`.
- The ground is hilly, so a road between two points leaves it and what lies on
  or under that road shows where its height came from. `raiseGround` lifts all of
  it, which also moves the grid's stamp.

## Examples

```ts
const make = featureMaker();
const world = cityWorld();
world.visit(HOME, [make.box({ building: "yes" }, 0, 0, 10, 10)]);
world.held().parts;
```

## Tests

Used by `city-builder.test.ts`, `bridges-last.test.ts` and `city-builder.property.test.ts`;
`city-extracts.test.ts` cuts real extracts with `fileOf`.
