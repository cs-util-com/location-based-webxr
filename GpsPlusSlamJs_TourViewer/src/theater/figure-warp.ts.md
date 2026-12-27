# figure-warp.ts

## Purpose

Shows where a flat figure looks. The picture always stands square to the viewer, so it is never seen as a thin card; the turn is drawn into it: it narrows, leans and slides its features towards the side it looks to.

## Public API

- `createFigureWarp({ sizeM, layout, points, shares?, outlineAt, headOutlineAt? }) -> FigureWarp`
  - `shares` - how much of the head's movement each point takes; all of it unless given.
  - `headOutlineAt` - the outline of the head alone, inside of which the face slides; the whole one unless given.
- `FigureWarp(channels, toViewer, set, talk?) -> { isAway }` - calls `set(i, x, y)` for every point of the grid. `isAway`: the figure shows its back. `talk` is what a voice does to a figure without mouths (`talk-motion.ts`).
- `FigureLayout` - where in the picture the crown and the neck are, from the top, and how far aside of its middle the neck is.
- Nothing throws.

## Invariants & assumptions

- `channels` are those of `head-body-map.ts`; this module only draws them.
- A voice stretches the head upwards from the neck and leans it about the neck, like a nod and a lean of the person's own; the body gets a little taller about the feet.
- The outline holds: features slide only inside of it, by at most a part of the half width. From half of it on the picture would fold over itself; the largest used is 0.34.
- It shows its back when the head is turned by more than 110 degrees from the viewer and its face again below 95, so a glance along the border does not flicker.
- The head bends off the body in a soft band below the neck. The feet stay where they are.
- A point with the share 0 moves with the body only, and does not slide in itself: a raised torch stays straight.
- Looking up shortens the head by 0.2 per radian, looking down by 0.42. Tried for looking up, at 15, 25 and 35 degrees: +0.42 (longer) is clearly too long from 25 degrees, +0.2 at 35, 0 still looks long on a large head, -0.4 is flat. The face slides up by 0.35 per radian, down by 0.42. Which of the two slides counts is decided by the way the face goes, which a leaning head moves too, so a head that trembles about level does not jump.
- The face slides up or down in the head by at most 0.2 of its height, however a nod and a lean add up. From a quarter on it folds over itself. Of 0.18, 0.2, 0.21, 0.22 and 0.23 the last folded the crown under a hat in the scanned poses, and 0.22 was close to it. A nod alone gets there at 27 degrees down and at 33 up.
- How strong each effect is was chosen by eye.

## Example

```ts
const warp = createFigureWarp({ sizeM: 1.7, layout, points, outlineAt });
const { isAway } = warp(channels, yawToViewer, (i, x, y) =>
  position.setXY(i, x, y),
);
```

## Tests

- `figure-warp.test.ts` - straight ahead nothing is bent; the back and its border; nod, looking up, tilt and rise; for every pose no fold, and the feet stay; a head that a voice stretches.
- `figure-grid.property.test.ts` - with a raised arm.
