# figure-grid.ts

## Purpose

The grid that a figure's picture is bent on. Beside a head with an arm or a tail next to it, the grid is cut open.

## Public API

- `createFigureGrid(size, cut, scale) -> { plane, shares }`
  - `size` - `GridSize`: the plane in metres, and its columns and rows.
  - `cut` - of `head-cut.ts`, or `null` for an even grid without one.
  - `scale` - how the cut's pixels lie on the plane.
  - `plane` - a geometry with `position`, `uv` and an index.
  - `shares` - of each point: 1 goes with the head, 0 stays with the body.
- Nothing throws.

## Invariants & assumptions

- At rest the picture is not changed: where a column is moved to the cut, its place in the picture moves along.
- Along the cut each row has two points in one place, one for each side. That is at most 20 more points on a grid of 1025, and still one drawing.
- The head is drawn last and lies a thousandth of the height before the body, so it covers what it moves over.
- Below the neck the head's movement fades out sideways: up to the arm, and on a side without one over 12 % of the height. Without this a broad shoulder folds when the head tilts. Of 8, 10, 12, 14 and 16 % both ends folded one of ten test figures. A figure without a cut has no such fade, so that it looks as it always did.
- The movement does not fade in the height above the neck. That was tried over 3, 5 and 8 % of the height: more poses folded, not fewer.

## Example

```ts
const { plane, shares } = createFigureGrid(size, cut, scale);
```

## Tests

- `figure-grid.property.test.ts` - the picture as it is at rest; nothing beside the head moves with it; the arm stays straight; no fold up to 75 degrees of yaw, 35 up, 30 down, 30 of roll and 50 between head and body. Triangles of which less than a quarter is seen are left out: beside the neck they do turn over.
- `theater-figure.test.ts` - a figure without a cut.
