# mic-recorder.ts

## Purpose

The microphone as the check page uses it: opened with the browser's voice processing all on or all off, watched, recorded in chunks, and the recording decoded.

## Public API

- `micKind(label)` - `phone`, `bluetooth`, `wired` or `other`.
- `openMic(devices, processing) -> { stream, health(measuredFromMs), close() }`.
- `recordableFormats()` - the preferred one first.
- `startRecording(stream, timesliceMs) -> { stop() }`.
- `decodeChunks(recorded, count?) -> Sound | null`, `durationMarks(recorded)` - the sound held after a quarter, a half, three quarters and all of the chunks; a short recording has fewer of these moments, none twice.

## Invariants & assumptions

- The sound stays in memory. A device's own name never leaves the module, only its kind.
- The phone's own microphone is asked for where the browser names it; a connected headset would otherwise offer its own. Only `Speakerphone` is asked for: Chrome on Android moves the sound along with the microphone, and `Headset earpiece` plays at the ear. The same can move the sound of connected earphones to the phone's speaker, so the page asks where the clicks were heard.
- `timesMuted` counts only mutes that take 300 ms or more of the measured part, or that have not ended: a microphone may be muted for a moment while it starts. Each mute is judged alone rather than summed; `mutes` lists the first ten with their times, so repeated shorter mutes and the limit can be judged from the file.
- Read `health()` before `close()`: closing ends the track.
- `stop()` also returns when the recorder had stopped by itself.
- A recording that cannot be decoded is `null`, never an error.

## Tests

- `mic-recorder.test.ts` - with a fake microphone, recorder and decoder.
