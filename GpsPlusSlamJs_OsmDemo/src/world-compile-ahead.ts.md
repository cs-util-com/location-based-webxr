# `world-compile-ahead.ts`

## Purpose

Builds the globe's shader programs before its first shown frame, so that no
frame of the switch to the globe waits on a compile and link (that wait held
single frames for seconds). In a frame run through `frame`, each `render`
becomes three's `compile` for the same scene and camera, onto the target
bound at that moment (the tone mapping of a program depends on it). One
kind of `render` is drawn as well: into a render target, with at least one
material, every program ready and none built by these frames. That is a
pass that compiled its own programs ahead (the live clouds' compose into its
own target, with `compileAndCheckPrograms`): its draw stalls nothing, and a
pass that draws only once would otherwise lose its draw. The globe's own
passes stay compiles, and a canvas draw is drawn again every frame anyway.

## Public API

- `createCompileAhead(renderer, { drawsReadyPasses? }): CompileAhead`, for a renderer with `render`,
  `compile`, `getRenderTarget`, `properties` and `debug`
  (`CompileAheadRenderer`). `drawsReadyPasses: false` draws nothing at all,
  for frames whose passes all draw again in the next real frame
  (`first-draw-compile.ts`).
- `CompileAhead`:
  - `frame(draw)`: runs `draw` with the renderer's `render` and `compile`
    collecting the materials; both are put back afterwards, also after a throw.
    The first error, of a compile or of `draw` itself, is thrown at the end.
  - `done()`: every material seen has a program the driver reports ready
    (`isReady()`: `COMPLETION_STATUS` under `KHR_parallel_shader_compile`,
    true at once without it).
  - `failure()`: the name and log of the first program that did not link
    (`firstUnlinkedProgram`), or null. Programs whose own pass answers for a
    failed link (`hasOwnProgramCheck`) are not among them, nor waited for:
    the live clouds keep the fixed map when their shader fails, and the globe
    must not go with them. The city's programs count, also after the shadow
    switch checked them.
  - `seen()`: how many materials it saw.
  - `dispose()`: forgets them.

## Invariants & assumptions

- **A scene's `overrideMaterial` is compiled as a render would use it** (the
  ambient occlusion's normal pass): three's `compile` reads only the
  objects' own materials. For the call, each visible object holds the
  override (or its own material where `allowOverride` is false) and a hidden
  one none; they are put back afterwards, also after a throw. Hidden ones are
  left out because the ambient occlusion hides lines and points for that pass:
  it never draws them with the override. Without an override three's own
  `compile` decides, which takes hidden objects too.
- **A material is ready when all its programs are**: on a plain and an
  instanced mesh it has two, and three names only the last as current.
- **Materials, not programs**, are tracked, and asked for the programs they
  have now: three adds a program when a material needs an update. The older
  ones stay with the material until it is disposed, and become ready too; a
  disposed material has none and is not waited for. One already seen is not
  waited for again when a later frame gives it another program.
- **A compile that throws does not stop `draw`**: the passes in it often put
  their target or override material back without a `finally`. The rest of
  `draw` still runs, then the first error is thrown.
- The renderer's methods are instance properties in three r185: they are
  saved and put back, never deleted.
- Compile-only frames do not draw the one-shot passes whose programs they
  build (the atmosphere's tables): the caller draws those again afterwards
  (`WorldGlobe.redrawTables`).
- A pass that compiles its own programs ahead (the live clouds' compose,
  with `compileAndCheckPrograms`) is not built twice: its programs exist and
  are ready, so its draw goes through. A program these frames built is never
  drawn by them, even once ready, so the first shown frame finds the same
  programs as without the draws.
- It does not call `getUniforms` until `failure()`, which is the call that
  blocks on a link.

## Examples

```ts
const ahead = createCompileAhead(renderer);
ahead.frame(() => globe.frame(distanceM, false));
if (ahead.done()) {
  const bad = ahead.failure();
  if (bad !== null) throw new Error(bad);
}
```

## Tests

- `world-compile-ahead.test.ts`: compiles what the frame draws and draws
  nothing new; draws a pass into a target whose programs its own compile
  built (not one these frames built, not a canvas draw, not an empty
  scene), with the renderer given back also after a throw; done only once
  every program seen is ready; follows a material to its current program;
  names a program that did not link; leaves out the program of a pass that
  checks itself; draws such a pass only once its program is ready; counts
  what it saw; compiles an override material for the objects drawn with it and
  waits for each of its programs; draws no pass when told not to; lets every
  pass put its state back when a compile throws, and throws the first error. A fake
  renderer.
- Its use in the switch: `world-trial.test.ts` ("the switch to the globe and
  back").

No test data required.
