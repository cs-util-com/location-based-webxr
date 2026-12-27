# rest-sound.ts

## Purpose

What is heard of a take in which rests last another time than they were recorded, or something was cropped. A rest is never silent: every room hums, and a hole in it is heard at once.

## Public API

- `heardPieces(clip, lengthS, blocks, recordedS) -> HeardPiece[]` - in the order in which they begin. `blocks` is what is said in the recording (`speech-blocks.ts`), `null` when that is not known. Never throws.
- `HeardPiece` - `atS` (seconds after the start of the take in the scene), `lengthS`, `voiceS` (the second of the recording at `atS`), `fadeInS?`, `fadeOutS?`.

## Invariants & assumptions

- **A take that nobody changed is one piece**, its recording from second 0 on, without a fade.
- **What was cropped is never heard**, not even within a fade: a cropped word gets lower in the last 40 ms that are kept of it. The prototype let it sound 40 ms longer instead.
- **A rest sounds as it was recorded from both ends on**, as far as nobody speaks there. In a rest that is up to about twice as long the two ends reach each other and go over into each other once.
- What they do not reach is filled with other quiet of the same take: pieces of at most 0.7 s of its up to 4 longest quiet spans, each at least 0.12 s long. They are drawn by a fixed rule, so a rest sounds the same each time.
- **Where two pieces meet, one gets lower as the other gets louder**, evenly within 40 ms. Together they are as loud as one at every moment. Two noises that have nothing in common are up to 3 dB quieter in the middle of that.
- Quiet is what `blocks` leaves over. A word that was not found as speech is quiet too, and may be heard again in a rest.
- A rest may reach behind the end of the recording, as in a take that was cut within it and handed on. Nothing is read there.
- What plays for less than 0.08 s between two rests is left out: it holds no speech, and could not be faded in and out.
- Without `blocks`, or without any quiet span, the rests are silent.
- Every 0.66 s of filled rest is one more source to be played, so a rest of ten minutes makes about 900.

## Example

```ts
const pauses = [{ fromS: 2, toS: 3, lengthS: 6 }];
heardPieces(
  { pauses },
  10,
  [
    { fromS: 1, toS: 2 },
    { fromS: 3, toS: 4 },
  ],
  5,
);
```

## Tests

- `rest-sound.test.ts` - examples for each rule; for any speeches, rests and crops: together as loud as one at every moment, no cropped or other word in a rest, every kept second at its place.
- `theater-voice.spec.js` - in a browser: a cropped word and a longer rest over a hum. No step between two samples is larger than in the recording, and the hum is there throughout.
