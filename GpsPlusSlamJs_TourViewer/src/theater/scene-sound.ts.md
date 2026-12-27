# scene-sound.ts

## Purpose

Plays the voices of a scene on one clock, each from where its figure's mouth is. The figures ask it for the time, so what is seen follows what is heard.

## Public API

- `createSceneSound(context, setting) -> SceneSound`
  - `play(parts, fromS, toS, ears) -> seconds` - from one second of the scene to another; `Infinity` runs until it is paused. Gives how long it takes until `fromS` is heard: the 50 ms below and the output's delay.
  - `pause()`, `seek(s)` - both stop; `seek` stands at `s`.
  - `isPlaying()`, `timeS()` - the second of the scene that is heard now.
  - `hasEnded()` - `true` once after it came to the end by itself, and stops there.
  - `hear(ears)` - every frame: moves every voice and the listener, lets a changed voice take over, and mutes.
- `VoicePart` - one take. `pieces` (`rest-sound.ts`) say what is heard of its voice and when; without them it is heard from its second 0 on. Its `voice()` gives the `HeardVoice` (`buffer`, `gain`) that it has at the moment, `isMuted()` whether it is silent.
- None of them throws.

## Invariants & assumptions

- There is one clock, that of the audio context, less the output's delay. `timeS()` never leaves the range that is played.
- A part whose `buffer` is `null` is silent; the others still play.
- A part that began before `fromS` starts in its middle; one that is over by then does not start.
- A voice is played as fast as it was recorded. A rest that lasts another time, or a crop, makes several pieces of it. They come from one place, are muted together and change their voice together.
- **A piece is given to the browser 30 s before its moment**, by `play` or by the frame that comes then, so a rest of an hour is not thousands of sources at once. When no frame came for longer than that, the piece begins in its middle. `play` is for a page that is seen and calls `hear` in every frame.
- A piece fades in and out as it says, also when playing begins in the middle of a fade: then it begins as loud as it would be by then.
- Playing starts 50 ms ahead, so that all parts start together, and a voice that is stopped fades out over 10 ms, or it would click.
- When `voice()` gives another buffer, that one takes over 20 ms later at the same moment of the scene, on the same place in the room. The two overlap in opposite fades of 10 ms, so there is neither a gap nor a click. A take that has not begun yet begins in the new voice. Each buffer has to be as long as the first.
- A muted voice runs on in silence, so that it is let in again in the middle of its sentence, at the second at which its figure is. It fades like one that is stopped.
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

- `scene-sound.test.ts` - when each part and each piece starts and where in it, two pieces that go over into each other from any second on, a rest of an hour of which few pieces are started ahead, also when frames are missing, when it is paused and when its voice is changed, the clock and the time until the first sound with and without a delay of the output, the end, pausing and seeking, a missing voice, a voice that is muted and let in again, a voice that is changed before, during and at the end of its take. `theater-voice.spec.js` hears in a browser that neither a change nor a join of two pieces leaves a mark. The audio context is a fake that writes down what it is told.
