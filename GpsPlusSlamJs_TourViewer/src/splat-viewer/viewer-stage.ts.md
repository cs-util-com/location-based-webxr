# viewer-stage.ts

## Purpose

The splat viewer's picture: one three.js scene with the splat layer, a sky with
a level horizon, and the walked line on the ground that shows when the view has
risen.

## Public API

- `createStage(host, { pixelRatio, onChange, onLost }) -> ViewerStage` - puts
  its canvas into `host`. Throws where WebGL 2 is missing.
  - `layer` - `src/splat-view/splat-layer.ts`, already in the scene.
  - `graphics` - the graphics card's name as WebGL gives it.
  - `drawnSize()` - the picture's size in the pixels that are drawn, for the log.
  - `resize()`, `narrowFov()`, `halfView()` (the tangents of half the angles),
    `paint(lines, colours)`, `above(points)`,
    `draw(view, lift, person)`, `dispose()`.
- `hasWebGl2(document)` - whether it would work, without keeping a context.
- `ViewerStage` is also what a test puts in its place.

## Invariants & assumptions

- **Nothing is drawn unless `draw` is called.** `onChange` says that a new
  picture is worth it; follow it in a later frame, never inside the call.
- After `onLost` the stage is of no more use: dispose it and make a new one
  (`splat-layer.ts.md`, "After a lost WebGL context").
- The camera turns in the order `YXZ` and never rolls.
- The line lies 1.2 m below where the camera went, near the ground for a phone
  at eye height.
- `above` puts the walk into the part of the picture the controls leave free
  (`view-from-above.ts`), once per size of the picture.
- **The camera sees 2000 m far on the walk**, and farther only while the view has
  risen over a walk too long for that: the depths of near things stay as fine as
  they are.

## Example

```ts
const stage = createStage(host, { pixelRatio: 1.5, onChange: wake, onLost });
stage.resize();
stage.draw({ position: [0, 1.5, 0], yaw: 0, pitch: 0 }, 0, [0, 1.5, 0]);
```

## Tests

`playwright-tests/splat-viewer.spec.js`: what stands ahead on a made-up walk is
ahead in the picture. WebGL is not there in the unit tests.
