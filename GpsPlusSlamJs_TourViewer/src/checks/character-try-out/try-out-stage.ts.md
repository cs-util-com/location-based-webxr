# try-out-stage.ts

## Purpose

Draws the theater's own figures (`theater-figure.ts` through `stage-show.ts`) on a simple stage.

## Public API

- `createTryOutStage(canvas, colours) -> TryOutStage`: `add(id, performer)`, `has`, `act(id, sheet, way)` and `work(ms)`, `showOne`, `showPlay`, `jump`, `partAt(clientY)`, `spanPx()`. Showing somebody who was not added throws.
- `standing(angles, isSpeaking) -> Role` - somebody who stands there.

## Invariants & assumptions

- How far a figure reaches is read from its own bent picture at the limits of its movement, once when it is added. So hats, wide heads and raised arms stay in the picture.
- Everybody is drawn as tall as a person, times `part`.
- The figure breathes as in a play (`idle-motion.ts`).
- Head and body are parted at the height of the neck, whatever is beside it.
- `act` begins the figure with a skeleton of somebody who was added, `work` goes on with all of them and says whether they are made. `showPlay` with `acted` moves both drawings in every frame and shows one, so a switch shows the same moment.
- Figures are kept for the life of the page.

## Tests

`playwright-tests/character-try-out.spec.js`: it needs a graphics device.
