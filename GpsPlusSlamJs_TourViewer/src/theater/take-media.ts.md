# take-media.ts

## Purpose

Makes of a stored take what is played: the decoded voice, the figure's place and the mouth at any moment.

## Public API

- `loadTake(stored, size, decode) -> Promise<TakeMedia>` - never rejects: a voice that cannot be decoded gives `buffer: null` and leaves the figure.
  - `gain` - so that all voices are equally loud.
  - `placedAt(t)` - the figure; `null` when the phone never knew its place.
  - `mouthAt(t)` - the picture of the mouth.
  - `recordedS` - how long the recording is; the scene may hold less of it.
  - `quiet` - the moments in which the figure stands and says nothing (`quiet-stretches.ts`); none where the voice cannot be decoded.
- `withoutSilentEnd(media, lengthS) -> seconds` - how long a take is that a tap on Stop ended: without its last 0.5 s when these hold no voice, but never shorter than a take may be.
- `voicePlace(figure | null) -> Place` - where the voice of a placed figure comes from, and where it faces; `null`: from the middle of the stage.

## Invariants & assumptions

- `t` counts from the start of the take for the sound and for the movement alike.
- **The last 0.5 s before the tap are the way of the thumb to the button.** They are left out of the scene, never of the files. One loud moment in them keeps all of them: a word is worth more than a clean end. How long the way is was not measured; at 0.3 s the phone would still be on its way down, at 1 s a figure that stands and looks would be cut.
- The voice comes from the figure's head and not from where the phone was: a small figure is acted from outside of it.
- The figure stands where the take says it stood (`figure-place.ts`), whatever the rule for a new take is now.

## Example

```ts
const media = await loadTake(stored, size, (b) => context.decodeAudioData(b));
```

## Tests

- `take-media.test.ts` - a tone and a made-up track: place and voice, also of one that was made larger, the mouth, its quiet moments, its end with and without a voice, after the end of the track, a voice that cannot be decoded, a phone without a place.
