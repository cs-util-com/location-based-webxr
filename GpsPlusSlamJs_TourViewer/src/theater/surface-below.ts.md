# surface-below.ts

## Purpose

How high the surface below a point is, so that a small figure stands on the bench, table or step it is held over and not in it.

## Public API

- `createSurfaceBelow() -> SurfaceBelow`
  - `frame(context)` - every frame of AR.
  - `heightAt(point | null) -> number | null` - the height of the first surface straight below `point`, both in the phone's own coordinates. `null` while none is known. Asked in every frame that may need it, for the answer comes some frames after the first question. `null` instead of a point ends the questions and forgets the answer.
- Neither throws: a phone without hit tests, or one that refuses this one, sees no surface.

## Invariants & assumptions

- The question is a hit test of its own, straight down from the point. The one that looks for the stage goes through the middle of the screen and sees whatever the phone looks at.
- It is asked anew when the point has moved 4 cm or more, less than half the width of a small figure. Until the new answer is there the last one holds. One question is under way at a time.
- A phone that refused is asked again only for the next figure, after `heightAt(null)`.
- The height is `null` in a frame that sees no surface there, also when an earlier one did.

## Example

```ts
const below = createSurfaceBelow();
registerXrFrameUpdate((context) => {
  below.frame(context);
  const height = below.heightAt(isCounting ? point : null);
});
```

## Tests

- `surface-below.test.ts` - straight down, a point that wanders, one question at a time, an answer that comes too late, a phone that refuses or has no hit tests.
- That a real bench is seen only a phone can show.
