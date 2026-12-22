# `three/shader-anchor.ts`

## Purpose

Inserts a material's patch code after a three.js chunk anchor. The ground
tint, the colour looks and the forest's near crowns use it, so a chunk that a
three.js update renames fails at compile instead of drawing unpatched.

## Public API

- `insertAfterAnchor(source, anchor, code, where)`: `source` with `code`
  directly after the first `anchor` (no line break is added: the code starts
  with its own). Throws an Error
  `<where> has no "<anchor>" to patch after` when the anchor is missing.

## Invariants & assumptions

- **A deliberate copy** of the app framework's `insertAfterAnchor`
  (`utils/chain-shader-patch.ts`): this package does not depend on the
  framework. A change to one belongs in both;
  `tests/repo-config/shader-anchor-copies.test.js` compares them.
- A function replacer puts the code in as written: `$&`, `$1` or `$$` in GLSL
  are not expanded.
- Internal to the package, not exported from it.

## Examples

```ts
shader.fragmentShader = insertAfterAnchor(
  shader.fragmentShader,
  "#include <color_fragment>",
  "\ndiffuseColor.rgb *= 0.5;",
  "my patch: the fragment shader",
);
```

## Tests

`shader-anchor.test.ts`: the first anchor only, `$` patterns as written, and
the error on a missing anchor. The tests of the materials that use it remove
each anchor from three.js's own shader and expect the error.
