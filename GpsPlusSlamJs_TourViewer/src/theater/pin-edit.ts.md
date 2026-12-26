# pin-edit.ts

## Purpose

What a hand on a figure makes of a pin, and which pins an actor has, in the scene's own time.

## Public API

- `movedTo(standing, feet)`, `turnedBy(standing, turn)`, `sized(standing, times)`, `tilted(standing, nod, roll)`, `lookingAt(standing, actorId | null)` `-> PinValues` - the pin that shows the figure so. `standing` is how it stands now (`Standing` of `pins.ts`, from `ActorPath.editAt`). With the moment of that `Edit` the result goes to `pinSet`.
- `TILT_MOST` (0.65 radians, about 37 degrees), `SIZE_MOST` (3 times, or a third) - the limits by hand.
- `looksLike(a, b) -> boolean` - whether nobody sees one of the two become the other: less than 1 mm, 0.001 radians or 0.1 % of the size, and the same look.
- `pinsOf(scene, actorId) -> PinSpot[]` - `{ takeId, on, atS, sceneS, n, pin }`, in the order of the scene and counted from 1.
- `pinAt(scene, actorId, sceneS, reachS?) -> PinSpot | null` - the nearest within `reachS`, or at the same moment (`SAME_MOMENT_S`).
- `momentOf(scene, step) -> number | null` - the second of the scene at which a step of the history changed a pin; `null` for another step, or where its take is not in the scene.
- `knobOf(pin, isFacing) -> Knob`, `tiltOf(knob, isFacing)` - between the tilt of a head and the knob of a pad, -1 to 1 to the right and downwards.
- None throws.

## Invariants & assumptions

- Each change leaves the rest of the pin as it is, but for a turn: it ends the look and goes on from the direction that look had reached.
- The base of an actor is a pin of the take in which it was set, like any other. Whether a pin becomes the base is up to the document alone.
- **A base whose take is gone is found at the start of the first take that it moves.** `takeId` and `atS` are its own, for `pinRemoved`; `on` is the take that it is seen on. It never meets a pin there: a take with a pin of its own is not moved by the base, and one that goes on from another is not when a pin of its own holds as its clip begins. Who changes the figure there gives that take its own pin, and the dot of the base goes on to the next take that it moves. A base that moves none is not found. `isStray(spot)` tells such a pin.
- A pin that lies where the next take of its actor plays already cannot be seen or reached, and is not among `pinsOf`. It stays with its take.
- The limits are for the hand: a file may hold more.
- The top of the head goes where the knob goes on the picture: down is towards the viewer who sees its face, and seen from behind left and right change places. Nearer to the middle than 0.12 is upright.

## Example

```ts
const now = path.editAt(12.5)!;
const pin = { ...movedTo(now.standing, [1, 0, 2]), atS: now.atS };
dispatch(pinSet({ takeId: now.takeId, pin, around: now.standing.around }));
```

## Tests

- `pin-edit.test.ts` - one thing changes at a time, a turn after a look, the limits, order and reach of the pins, a base whose take is gone, the moment of a step.
- `pin-edit.property.test.ts` - for any takes and up to twelve changes and removals, often at the same moments: nothing moves by asking, the figure is exactly where it was put, and the pin is found again at exactly its moment; the knob is where it was let go.
