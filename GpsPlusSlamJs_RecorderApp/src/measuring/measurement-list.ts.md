# `measuring/measurement-list.ts`

## Purpose

Turns the measurements of a recording into the list of the summary and into text to copy.

## Public API

- `measurementList(view): MeasurementListItem[]`: one item per line or area, in the order they were begun, each with `title`, `value` (null for an outline without a size) and `details`. Empty when nothing with a length was measured.
- `measurementsAsText(items)`: the same list as plain text, numbered.

## Invariants and assumptions

- **Every doubt is in it:** weak points, lengths across a move of the tracking, corners that do not lie in one surface. Text that is sent on has no picture to explain it.
- **Each length has its own error** beside it, but none across a move of the tracking: that of its two points would vouch for too much.
- The names and numbers are those of `describe.ts`, so the summary says what the cards said.
- A single point has no size and is left out. So is a point that was never finished.

## Example

```ts
const items = measurementList(selectMeasurementsView(store.getState()));
if (items.length > 0) await copy(measurementsAsText(items));
```

## Tests

`measurement-list.test.ts`.
