# `gestures.ts`

**Purpose:** what the handle does in each scene, and the gesture a scene shows by
itself until somebody takes over. No page, no drawing.

## Public API

- `Wishes`, `firstWishes()`: what is set: the print, the phone, the wall.
- `demo(scene, t)`: the part of the wishes that the demonstration sets `t`
  seconds after the scene came on. `DEMO_SECONDS` says how long each one runs;
  later it stays at its last picture.
- `goal(scene, wishes)`: where print, phone and wall should be.
- `pull(scene, from, by)`: the wishes after a way of the finger in pixels.
- `onGround(by)`: that way on the ground of the scene.
- `letGo(scene, wishes)`: things near their place snap to it.
- `hang(wishes, on)`: puts the code up or takes it off.

None of them throws; `real` has no gesture and returns its input.

## Invariants & assumptions

- `pull` starts from the wishes at the beginning of the pull, not from the last
  picture, so rounding never adds up.
- Every value stays inside limits in which the thing can be seen and taken again.
- `by.el` is above 0: the ground must not be seen from its edge.

## Example

`letGo("lost", pull("lost", firstWishes(), by)).on`: did the code reach the wall?

## Tests

`gestures.test.ts` and `gestures.property.test.ts`.
