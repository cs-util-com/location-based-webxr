# figure-pick.ts

## Purpose

Whom a finger on the picture means.

## Public API

- `pickFigure(figures, at, heldId = null) -> string | null` - the `actorId` of the figure at `at`, or `null` for the room.
  - `figures` - each with its foot and its top on the screen, px, and whether it is as wide as it is tall (`isStout`).
  - `heldId` - the figure at hand: it is meant wherever it may be meant.
- Does not throw.

## Invariants & assumptions

- A figure is a target of at least 56 px across, however far away it stands. A large one has 6 px of room around it.
- Of several the one that is seen smallest is meant: it stands behind, and the large one is easy to hit beside it.
- The width is a rule of thumb (0.4 of the height, or 0.84 for a stout one), not the outline of the picture.

## Example

```ts
pickFigure([{ actorId: "king", foot, top, isStout: false }], {
  x: 200,
  y: 400,
});
```

## Tests

- `figure-pick.test.ts` - beside and on a figure, one that is seen tiny, one in front of another, the one at hand.
