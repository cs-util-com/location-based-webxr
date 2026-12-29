# pose-track.ts

## Purpose

How the phone moved during a recording: recorded frame by frame, played back for any moment, and kept in files.

## Public API

- `PoseTrack` - `{ times, poses }`: seconds, ascending, and for each the pose or `null` where the phone did not know its place.
- `knownPose(viewer) -> Pose | null` - what WebXR's `getViewerPose` returned, as a pose. `null` for no pose and for an emulated position, which is a guess.
- `recordTrack(timeMs, pose) -> TrackRecorder` - starts with one pose. Never throws.
  - `add(timeMs, pose | null)` - every rendered frame.
  - `from(startedMs) -> PoseTrack` - the track so far, its second 0 at `startedMs`.
- `interpolatePose(track, seconds, { hold? }) -> Pose | null` - `null` outside the track and in a gap. With `hold: true` the last known pose instead, before the first known one that one; then `null` only for a track without any pose. Never throws.
- `mixPoses(a, b, k) -> Pose` - from `a` (0) to `b` (1): on a straight line, turning the short way.
- `PAUSE_S` - 0.25. A longer time between two frames is a gap.
- `firstFrom(times, t)` - the place of the first time from `t` on, found by halving; their number when all are earlier.
- `encodePoseTrack(track, first = 0) -> ArrayBuffer` - the poses from the `first` one on, to write only what is new.
- `decodePoseTrack(files) -> PoseTrack` - the parts of one recording, in order. Throws an `Error` that names the file and the pose.

## Invariants & assumptions

- Times are on the page's clock (`performance.now()`), which AR frames and the recorder share.
- `startedMs` is read just before the recorder starts, not at its first sample. A recorder that starts late moves the track behind the words by as much. This is neither measured nor corrected; see `checks/voice-in-place/voice-in-place.ts.md`.
- Between two frames the place moves in a straight line and the rotation turns the short way at an even pace.
- A gap reaches from the last known pose to the next known one. More than 250 ms without a frame is one too, also when a file in the middle is missing or empty. A glide over it would show a movement nobody made.
- A frame that is not newer than the last one is left out.
- A pose that could not be read back (not finite, or its rotation not of length one, both in the file's single precision) is recorded as a gap: it must not make the whole file unreadable.
- A pose is found by halving the track, not by going through it: a take of three minutes has ten thousand, and every figure is looked up several times a frame.
- Some 60 poses a second: a track is held by whoever records or plays it, outside a store.

### File format

- 8 Float32 numbers a pose, little-endian as on every phone: time in seconds, place x, y, z in metres, rotation x, y, z, w. No header.
- A gap has its time and seven zeros.
- Refused: a length that is not whole poses, a value that is not finite, a rotation whose length is more than 0.001 from one, a time not after the one before, also from one file to the next. An empty file is allowed: a recording cut off right after a file was made leaves one.
- One bad file refuses the call. A caller that wants what came before it passes only those files.
- Float32 keeps a time within three minutes to 0.01 ms. Of two poses closer than that, only the first is written.

## Example

```ts
const recorder = recordTrack(performance.now(), pose);
recorder.add(timeMs, knownPose(frame.getViewerPose(space))); // every frame
const track = recorder.from(startedMs);
const file = encodePoseTrack(track, alreadyWritten);
interpolatePose(decodePoseTrack([file]), seconds, { hold: true });
```

## Tests

- `pose-track.test.ts` - the clock, gaps and holding, both ends, old and bad frames, a rotation at the edge of what is one, emulated positions, the file's layout and what is refused.
- `pose-track.property.test.ts` - between two poses for any time, always a whole rotation; one file or many give the same track; whatever was recorded can be read back.
