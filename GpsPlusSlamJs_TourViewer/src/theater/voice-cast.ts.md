# voice-cast.ts

## Purpose

Has the changed voices of a scene made one by one, the one first that is heard next, and holds as many of them as a phone has room for. Until a voice is made, the one before it is heard.

## Public API

- `createVoiceCast({ open, createBuffer, onMaking, onFailed }) -> VoiceCast`
  - `want(roles, hurry)` - the takes of the scene with how their actors sound, the one first that is needed first. `hurry` is the actor whose voice is being chosen: work for the others is interrupted for it.
  - `voiceOf(takeId) -> HeardVoice | null` - the changed voice; `null` when the take is heard as it was recorded.
  - `clear()` - lets go of the voices and of the worker. The next `want` begins anew.
- `onMaking(actorIds)` - whose voices are being made, only when that changes.
- `onFailed(actorId, voice, error)` - once for a voice of an actor, however many takes it has.
- `MOST_HELD` - the bound below.
- None of them throws.

## Invariants & assumptions

- The room for changed voices is 144 MB: six takes of two minutes at 48 kHz, so three characters who speak at once and what each says next. The workshop keeps another 48 MB of its last results, so that going back to a voice is quick. So changed voices never take more than 192 MB, whatever the scene has. What has no room is heard as recorded, and is made when the play head comes near.
- A scene in which nobody's voice is changed opens no workshop, and with it no worker and no library.
- One voice is made at a time, so that the order can change between two.
- A voice that failed is not tried again before its actor gets another one, or after `clear()`.
- Every changed voice has the same gain. The worker has brought them all to one loudness below its ceiling, and that ceiling is brought to the peak of a recorded voice: the loudness does not jump while voices are tried.
- A recording is known to the workshop by its array, so the same array is given each time.

## Example

```ts
cast.want([{ takeId, actorId, recording, voice }], null);
const heard = cast.voiceOf(takeId) ?? recorded;
```

## Tests

- `voice-cast.test.ts` - the order, the last wish, taking a change back, a failure and choosing again, the bound with nine takes of two minutes, a new beginning.
