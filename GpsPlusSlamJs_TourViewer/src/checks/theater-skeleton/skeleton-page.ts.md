# skeleton-page.ts

## Purpose

Runs `theater-skeleton.html`: wires the store, the fingers, the stage, the names, the panel and what is kept.

## Public API

- `startSkeletonPage(document)`. Throws when the page has no element that is needed.
- `window.__skeleton` (`SkeletonProbe`): what a browser test sees.

## Invariants & assumptions

- What is under a finger, in this order: the knob of the ring, a name, a point or a line (`point-hit.ts`; a line only for a tap), a copy, the ground.
- A skeleton is kept when a step ends, never during a drag. One that is the guess is not kept. When the browser does not keep it, the page says so and names the way to copy it. That line stays, and has no ✕: only what went wrong once can be tapped away.
- A kept skeleton from before anything could be held gets what the picture shows. "Something stiff" begins with that as well, or else with a stick straight up through the hand.
- With a sheet that has a strike the first view shows its copy together with the figure, where the figure stays 112 pixels high or more and no arm of the three is cut off: on a phone held upright and on a desktop, not on a phone held sideways.
- What went wrong with a file goes away by a tap on it.
- `drawings()` of the probe: how many the figure has, and for strike, cast and guard `bent`, `as it is` or `missing` with the measured share.
- The free area, which no panel covers, is the element `#free` of the page.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
