# `geometry.ts`

**Purpose:** the points, smooth lines and repeatable chance of the park, and the
projection from its plan to the picture.

## Public API

- `Point` is a place in metres, `Px` a place in pixels. `V`, `mixV`, `dist`,
  `rotate`, `wrap`, `clamp`, `mix`: small arithmetic.
- `curve(points, step)`, `lengthOf(line)`, `along(line, d)`: walks. `along`
  stops at the end of the line.
- `randomFrom(seed)`: `next` between 0 and 1, `gauss` with a deviation of 1.
- `toGround`, `toPlan`: the plan (x east, y south) turned so that the glass
  front faces the reader. `Lens.at` and `Lens.ground` go from the ground to
  pixels and back.
- `item(list, i)` throws a `RangeError` for a place outside of the list.

## Invariants & assumptions

- **The projection is isometric:** `KX`, `KY` and `KZ` are its fixed factors,
  and a circle on the ground is `FLAT` times as high as it is wide.
- The same seed gives the same numbers in every browser, so every visit sees the
  same readings.

## Example

```ts
const lens = new Lens(12, 200, 90);
lens.at(3, 4, 1.5); // pixels of a point 1.5 m above the ground
```

## Tests

`geometry.test.ts`: the way back from a pixel, lengths, ends of lines, chance.
`geometry.property.test.ts`: the projection and its way back for any lens, walks
along any line.
