# drawn-figures.ts

## Purpose

Figures drawn from plain shapes, each hard in its own way for a skeleton.

## Public API

- `DRAWN_FIGURES`, `DRAWN_SIZE`, `paintDrawn(figure, context)`.

## Invariants & assumptions

- The tests fill the same shapes as pixels (`test-support/shape-pixels.ts`), since they have no canvas.

- The mage is drawn so that the skeleton in `test-support/set-skeletons.ts`, which was set by hand, fits it as it is: a tall hat with a wide brim, a beard that hangs far below the neck point, and a staff beside the robe.

## Tests

They are the figures of `figure-player.property.test.ts` and `figure-skin.test.ts`.
