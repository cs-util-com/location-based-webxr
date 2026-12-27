# head-angles.ts

## Purpose

The mapping from a finger or the phone to the turns of the figure's head. Pure.

## Public API

- `HeadAngles` - `{ yaw, pitch, roll }`, radians, against the figure at rest and turned as a phone is. `REST` is all zero.
- `LIMITS` - head yaw 75, pitch 35, roll 30 degrees.
- `dragged(part, from, by, spanPx)` - one finger that went by `by` px. On the head: yaw and pitch. On the body: yaw alone, up to its back. The figure follows the finger to the side.
- `twisted(from, turn)` - two fingers that turned by `turn`, clockwise.
- `phoneRotation(angles, screenDeg) -> rotation | null` - the browser's three angles as the pose of the phone's camera; `null` where one is missing.
- `phoneTurn(zero, now)` - how the phone turned since `zero`.
- `eased(from, to, dt, halfLifeS)` - on the way there; the yaw takes the short way round.

## Invariants & assumptions

- The figure is **not mirrored**. A phone turned to the person's left turns the figure to its own left, which is the right of the picture. A recording does the same: the figure takes over the phone's turn and is then seen from the front. A mirror would feel nearer for a moment, but show a movement that the play then turns round.
- The phone's turn is taken about the room's upright, the person's right and the way ahead, where the hold began. So a turn on the spot is a pure turn of the head, however far the phone is tipped back.
- A tilt about the screen's own middle is mixed with a turn when the phone lies flat: at 45 degrees it is about half and half.
- The phone's yaw has no limit. Past 90 degrees of pitch against the start the yaw would flip; nobody nods that far.
- Every result is finite and within the limits for finite input. NaN is refused at `phoneRotation`.
- How far a drag turns was chosen by eye.

## Example

```ts
const zero = phoneRotation(event, 0)!;
const head = phoneTurn(zero, phoneRotation(later, 0)!);
```

## Tests

- `head-angles.test.ts` - signs, limits, the screen on its side, missing values, the short way.
- `head-angles.property.test.ts` - always finite, let go returns to rest, a phone turned by x turns the head by x.
