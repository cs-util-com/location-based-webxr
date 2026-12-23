# `chain-shader-patch.ts`

## Purpose

Chains a shader patch onto a material's earlier compile hook and program
cache key, and inserts patch code after a three.js chunk anchor. The cloud
shadow, the atmosphere haze and the painted ground use it, so the subtle
part of chaining (keeping what the earlier key said) is written once. The
water surface, the OSM demo's cell materials and ground base, and the tour
viewer's framed print use `insertAfterAnchor` alone. The OSM package, which does not
depend on this one, holds a deliberate copy of it (`three/shader-anchor.ts`);
a change to one belongs in both, and
`tests/repo-config/shader-anchor-copies.test.js` compares them.

## Public API

- `chainShaderPatch(material, patch, keySuffix, options?)`: installs an
  `onBeforeCompile` that runs the earlier hook, then `patch`, and a
  `customProgramCacheKey` of the earlier key plus `|<keySuffix>`. Sets
  `needsUpdate`. Returns `{ hook, key }`, the two functions it installed.
  - The earlier key is the material's own `customProgramCacheKey` when it
    has one, else the earlier hook's text, taken at install.
  - `options.staleKey`: a key of the caller's own that describes a hook
    since replaced (the haze's self-heal). It is treated as absent.
- `insertAfterAnchor(source, anchor, code, where)`: `source` with `code`
  after the first `anchor`. Throws an Error
  `<where> has no "<anchor>" to patch after` when the anchor is missing.
- Types `ShaderPatch` and `ChainedShaderPatch`.

## Invariants & assumptions

- three.js's default key lives on the prototype and returns the TEXT of
  `onBeforeCompile`, read when the key is asked for. After a patch that
  text is the patch's wrapper for every material, so the earlier hook's
  text is taken at install; otherwise materials with and without an
  earlier hook would share one program.
- A hook chained on later by an installer that sets no key never reaches
  the key. Install keyless hooks first and keyed patches after them.
- `insertAfterAnchor` uses a function replacer, so `$&`, `$1` or `$$` in
  the inserted GLSL stay literal.
- A missing anchor throws at compile, so a three.js update that renames a
  chunk fails loudly instead of drawing unpatched.
- A throw inside `onBeforeCompile` aborts the whole `renderer.render` call
  (checked on three.js 0.185.1), in every frame again, so what is missing is
  not only the patched material but everything drawn after it, up to the whole
  frame.
- `patch` decides itself whether to skip (the cloud shadow and the haze
  return early when their marker is already in the source).

## Examples

```ts
chainShaderPatch(
  material,
  (shader) => {
    shader.fragmentShader = insertAfterAnchor(
      shader.fragmentShader,
      '#include <color_fragment>',
      MY_CODE,
      'my patch: the fragment shader'
    );
  },
  'my-patch'
);
```

## Tests

`chain-shader-patch.test.ts`: the order of hooks; the own key kept; the
earlier hook's text kept when the material has no key (a hooked and a plain
material differ); a stale key treated as absent; the returned functions and
the recompile; `$` patterns inserted literally; the error on a missing
anchor.
