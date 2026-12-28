# copy-places.ts

## Purpose

Where the moving copies stand, and what this device remembers of the page.

## Public API

- `copyPlaces(moved, size, aspect)`: all eight, those that a person moved where they were put. `aroundAll(places, aspect)`: the box around everything.
- `keptPage(storage)`, `keepPage(storage, page)`, `readKeptPage(text)`: places, turns and the strength.

## Invariants & assumptions

- Upright, three to a row above and below; sideways, beside the still figure and behind it.
- Places are in heights of the figure, so they hold for every figure and screen.
- What is damaged in the storage is as new, the rest holds. Nothing throws.

## Tests

`copy-places.test.ts`.
