# voice-cast.ts

## Purpose

Has the changed voices of a scene made one by one, the one first that is heard next, and holds as many of them as a phone has room for, with those that were tried before in what is left. Until a voice is made, the one before it is heard.

## Public API

- `createVoiceCast({ open, createBuffer, onMaking, onFailed }) -> VoiceCast`
  - `want(roles, hurry)` - the takes of the scene with how their actors sound, the one first that is needed first. `hurry` is the actor whose voice is being chosen: work for the others is interrupted for it.
  - `voiceOf(takeId) -> HeardVoice | null` - the changed voice; `null` when the take is heard as it was recorded.
  - `tryAgain(actorId)` - what could not be made for this actor is made with the next `want`.
  - `clear()` - lets go of the voices and of the worker. The next `want` begins anew.
- `onMaking(actorIds)` - whose voices are being made, only when that changes.
- `onFailed(actorId, voice, error)` - once for a voice of an actor, however many takes it has.
- None of them throws.

## Invariants & assumptions

- The room for changed voices is 144 MB: six takes of two minutes at 48 kHz, so three characters who speak at once and what each says next. What has no room is heard as recorded, and is made when the play head comes near.
  - What is left of it holds voices that were heard before, the last ones first, so that going back to one, or an undo, takes no time. Each voice is held once: the workshop keeps none.
  - **This is not all that the page needs for voices.** Not counted are:
    - the recordings themselves, decoded, 23 MB for two minutes: every take of the scene is held (`take-shelf.ts`), since a scene starts with all of its voices at once and begins again without a wait;
    - while a voice is made: the job's copy of the recording, the result before it is copied into a buffer, and the memory of the worker and its library. That is for one take at a time.
- A scene in which nobody's voice is changed opens no workshop, and with it no worker and no library.
- One voice is made at a time, so that the order can change between two.
- **A voice that failed leaves its actor as recorded in all takes**, also in those for which it was made: one character has one voice. It is not tried again before its actor gets another one, `tryAgain`, or `clear()`. A voice for which the page has no memory counts as failed too.
- Every changed voice has the same gain. The worker has brought them all to one loudness below its ceiling, and that ceiling is brought to the peak of a recorded voice: the loudness does not jump while voices are tried.
- A recording is known to the workshop by its array, so the same array is given each time.

## Example

```ts
cast.want([{ takeId, actorId, recording, voice }], null);
const heard = cast.voiceOf(takeId) ?? recorded;
```

## Tests

- `voice-cast.test.ts` - the order, the last wish, taking a change back, a failure in one of several takes, no memory, choosing again, the bound with nine takes of two minutes and with seven voices of one, a new beginning.
