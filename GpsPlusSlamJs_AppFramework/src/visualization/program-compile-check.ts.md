# program-compile-check.ts

## Purpose

Compiles a scene's programs ahead of the next render (`renderer.compileAsync`)
and tells the caller whether every program the scene's materials now use
linked. A switch that changes the program key (a shadow tier, a light
count) holds its in-progress state over this call and reverts on a
failure. The revert itself stays with the caller (the helper does not know
what "the state before" is), so the helper stays generic.

## Public API

- `compileAndCheckPrograms(renderer, scene, camera, { timeoutMs?,
ownsFailure? }) -> Promise<string | null>`: `null` when every current program linked;
  otherwise a message naming the first program that did not link (with
  its program log), a shader error reported during the compile, a compile
  that threw, or a compile that did not finish within `timeoutMs`. Never
  rejects.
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
- `ownsFailure` (off by default): the caller is the only one to draw these
  materials and has its own way out when they do not link (the globe's live
  clouds keep the fixed map). A check of a scene that others draw too (the
  demo's shadow switch checks the whole city) leaves it off.
- `hasOwnProgramCheck(material) -> boolean`: whether a call with
  `ownsFailure` has checked, or is checking, this material. A caller that
  collects materials to judge them itself (the demo's globe switch) leaves
  these out, as one failure must not be answered twice.
- `CheckedRenderer`: the parts of a `WebGLRenderer` it reads (`debug`,
  `properties`, `compileAsync`), so unit tests pass a fake. The program it
  finds through `properties` needs `name`, `diagnostics` and `getUniforms`
  (a module-private `CheckedProgram`).

## Invariants and defensive measures

- **A failure is never a rejected promise in three r185**: `compileAsync`
  resolves for a program that failed to link (`isReady()` is true for it).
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
linked or a material has none, and leaves the debug settings as found;
`hasOwnProgramCheck` is true for a scene's material from before a compile
with `ownsFailure` starts, and false after a check without it.
`program-compile-check.property.test.ts`: for any mix of linked and
unlinked programs, shader errors and starting `checkShaderErrors`, the
verdict is `null` exactly when nothing failed and the debug settings come
back.
