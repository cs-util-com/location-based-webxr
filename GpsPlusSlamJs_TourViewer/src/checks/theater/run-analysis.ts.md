# run-analysis.ts

## Purpose

Turns what one step recorded into the numbers the results file holds. Arithmetic on poses, times and decoded sound; nothing touches the browser.

## Public API

- `analyseMotion(run, needed) -> MotionResult` - the pose rate per segment, judged at each needed rate, and the largest cast that passes.
- `analyseRecording(input) -> RecordingResult` - chunk gaps, silences, missing sound.
- `analyseVoice(input, segments, tonesHz) -> VoiceResult` - the voice and the speaker's tones over the room.
- `analyseTakes(run, acceleration, inputs) -> TakesResult`, `bestShift(result)` - what to add to a time in the file to get the time of the motion.
- `analyseLatency(input) -> LatencyStepResult` - from "play" to heard.

## Invariants & assumptions

- Every verdict is given at three limits: voice over room 3, 6 and 10 dB; growth of the missing sound 20, 60 and 120 ms; "silent" 0, 0.00001 and 0.0001.
- The middle pose bound decides.
- The first 1.5 s of a segment are left out, and for sound also its last 0.5 s.
- A knock more than a second from the stop is not that swing's.
- The acceleration decides the shift when it has five takes, else the poses.
- A click is looked for up to 900 ms after it was played. Without a measured shift the delay still holds the microphone's own lateness (`inputShiftMs: null`).

## Tests

- `run-analysis.test.ts` - each analysis on synthetic poses and sound, with the missing and unreadable case.
