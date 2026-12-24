# idle-motion.ts

## Purpose

How a figure stands while nobody acts it: with the quiet moments of its own takes, one after the other, and a breath.

## Public API

- `createIdle(stretches, headM) -> Idle` - for a figure whose head is `headM` above its feet. `Idle(sceneS)` gives the head's `HeadOffset` (`quiet-stretches.ts`) at a second of the scene.
- `idleFrom(at, offset) -> PlacedFigure` - the figure `at` as it stands with its head at `offset`: on the same ground and turned the same way.
- None throws.

## Invariants & assumptions

- **It depends on the scene's second alone**, not on when it was asked: a moment looks the same when one plays up to it, taps at it or comes back to it.
- The stretches follow each other in a fixed order without end, each going over into the next for one second.
- The feet go where the head goes. So that a standing figure does not slide, the movement of a stretch (not its turns) is made smaller where it goes further than 2 percent of `headM`: a person's sway would carry a squirrel half its height to the side.
- The breath lifts the head by 0.5 percent of `headM` every 4 s and nods it by half a degree. Without any stretch it is all there is, with the head level.
- The height of the head is the one the take ended with: a figure that sat down stays down. Only its head comes up from where it looked last.
- 2 percent, 0.5 percent and 4 s are choices, not yet looked at on a phone.

## Example

```ts
const idle = createIdle(media.quiet, size.headM);
const placed = idleFrom(media.placedAt(lengthS)!, idle(sceneS));
```

## Tests

- `idle-motion.test.ts` - no jump with none, one and three stretches, the breath, the way the head is held, how far the feet go for a large and a small figure, every stretch in turn, and where the figure stands.
