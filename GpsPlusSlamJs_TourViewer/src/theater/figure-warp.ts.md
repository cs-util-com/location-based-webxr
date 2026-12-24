# figure-warp.ts

## Purpose

Shows where a flat figure looks. The picture always stands square to the viewer, so it is never seen as a thin card; the turn is drawn into it: it narrows, leans and slides its features towards the side it looks to.

## Public API

- `createFigureWarp({ sizeM, layout, points, outlineAt }) -> FigureWarp`
- `FigureWarp(channels, toViewer, set) -> { isAway }` - calls `set(i, x, y)` for every point of the grid. `isAway`: the figure shows its back.
- `FigureLayout` - where in the picture the crown and the neck are, from the top.
- Nothing throws.

## Invariants & assumptions

- `channels` are those of `head-body-map.ts`; this module only draws them.
- The outline holds: features slide only inside of it, by at most a part of the half width. From half of it on the picture would fold over itself; the largest used is 0.34.
- It shows its back when the head is turned by more than 110 degrees from the viewer and its face again below 95, so a glance along the border does not flicker.
- The head bends off the body in a soft band below the neck. The feet stay where they are.
- How strong each effect is was chosen by eye.

## Example

```ts
const warp = createFigureWarp({ sizeM: 1.7, layout, points, outlineAt });
const { isAway } = warp(channels, yawToViewer, (i, x, y) =>
  position.setXY(i, x, y),
);
```

## Tests

- `figure-warp.test.ts` - straight ahead nothing is bent; the back and its border; nod, tilt and rise; for every pose no fold, and the feet stay.
