# try-out-stage.ts

## Purpose

Draws the theater's own figures (`theater-figure.ts` through `stage-show.ts`) on a simple stage.

## Public API

- `createTryOutStage(canvas, colours) -> TryOutStage`: `add(id, performer)`, `has`, `showOne`, `showPlay`, `jump`, `partAt(clientY)`, `spanPx()`. Showing somebody who was not added throws.
- `standing(angles, isSpeaking) -> Role` - somebody who stands there.

## Invariants & assumptions

- How far a figure reaches is read from its own bent picture at the limits of its movement, once when it is added. So hats, wide heads and raised arms stay in the picture.
- Everybody is drawn as tall as a person, times `part`.
- The figure breathes as in a play (`idle-motion.ts`).
- Head and body are parted at the height of the neck, whatever is beside it.
- Figures are kept for the life of the page.

## Tests

`playwright-tests/character-try-out.spec.js`: it needs a graphics device.
