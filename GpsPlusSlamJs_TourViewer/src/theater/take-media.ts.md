# take-media.ts

## Purpose

Makes of a stored take what is played: the decoded voice, and for a figure of a given size its place, its mouth and how loud it is at any moment.

## Public API

- `loadTake(stored, decode) -> Promise<Recording>` - never rejects: a voice that cannot be decoded gives `buffer: null` and leaves the figure.
  - `gain` - so that all voices are equally loud.
  - `isPlaced` - whether the phone ever knew its place.
  - `isWayShort` - some of the way is missing on which its figure was led: from there on it is carried. Only for a take that was led.
  - `recordedS` - how long the recording is; the scene may hold less of it.
  - `loudnessAt(t)` - how loud the recorded voice is, 0 to 1 (`voice-loudness.ts`); `null` where it cannot be decoded.
  - `speeches` - what is said in it (`speech-blocks.ts`); empty where nobody speaks, `null` where it cannot be decoded.
  - `playedBy(size) -> RecordedTake` - the take as a figure of that size plays it, a `TakeMedia` with `correctedBy`.
- `TakeMedia` - what of the recording a figure is moved by:
  - `placedAt(t)` - the figure; `null` when the phone never knew its place.
  - `mouthAt(t)` - the picture of the mouth. `loudnessAt` - as above, for one without a mouth (`talk-motion.ts`).
  - `quiet` - the moments in which the figure stands and says nothing (`quiet-stretches.ts`); none where the voice cannot be decoded.
  - `correctedBy(movement) -> TakeMedia` - the same with its movement corrected (`movement.ts`).
- `voicePlace(figure | null) -> Place` - where the voice of a placed figure comes from, and where it faces; `null`: from the middle of the stage.

## Invariants & assumptions

- `t` counts from the start of the take for the sound and for the movement alike.
- The voice comes from the figure's head and not from where the phone was: a small figure is acted from outside of it.
- **A recording knows no figure.** Who plays it can be exchanged or made taller, and nothing is read or decoded again. The last size is kept, and the same object is given for it.
- The figure stands where the take says it stood (`figure-place.ts`), whatever the rule for a new take is now.
- **A figure that was led goes the way of its files** (`led-figure.ts`), whatever is corrected in the movement of the phone, which only gives its nod. Who is 1 m or taller is played from inside, also in such a take, and one of which no frame is left is carried from the start.

- **A correction changes only how the figure moves**, in the take and in the quiet moments it goes on with. Its place is still counted from the first pose of the recording, so that nothing shifts when it is switched.
- The last correction is kept and given again for the same settings, for whoever draws makes the ways anew for another object. With nothing to correct it plays from the recording itself, to the last bit.

## Example

```ts
const recording = await loadTake(stored, (b) => context.decodeAudioData(b));
const placed = recording.playedBy(size).placedAt(1.5);
```

## Tests

- `take-media.test.ts` - a tone and a made-up track: place and voice, also of one that was made larger, the mouth, its quiet moments, after the end of the track, what is said in it, a voice that cannot be decoded, a correction, another size of the figure, a phone without a place.
- `led-figure.test.ts` - a take whose figure was led.
