# drawn-figures.ts

## Purpose

Figures drawn from plain shapes, each hard in its own way for a skeleton.

## Public API

- `DRAWN_FIGURES`, `DRAWN_SIZE`, `paintDrawn(figure, context)`.

## Invariants & assumptions

- The tests fill the same shapes as pixels (`test-support/shape-pixels.ts`), since they have no canvas.

## Tests

They are the figures of `figure-player.property.test.ts` and `figure-skin.test.ts`.
