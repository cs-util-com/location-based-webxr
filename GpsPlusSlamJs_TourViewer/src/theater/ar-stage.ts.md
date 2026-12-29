# ar-stage.ts

## Purpose

AR with one stage in it: the ring that looks for the floor, the stage that is put there, and the phone seen from the stage. All poses that a take holds are in the stage's coordinates.

## Public API

- `openArStage(overlay, handlers, asksDepth = false) -> Promise<ArStage>` - from within a tap. Rejects when the browser or the person refuses, and leaves nothing behind.
  - `handlers.onFrame({ timeMs, dt, pose })` - `pose` is `null` while the phone does not know its place or there is no stage.
    - `aimed` - the phone seen from where the stage would lie; `null` while no place is looked for or none is found. While one is looked for `pose` is `null`.
  - `handlers.onEnded(by)` - once.
  - `handlers.onReset(isKnown)` - the phone found its place anew while there is a stage.
- `trackingStore(onMoved)` - the store that `initAR` reports the phone's poses to. `onMoved` hears where the phone's new coordinates begin in the old ones, or nothing when it did not say. The puppet page (`src/checks/theater-puppet/`) uses it too.
- `ArStage` - `features`, `content` (put things to be seen here), `hasSurface()`, `place()`, `unplace()`, `aim(middle)`, `stay()`.
  - `aim(middle | null)` - looks for a place: the content is seen at the ring with this point of its floor on it, turned to the person (`stage-aim.ts`). `null`: nothing is seen, since the middle is not known. Asking again with the same one changes nothing.
  - `place()` - puts the stage where it is seen, or where the ring is when nobody aims. `false` when that is nowhere.
  - `stay()` - ends the search: the stage lies where it was.
  - `surfaceBelow(point | null) -> number | null` - the height of the first surface straight below `point`, both seen from the stage (`surface-below.ts.md`).
  - `readRoom(isRead)` - reads depth and builds the mesh of the room, or stops; what was built stays (`room-depth.ts.md`). Never throws, and does nothing on a phone without depth.
  - `room() -> { room, builtS } | null` - that mesh from the stage, and when it was built, on the clock of the frames. Read once for each mesh, when it is asked for.
  - `view() -> ArView | null` - what the phone sees, from the stage, over the whole overlay (`ar-view.ts.md`). `null` before a first frame and without a stage.

## Invariants & assumptions

- The floor of the stage is at height 0, in metres, and +z points to where the person stood as it was placed.
- **What is confirmed is what was seen**: `place()` takes over the very place that was drawn last, not the one where the ring is by then.
- While a place is looked for the stage that there is stays as it is, also through a reset. What is seen at the ring is moved along when the phone says by how much it was off; else it is gone until the next frame, so that it is never seen in a wrong place. `onReset` is about the stage alone.
- Where the phone says by how much it was off, the stage is moved by the same and stays where it is in the room. Where it does not say, the stage may have moved, and `onReset(false)` tells it.
- **Depth is an optional feature of the session**: a phone or a browser that refuses it starts AR all the same, and there is no mesh. It can only be asked for as AR starts.
- The mesh goes along with the stage when the phone says by how much it was off, and is gone when it does not. The height that the hit test saw is forgotten in both cases: it is one of the old coordinates.
- The stage lasts as long as the AR session. In the next one it is placed again, and all takes stand on it as before.
- After the stage is placed the phone's pose is enough for a grown figure. Only a small one asks for a surface or the mesh, and stands on the floor where none is seen.

## Example

```ts
const stage = await openArStage(overlay, { onFrame, onEnded, onReset });
stage.content.add(figure.object);
if (stage.place()) start();
```

## Tests

- `ar-stage.test.ts` - with the framework's AR replaced: where the stage lies and how it is turned, placing and taking up, looking for a place, confirming and going back, a phone that is lost, resets, what the phone sees, what is asked of the browser, the end and by whom, a start that fails, and the mesh: asked for, refused, seen from the stage, after a reset, one that cannot be built.
- `playwright-tests/theater-room.spec.js` - in Chromium with the framework's own AR and a made up phone below it.
- That the ring lies on a real floor and the stage stays there only a phone can show.
