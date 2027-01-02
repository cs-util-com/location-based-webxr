# viewer-stage.ts

## Purpose

The splat page's picture: one three.js scene with the splat layer and a sky with
a level horizon.

## Public API

- `createStage(host, { pixelRatio, onChange, onLost }) -> ViewerStage` - puts
  its canvas into `host`. Throws where WebGL 2 is missing.
  - `layer` - `src/splat-view/splat-layer.ts`, already in the scene.
  - `marks` - `set` and `show` of `src/splat-view/measurement-marks.ts`, already in the
    scene. The stage keeps them at their size on the screen and disposes them.
  - `graphics` - the graphics card's name as WebGL gives it.
  - `drawnSize()` - the picture's size in the pixels that are drawn, for the log.
  - `resize()`, `narrowFov()`, `halfView()` (the tangents of half the angles),
    `paint(colours)`, `draw(view)`, `dispose()`.
- `hasWebGl2(document)` - whether it would work, without keeping a context.
- `ViewerStage` is also what a test puts in its place.

## Invariants & assumptions

- **Nothing is drawn unless `draw` is called.** `onChange` says that a new
  picture is worth it; follow it in a later frame, never inside the call.
- After `onLost` the stage is of no more use: dispose it and make a new one
  (`splat-layer.ts.md`, "After a lost WebGL context").
- The camera turns in the order `YXZ` and never rolls.
- The camera sees 2000 m far: farther would make the depths of near things coarser.

## Example

```ts
const stage = createStage(host, { pixelRatio: 1.5, onChange: wake, onLost });
stage.resize();
stage.draw({ position: [0, 1.5, 0], yaw: 0, pitch: 0 });
```

## Tests

`playwright-tests/splat-open-saved.spec.js`: what stands ahead on a made-up walk is
ahead in the picture. WebGL is not there in the unit tests.
