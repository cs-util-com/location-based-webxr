# script-ids.ts

## Purpose

Which line of an edited script is which line of the one before. A recording belongs to the id of its line, so the id has to outlive an edit.

## Public API

- `withIds(old, parts, cast, newId) -> ScriptPart[]` - `parts` as `scriptIn` read them, with ids. `old` itself when the text says the same. `old` may be empty.
  - **Which `old` to pass:** the script as it was when the text was opened, for the whole time that it is open, not the result of the last key. A line that is half deleted and typed again, or cut in one place and pasted in another, has lost its id for good once a result without it was passed on.
- Throws when a line has no speaker (`actorId: null`: the page first settles every name in `unknown`), and when `newId` gives a used or empty id 100 times in a row.

## Rules

`script-pairs.ts` says which line is which: by its words anywhere, then by its place. All others get a new id. A line of another speaker is another line.

## Invariants & assumptions

- No id is there twice, and none that `old` had is given to a new line. `newId` has to avoid the ids of lines that were taken out in earlier edits: takes may still have them.
- A line that keeps its id keeps `to` and `pauseS`. Its note is the one of the new text.
- A line that was found again with other words has a recording of the old ones. `SpokenLine.words` says which, so a page can mark it.
- Where parts begin does not matter for the ids.
- Two figures of one name cannot be told apart in a text: a line stays with the one who had it, a new one goes to the first. A figure without a name is told by its id.
- 2000 lines against 2000 others took at most about 0.35 s on a desktop PC (`script-pairs.ts.md`). A page that reads with every key does it after a short rest of the keys.

## Example

```ts
const reading = scriptIn(text, cast);
if (reading.kind === "read" && reading.unknown.length === 0)
  parts = withIds(parts, reading.parts, cast, () => crypto.randomUUID());
```

## Tests

- `script-ids.test.ts` - lines put in, taken out, moved and with other words, equal words, equal names, ids that are taken; for any two scripts no id twice, the words of the new text, as many ids kept as there are equal lines, never unlike words when the same ones are free, how few lines are compared in a script of 2000, and the same object when nothing changed.
