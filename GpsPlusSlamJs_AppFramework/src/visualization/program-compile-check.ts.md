# program-compile-check.ts

## Purpose

Compiles a scene's programs ahead of the next render (`renderer.compileAsync`)
and tells the caller whether every program linked. A switch that changes
the program key (a shadow tier, a light count) holds its in-progress state
over this call and reverts on a failure.

## Public API

- `compileAndCheckPrograms(renderer, scene, camera) -> Promise<string | null>`:
  `null` when every program linked; otherwise a message naming the first
  program that did not link (with its program log), a shader error reported
  during the compile, or a compile that threw. Never rejects.
- `CheckedRenderer`: the part of a `WebGLRenderer` it reads (`debug`,
  `info.programs`, `compileAsync`), so unit tests pass a fake.

## Invariants and defensive measures

- **A failure is never a rejected promise in three r185**: `compileAsync`
  resolves for a program that failed to link (`isReady()` is true for it).
  So the check sets `debug.checkShaderErrors` and its own
  `debug.onShaderError` for the compile, and afterwards calls each
  program's `getUniforms()`, which runs three's link check on the first use
  and fills `diagnostics`; a program with `diagnostics.runnable === false`
  is the failure.
- **The renderer's debug settings are restored** in every path (the page's
  own error log stays as it was).
- A renderer with no program list (`info.programs === null`) has nothing
  that failed.

## Example

```ts
const failure = await compileAndCheckPrograms(renderer, scene, camera);
if (failure !== null) revert(failure);
```

## Tests

`program-compile-check.test.ts` (a fake renderer): a clean compile is
`null` and every program was used once; an unlinked program is named with
its log; `onShaderError` during the compile fails it; the debug settings
come back after a failure and after a compile that threw; no program list
is no failure.
