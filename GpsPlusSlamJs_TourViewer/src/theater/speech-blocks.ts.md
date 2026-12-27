# speech-blocks.ts

## Purpose

Where somebody speaks in a take, from its own loudness alone: the pieces of it that can be moved about in a scene.

## Public API

- `speechBlocks(voice | null, recordedS, limits?) -> SpeechBlock[]` - `{ fromS, toS }` in seconds of the recording, in their order. Empty where nobody speaks, and for a `null` voice (`measureVoice` gives it for silence). Never throws.
- `SpeechBlocks` - the speeches of some takes by their `takeId`. `null` for a take whose sound cannot be read: `take-media.ts` says so, and it is another thing than a take in which nobody speaks. Neither can be moved piece by piece.
- `SpeechLimits` - what `limits` may say, to try others.
- `ROOM_S` - 0.1 s, the room that a speech keeps at each end.

## Invariants & assumptions

- Quiet of 0.3 s ends a speech. Two that are nearer than their rooms share what is between them. No block reaches out of the recording, and none over another.
- Bounds are whole milliseconds and as coarse as the steps of the loudness, 40 ms. No second look is taken at the sound: `voice-loudness.ts` has measured it for the mouth.
- A voice is what is louder than 0.05 of the loud moments of the take and than twice its quiet ones, but never more than 0.3 of its loudest 0.2 s is asked for: a take without a rest has no quiet moments.
- The loudest 0.2 s tell whether anybody speaks at all. The mouth asks the loud twentieth of a take for that, which misses one short line in a long take.
- What is shorter than 0.05 s is a click.
- A voice out of the loudspeaker counts as the person's own.

### What the limits do

Tried with made-up speech (vowels, hisses, a short burst; rests of 0.25 s within a phrase and of 0.6 s and more between them) over even room noise. No recording of a person was used.

- Quiet of 0.2, 0.25, 0.3, 0.4 and 0.5 s: no word is cut by more than one step, and no two phrases are joined. At 0.2 s every phrase falls into three. From 0.3 s on one stays whole, except for soft or noisy ones, whose first or last sounds are too soft to bridge the rest.
- The two thresholds at half: the same. At twice as much, whole vowels of a line that is a tenth as loud as the others are lost.
- They were 0.1 and three times at first, as in the first trial of this way of cutting. There a line at a tenth of the loudness of the others was lost (0.6 s at the worst place), and one at 0.3 lost 0.06 s over a fan.
- What is not found: a line that is hardly louder than the room, 1.5 times and less.

The room noise is even here. In a real room steps, chairs and breath stand out, and will make blocks of their own.

## Example

```ts
const blocks = speechBlocks(measureVoice(sound), recordedS);
```

## Tests

- `speech-blocks.test.ts` - room at both ends, whole milliseconds, one short line in a long take, a take without a rest, an empty room, silence, a click, and the limits halved, doubled and with 0.2 to 0.5 s of quiet.
