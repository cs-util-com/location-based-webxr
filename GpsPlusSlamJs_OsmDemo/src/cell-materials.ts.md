# `cell-materials.ts`

## Purpose

Builds the affordance grid's two materials — the lit, emissive-patched face
material and the outline material — in a module a test can reach.

## Why it is not in `building-view.ts`

It was, until the r508 review. Both materials were constructed inline inside
`drawCells`, whose only entry point needs a `WebGLRenderer`, so **nothing could
assert anything about them**.

That became a real gap when AR milestone 2 added
`ar-content-materials.test.ts`, which asserts the AR content set stays visible
once the environment map is gone. `SceneContent`'s three members are the
mesh-layer group, `cellMesh` and `cellOutlines`; the guard could only walk the
first. So it covered the layers and skipped the grid — including the **one
material in the AR set carrying an `onBeforeCompile` patch**, which
`installCellEmissive` names as the surface that took the entire scene off screen
for ten work items.

The stand-in was worse than nothing: a test named "the cell grid fades with the
rest of the scene" that actually asserted `CELL_PRESETS.find(…).fog === true` —
a fact about the preset table. Hard-coding `fog: false` in the material would
have broken the behaviour that test named and left it green.

**Nothing about the look changed in the move.** Every value, and every comment
explaining one, came across as-is.

## Public API

- `cellFaceMaterial(preset): MeshStandardMaterial` — the grid's face material
  for a preset. Already patched by `installCellEmissive`.
- `cellOutlineMaterial(): LineBasicMaterial` — the outline material. Takes no
  preset: the outline treatment is a per-cell decision carried in the vertex
  colours (DEC-R3-21), not a look axis.

## Invariants & assumptions

- **A NEW material per call, and one call per view.** `BuildingView` makes both
  once, holds them over every publish and frees them with itself. A fresh one
  per publish would link the grid's shader programs again each time (three.js
  deletes a program with its last material). A module constant would be freed
  by the first view that goes, and the next one would link its programs again.
- **`metalness: 0`, and AR depends on it.** The AR scene has no environment map
  by design, and a metallic material has no diffuse term — it would compile,
  draw, and be black. `ar-content-materials.test.ts` pins this for every preset,
  not just the default, because presets are reachable by hotkey.
- **`fog` comes from the preset and is an axis, not a constant.** The "prototype" preset sets it false.
  - Safe today in both modes: the grid covers a ~326 m disc, desktop haze starts
    at 1584 m and AR's at 400 m, so the flag is a no-op.
  - **It stops being one when the heat radius widens**, and in AR the
    consequence is worse than on desktop — fog there ends exactly at the far
    plane, so a material that opts out does not fade, it clips, as a hard edge
    in mid-air. The guard therefore pins the DEFAULT preset's material as
    fogged, and pins that every preset's flag actually reaches its material.
- **`transparent` only when opacity demands it.** A fully opaque preset that
  still declared `transparent: true` would keep paying the transparent render
  pass — no depth write, no early-z, sorted every frame — for nothing.
- **`onBeforeCompile` needs `needsUpdate`.** Harmless on a fresh material,
  correct if one is ever reused; three caches by program, and a compile hook set
  after a program exists never reaches the GPU otherwise.
- **A missing three.js chunk throws at compile**, naming it, so a renamed one
  never draws the grid without its glow.

## Examples

```ts
// Once per view:
const cellFaces = cellFaceMaterial(preset);
const cellLines = cellOutlineMaterial();
// Per publish:
const cellMesh = new THREE.Mesh(geometry, cellFaces);
const cellOutlines = new THREE.LineSegments(outlineGeometry, cellLines);
```

Changing the preset does not go through here: `BuildingView.setCellPreset`
mutates the held material in place, also while no grid is drawn.

## Tests

`ar-content-materials.test.ts` — metalness, `envMap` and the fog-axis link, over
every preset. `cell-presets.test.ts` covers the preset table itself.
`cell-materials.test.ts` runs the patch on three.js's own standard shader: where
its code lands, and the error for each missing chunk. The e2e that counts cell
pixels catches GLSL that does not compile, which draws nothing and throws
nothing.
