# voice-meter.ts

## Purpose

How loud the microphone is while a take is acted with the text, and where in an own line the voice lies.

## Public API

- `createVoiceMeter(context, stream) -> VoiceMeter | null` - `null` where the browser cannot do it.
  - `read(now)` - every frame, with the second of the recording.
  - `voiceIn({ beganS, tapS, isAfterVoice }) -> VoiceSpan | null` - where the voice of that turn lies (`voice-span.ts`); `null` when there was none.
  - `hears()` - whether somebody speaks now.
  - `close()` - lets go of the microphone's sound. The microphone itself stays open.
- `framesOf(samples, rate, now, afterS)` - the loudness of each piece of 0.02 s, none twice and none before the recording.
- None throws.

## Invariants & assumptions

- It only listens. What is recorded does not pass through it, so a take is the same with and without it.
- A take is recorded also without it. The whole turn counts as the voice then, and nothing is cut shorter than it was acted.
- The browser keeps 8192 samples, 0.17 s at 48 kHz. After a frame that took longer a piece is missing, which is no silence.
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
