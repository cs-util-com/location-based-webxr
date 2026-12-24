# take-recording.ts

## Purpose

Records one take: the microphone in slices of one second, each handed to the scene's files as it comes, beside the track of the phone's movement.

## Public API

- `recordTake({ scene, stream, context, track, start, cue, onLost }) -> Promise<TakeRecording>` - resolves when the recorder runs. Rejects when the disk takes no file or the browser cannot record, and leaves no take behind.
  - `cue()` - asked for when the take's files are ready; the recorder starts when it resolves.
  - `onLost(reason)` - the microphone ended or the recorder failed. The caller ends the take.
- `TakeRecording`
  - `takeId`, `elapsedS()`.
  - `reached() -> { lengthS, trackS }` - how far it has come by the clock and by the movement.
  - `end(at?) -> length` - ends the take now, or where it was `at` an earlier `reached()`, and gives the length that its files hold. Neither waits nor throws; asked again it changes nothing.
  - `finish()` - resolves when the last slice is there, or after 2 s without one.
  - `cancel()` - deletes a take that nobody will act. Rejects once it has a voice.

## Invariants & assumptions

- The length that `end` returns is the one to put into the scene. It is the one written into the take's files, so a take that is found later has the same.
- A take begins when the recorder runs, a little after the count.
- The time is the larger of the page's clock and the sound's: either may stand still on a phone.
- A slice that comes late still belongs to the take, so `finish` is waited for before the take is read.
- `take.json`, which says that a take is whole, is written when it ends, before the recorder gives its last slice. A page that dies in between leaves a take that counts as whole and lacks the end of its voice, up to one slice (1 s).

## Example

```ts
const take = await recordTake({ scene, stream, context, track, start, onLost });
const lengthS = take.end();
await take.finish();
```

## Tests

- `take-recording.test.ts` - with a fake recorder and disk: slices and movement as they come, the end and its length, the last slice, a recorder that never answers, a microphone that ends, a disk that takes no file, a recorder that does not start.
