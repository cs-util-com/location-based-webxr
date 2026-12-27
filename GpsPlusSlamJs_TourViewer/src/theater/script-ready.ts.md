# script-ready.ts

## Purpose

What a person is told before a take with the text of the play begins: how long it is, where it will end when it is too long, and who stays silent in it.

## Public API

- `textReady(scene, actorId, speeches, longestS) -> TextReady | null` - `null` for somebody without a line.
  - `text` - the words. `lengthS` - how long the take will probably be, at most `longestS`.
  - `matchId` - the first actor whose recording can be laid beside their lines (`script-acting.ts`), `null` for nobody.
- `textMatch(scene, actorId, matchId, speeches) -> TextMatch | null` - that recording and the lines it could be. `rows` have the second of the scene at which each is heard. `null` when the recording does not fit them (any more).
- None throws.

## Invariants & assumptions

- The length is an estimate: nobody knows how fast somebody speaks. The words say "about" and "probably".
- A recording that could be matched is called silent too, until somebody has said that it fits.
- The last answer of `textReady` is held: it is asked for with every frame.

## Example

```ts
const ready = textReady(scene, "jester", speeches, LONGEST_TAKE_S);
if (ready?.matchId) textMatch(scene, "jester", ready.matchId, speeches);
```

## Tests

- `script-ready.test.ts` - nobody without a line, a text that is too long, who stays silent, and the rows of a match.
