# `shapes.ts`

**Purpose:** the solids everything in the park is made of, and its fixed
colours.

## Public API

- `box`, `drum`, `ball`, `poly`: paint a solid or a face; positions in metres
  through a `Lens`, `ball` and `poly` in pixels.
- `Rect`, `Tones`, `Ink`: a rectangle by two corners, the three tones of a
  solid, a 2D context.
- `GPS_RED`, `AR_YELLOW`, `INK`, `WHITE`, `SHADE`, `MASONRY`.

## Invariants & assumptions

- **Colours carry meaning:** red is what GPS says, yellow is what an app has
  placed. Nothing else in the park uses them.
- The light always comes from the left.

## Example

```ts
box(c, lens, [0, 0, 4, 1], 0, 1.1, MASONRY);
```

## Tests

None: drawing code, checked by eye.
