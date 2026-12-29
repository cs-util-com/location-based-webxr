# joint.ts

## Purpose

Joins a take to the one it goes on from. The two were acted at different places of the room, facing anywhere. The joint moves and turns the later recording as a whole so that it begins where the earlier one was cut.

## Public API

- `jointOf(take) -> Joint | null` - the joint that `take` holds, or the one that follows from both recordings. `null` when it goes on from nothing, or the phone never knew its place in one of them.
- `recordedBy(take) -> (t) => PlacedFigure | null` - the recording of `take` where its joint puts it.
- `recordingOf(take)` - the same as it is seen: in a rest that lasts another time it moves as `rest-motion.ts` says, with the pins of the take as marks.
  - `take` is `{ startS, media, joint?, older?, fromS?, pauses?, leftAtS?, pins? }`; `older` may go on from another one itself.
- `joinedFeet(joint, feet)` - where the joint puts one place; `NO_JOINT` leaves it.
- `turnedWay([x, z], turn)` - a way on the ground turned.
- None throws.

## Invariants & assumptions

- Place and direction on the ground are taken from the figure of the older take at the cut and from the first one of the new take. Nods, tilts and the height of the head are not: they are what the actor does.
- The height comes from the surfaces of the two takes, not from the feet at the cut: a small figure may be carried off its table just then. For one that is carried it is the surface at second 0. **For one that was led it is the one below it at the cut** (`Led.groundY`): it may have jumped onto a chair since, or be in the air.
- The joint leads to where the older take was **recorded**. What its pins and the base of the actor do to it comes on top while it plays (`actor-path.ts`), so a pin set later moves both.
- When the older one is cut in such a rest, or right behind a shorter one while the figure still goes over, the joint leads to where it is seen then.
- It is stored with the take, so it holds after the older one was deleted for good. A take without one (the older recording could not be read as it began) is joined as soon as both can be read.
- **The cut is at `leftAtS`, the second of the older recording at which it was left.** It wins over where the two takes lie in the scene, so a take that is moved later stays joined where it was acted. Without it the cut follows from the start of the take.
- A chain of `older` ends: `actedAfter` of `theater-document.ts` gives none for a take that goes on from itself through others.

## Example

```ts
const placedAt = recordingOf({ startS: 12, media, older });
```

## Tests

- `joint.test.ts` - any two places and directions, a chain of three, a table and the floor, an older take that is gone, a phone without a place.
- `actor-path.led.test.ts` - a led take that is gone on from, at any moment.
