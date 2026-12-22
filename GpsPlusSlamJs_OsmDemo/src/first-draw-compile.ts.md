# `first-draw-compile.ts`

## Purpose

Compiles the scene's shader programs before `BuildingView` draws its first
frame, and again before its first frame with a city. three asks for a
program's link the first time a frame uses it, and that call blocks the main
thread until the link is done. Here the compiles run in the browser's
graphics process while the page stays responsive, and the frame is drawn
once they are ready.

## Public API

- `createFirstDrawCompile({ renderer, scene, camera, prepare, released, timeoutMs? })`
  - `holds()`: asked at the start of every frame. Starts the compile when one
    is due, and returns true while the frame must not draw.
  - `cityArrived()`: a city with parts was put into the scene. The first call
    makes a second compile due; later calls do nothing.
  - `dispose()`: ends the hold without calling `released`.
- `prepare` runs before each compile: what the frame does to the materials
  before it renders (the haze patch).
- `released` is called once per hold, when the programs are ready or the
  time limit (15 s) has passed. The view asks for a frame there.

## Invariants & assumptions

- **A hold always ends.** A material disposed during the compile counts as
  ready: three's own `compileAsync` would throw in its timer on such a
  material and never resolve, and city parts are replaced while the page
  loads. A compile that throws holds nothing and logs a warning.
- **The compile sees the materials as the frame does.** three makes one
  program per variant of a shader. A patch applied between this compile and
  the render, or another render target, gives programs that no frame uses;
  the frame then links its own and waits as before.
- **Failures are not judged here.** A program that does not link is reported
  by three when the frame uses it, as without this module.
- A warm shader cache can have every program ready at once: then no frame is
  held.
- Only programs of the scene's own materials are covered. The sky's lookup
  tables and the environment bake (drawn in the view's constructor), the
  ambient occlusion's passes and the shadow maps' depth programs still link
  when they are first drawn.
- Materials that a later part brings for the first time (the forests, the
  ring's other layers) are not covered either.

## Tests

- `first-draw-compile.test.ts`: the hold, its ends (ready, time limit,
  disposed material, thrown compile, dispose) and the second compile.
- `first-draw-compile.property.test.ts`: every hold ends with one release and
  nothing happens after dispose, for random orders of events.
- `building-view-first-draw.test.ts`: the view's frame callback and `render`.
