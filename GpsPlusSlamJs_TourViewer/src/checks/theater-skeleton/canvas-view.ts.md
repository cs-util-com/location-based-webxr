# canvas-view.ts

## Purpose

What of the endless canvas is on the screen, and how fingers and the wheel change that.

## Public API

- `toScreen`, `toCanvas`: between places on the canvas (heights of the figure, y up) and pixels.
- `zoomedAt`, `pinched`, `panned`, `centred`: the next view. `ZOOM`: its range, 40 to 9000 pixels for the height.

## Invariants & assumptions

- What is under the wheel, or in the middle of two fingers, stays there, also at the end of the range.
- At 9000 pixels a hand of a figure fills a phone.

## Tests

`canvas-view.property.test.ts`.
