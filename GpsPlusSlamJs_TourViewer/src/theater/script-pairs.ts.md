# script-pairs.ts

## Purpose

Which line of one list is which line of the list that an edit made of it. A recording hangs on the answer, so a line is found by its words first, wherever it went, and by its place only where that is no guess.

## Public API

- `pairsOf(old, now) -> number[]` - for each line of `now` the place of the same one in `old`, or -1. No place is there twice. Never throws.
- `Spoken` - `who` and `text`.

## Rules, in this order

Only lines of one speaker are ever paired, and each rule takes only what those before it left.

1. **The same text:** the longest list of such lines that is in the same order in both. Then any other one with the same text, the nearest when there are several.
2. **The same words,** whatever their case and signs: first in their order between two neighbours that are still neighbours, then anywhere.
3. **Alike, anywhere:** more than half of the words in common (twice the common words by all words of both). The most alike pair is taken first, of equal ones the nearer.
4. **A little alike, between the same neighbours:** 0.3 of the words, or half of the pairs of letters, which finds a slip of the pen in a short line. The start and the end of the script are neighbours too.
5. **By place:** quite other words, when the speaker has exactly one line left between the same neighbours, before and now.

## Invariants & assumptions

- Two lines of a speaker that both get quite other words get no pair: nothing says which is which.
- A line that was taken out and another one written at its place cannot be told from one with changed words: rule 5 pairs them. Whoever has a recording compares its words.
- `Yes, sir.` and `No, sir.` are not alike enough for rule 3, but are for rule 4.
- Scripts without spaces (Chinese, Japanese) have a word for each sign, also for the long vowel mark and for a sign right behind a number or a Latin name. Otherwise one changed ending would change the only long word of the line, and a line that was moved too would lose its recording.
- A new line is compared with at most 64 old ones, those that share its rarest words, and letters only where a gap has at most 2500 pairs. So the time does not grow with all pairs of alike lines. Only the order of rule 1 looks at all pairs, with one step for each.
- 2000 lines against 2000 others took 17 to 353 ms on a desktop PC. The slowest were lines made only of the same few dozen words; an ordinary edit took about 80 ms.
- The numbers 0.5, 0.3 and 64 are chosen by hand from made examples, not measured on edits of real plays.

## Example

```ts
pairsOf(
  [
    { who: "a", text: "Hello." },
    { who: "a", text: "Go away." },
  ],
  [
    { who: "a", text: "Go away!" },
    { who: "a", text: "Hello!" },
  ],
); // [1, 0]
```

## Tests

- `script-pairs.test.ts` - words before places, scripts without spaces, long vowels and numbers in them, no place twice and one speaker for any two lists.
- `script-ids.test.ts` - through `withIds`: each rule, any order and any signs, unlike words, how few lines are compared.
