# `first-draw-compile.ts`

## Purpose

Compiles the scene's shader programs before `BuildingView` draws its first
frame, again before its first frame with a city and before its first with a
forest. three asks for a
program's link the first time a frame uses it, and that call blocks the main
thread until the link is done. Here the compiles run in the browser's
graphics process while the page stays responsive, and the frame is drawn
once they are ready.

## Public API

- `createFirstDrawCompile({ renderer, draw, released, timeoutMs? })`
  - `holds()`: asked at the start of every frame. Starts the compile when one
    is due, and returns true while the frame must not draw.
  - `arrived("city" | "forests")`: a city with parts, or a forest tile with
    trees, was put into the scene. The first call of each kind makes one more
    compile due, also while a hold runs (the frame after that hold is then
    held again); later calls do nothing.
  - `drawnOutside()`: the view draws the canvas outside a frame (the light
    dialog's measurement), which waits for the links in view itself. A
    running hold ends with its release, so that the next frame can restore
    the view. A compile that is due is dropped for the same reason: it would
    hold that very frame. Programs the draw did not need (hidden or culled
    objects) then link in the next frame, as they would without the hold.
  - `dispose()`: ends the hold without calling `released`.
- `draw` runs once per compile, through `world-compile-ahead.ts`: every draw
  in it becomes a compile. It is the frame's own drawing: the sky's tables and
  the environment bake while they were never drawn, the haze patch, the
  scene, the ambient occlusion. It gives the forests
  the eye first, because they make their meshes then.
- `compileOnly(renderer, draw)`: runs `draw` with every draw in it turned
  into a compile, waits for nothing and returns what `draw` returns. The view
  uses it for every change of the sky before its first draw.
- `compileUntilReady(renderer, scene, camera)`: three's `compileAsync`, except
  that a material disposed meanwhile counts as ready, and that the scene is
  compiled again after each wait until every program is ready at once (a part
  that came instead brings its own, a new light gives a known material another
  one). Rejects when a compile
  throws or takes longer than 15 s. The switch of the building shadows waits
  with it.
- `released` is called once per hold, when the programs are ready, the time
  limit (15 s) has passed or `drawnOutside` was called. The view asks for a
  frame there. The compile call itself counts against the limit; when it
  alone takes that long, nothing is held.

## Invariants & assumptions

- **A hold always ends.** A material disposed during the compile counts as
  ready: three's own `compileAsync` would throw in its timer on such a
  material and never resolve, and city parts are replaced while the page
  loads. A compile that throws holds nothing and logs a warning; the rest of
  `draw` still runs, so that its passes put their state back.
- **The compile sees the materials as the frame does.** three makes one
  program per variant of a shader. A patch applied between this compile and
  the render, or another render target, gives programs that no frame uses;
  the frame then links its own and waits as before.
- **The globe's own compile-ahead runs inside a drawn frame**, where it
  swaps the renderer's `render` and `compile` for one synchronous call. A
  held frame never gets that far, so the two never nest.
- **Nothing is drawn by a compile**, not even a pass whose programs are
  ready: every pass of `draw` draws again in the frame after the hold.
- **Failures are not judged here.** A program that does not link is reported
  by three when the frame uses it, as without this module.
- A warm shader cache can have every program ready at once: then no frame is
  held.
- The scene's own materials, the ambient occlusion's passes, the sky's
  lookup tables and the environment bake are covered. The shadow maps' depth
  programs still link when they are first drawn.
- Materials that a later part brings for the first time (the ring's other
  layers) are not covered either. Neither is a forest's second program when
  the first tile is so far away that it draws stand-ins only.
- **A linked program is not free at its first draw.** The driver may finish it
  there, and three's log query waits for that. With the ambient occlusion in the
  hold, the first frame on a laptop took about half a second instead of more
  than a second.

## Tests

- `first-draw-compile.test.ts`: the hold, its ends (ready, time limit,
  disposed material, thrown compile, draw outside a frame, dispose), the
  compiles for the first city and the first forest, the wait for what the frame
  draws besides the scene, and `compileOnly`; that neither draws a pass whose
  programs are ready; `compileUntilReady`'s time limit, its thrown compile and
  the other program of a known material.
- `first-draw-compile.property.test.ts`: every hold ends with one release and
  nothing happens after dispose, and no frame is held after a draw outside a
  frame until a new city, for random orders of events.
- `building-view-city-shadows.test.ts`: `compileUntilReady`, with a part
  replaced during the compile, and the part that came instead failing.
- `building-view-first-draw.test.ts`: the view's frame callback, `render`,
  `measureLight` and `clearScene`.
