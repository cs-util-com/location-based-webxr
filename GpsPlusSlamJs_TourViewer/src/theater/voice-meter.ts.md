# voice-meter.ts

## Purpose

How loud the microphone is while a take is acted with the text, and where in an own line the voice lies.

## Public API

- `createVoiceMeter(context, stream) -> VoiceMeter | null` - `null` where the browser cannot do it.
  - `read(now)` - with the second of the recording: every frame, by a timer of at most 0.3 s while no frame comes, and right before `voiceIn`.
  - `voiceIn({ beganS, tapS, isAfterVoice }) -> VoiceSpan | null` - where the voice of that turn lies (`voice-span.ts`); `null` when there was none.
  - `hears()` - whether somebody speaks now.
  - `close()` - lets go of the microphone's sound. The microphone itself stays open.
- `framesOf(samples, rate, now, afterS)` - the loudness of each piece of 0.02 s, none twice and none before the recording.
- None throws.

## Invariants & assumptions

- It only listens. What is recorded does not pass through it, so a take is the same with and without it.
- A take is recorded also without it. The whole turn counts as the voice then, and nothing is cut shorter than it was acted.
- The browser keeps 16384 samples, 0.34 s at 48 kHz. After a longer wait a piece is missing, which is no silence: beside a voice it counts as voice (`voice-span.ts`).
- The room is as loud as the quietest tenth of the last 30 s, so a fan that begins during the take becomes part of it.
- The thresholds were chosen with made-up sound. With another phone, or with loud voices out of the speaker, `hears()` may be wrong; it is only shown.

## Example

```ts
const meter = createVoiceMeter(context, stream);
meter?.read(recorder.elapsedS());
const voice = meter?.voiceIn({ beganS, tapS, isAfterVoice: false });
```

## Tests

- `voice-meter.test.ts` - with a made-up microphone: a voice between two rests, silence, each piece measured once, a browser that refuses.
