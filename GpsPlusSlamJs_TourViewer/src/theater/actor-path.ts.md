# actor-path.ts

## Purpose

Where one actor's figure is at any second of the scene: in its takes as it was acted, and after each as it goes on standing there.

## Public API

- `createActorPath(takes, headM, base?) -> ActorPath` - `takes` are `{ takeId, startS, lengthS, pins?, media, isDraft }` in any order, `base` is that of the actor. Never throws.
  - `fromS` - the second of the scene from which on it is there: `-Infinity` for a take nobody decided about yet, `Infinity` when it never is.
  - `at(sceneS, otherAt?) -> { placed, mouth } | null` - `otherAt(actorId, agoS)` says where those are at whom the figure looks, and since when (`pins.ts`); without it it looks at nobody. `null` before the first take, or when no take ever knew its place.

## Invariants & assumptions

- The figure is there from the start of its first take on, without end. A take that nobody decided about yet (`isDraft`) is also seen before its start.
- After a take it settles within one second into standing about (`idle-motion.ts`), with the quiet moments of all its takes.
- What is pinned is laid over all of that (`pins.ts`), also while the figure stands about: a pin may lie before or after its take.
- To its next take it jumps shortly before that begins, or in the pause where that is shorter (`goingOver`). Where the take begins within 0.1 m it moves there within the last second instead. It is exactly there when the take begins.
- On the way to its next take the head turns by what its last look in the one and the first in the other differ by. That stays the same while it still turns towards somebody, so it never changes the way round.
- A figure that stands about asks the recording for nothing: its first and last pose are kept.
- Where one take ends and the next one begins, the later one counts.
- A take in which the phone never knew its place is passed over; its voice is heard without a figure.
- `at` depends on the second alone.

## Example

```ts
const path = createActorPath([{ ...take, media, isDraft: false }], size.headM);
const now = path.at(12.5);
```

## Tests

- `actor-path.test.ts` - first take, after the last one, long and short pauses, takes that touch, a take that begins where the figure stands, a base, a pin in the pause, a take nobody decided about, a phone without a place.
- `actor-path.property.test.ts` - the same whatever was asked before; no snap at any joint, neither of the feet nor of the head, for any takes with any pins that look at one who comes on at any second.
