# actor-path.ts

## Purpose

Where one actor's figure is at any second of the scene: in its takes as it was acted, and after each as it goes on standing there.

## Public API

- `createActorPath(takes, headM, base?) -> ActorPath` - `takes` are `{ takeId, startS, lengthS, pins?, media, isDraft }` in any order, `base` is that of the actor. Never throws.
  - `at(sceneS, feetOf?) -> { placed, mouth } | null` - `feetOf(actorId)` says where those are at whom the figure looks; without it it looks at nobody. `null` before the first take, or when no take ever knew its place.

## Invariants & assumptions

- The figure is there from the start of its first take on, without end. A take that nobody decided about yet (`isDraft`) is also seen before its start.
- After a take it settles within one second into standing about (`idle-motion.ts`), with the quiet moments of all its takes.
- What is pinned is laid over all of that (`pins.ts`), also while the figure stands about: a pin may lie before or after its take.
- To its next take it jumps shortly before that begins, or in the pause where that is shorter (`goingOver`). Where the take begins within 0.1 m it moves there within the last second instead. It is exactly there when the take begins.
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
- `actor-path.property.test.ts` - the same whatever was asked before; no jump at any joint, for any takes.
