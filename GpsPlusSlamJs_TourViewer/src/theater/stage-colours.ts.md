# stage-colours.ts

## Purpose

The colours of the rings and ways on the stage, taken from the style sheet of the page, so that a host can change them in one place.

## Public API

- `StageColours` - `stage` (its ring), `mark` (where one's own figure will stand), `pin`, `free` and `ask` (rings under figures), `way` and `acted` (dots), as CSS writes colours.
- `stageColoursOf(style) -> StageColours` - reads `--theater-stage` and so on from a computed style. One that is not set is white. Never throws.
- `PLAIN` - all white, for a page without variables.

## Invariants & assumptions

- three.js has to understand what the variable holds in the end: hex, `rgb()`, `hsl()` or a name. A variable that points to another one is fine, since a computed style has followed it.
- The colours are read once. Who changes a variable later changes the page and not the stage.

## Example

```ts
const colours = stageColoursOf(getComputedStyle(document.documentElement));
const guides = createPinGuides(colours);
```

## Tests

- `stage-colours.test.ts` - a colour that is set, and one that is not.
- `theater-css.test.ts` - the style sheet sets each of them, and has its colours in one block only.
