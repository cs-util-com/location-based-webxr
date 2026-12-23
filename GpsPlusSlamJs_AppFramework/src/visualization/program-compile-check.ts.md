# program-compile-check.ts

## Purpose

Compiles a scene's programs ahead of the next render (`renderer.compile`, then
a wait that ends when the WebGL context is lost) and tells the caller whether every program the scene's materials now use
linked. A switch that changes the program key (a shadow tier, a light
count) holds its in-progress state over this call and reverts on a
failure. The revert itself stays with the caller (the helper does not know
what "the state before" is), so the helper stays generic.

## Public API

- `compileAndCheckPrograms(renderer, scene, camera, { timeoutMs? }) ->
Promise<string | null>`: `null` when every current program linked;
  otherwise a message naming the first program that did not link (with
  its program log), a shader error reported during the compile, a compile
  that threw, a WebGL context lost since the call or before it, or a compile
  that did not finish within `timeoutMs`. `renderer.compile` runs before the
  call returns. Never rejects.
- The default `timeoutMs` (`COMPILE_TIMEOUT_MS`, module-private): 15 000 ms. The slowest compile
  measured for a city tier switch was about 1.9 s (desktop, without
  `compileAsync`); a phone may be several times slower. 15 s leaves that
  room, while a compile that never resolves still gives the caller's held
  frames back. A value under the phone's real compile time would revert a
  switch that would have worked.
- `firstUnlinkedProgram(renderer, materials) -> string | null`: the same
  link check for a caller that compiled its own way (the demo's globe
  switch compiles a frame at a time): the first program the given
  materials use now that did not link, as the same message, or `null`.
  It turns `debug.checkShaderErrors` on for the forced first use and puts
  it back as found; a program still compiling blocks until it is done,
  so a caller asks only once its programs report ready.
  `compileAndCheckPrograms` uses it for the scene's materials.
- `compileWatchingContext(renderer, scene, camera) -> Promise<void>`:
  three's `compileAsync` with the context watched: the wait inside
  `compileAndCheckPrograms`, and for a caller that needs no link check. Calls `renderer.compile` before it returns, then asks
  each material's program every 10 ms whether it is ready. Rejects when the
  context is lost (before the call, or at any time since it), when a program
  is gone (its material was disposed), or when the compile throws. It has no
  time limit of its own.
- `WatchedRenderer`: the parts of a `WebGLRenderer` that wait reads
  (`compile`, `properties`, `extensions`, `domElement`, `getContext`).
- `CheckedRenderer`: the parts of a `WebGLRenderer` the check reads
  (`WatchedRenderer` and `debug`), so unit tests pass a fake. The program it
  finds through `properties` needs `isReady`, `name`, `diagnostics` and
  `getUniforms`.

## Invariants and defensive measures

- **A failed link never shows in the wait** (three r185): `isReady()` is
  true for a program that failed to link, so the wait resolves.
  So the check sets `debug.checkShaderErrors` and its own
  `debug.onShaderError` for the compile, and afterwards calls each current
  program's `getUniforms()`, which runs three's link check on the first use
  (only while `checkShaderErrors` is on) and fills `diagnostics`; a program
  with `diagnostics.runnable === false` is the failure.
- **Only the programs the materials use now count**
  (`renderer.properties.get(material).currentProgram`, for every material
  under `scene`, as `compile` walks them). three keeps a material's older
  programs, a failed one included, until the material is disposed, so
  `renderer.info.programs` would still name a tier the scene has left:
  leaving a failed tier would read as a failure and the caller would
  revert into it. A retry of a failed tier gets the same cached program
  back, whose diagnostics from its first use still fail it.
- **The renderer's debug settings are restored** in every path, the
  timeout included (the page's own error log stays as it was).
- **Checks on one renderer may overlap** (the map demo's renderer serves
  the globe's live clouds and the city's shadow switch): a module-private
  `WeakMap` keyed by the renderer's `debug` object counts the running
  checks. The first saves `checkShaderErrors` and `onShaderError` and puts
  in one handler that marks every running check; the last to end puts the
  saved settings back. Each check saving and restoring on its own would
  undo the other: the first to end would turn the check off under the
  second, and the second would restore the first's settings (the check
  left on, a stale handler). A shader error while checks overlap fails all
  of them, since three does not say which program it came from.
- **A lost context is a failure of the wait, never a success.** three's own
  poll (0.185.1) reads `properties.get(material).currentProgram.isReady()`
  with no guard. A context lost and restored between two checks replaces
  three's properties table, so that poll throws a `TypeError` in a timer,
  outside any catch, and its promise never settles. While the context stays
  lost it resolves as if the compile had worked: "when the context is lost,
  completion status queries must return true unconditionally"
  ([KHR_parallel_shader_compile](https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/)).
  So `compileWatchingContext` asks about the context before the programs, in
  two ways: `isContextLost()`, since a check can run after the loss and
  before its event, and since a context lost before the call fires none; and
  the `webglcontextlost` event, since a restore hides an earlier loss from
  `isContextLost()`.
- **The first check** comes at once with `KHR_parallel_shader_compile`, and
  after one 10 ms step without it, as in three: without the extension
  `isReady()` is true from the start, so a check at once would settle before
  the driver had any time.
- The canvas listener is removed in every path.
- **A loss ends `compileAndCheckPrograms` within one 10 ms step**, for every
  caller: it never uses the renderer's own `compileAsync`. A caller that holds
  frames over the check (the map demo's shadow switch) gets them back then,
  not at `timeoutMs`.
- **After `timeoutMs` the wait's poll goes on** until the programs are ready
  or gone, or the context is lost; its outcome is then ignored.
- A scene with no drawable material, or a material without a program, has
  nothing that failed.

## Example

```ts
const failure = await compileAndCheckPrograms(renderer, scene, camera);
if (failure !== null) revert(failure);
```

## Tests

`program-compile-check.test.ts` (real three objects, a fake renderer and
fake programs that report a failure only while `checkShaderErrors` is on,
as three's do): a clean compile is `null` and every program was used once;
an unlinked program is named with its log although the renderer started
with the check off; a failed program the materials no longer use is
ignored, while a retry that gets it back fails; `onShaderError` during the
compile fails it; the debug settings come back after a failure, a compile
that threw and a timeout; overlapping checks on one renderer keep the check
on until the last ends, a shader error during the overlap fails each, and
the settings come back once; a compile that never finishes fails after
`timeoutMs`; no drawable material is no failure; `firstUnlinkedProgram`
names the unlinked program of the given materials, is `null` when all
linked or a material has none, and leaves the debug settings as found.
`program-compile-wait.test.ts` (`compileWatchingContext`, fake timers, a
renderer whose programs report ready while the context is lost): a loss
swept over 0, 5, 10 and 25 ms, one whose event has not come yet, a loss and
restore between two checks with and without the extension, a context lost
before the call (no compile, no check), the first check with and without the
extension, a disposed material, a compile that throws, and no listener or
timer left. For `compileAndCheckPrograms` on the same renderer, whose own
`compileAsync` is three's unguarded one: a loss and restore swept from 0 to
14 980 ms with the extension and from 0 to 9 ms without fails it within 10 ms,
with the debug settings back and no timer left, and so does a loss that stays.
`program-compile-check.property.test.ts`: for any mix of linked and
unlinked programs, shader errors and starting `checkShaderErrors`, the
verdict is `null` exactly when nothing failed and the debug settings come
back.
