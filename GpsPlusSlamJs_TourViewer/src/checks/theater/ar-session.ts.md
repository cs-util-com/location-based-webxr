# ar-session.ts

## Purpose

One AR session that walks a person through a script and keeps every frame's head pose.

## Public API

- `runArScript(deps) -> Promise<ArRun>` - samples, the times of the segments, whether the run is `complete`, its longest pause between frames, supported frame rates, errors in frames. Rejects when AR cannot start or finds no floor.
- `ArRunDeps` - the XR system, overlay, `ArScene`, script, abort signal, `onSegment`, `onTick`.
- `ArScene` - the rendering side. `XrSystemLike`, `XrFrameLike` - the few parts of WebXR used.
- `SegmentTime { segment, fromMs, toMs }`.

## Invariants & assumptions

- Call it within a few seconds of a click: the browser starts AR only then.
- The DOM overlay is a required feature: without it nobody could read what to do.
- `complete` needs every segment entered and no second without a frame: a call or a locked screen stops the frames while the clock runs on.
- The characters are placed where the phone points at the first tracked pose, and again when their middle is more than 20 degrees from where it points, up and down included, or 4 m away. So they are drawn also for a phone that points at the floor; a cast out of sight would cost nothing.
- The script starts at the first tracked pose. A guessed position (`emulatedPosition`) counts as lost.
- After a minute without a tracked pose the session ends and the run rejects: the microphone must not stay open in the dark.
- Stop and the phone's back gesture end the run; what was measured until then is returned with `complete: false`.
- An error in a frame is counted and the run goes on.
- `onSegment(null)` and `scene.stop()` run on every way out.

## Tests

- `ar-session.test.ts` - a whole run, two kinds of pause, characters out of view, guessed poses, both early ends, an error in a frame, an `end()` that fails, a floor that is never found, a scene that cannot start.
