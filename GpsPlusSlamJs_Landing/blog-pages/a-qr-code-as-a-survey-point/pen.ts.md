# `pen.ts`

**Purpose:** draws flat shapes, boxes and the printed code that stand in the
place.

## Public API

- `flatCamera(now, screen)`: the reader's view, without perspective. `near`
  orders things for drawing.
- `Camera`: what the shapes need of a view. The display of the phone brings its
  own.
- `polygon`, `box`, `print`: the shapes. A shape with a corner behind the eye is
  left out.
- `rectangle`, `atHeight`, `sides`: points for them.
- `INK`, `SPOT`, `FLOOR`: colours.

## Invariants & assumptions

- A box draws only its top and the sides that face the viewer. Whoever draws
  several things sorts them first.
- `print` stands upright and faces along y, as the wall does.

## Example

`polygon(ctx, cam, atHeight(rectangle(0, 0, 1, 1), 0), { fill: SPOT });`

## Tests

`gestures.property.test.ts` checks the projection against `onGround`. The shapes
are drawing code and are looked at.
