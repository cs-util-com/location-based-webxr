# theater-figure.ts

## Purpose

One figure on the stage: its picture on a bent grid, its shadow, and its movement from frame to frame.

## Public API

- `createTheaterFigure(sheet, size) -> TheaterFigure` - `sheet` has the three pictures of a mouth, or only the one at rest, and a back where one was drawn.
  - `object` - to be put on the stage; `object.visible` shows it.
  - `update(placed, dt, mouth, viewer, talk?)` - every frame: where it stands and looks, its mouth, and from where it is seen. `talk` is what the voice does to it (`talk-motion.ts`); one with mouths does not hear it, it opens them.
  - `jump()` - the next frame is another moment: nothing swings over from this one.
  - `takeFront(isInFront)` - it is seen over every other figure, also over one that stands nearer or in the same place.
  - `showPicture(isShown)` - the picture alone; the shadow stays.
  - `ghost() -> { object, stand(placed, viewer) }` - the same figure, pale and without a shadow, to stand at another moment. It uses the pictures of this one, so that making it is cheap. It has a `dispose()` of its own.
  - `dispose()` - lets go of its pictures and of what it is drawn with. Neither it nor a ghost of it is shown after that.
- Throws when the browser gives no canvas.

## Invariants & assumptions

- Making one takes a moment, as its pictures are copied for the back and sent to the graphics chip. It is made before it is needed.
- The picture turns about the vertical axis to the viewer. Where the figure itself looks is drawn into it by `figure-warp.ts`.
- **A drawn back is seen as it was drawn.** From behind the warp mirrors the grid, for the outline of a front is the other way round then. So the back is laid on the grid mirrored, and mirrored again it is right. Without a drawn one the front is painted over, which has to be mirrored.
- **The head and the neck of the back are those of the front,** mirrored with the grid. It is the same figure in the same pose on the same line, and a neck is found worse from behind, where long hair or a hood hangs over it: one that is found elsewhere would let the head jump at the moment the figure turns round.
- The cut beside the head goes past what the back has there, too. Where that leaves no way, as for a back with its weapon in the wrong hand, it is that of the front alone.
- What rises beside the head stays with the body (`head-cut.ts`, `figure-grid.ts`). The pictures of the mouth share one grid.
- `placed.size` makes all of it larger about its feet, the shadow too.
- **A figure that was led is where its feet are, also in the air**, and its shadow is on the surface below it (`placed.led`), at its feet while it still climbs. Its squash lowers the head and lets it look down (`seenHead`), and so it does with the pale one.
- **The edge is soft:** a pixel blends with what is behind it, down to 2 % of its picture, so hair stays fine before the camera picture. Figures are drawn from the farthest to the nearest, each writes its depth, and all shadows come first. As every picture faces the viewer, two of them cross only where two figures stand in one place.
- One that took the front is drawn last, without a look at the depth of the others.

## Example

```ts
const figure = createTheaterFigure(paintKingSheet(), size);
stage.add(figure.object);
figure.update(placed, dt, "talk-a", viewer);
```

## Tests

- `theater-figure.test.ts` - its height, its place, its size, facing the viewer, mouth and back, a rise off the ground, a jump, the front, the shadow alone, the pale one, a figure without mouths, a drawn back the same way round, and that nothing stays on the graphics chip.
