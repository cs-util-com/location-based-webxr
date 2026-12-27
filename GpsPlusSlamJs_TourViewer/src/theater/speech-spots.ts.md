# speech-spots.ts

## Purpose

The places of a play that a finger changes: which speech, and which end of it; where one listens to it again; and what is said about it. Pure.

## Public API

- `SpeechSpot` - `{ takeId, index, end? }`: a speech that is moved, or its `"start"` or `"end"` that is cropped.
- `speechIn(lanes, speech) -> LaneSpeech | null`, `isSameSpeech(a, b)`.
- `replayOf(lanes, spot) -> { from, to } | null` - the playing starts at `from`, `LEAD_S` (2 s) before the gap that was changed, and `to` is where that gap is over. After the end of a speech was cropped, the gap is the one behind it.
- `changedSpot(before, after, actorId) -> SpeechSpot | null` - which speech of that actor a step of the history changed.
- `spotWords(lanes, spot, nameOf, stop?) -> { number, words, isAtOnce } | null` - the seconds of the place, whose voices are around it, and with `stop` who allowed no more. Seconds have a space that does not break.
- `secondsText(s)` - seconds as they stand beside a gap, `0.4 s`.
- `null` for a speech that is in none of the lanes. None throws.

## Invariants & assumptions

- **The history does not store which speech a step was about**; the lanes before and after it tell. A move changes nothing of its actor before the speech that was moved, and a crop changes no other speech, so the first difference is the place.
- A gap goes from voice to voice (`pauseOf`), so the room at the end of a block is a part of it.

## Example

```ts
const spot = { takeId: "take-2", index: 0 };
player.playAt(replayOf(lanes, spot)!.from);
```

## Tests

- `speech-spots.test.ts` - each place and its words, that what is played again begins before the gap in any play, and for any move or crop of any play that the changed speech is found, on the way back too.
