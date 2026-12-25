# figure-pick.ts

## Purpose

Whom a finger on the picture means.

## Public API

- `figuresAt(view, figures, at) -> string[]` - the `actorId`s of all that a finger at `at` (px) may mean, the one that is seen smallest first. Empty for the room.
  - `view` - what the phone sees (`ArView`), with the size of the area that is touched.
  - `figures` - each with its feet, how tall it is seen, and whether it is broad (`isStout`), all in the coordinates of `view`.
- `nextOf(meant, heldId) -> string | null` - whom a tap takes: the one after `heldId`, or the first when that one is not meant.
- `halfWidthOf({ tallM, isStout }) -> number` - half the width of a figure, metres.
- None throws.

## Invariants & assumptions

- **It is looked for in the room, not on the picture**: how near the way from the eye through the finger passes the upright line of the figure. So a figure is found wherever any of it is seen, also when its feet or its head lie behind the phone. Right after a take the person stands nearly in the figure, and a line drawn on the picture from foot to head does not exist then.
- One that is wholly behind the phone is meant by no finger.
- A figure is a target of at least 56 px across, however far away it stands. A large one has 6 px of room around it.
- Of several the one that is seen smallest comes first: it stands behind, and the large one is easy to hit beside it.
- The width is a rule of thumb (0.4 of the height, or 0.84 for a stout one), not the outline of the picture.

## Example

```ts
const meant = figuresAt(view, figures, { x: 200, y: 400 });
select(nextOf(meant, selectedId));
```

## Tests

- `figure-pick.test.ts` - beside and on a figure, one that is seen tiny, one in front of another, whoever is seen at any distance and tilt of the phone, nobody behind it, a further tap at the same place.
- `playwright-tests/theater-room.spec.js` - in Chromium with the page's own camera and hit tests.
