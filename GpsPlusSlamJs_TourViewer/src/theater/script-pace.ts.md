# script-pace.ts

## Purpose

How long a line of a script takes to say, and when each of its words is due: a line that nobody has recorded passes with this time, and the words of a page fill by it.

## Public API

- `piecesOf(text, rate?) -> ScriptPiece[]` - the words and notes in their order: `text`, `isNote`, `fromS`, `toS`. `rate` is in groups of vowels a second.
- `secondsOf(text, rate?)` - the whole line; 0 for an empty one.
- `SYLLABLES_PER_S` - 4, the pace of a line without a recording.
- None throws.

## Invariants & assumptions

- What stands in round or square brackets is a note: shown, not spoken, no time. Only `(pause)`, 1 s, and `(pause 2.5)` or `(pause 2,5)` take time, at most 60 s, whatever the number: a slip of the pen must not stop a play for good.
- A bracket that never closes is no note, so its words are spoken.
- The time grows evenly with the text, whatever brackets are in it: 200 000 characters took at most about 0.1 s.
- The pieces lie end to end. A word without a vowel counts as one group, and a dash that stands alone takes no time (`fromS` equals `toS`).
- Vowels are those of European languages in Latin letters. In another script each word counts as one group, so its estimate is short.
- For a recorded line a page stretches the pieces over the length of the voice. That is an estimate: a rest in the voice can be off.

## Example

```ts
piecesOf("(bows) Yes. (pause) No.");
// "(bows)" 0 to 0, "Yes." 0 to 0.25, "(pause)" 0.25 to 1.25, "No." 1.25 to 1.5
```

## Tests

- `script-pace.test.ts` - counts, notes, pauses and broken ones, brackets without an end, how often a text is gone through, and the same pieces and times as the prototype for any line.
