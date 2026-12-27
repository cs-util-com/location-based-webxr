# sheet-paint.ts

## Purpose

What the painted characters share: the size of their pictures, the pen, and the robed body with its two arms. Each character adds its own head and its own colours, so a figure looks as the others do and no page loads an image for one.

## Public API

- `FigureSheet` - `pictures`, one canvas for each `Mouth` or only the one at rest, and `layout`, where crown and neck are in them.
- `paintSheet(body, paintHead) -> FigureSheet` - the three pictures. `body` holds the colours of the robe, `paintHead(c, open)` draws the head with the mouth `open` from 0 to 1. Throws when the browser gives no canvas to draw on.
- `inked(c, fill, line, trace)`, `oval(c, fill, line, centre, rx, more?)` - a shape with its ink line; a line of 0 has none.
- `X`, `INK`, `MOUTH` - the picture's middle and two colours.

## Invariants & assumptions

- The pictures of a character are of one size and place and differ only at the mouth and the hands, so the figure does not jump when it speaks.
- A figure looks at the viewer; turning it is the matter of `figure-warp.ts`.
- `layout` is the same for all: a head reaches from the top to a third of the height at most. A head painted lower would be bent with the body.

## Example

```ts
const sheet = paintSheet(ROBE, (c, open) => {
  oval(c, "#e9b98f", 7, [X, 208], 104, { ry: 112 });
  oval(c, MOUTH, 5, [X, 266], 30, { ry: 5 + 20 * open });
});
```

## Tests

- None of its own: a drawing is judged by eye. `playwright-tests/theater.spec.js` paints it in a browser.
