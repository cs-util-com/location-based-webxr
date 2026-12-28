# skeleton-page.ts

## Purpose

Runs `theater-skeleton.html`: wires the store, the fingers, the stage, the names, the panel and what is kept.

## Public API

- `startSkeletonPage(document)`. Throws when the page has no element that is needed.
- `window.__skeleton` (`SkeletonProbe`): what a browser test sees.

## Invariants & assumptions

- A finger takes a point up to 28 pixels away, a mouse up to 14. Beside that it pans.
- What is under a finger, in this order: the knob of the ring, a name, a point, a line (only for a tap), a copy, the ground.
- A skeleton is kept when a step ends, never during a drag. One that is the guess is not kept. When the browser does not keep it, the page says so and names the way to copy it.
- The free area, which no panel covers, is the element `#free` of the page.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
