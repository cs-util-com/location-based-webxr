# king-sheet.ts

## Purpose

Draws the king: one picture for each mouth, on a canvas, so the page loads no image for him.

## Public API

- `paintKingSheet() -> FigureSheet` - `pictures`, one canvas for each `Mouth`, and `layout`, where crown and neck are in them. Throws when the browser gives no canvas to draw on.

## Invariants & assumptions

- The three pictures differ only at the mouth, so the figure does not jump when he speaks.
- He looks at the viewer; turning him is the matter of `figure-warp.ts`.
- `layout` describes this drawing and changes with it.

## Example

```ts
const figure = createTheaterFigure(paintKingSheet(), size);
```

## Tests

- None of its own: a drawing is judged by eye. `playwright-tests/theater.spec.js` paints it in a browser.
