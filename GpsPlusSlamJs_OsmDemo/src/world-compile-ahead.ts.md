# `world-compile-ahead.ts`

## Purpose

Builds the globe's shader programs before its first shown frame, so that no
frame of the switch to the globe waits on a compile and link (that wait held
single frames for seconds). A frame run through `frame` draws nothing: each
`render` becomes three's `compile` for the same scene and camera, onto the
target bound at that moment (the tone mapping of a program depends on it).

## Public API

- `createCompileAhead(renderer): CompileAhead`, for a renderer with `render`,
  `compile`, `properties` and `debug` (`CompileAheadRenderer`).
- `CompileAhead`:
  - `frame(draw)`: runs `draw` with the renderer's `render` and `compile`
    collecting the materials; both are put back afterwards, also after a throw.
  - `done()`: every material seen has a program the driver reports ready
    (`isReady()`: `COMPLETION_STATUS` under `KHR_parallel_shader_compile`,
    true at once without it).
  - `failure()`: the name and log of the first program that did not link
    (`firstUnlinkedProgram`), or null.
  - `seen()`: how many materials it saw.
  - `dispose()`: forgets them.

## Invariants & assumptions

- **Materials, not programs**, are tracked: a material gets a new program
  when it needs an update, and the old one would never report ready.
- The renderer's methods are instance properties in three r185: they are
  saved and put back, never deleted.
- Compile-only frames do not draw the one-shot passes they meet (the
  atmosphere's tables): the caller draws those again afterwards
  (`WorldGlobe.redrawTables`).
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
  nothing, with the renderer given back also after a throw; done only once
  every program seen is ready; follows a material to its current program;
  names a program that did not link; counts what it saw. A fake renderer.
- Its use in the switch: `world-trial.test.ts` ("the switch to the globe and
  back").

No test data required.
