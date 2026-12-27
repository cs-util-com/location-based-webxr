# view-from-above.ts

## Purpose

The view from above that holds a whole walk, in the part of the picture the
controls leave free.

## Public API

- `viewFromAbove(points, { fov, aspect, floor }) -> { pose, seesM }` - `fov` in
  degrees, `aspect` width by height, `floor` the height in the picture below
  which the controls are (-1 to 1). `seesM` is how far the camera must see for
  it. Without a point it looks down from 20 m on nothing.

## Invariants & assumptions

- It walks away from the middle of the walk in steps of 6 percent until every
  point is in the free part, so it is at most that much too far.
- **How far it looks for a place follows from the walk's length**: at most 20
  lengths, more in a narrow window. A straight walk needs about 1.3 on a phone
  held upright, so it ends long before; the limit only makes sure that it ends.
- It always looks down by the same angle (0.9 radians). A tall picture has the
  walk going up it, a wide one from left to right.

## Example

```ts
const { pose, seesM } = viewFromAbove(points, {
  fov: 72,
  aspect: 412 / 915,
  floor: -0.3,
});
```

## Tests

`view-from-above.test.ts`: straight walks up to 40 km on a phone and a computer,
and no further away than needed. `view-from-above.property.test.ts`: any walk up
to 10 km, in a window of any shape.
