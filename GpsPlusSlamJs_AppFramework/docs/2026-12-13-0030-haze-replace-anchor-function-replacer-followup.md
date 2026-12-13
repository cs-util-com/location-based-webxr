# Follow-up: the haze's anchor replacement uses a string replacement

## Context

`src/visualization/atmosphere/atmosphere-haze.ts` replaces three.js chunk
anchors with `source.replace(anchor, replacement)`, where `replacement` is a
string. A string replacement expands `$&`, `$1`, `$$` and `` $` ``. The
haze's GLSL contains none of them today, so nothing is drawn wrong.

The painted ground and the cloud shadow insert through the shared
`insertAfterAnchor` (`src/utils/chain-shader-patch.ts`) or a function
replacer, which keeps such patterns literal.

## Why not now

The haze replaces anchors (its replacement text re-emits the anchor where it
needs it) rather than inserting after them, so `insertAfterAnchor` does not
fit as is, and its replacement texts are module constants a test cannot
inject a `$` pattern into.

The OSM package's forest renderer
(`GpsPlusSlamJs_Osm/src/three/forest-renderer.ts`, `insertAfter`) has its own
string-replacement insert with the same exposure.

## Proposed change

- Change `replaceAnchor` to `source.replace(anchor, () => replacement)`.
- Cover it with a test that compiles a haze whose replacement holds `$&`,
  for example by exporting `replaceAnchor` or by moving a shared
  `replaceAnchorText` next to `insertAfterAnchor`.
