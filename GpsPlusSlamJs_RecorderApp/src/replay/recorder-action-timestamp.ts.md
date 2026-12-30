# recorder-action-timestamp.ts

## Purpose

The pacing time of an action in a Recorder recording, for replay: the
Recorder's own timed actions (the ref point entry, the measuring ray) read here, every other
action by the framework's `extractActionTimestamp`. The framework's replay
engine knows no app's action names, so the app hands it this reader.

## Public API

- `recorderActionTimestamp(action: ReplayAction): number | null`
  - an `addRefPointEntry` action (its type read from the action creator,
    never spelled as a string): its `payload.timestamp` when that is a
    positive finite epoch ms, else null (`payloadEpochTimestamp` of the
    framework's `state/replay-engine.ts`);
  - a `rayFired` action of the measuring mode: its `payload.ray.capturedAt`
    under the same condition;
  - any other action: `extractActionTimestamp(action)`.
  - Never throws; a missing or malformed payload gives null.

## Invariants & assumptions

- A ref point entry's `timestamp` is the epoch ms of its mark. The
  legacy-recording migration (`storage/recording-migration.ts`) writes 0
  when the old mark had none; 0 is read as unknown, since pacing on it
  would turn the delay after the entry into the max clamp.
- The other measuring actions (undo, finish, delete, close) carry no time
  and give null. They are few, so the replay skips little there.
- A null on either side of an action makes the replay delay 0, so without
  this reader the real gap around every mark would be skipped.

## Examples

```ts
const engine = new ReplayEngine({ timestampOf: recorderActionTimestamp });
```

## Tests

- `recorder-action-timestamp.test.ts`: a mark's time, a ray's time, the unknown and
  malformed times, and every other action read as the framework reads it.
- `replay-mode.test.ts`: the Recorder's replay waits the real gap before
  and after a ref point entry.
