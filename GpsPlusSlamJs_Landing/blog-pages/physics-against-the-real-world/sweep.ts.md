# `sweep.ts`

**Purpose:** how a sweep over the picture turns into readings, and the easings.

## Public API

- `finderSize(stageHeight)`: the scanned area in pixels.
- `readingsBetween(from, to, w, h)`: where to read on the way.
- `ease(k)`, `popIn(k)`: 0 to 1; values outside are clamped.

## Invariants & assumptions

- The scanned area is 0.4 of the stage high (at most 230 pixels), so that three
  sideways strokes cover the room. On a phone only sideways strokes are ours, a
  vertical swipe scrolls the page.

## Example

```ts
for (const reading of readingsBetween([0, 0.5], [0.4, 0.5], 362, 481))
  read(reading);
```

## Tests

`sweep.property.test.ts`, and the strokes in `scan-camera.test.ts`.
