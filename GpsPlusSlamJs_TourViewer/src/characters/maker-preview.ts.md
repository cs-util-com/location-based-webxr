# maker-preview.ts

**Purpose:** the maker's previews: the four outdoor backdrops, the talking timing, and drawing a cut frame on a canvas.

## Public API

- `BACKDROPS` (`{ id, label, css }`), `BackdropId`, `Backdrop` (one of those ids or the plain `dark`, `light` and `split`, which is both side by side). Painting a backdrop (`paintBackdrop`) is module-private.
- `talkIndex(t)`: the frame shown at `t` ms (a 2.8 s talking loop).
- `canvasOf(img)` (draws from the picture's own bytes, without a copy), `pngOf(canvas)` (rejects when the browser writes no PNG).
- `drawFigure(canvas, frame, kind)`; `drawFeet(canvas, frame, kind)` (the bottom of the frame enlarged without smoothing, so stray dots show; of a square drawing as well as of a tall one); `drawWhole(canvas, picture, kind)` (as large as it fits).

## Invariants

- The timing is pure; the drawing is the device seam, checked in the browser by `playwright-tests/character-maker.spec.js` (a drawing on the chosen ground) and by eye.

## Tests

`maker-preview.test.ts` (the timing over whole loops and for negative times, the backdrop list).
