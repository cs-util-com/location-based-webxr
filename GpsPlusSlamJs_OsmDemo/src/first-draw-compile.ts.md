# `first-draw-compile.ts`

## Purpose

Compiles the scene's shader programs before `BuildingView` draws its first
frame, and again before its first frame with a city. three asks for a
program's link the first time a frame uses it, and that call blocks the main
thread until the link is done. Here the compiles run in the browser's
graphics process while the page stays responsive, and the frame is drawn
once they are ready.

## Public API

- `createFirstDrawCompile({ renderer, scene, camera, prepare, compileMore?, released, timeoutMs? })`
  - `holds()`: asked at the start of every frame. Starts the compile when one
    is due, and returns true while the frame must not draw.
  - `cityArrived()`: a city with parts was put into the scene. The first call
    makes a second compile due; later calls do nothing.
  - `drawnOutside()`: the view draws the canvas outside a frame (the light
    dialog's measurement), which waits for the links in view itself. A
    running hold ends with its release, so that the next frame can restore
    the view. A compile that is due is dropped for the same reason: it would
    hold that very frame. Programs the draw did not need (hidden or culled
    objects) then link in the next frame, as they would without the hold.
  - `dispose()`: ends the hold without calling `released`.
- `prepare` runs before each compile: what the frame does to the materials
  before it renders (the haze patch).
- `compileMore` compiles what the frame draws besides the scene and returns the
  materials, which the hold then waits for too: the ambient occlusion's
  full-screen passes, over a second of links on a laptop. Asked at each
  compile, as the ambient occlusion can be switched on in between.
- `released` is called once per hold, when the programs are ready, the time
  limit (15 s) has passed or `drawnOutside` was called. The view asks for a
  frame there. The compile call itself counts against the limit; when it
  alone takes that long, nothing is held.

## Invariants & assumptions

- **A hold always ends.** A material disposed during the compile counts as
  ready: three's own `compileAsync` would throw in its timer on such a
  material and never resolve, and city parts are replaced while the page
  loads. A compile that throws holds nothing and logs a warning.
- **The compile sees the materials as the frame does.** three makes one
  program per variant of a shader. A patch applied between this compile and
  the render, or another render target, gives programs that no frame uses;
  the frame then links its own and waits as before.
- **The globe's compile-ahead (`world-compile-ahead.ts`) runs inside a
  drawn frame**, where it swaps the renderer's `render` and `compile` for
  one synchronous call. A held frame never gets that far, so this compile
  always reaches the renderer's own `compile`.
- **Failures are not judged here.** A program that does not link is reported
  by three when the frame uses it, as without this module.
- A warm shader cache can have every program ready at once: then no frame is
  held.
- Only the scene's own materials and what `compileMore` compiles are covered.
  The sky's lookup tables and the environment bake (drawn in the view's
  constructor), the ambient occlusion's normal and depth pass and the shadow
  maps' depth programs still link when they are first drawn.
- Materials that a later part brings for the first time (the forests, the
  ring's other layers) are not covered either.
- **A linked program is not free at its first draw.** The driver may finish it
  there, and three's log query waits for that. With the ambient occlusion in the
  hold, the first frame on a laptop took about half a second instead of more
  than a second.

## Tests

- `first-draw-compile.test.ts`: the hold, its ends (ready, time limit,
  disposed material, thrown compile, draw outside a frame, dispose), the second compile and the
  wait for what `compileMore` compiles.
- `first-draw-compile.property.test.ts`: every hold ends with one release and
  nothing happens after dispose, and no frame is held after a draw outside a
  frame until a new city, for random orders of events.
- `building-view-first-draw.test.ts`: the view's frame callback, `render`,
  `measureLight` and `clearScene`.
