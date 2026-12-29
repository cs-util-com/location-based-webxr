# live.css

## Purpose

The live page's round control and its card of words, on top of `src/splat-viewer/viewer.css`.

## Public API

None.

## Invariants & assumptions

- Sizes and colours are those of the prototype `public/prototypes/splat-long-run-a-quiet/`.
- The control stands above the phone's own bar at the bottom; held sideways it is under
  the right thumb, with the words beside it.
- Only the control takes taps: the card lets them through to the picture.

`.ar-card` sits above the lower safe area in a transparent overlay. The results scroll independently on small screens.

## Tests

None.
