# compare-slider.ts

## Purpose

Two pictures of the same view over each other with a line to push between them.

## Public API

- `compareSliderHtml(first, second)` - the markup, with a canvas for each side
  (`data-side="first" | "second"`) that the caller paints. The labels are put
  in as they are: fixed words only.
- `wireCompareSlider(element)` - drag, arrow keys (5 %), Home and End move the
  line, always within 0 to 100. The position is `--at` and `aria-valuenow`; a
  label fades when the line comes near it. The listeners go with the element.

Its look is in `trainer-page.css` (`.compare`).

## Tests

`sharper-page.test.ts` (keys, clamping) and
`playwright-tests/splat-trainer.spec.js` (dragging).
