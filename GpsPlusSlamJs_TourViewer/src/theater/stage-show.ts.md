# stage-show.ts

## Purpose

What stands on the stage: the figures of a frame, the stage's edge, and the mark on which the person's own figure will stand.

## Public API

- `createStageShow(makeFigure, colours) -> StageShow` - `colours` are the `stage` and the `mark` of `stage-colours.ts`.
  - `object` - to be put on the stage.
  - `prepare(actors)` - makes their figures ahead of time, and lets go of those of all others.
  - `frame(figures, dt, viewer, frontId?)` - shows these and no others, without those whose picture is not read yet; the figure of `frontId` is seen over the others.
  - `showEdge(isShown)` - whether the edge of the stage is seen.
  - `haunt(ghosts, viewer)` - shows these pale figures and no others. The same actor may stand there several times.
  - `jump()` - the next frame is another moment of the scene.
- `DrawnAs` - `{ libraryId, own? }`. `own` is how somebody looks whom this page does not paint (`own-looks.ts`), or `"reading"`.

## Invariants & assumptions

- One figure for each actor, made once and kept as long as its look is the same object. The pale ones are kept too, as many as were ever needed at a time. With another look all of them are made anew, and what the old ones held of the graphics card is given back.
- The mark of the person's own figure is seen also while its picture is read.
- During the count the person's own figure is shown where it will stand. Within 0.3 m of the phone its picture is hidden, since it would fill the screen; the mark below it shows the place, on the surface that the figure stands on. One that is led is always seen: it is before the phone, also when that looks steeply down on it.

## Example

```ts
const show = createStageShow(device.createFigure, colours);
stage.content.add(show.object);
show.frame([figure], dt, phonePosition);
```

## Tests

- `stage-show.test.ts` - figures made only once, who is seen, who is in front, a jump, one's own figure near and far, pale ones, another look, one whose picture is read, the colours of the rings.
