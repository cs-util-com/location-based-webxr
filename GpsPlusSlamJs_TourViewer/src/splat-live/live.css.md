# live.css

## Purpose

The live page's round control and its card of words, on top of `src/splat-viewer/viewer.css`.

## Public API

None.

## Invariants & assumptions

- Sizes and colours are those of the prototype `public/prototypes/splat-long-run-a-quiet/`.
- The control stands above the phone's own bar at the bottom; held sideways it is under
  the right thumb, with the words beside it.
- "Back to start" and "Copy log" lie on a strip each, half see-through, so that they can be read over
  a white and a black picture; the tap area is 44 px high, the strip 24.
- A file's kind and size take the circle's whole room, so the icon goes.
- The control takes taps, and "Open another recording" in the card; the rest of the card
  lets them through to the picture.

`.ar-card` sits above the lower safe area in a transparent overlay. The results scroll independently on small screens.

## Tests

None.
