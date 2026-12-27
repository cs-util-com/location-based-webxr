# stage-show.ts

## Purpose

What stands on the stage: the figures of a frame, the stage's edge, and the mark on which the person's own figure will stand.

## Public API

- `createStageShow(makeFigure, colours) -> StageShow` - `colours` are the `stage` and the `mark` of `stage-colours.ts`.
  - `object` - to be put on the stage.
  - `prepare(actors)` - makes their figures ahead of time.
  - `frame(figures, dt, viewer, frontId?)` - shows these and no others; the figure of `frontId` is seen over the others.
  - `showEdge(isShown)` - whether the edge of the stage is seen.
  - `haunt(ghosts, viewer)` - shows these pale figures and no others. The same actor may stand there several times.
  - `jump()` - the next frame is another moment of the scene.

## Invariants & assumptions

- One figure for each actor, made once and kept. The pale ones are kept too, as many as were ever needed at a time.
- During the count the person's own figure is shown where it will stand. Within 0.3 m of the phone its picture is hidden, since it would fill the screen; the mark below it shows the place, on the surface that the figure stands on.

## Example

```ts
const show = createStageShow(device.createFigure, colours);
stage.content.add(show.object);
show.frame([figure], dt, phonePosition);
```

## Tests

- `stage-show.test.ts` - figures made only once, who is seen, who is in front, a jump, one's own figure near and far, pale ones, the colours of the rings.
