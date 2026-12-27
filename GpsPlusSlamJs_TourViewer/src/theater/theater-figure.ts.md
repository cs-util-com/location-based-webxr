# theater-figure.ts

## Purpose

One figure on the stage: its picture on a bent grid, its shadow, and its movement from frame to frame.

## Public API

- `createTheaterFigure(sheet, size) -> TheaterFigure`
  - `object` - to be put on the stage; `object.visible` shows it.
  - `update(placed, dt, mouth, viewer)` - every frame: where it stands and looks, its mouth, and from where it is seen.
  - `jump()` - the next frame is another moment: nothing swings over from this one.
  - `takeFront(isInFront)` - it is seen over every other figure, also over one that stands nearer or in the same place.
  - `showPicture(isShown)` - the picture alone; the shadow stays.
  - `ghost() -> { object, stand(placed, viewer) }` - the same figure, pale and without a shadow, to stand at another moment. It uses the pictures of this one, so that making it is cheap.
- Throws when the browser gives no canvas.

## Invariants & assumptions

- Making one takes a moment, as its pictures are copied for the back and sent to the graphics chip. It is made before it is needed.
- The picture turns about the vertical axis to the viewer. Where the figure itself looks is drawn into it by `figure-warp.ts`.
- What rises beside the head stays with the body (`head-cut.ts`, `figure-grid.ts`). The three pictures of the mouth share one grid.
- `placed.size` makes all of it larger about its feet, the shadow too.
- A pixel is either there or not, so figures need no order of drawing. One that took the front is drawn last, without a look at the depth of the others.

## Example

```ts
const figure = createTheaterFigure(paintKingSheet(), size);
stage.add(figure.object);
figure.update(placed, dt, "talk-a", viewer);
```

## Tests

- `theater-figure.test.ts` - its height, its place, its size, facing the viewer, mouth and back, a rise off the ground, a jump, the front, the shadow alone, the pale one.
