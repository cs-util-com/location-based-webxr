# script-changes.ts

## Purpose

Which lines of a script have other words now than they were spoken with: the voice still says the old ones.

## Public API

- `spokenOtherwise(scene) -> ReadonlySet<string>` - the ids of those lines. Never throws. No page shows it yet: no take has lines so far.

## Invariants & assumptions

- Only takes that play count. When two of them say a line, one with other words is enough.
- Signs, capitals and spaces alone are no difference, since nobody hears them.
- A line that was spoken and is not in the script any more is not named: there is nothing to mark.

## Example

```ts
const isMarked = spokenOtherwise(scene).has(line.id);
```

## Tests

- `script-changes.test.ts` - other words, only other signs, takes in the bin, lines that are gone.
