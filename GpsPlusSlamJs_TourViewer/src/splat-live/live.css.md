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
- The line of the walk stands between the words and the control, in the same grid, so nothing in
  it can lie over another. Its button is filled only where it is the main one, so not beside the
  control of a run; held sideways it is under the words, beside the control.
- The switch between two splats is two buttons of one word in the card, the pressed one underlined: quieter than the
  control, as high a tap area as its neighbours.
- A file's kind and size take the circle's whole room, so the icon goes.
- Only the control, the line of the walk and the quiet buttons of the card (`.live-other`) take taps:
  the rest of the card lets them through to the picture, and the faded card does with all of it.
- The start page begins at its top where it is higher than the screen (`safe center`), so that
  its first line stays in reach.

`.ar-card` sits above the lower safe area in a transparent overlay. The results scroll independently on small screens.

## Tests

`live-page.test.ts` pins that the faded card takes no taps; the look is seen in the browser run.
