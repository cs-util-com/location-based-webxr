# script-ids.ts

## Purpose

Which line of an edited script is which line of the one before. A recording belongs to the id of its line, so the id has to outlive an edit.

## Public API

- `withIds(old, parts, cast, newId) -> ScriptPart[]` - `parts` as `scriptIn` read them, with ids. `old` itself when the text says the same. `old` may be empty.
- Throws when a line has no speaker (`actorId: null`: the page first settles every name in `unknown`), and when `newId` gives a used or empty id 100 times in a row.

## Rules, in this order

1. **Same speaker, same words:** the longest list of such lines that is in the same order in both keeps its ids, so a line put in before them changes nothing.
2. **Moved:** any other line whose speaker and words were there gets that id, the nearest one when there are several.
3. **Other words:** lines between two neighbours that are still neighbours keep their ids when there are as many as before and the same figure says each. The start and the end of the script count as neighbours.
4. All others get a new id.

## Invariants & assumptions

- No id is there twice, and none that `old` had is given to a new line. `newId` has to avoid the ids of lines that were taken out in earlier edits: takes may still have them.
- A line that keeps its id keeps `to` and `pauseS`. Its note is the one of the new text.
- A line of rule 3 has a recording with other words. `SpokenLine.words` says which, so a page can mark it.
- Where parts begin does not matter for the ids.
- Two figures of one name cannot be told apart in a text: a line stays with the one who had it, a new one goes to the first.
- 2000 lines against 2000 others took 50 ms.

## Example

```ts
const reading = scriptIn(text, cast);
if (reading.kind === "read" && reading.unknown.length === 0)
  parts = withIds(parts, reading.parts, cast, () => crypto.randomUUID());
```

## Tests

- `script-ids.test.ts` - each rule, equal words, equal names, ids that are taken; for any two scripts no id twice, the words of the new text, as many ids kept as there are equal lines, and the same object when nothing changed.
