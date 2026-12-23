# `phone.ts`

**Purpose:** draws the phone. Its display shows the same place through its own
camera.

## Public API

- `Frame`: what every part of a picture needs.
- `phone(frame)`: the phone, from behind with its display, from the front with
  its camera.
- `beams(frame)`: the lines from the four corners of the code to the camera.

## Invariants & assumptions

- The display draws what `wall.ts` and `blocks.ts` draw, so both views agree.
- Things closer than half a metre to the phone are not on the display.

## Example

`phone({ ctx, cam, now, scale, time, still });`

## Tests

None: drawing code.
