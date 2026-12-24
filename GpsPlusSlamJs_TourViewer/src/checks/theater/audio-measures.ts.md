# audio-measures.ts

## Purpose

Reads out of a decoded recording how loud it is, whether parts are missing, where a knock sits, and how loud a tone from the phone's own speaker came back.

## Public API

- A `Sound` and a `DurationMark` are those of `src/theater/mic-recorder.ts`.
- `cut(sound, fromS, toS)`, `levelDb(sound)`.
- `findSilentRuns(sound, limit, minMs) -> { count, longestMs }`.
- `measureDeficit(marks) -> { marks, growthMs }` - time passed against sound held.
- `findKnock(sound) -> { atS, overFloorDb } | null`.
- `measureLeak(room, listening, tonesHz) -> ToneLeak | null` - the tone that stands out most from the silent room at its own pitch, against that and against the whole room.

## Invariants & assumptions

- Levels are dB against full scale, never below -120.
- Silence before the first and after the last sound is no loss.
- A constant deficit is a late start; only its growth is missing sound.
- A knock stands at least 15 dB over the median level, and begins where it first reaches a quarter of its peak.
- An empty sound has no level, knock or tone (`null`), whatever its rate.

## Tests

- `audio-measures.test.ts` - each measure on synthetic sound, with the empty and the silent case.
