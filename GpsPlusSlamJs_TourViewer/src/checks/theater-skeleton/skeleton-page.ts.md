# skeleton-page.ts

## Purpose

Runs `theater-skeleton.html`: wires the store, the fingers, the stage, the names, the panel and what is kept.

## Public API

- `startSkeletonPage(document)`. Throws when the page has no element that is needed.
- `window.__skeleton` (`SkeletonProbe`): what a browser test sees.

## Invariants & assumptions

- What is under a finger, in this order: the knob of the ring, a name, a point or a line (`point-hit.ts`; a line only for a tap), a copy, the ground.
- A skeleton is kept when a step ends, never during a drag. One that is the guess is not kept. When the browser does not keep it, the page says so and names the way to copy it.
- A kept skeleton from before anything could be held gets what the picture shows. "Something stiff" begins with that as well, or else with a stick straight up through the hand.
- The free area, which no panel covers, is the element `#free` of the page.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
