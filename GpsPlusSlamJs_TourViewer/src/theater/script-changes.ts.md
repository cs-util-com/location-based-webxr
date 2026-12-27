# script-changes.ts

## Purpose

Which lines of a script have other words now than they were spoken with, since the voice still says the old ones; and which new line is one that a take has spoken already.

## Public API

- `spokenOtherwise(scene) -> ReadonlySet<string>` - the ids of those lines. Never throws. No page shows it yet: no take has lines so far.
- `withSpokenIds(parts, known, takes) -> parts` - a line whose id is not in `known` gets the id of a line that the script has no more and that the same actor spoke with the same words. Never throws; `parts` itself when no such line is gone.

## Invariants & assumptions

- Only takes that play count. When two of them say a line, one with other words is enough.
- Signs, capitals and spaces alone are no difference, since nobody hears them.
- No id is there twice: of several lines with the same words each spoken one goes to one of them, in the order of the takes. A line that several takes spoke with different words is found by any of them (`text-speakers.test.ts`).
- A line that was spoken and is not in the script any more is not named: there is nothing to mark.

## Example

```ts
const isMarked = spokenOtherwise(scene).has(line.id);
```

## Tests

- `script-changes.test.ts` - other words, only other signs, takes in the bin, lines that are gone.
- `text-speakers.test.ts` - ids that come back.
