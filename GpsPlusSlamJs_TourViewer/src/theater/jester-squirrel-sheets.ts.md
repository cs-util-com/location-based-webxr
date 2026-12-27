# jester-squirrel-sheets.ts

## Purpose

Draws the jester and the squirrel, one picture for each mouth, on a canvas.

## Public API

- `paintJesterSheet() -> FigureSheet`, `paintSquirrelSheet() -> FigureSheet` - throw when the browser gives no canvas to draw on.

## Invariants & assumptions

- Both are painted in code only. No picture of a set that belongs to somebody else is in here.
- Both wear the body of `sheet-paint.ts` in their own colours. The squirrel's tail is painted behind it.
- The squirrel is painted as large as the others: how small it stands is said in `characters.ts`.

## Example

```ts
const { pictures, layout } = paintSquirrelSheet();
```

## Tests

- None of its own: a drawing is judged by eye. `playwright-tests/theater.spec.js` paints both in a browser.
