# ar-stage.ts

## Purpose

AR with one stage in it: the ring that looks for the floor, the stage that is put there, and the phone seen from the stage. All poses that a take holds are in the stage's coordinates.

## Public API

- `openArStage(overlay, handlers) -> Promise<ArStage>` - from within a tap. Rejects when the browser or the person refuses, and leaves nothing behind.
  - `handlers.onFrame({ timeMs, dt, pose })` - `pose` is `null` while the phone does not know its place or there is no stage.
  - `handlers.onEnded(by)` - once.
  - `handlers.onReset(isKnown)` - the phone found its place anew while there is a stage.
- `ArStage` - `features`, `content` (put things to be seen here), `hasSurface()`, `place()`, `unplace()`. `place()` is `false` when the ring lies on nothing.
  - `surfaceBelow(point | null) -> number | null` - the height of the first surface straight below `point`, both seen from the stage (`surface-below.ts.md`).
  - `view() -> ArView | null` - what the phone sees, from the stage, over the whole overlay (`ar-view.ts.md`). `null` before a first frame and without a stage.
  - `heightAt(at | null) -> number | null` - how high the surface is that was seen last at `at`, px on the overlay, from the stage; `isSurfaceSeen()` - whether one is seen there now (`surface-at.ts.md`).

## Invariants & assumptions

- The floor of the stage is at height 0, in metres, and +z points to where the person stood as it was placed.
- Where the phone says by how much it was off, the stage is moved by the same and stays where it is in the room. Where it does not say, the stage may have moved, and `onReset(false)` tells it.
- The stage lasts as long as the AR session. In the next one it is placed again, and all takes stand on it as before.
- After the stage is placed the phone's pose is enough for a grown figure. Only a small one asks for a surface, and stands on the floor where none is seen.

## Example

```ts
const stage = await openArStage(overlay, { onFrame, onEnded, onReset });
stage.content.add(figure.object);
if (stage.place()) start();
```

## Tests

- `ar-stage.test.ts` - with the framework's AR replaced: where the stage lies and how it is turned, placing and taking up, a phone that is lost, resets, what the phone sees, the surface under a finger, what is asked of the browser, the end and by whom, a start that fails.
- `playwright-tests/theater-room.spec.js` - in Chromium with the framework's own AR and a made up phone below it.
- That the ring lies on a real floor and the stage stays there only a phone can show.
