# voice-service.ts

## Purpose

The voice worker's work, without the worker, so that it can be tested.

## Public API

- `createVoiceService(answer) -> (message) => Promise<void>` - `answer(answer, transfer)` is called once for each job. An error becomes the answer `{ job, failed }`; the promise never rejects.

## Invariants & assumptions

- The page sends the next job only after the answer to the last one.
- A "stop" is heard between two pieces of a change (2.7 s of sound at 48 kHz). Finding the pitch cannot be stopped.

## Example

```ts
const handle = createVoiceService((answer, transfer) =>
  self.postMessage(answer, transfer),
);
```

## Tests

- `voice-service.test.ts`.
