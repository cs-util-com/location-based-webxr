# backdrop-choice.ts

**Purpose:** "Seen on": what stands behind a drawing in the sheets of the skeleton page. A light rim around a figure is seen on dark ground, and how it looks at a station on a meadow or on snow.

## Public API

- `Ground`: a backdrop of `characters/maker-preview.ts`, or `split`, half dark and half light, on which a rim of either kind is seen.
- `createBackdropChoice(box, chosen) -> show`: appends the choice to `box`. `chosen(ground)` is called for a tap, `show(ground)` marks one without calling it.

## Invariants & assumptions

- It holds no state: the chosen one is `ground` of `mending-slice.ts`, the same for all sheets.
- The swatches show their ground instead of its name, which is the label for a screen reader and the title.

## Tests

`backdrop-choice.test.ts`; on a real picture in `playwright-tests/theater-skeleton.spec.js`.
