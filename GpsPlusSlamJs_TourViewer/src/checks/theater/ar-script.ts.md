# ar-script.ts

## Purpose

What the check page asks for inside AR, one thing after the other.

## Public API

- `MIC_SCRIPT` - silence, counting aloud, listening to tones, then still, walking and fast moves beside 0, 2 and 5 characters: 79 s.
- `TAKE_SCRIPT` - six swings, each after a rest.
- `segmentAt(script, elapsedMs) -> { index, segment, leftMs } | null` - `null` after the end.
- `LEAD_MS` (1500) - the part of each segment no measurement uses.
- Types `Segment`, `SegmentKind`, `ScriptPosition`.

## Invariants & assumptions

- Longer than a minute, because sound that goes missing slowly does not show before.
- Each moment belongs to one segment; a border belongs to the next one.

## Tests

- `ar-script.test.ts` - the borders, the length, a fast move per cast, enough left to measure, the order of rests and swings.
