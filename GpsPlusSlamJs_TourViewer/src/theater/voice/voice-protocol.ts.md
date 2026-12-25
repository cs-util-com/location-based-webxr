# voice-protocol.ts

## Purpose

What the page (`voice-workshop.ts`) and the voice worker (`voice-service.ts`) say to each other. Types only.

## Public API

- `VoiceJob`, `VoiceMessage` - page to worker: a job, or `{ stop: job }`.
- `VoiceAnswer` - worker to page: the pitch and the voice, or `{ job, failed }`.

## Invariants & assumptions

- A job carries everything it needs, with a copy of the recording. The worker keeps no recording, so it cannot take the wrong one.
- A stopped job is answered too, without a voice.

## Example

```ts
worker.postMessage({ stop: 7 });
```

## Tests

- Through `voice-workshop.test.ts` and `voice-service.test.ts`.
