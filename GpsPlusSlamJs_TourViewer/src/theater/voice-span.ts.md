# voice-span.ts

## Purpose

Where in an own turn the voice lies: from the first word to the last one, without the wait around it, without the sound of the finger that ends the turn, and without the end of the voice before.

## Public API

- `voiceSpan(frames, turn) -> { fromS, toS } | null` - `null` where no voice was. Never throws.
  - `frames` - `{ t, db }`, the loudness of short pieces of the sound; `t` is the end of each.
  - `turn` - `beganS`, `tapS`, `roomDb` (`null` while unknown), `isAfterVoice?`, `stepS?` (0.02: the length of a piece).
- `BEFORE_S` 0.15, `AFTER_S` 0.2 - kept around the voice. `TAP_LEAD_S` 0.06 - nothing so near to the tap is taken.

## Invariants & assumptions

- Seconds are those of the clock of the turn, 0 or more, and `frames` are in their order.
- A voice is 8 dB louder than the room, and above -58 dB.
- A sound that begins within 0.2 s before the tap and after 0.08 s of quiet is the finger. A tap within 0.04 s of the last word cannot be told from it.
- A sound under 0.1 s that is alone for 0.3 s is a knock, at either end. A pause within the line is kept.
- The values were swept with made voices in the prototype (`public/prototypes/theater-record-with-text/NOTES.md`): 4 to 18 dB make no difference worth naming, and a page that hears of the tap 0.3 s late needs more than the 0.2 s. A real finger on a real phone was not tried.

### Why it is not made of the modules that measure voices

- `speech-blocks.ts` works on a whole recording, against the loud moments of all of it, and joins sounds up to 0.3 s apart: the finger would be part of the last word. It has nothing for a tap or for the voice before.
- `voice-loudness.ts` needs the whole recording too, and a page asks at the tap, while the tape runs. Its steps of 0.04 s are half of the quiet that tells a finger from a word.
- `hearing.ts` is about distance and direction.

## Example

```ts
voiceSpan(frames, { beganS: 12, tapS: 16.2, roomDb: -61, isAfterVoice: true });
```

## Tests

- `voice-span.test.ts` - waits, the finger, knocks, the voice before, no voice; the same as the prototype for any mixture of sounds; no word cut and no tap in it wherever they lie.
