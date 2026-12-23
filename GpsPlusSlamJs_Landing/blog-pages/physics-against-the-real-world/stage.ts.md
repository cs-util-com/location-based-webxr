# `stage.ts`

**Purpose:** drawing. One WebGL renderer serves all scenes; each picture is
copied into the scene's own canvas.

## Public API

- `startRenderer(onLost)`: **throws** without WebGL2. Call it before the first
  `draw`; without it `draw` does nothing.
- `RoomView({ capacity, behind? })`: a room of cubes with its camera and balls.
  - Cubes: `addCube`, `setGrid`, `showFirst`, `clearCubes`, `animate(dt)`.
  - Balls: `addBall`, `placeBall`, `removeBall`, `clearBalls`, `balls`.
  - Camera: `frame`, `shift`, `project`, `ray`, `eye`.
  - `draw(ctx, part?)`.

## Invariants & assumptions

- A `RoomView` can be made and asked for `ray` and `project` without a browser;
  tests use that.
- More than `capacity` cubes are ignored, and so is a cube that is on show.
- `frame` fits the asked area into any shape of canvas. Call `shift` after it.

## Example

```ts
const view = new RoomView({ capacity: 3200 });
view.frame({ at: [0, 0.8, 0], w: 4, h: 3, pitch: 0.4 }, w / h);
view.setGrid(grid);
view.draw(ctx);
```

## Tests

`scan-camera.test.ts` and `raw.test.ts` use its camera. Drawing itself is
checked on the page.
