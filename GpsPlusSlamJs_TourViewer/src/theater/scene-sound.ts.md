# scene-sound.ts

## Purpose

Plays the voices of a scene on one clock, each from where its figure's mouth is. The figures ask it for the time, so what is seen follows what is heard.

## Public API

- `createSceneSound(context, setting) -> SceneSound`
  - `play(parts, fromS, toS, ears) -> seconds` - from one second of the scene to another; `Infinity` runs until it is paused. Gives how long it takes until `fromS` is heard: the 50 ms below and the output's delay.
  - `pause()`, `seek(s)` - both stop; `seek` stands at `s`.
  - `isPlaying()`, `timeS()` - the second of the scene that is heard now.
  - `hasEnded()` - `true` once after it came to the end by itself, and stops there.
  - `hear(ears)` - every frame: moves every voice and the listener.
- None of them throws.

## Invariants & assumptions

- There is one clock, that of the audio context, less the output's delay. `timeS()` never leaves the range that is played.
- A part whose `buffer` is `null` is silent; the others still play.
- A part that began before `fromS` starts in its middle; one that is over by then does not start.
- Playing starts 50 ms ahead, so that all parts start together, and a voice that is stopped fades out over 10 ms, or it would click.
- A voice that is over is not moved any more: its place is not asked for.
- The sound of one voice is that of `voice-sound.ts`; this module adds only the time.

## Example

```ts
const sound = createSceneSound(context, setting);
sound.play(parts, 0, 12, phone);
sound.hear(phone); // every frame
const t = sound.timeS();
```

## Tests

- `scene-sound.test.ts` - when each part starts and where in it, the clock and the time until the first sound with and without a delay of the output, the end, pausing and seeking, a missing voice. The audio context is a fake that writes down what it is told.
