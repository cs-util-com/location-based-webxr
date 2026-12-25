# stage-colours.ts

## Purpose

The colours of the rings and ways on the stage, taken from the style sheet of the page, so that a host can change them in one place.

## Public API

- `StageColours` - `stage` (its ring), `mark` (where one's own figure will stand), `pin`, `free` and `ask` (rings under figures), `way` and `acted` (dots), as three.js reads colours.
- `stageColoursOf(style, draw?) -> StageColours` - reads `--theater-stage` and so on from a computed style. One that is not set is white. `draw` gives what the browser makes of a written colour. Never throws.
- `PLAIN` - all white, for a page without variables.

## Invariants & assumptions

- **Every way to write a colour that the browser knows is fine**, `oklch()` and `color-mix()` too: three.js reads only the older ones, so the browser draws one point of each and that point is read. How clear a colour is does not count: the rings and ways have their own. A variable that points to another one is fine, since a computed style has followed it. What is no colour is white.
- The colours are read once. Who changes a variable later changes the page and not the stage.

## Example

```ts
const colours = stageColoursOf(getComputedStyle(document.documentElement));
const guides = createPinGuides(colours);
```

## Tests

- `stage-colours.test.ts` - a colour that is set, one that is not, and what three.js makes of it.
- `playwright-tests/theater-pins.spec.js` - what a real browser makes of the newer ways to write one.
- `theater-css.test.ts` - the style sheet sets each of them, and has its colours in one block only.
