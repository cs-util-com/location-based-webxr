# `visualization/label-layout.ts`

## Purpose

Keeps the labels of lengths and areas from covering each other and the crosshair.

## Public API

- `layoutLabels(labels, crosshair)`: per label `shift` (heights to move up), `isHidden` and `isFaded`, or null for a label that is not on the screen. `crosshair` is null while there is none.

## Invariants and assumptions

- An earlier label never gives way to a later one. A later one moves up by at most two of its heights, then it is hidden: the number is still on its card and in the summary.
- A label over the crosshair is faded, not moved, because the person is aiming at what is behind it.
- All sizes in CSS pixels, y down.

## Example

```ts
const placed = layoutLabels(boxes, { x: 195, y: 422 });
```

## Tests

`label-layout.test.ts`.
