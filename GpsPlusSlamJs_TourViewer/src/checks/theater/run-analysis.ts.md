# run-analysis.ts

## Purpose

Turns what one step recorded into the numbers the results file holds. Arithmetic on poses, times and decoded sound; nothing touches the browser.

## Public API

- `analyseMotion(run, needed) -> MotionResult` - the pose rate per segment, judged at each needed rate, and the largest cast up to which every fast part passes.
- `analyseRecording(input) -> RecordingResult` - chunk gaps, silences, missing sound.
- `analyseVoice(input, segments, tonesHz) -> VoiceResult` - the voice and the speaker's tones over the room.
- `analyseTakes(run, acceleration, inputs) -> TakesResult`, `bestShift(result)` - what to add to a time in the file to get the time of the motion.
- `analyseLatency(input) -> LatencyStepResult` - from "play" to heard.
- `CLICKS_AT_MS` - when the clicks are played.

## Invariants & assumptions

- Every verdict is given at three limits: voice and speaker over the room 3, 6 and 10 dB; growth of the missing sound 20, 60 and 120 ms; "silent" 0, 0.00001 and 0.0001.
- The middle pose bound decides.
- A fast part that passes with its 95th percentile under 150 degrees a second is `too-gentle`: that is four fifths of the top speed of the slowest nod the needed rates were worked out for (15 degrees at 2 Hz).
- The first 1.5 s of a segment are left out, and for sound also its last 0.5 s.
- A segment ends where the next one begins, so a pause between them counts.
- A recording that cannot be decoded as a whole has no growth, whatever its parts gave.
- A take or clicks from a recorder that broke off (`error`) stay in the file, but no shift and no delay rests on them.
- The speaker is judged at the pitch of its tones (`overRoomAtPitchDb`): an ear hears a tone through louder noise of another pitch.
- A knock more than a second from the stop is not that swing's.
- The acceleration decides the shift when its takes are usable, else the poses. Each take keeps the strength of its knock, swing and hit, to judge one that does not fit.
- A click is looked for up to 900 ms after it was played. The times between clicks all differ, by 130 ms or more: a longer delay pairs each click with a later one, and the pairs then disagree by more than a true delay may. Without a measured shift the delay still holds the microphone's own lateness (`inputShiftMs: null`, `corrected: false`). A shift measured by the poses also holds the poses' own lag, so a corrected delay can be too long by that much.
- `readable: false` is a recording that could not be decoded, which is not the same as no click heard.

## Tests

- `run-analysis.test.ts` - each analysis on synthetic poses and sound, with the missing and unreadable case.
