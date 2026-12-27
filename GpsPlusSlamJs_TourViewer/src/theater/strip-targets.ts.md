# strip-targets.ts

## Purpose

What a finger in a lane of the open strip means: a speech, the grip before it, a handle at one of its ends, a take, or nothing. Pure.

## Public API

- `targetAt(lane, picked, view, x) -> LaneTarget` - `{ is: "speech" | "grip", spot }`, `{ is: "take", takeId }` or `{ is: "empty" }`. `picked` is the speech that has handles; they are grips whose `spot` has an `end`. A lane that is `undefined` is empty.
- `isPulled(target, view)` - whether a finger that slides on it changes the play.
- `hasGrip(speeches, n, view)` - whether a grip is drawn before speech `n`.
- `BESIDE_PX` - how far beside its speech a grip or a handle is drawn.
- None throws.

## Invariants & assumptions

- A grip or a handle is felt over 44 px. Within the body of a speech it wins only up to the edge, so that a short speech can still be taken in its middle.
- **Below 12 px a second a speech has no grip and is not pulled**; its handles still are, once it was tapped.
- A grip needs 30 px of rest before its speech. Without one the speech itself is pulled.
- A take is meant only where none of its speeches is.

## Example

```ts
const target = targetAt(lane, null, camera.view(), x);
if (isPulled(target, camera.view())) editor.grab(target.spot);
```

## Tests

- `strip-targets.property.test.ts` - for any lane, view and finger: a grip only near to where it is drawn, a handle only of the tapped speech, and a wide speech always found in its middle.
- `strip-targets.test.ts` - each of them, a short speech between its handles, a narrow rest, and a play seen from afar.
