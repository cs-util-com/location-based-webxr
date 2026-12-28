# walk-picture.ts

## Purpose

The recording's walked line (`walked-line.ts`) as a small drawing, seen from
above, of which any part can be cut out by its metres.

## Public API

- `walkPicture(line) -> WalkPicture | null` - null for a line without a point.
  - `width`, `height` - the drawing's box: 320 wide, 24 to 96 high.
  - `start` - where the walk starts.
  - `path(fromM, toM)` - the way between two walked metres as an SVG path, its
    ends set between two photos where they fall there; "" for a part without
    length or outside the walk.

## Invariants & assumptions

- The walk is turned so that its long side lies flat and it starts on the
  left. The recording's frame knows no north, so no direction is lost.
- One scale for both axes. A walk under 5 m stays a short line.
- The line stays broken where the tracking jumped.

## Example

```ts
walkPicture(line)?.path(0, 30); // "M8.0 12.0L..."
```

## Tests

`walk-picture.test.ts`: the turn, parts at and between photos, a jump, and any
walk inside its box in one scale (property).
