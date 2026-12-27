# surface-below.ts

## Purpose

How high the surface below a point is, so that a small figure stands on the bench, table or step it is held over and not in it.

## Public API

- `createSurfaceBelow(holdS = 0.5) -> SurfaceBelow` - `holdS`: how long a height counts after the last frame that saw it, seconds.
  - `frame(context)` - every frame of AR.
  - `heightAt(point | null) -> number | null` - the height of the first surface straight below `point`, both in the phone's own coordinates, as it was seen last. `null` when that is longer ago than `holdS` or never was. Asked in every frame that may need it, for the answer comes some frames after the first question. `null` instead of a point ends the questions and forgets the answer.
- Neither throws: a phone without hit tests, or one that refuses this one, sees no surface.

## Invariants & assumptions

- The question is a hit test of its own (`hit-follower.ts`), straight down from the point. The one that looks for the stage goes through the middle of the screen and sees whatever the phone looks at.
- It is asked anew when the point has moved 4 cm or more, less than half the width of a small figure. Until the new answer is there the last one holds. One question is under way at a time.
- A phone that refuses is asked again in the next frame. The answers for the old place end with the refusal, so that a phone that goes on refusing does not give the height of a place the person has left. A phone without hit tests is never asked.
- **A frame that sees nothing does not undo what was seen a moment before.** The phone looks anew in every frame and misses one now and then; if that is the last one of a count, a small figure would stand on the floor beside its bench for good. The height holds for half a second after the last frame that saw it. A miss of up to 0.17 s and one of 1.5 s come out the same with any time from 0.2 to 1 s (tested).

## Example

```ts
const below = createSurfaceBelow();
registerXrFrameUpdate((context) => {
  below.frame(context);
  const height = below.heightAt(isCounting ? point : null);
});
```

## Tests

- `surface-below.test.ts` - straight down, a point that wanders, one question at a time, an answer that comes too late, frames that see nothing, a phone that refuses once or always, or has no hit tests.
- That a real bench is seen only a phone can show.
