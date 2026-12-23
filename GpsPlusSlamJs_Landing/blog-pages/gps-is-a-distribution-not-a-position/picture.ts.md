# `picture.ts`

**Purpose:** one picture of the stage, painted from the ground up.

## Public API

- `new Picture(canvas, view, reader)`: throws without a 2D context.
- `resize()` after `View.resize`, `paint(story, field)` for each frame.

## Invariants & assumptions

- Order: park, flat things, standing things from back to front, tracks, the fade
  into the page, names.
- The constructor paints the whole coarse park, so create it once.

## Example

```ts
picture.paint(story, field);
```

## Tests

None: drawing code, checked by eye.
