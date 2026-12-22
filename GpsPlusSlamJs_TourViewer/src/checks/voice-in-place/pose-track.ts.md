# pose-track.ts

## Purpose

Remembers how the speaker held the phone during a recording, and tells it for any second of the sound.

## Public API

- `recordTrack(timeMs, pose) -> TrackRecorder` - starts with one pose.
  - `add(timeMs, pose | null)` - every rendered frame; `null` while the phone does not know its place.
  - `from(startedMs) -> PoseAt` - the track with its second 0 at `startedMs`, the moment the sound began.
- `PoseAt(seconds) -> Pose` - before the first frame the first pose, after the last frame the last one. Never throws.

## Invariants & assumptions

- Times are on the page's clock (`performance.now()`), which AR frames and the recorder share.
- `startedMs` is read just before the recorder starts, not at its first sample. A recorder that starts late moves the track behind the words by as much. This is neither measured nor corrected; see `voice-in-place.ts.md`.
- Between two frames the place moves in a straight line and the rotation turns the short way at an even pace.
- A gap longer than 250 ms is held, then jumped: a slow glide would show a movement nobody made.
- A frame that is not newer than the last one is left out.
- The track is kept in memory only, and outside a store: one page shows it, it grows by 60 poses a second, and it belongs to one recording. It is never sent, stored or logged.

## Example

```ts
const track = recordTrack(performance.now(), pose);
track.add(timeMs, poseOrNull); // every frame
const poseAt = track.from(recorded.startedMs);
poseAt(voice.seconds());
```

## Tests

- `pose-track.test.ts` - the clock, gaps, both ends, old frames.
- `pose-track.property.test.ts` - between two poses for any time, always a whole rotation.
