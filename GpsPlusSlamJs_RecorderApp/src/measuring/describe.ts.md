# `measuring/describe.ts`

## Purpose

The words and numbers about a measurement, once for the cards while measuring and for the summary after the recording.

## Public API

- `describeMeasurement(m): Description`: `title`, `value` (the one big number, or null), `note` (doubts), `rows` (further numbers) of a line or an area.
- `cardContent(card, view): CardContent | null`: the same for the open card, with its `buttons` (`action`, `label`, `isMain`). Null for no card and when its point, length or shape is gone.

## Invariants and assumptions

- **An area never has a number without its name:** level area from above, or area of the surface. The flatter one is named first (`headline` of the framework's `outlineArea`), the other one stands below it.
- An outline that crosses itself has no size. This can happen to a closed area after one of its points was measured again.
- Closing is offered on the first point of the active line only, and only while nothing speaks against it.
- A length shows its height difference and level distance only here, not in the room.

## Example

```ts
const { title, value } = describeMeasurement(view.measurements[0]);
```

## Tests

`describe.test.ts`.
