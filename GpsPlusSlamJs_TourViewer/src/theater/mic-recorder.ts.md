# mic-recorder.ts

## Purpose

The microphone: opened with the browser's voice processing all on or all off, watched, recorded in chunks that are handed on as they come, and the recording decoded. The theater page and the check pages use it.

## Public API

- `micKind(label)` - `phone`, `bluetooth`, `wired` or `other`.
- `openMic(devices, processing) -> { stream, health(measuredFromMs), close() }`.
- `recordableFormats()` - the preferred one first.
- `startRecording(stream, timesliceMs, { onSlice?, onLost? }?) -> { stop() }`. Throws when the browser cannot record the stream.
  - `onSlice(voice)` - one chunk with sound, as soon as the browser gives it. The last one comes after `stop()` was called and before it resolves.
  - `onLost(reason)` - once, when the microphone or the recorder ends unasked: `microphone ended`, `recorder stopped`, or the name of the recorder's error. A last chunk may still follow.
- `decodeChunks(recorded, count?) -> Sound | null`, `durationMarks(recorded)` - the sound held after a quarter, a half, three quarters and all of the chunks; a short recording has fewer of these moments, none twice.

## Invariants & assumptions

- Nothing here stores the sound: it is in memory until the caller lets go of it. A device's own name never leaves the module, only its kind.
- The phone's own microphone is asked for where the browser names it; a connected headset would otherwise offer its own. Only `Speakerphone` is asked for: Chrome on Android moves the sound along with the microphone, and `Headset earpiece` plays at the ear. The same can move the sound of connected earphones to the phone's speaker, so the page asks where the clicks were heard.
- `timesMuted` counts only mutes that take 300 ms or more of the measured part, or that have not ended: a microphone may be muted for a moment while it starts. Each mute is judged alone rather than summed; `mutes` lists the first ten with their times, so repeated shorter mutes and the limit can be judged from the file.
- Read `health()` before `close()`: closing ends the track.
- `stop()` also returns when the recorder had stopped by itself. It waits for the browser's own `stop` event: a caller that must not wait for a broken recorder limits the time itself.
- A recording that cannot be decoded is `null`, never an error.

## Tests

- `mic-recorder.test.ts` - with a fake microphone, recorder and decoder.
