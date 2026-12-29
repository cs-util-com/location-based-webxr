# led-track.ts

## Purpose

How a small figure was led during a recording: recorded frame by frame, played back for any moment, and kept in files. It is the way of the figure itself (`puppet-walk.ts`), not that of the hand: the walk depends on the mesh of the room on that day, which is not kept.

## Public API

- `LedTrack` - `{ times, frames }`: seconds, ascending, and for each frame the real `feet`, `yaw`, `squash`, `groundY` and `doing`.
- `LedFrame` - the figure in one of them. `ledFrameOf(state, room)` - as the walk has it now, in the room around it; throws only when the room does.
- `recordLed() -> LedRecorder` - never throws.
  - `add(timeMs, frame | null)` - every frame; `null`: the figure is nowhere yet.
  - `from(startedMs) -> LedTrack` - the way so far, its second 0 at `startedMs`.
- `interpolateLed(track, seconds) -> frame | null` - `null` only for a way without a frame. Never throws.
- `encodeLedTrack(track, first = 0) -> ArrayBuffer` - the frames from the `first` one on.
- `decodeLedTrack(files) -> { track, ledChunks }` - the longest good beginning of the parts of one recording, and how many of them are wholly in it. Never throws.

## Invariants & assumptions

- **`groundY` is the surface really below the figure.** In a flight the walk still says where the jump began, and in its very first frame it says none: then the mesh is asked. Over a hole the last ground holds, and where nothing is known the figure stands where it is.
- Feet, direction and squash go evenly from frame to frame. What it does and stands on cannot be between two: that is the one of the later frame.
- Over a pause of more than 0.25 s (`PAUSE_S`) the frame before it stays: nobody saw what was in between.
- A frame that is not newer than the last one, or that could not be read back, is left out.

### File format

- 8 Float32 numbers a frame, little-endian: time in seconds, feet x, y, z in metres, direction in radians to the left of -z, squash 0 to 1, height of the surface below in metres, and what the figure does: 0 carried, 1 standing, 2 ducked, 3 flying. No header. These numbers stay for good.
- Good is a frame whose values are finite, with a squash from 0 to 1, one of the four whole numbers, and a time after the one before, also from one file to the next. The way ends before the first that is not, and before one that is cut off.
- Unlike the movement of the phone (`pose-track.ts`) a file that is spoilt in its middle still gives its beginning.

## Example

```ts
const led = recordLed();
led.add(timeMs, ledFrameOf(walk.step(hand, timeS, room, settings)!, room));
const file = encodeLedTrack(led.from(startedMs), alreadyWritten);
```

## Tests

- `led-track.test.ts` - the surface below in a flight and in the first frame at four room heights, frames that are left out, both ends and a pause, the layout of the file, three frame rates there and back, and as a property: a frame spoilt or torn anywhere.
