# `three/ground-tint.ts`

## Purpose

Draws a `GroundTint` (`mesh/ground-tint.ts`) on a three.js ground material:
an sRGB RGBA8 texture with mipmaps over the build window and O2's fragment
patch, which multiplies the diffuse colour by the class colour and fades to
the neutral ground over the last `GROUND_TINT_FADE_M` (40 m) of the window.

## Public API

- `groundTintTexture(tint, anisotropy = 1) -> THREE.DataTexture` - one
  RGBA8 texel per class byte, `SRGBColorSpace`, linear-mipmap filtering,
  clamped. A class byte without a palette entry is the neutral ground.
  `RangeError` when `classes` does not match `width * height`.
- `applyGroundTint(material, tint, {fadeM?, enabled?, anisotropy?})
-> {setEnabled(on), dispose()}` - patches `onBeforeCompile` (chaining an
  existing hook) and `customProgramCacheKey` (`|ground-tint`), sets the
  material colour to white. `RangeError` for a negative or non-finite
  `fadeM`.

## Invariants & assumptions

- World xz is east and minus north (the render convention); the shader
  turns it back into ENU before sampling. Row 0 of the texture is south.
- **The material stays white in both states.** Off (`groundOn` 0) the patch
  multiplies by the neutral everywhere, which is the plain ground; a neutral
  material colour there would square it.
- The neutral is `tint.palette[0]`, converted by `THREE.Color` to linear;
  the texture is decoded from sRGB by the GPU, so both sides are linear.
- `dispose()` frees the texture and restores the material's own hook,
  cache key and colour: the very functions it found (called with the
  material as `this` while patched), so repeated rebuilds leave no chain of
  wrappers. Tested in `ground-tint.test.ts`.
- **One set of uniform objects per material**, reused by every
  application (a module `WeakMap`). three.js runs `onBeforeCompile` only when
  a material has no program for its cache key yet and keeps binding the
  uniforms of that compile, so a dispose-then-apply under the same key
  (every rebuild in the OSM demo) reuses the first program: fresh uniform
  objects per application left it sampling the first, freed texture and the
  ground went dark after every rebuild (found 2026-11-10 by the colour-scheme
  switch e2e). Only the latest application is live: an older handle's
  `setEnabled` and `dispose` do nothing to the material.
- **Water is marked** for a patch that fades the other classes: 0 in the RGBA
  texture's alpha (land 255, as in the globe's imagery), and by its class
  number in the looks mode. After `<map_fragment>` the fragment holds
  `groundPaint` (linear colour), `groundLand` (1 land, 0 water), `groundEdge`,
  `groundFade` and `groundOn`, and the define `GROUND_TINT` says so.
- **A missing three.js chunk throws at compile**, naming the patch and the
  chunk (`shader-anchor.ts`), so a renamed one never draws the ground
  untinted.
- Why RGBA8 and not an R8 index: the spike in `mesh/ground-tint.ts.md`.
- Field parcels need nothing here: a parcel tone or a boundary is one more
  palette entry (`GROUND_TINT_PALETTE_LENGTH`, 42), so the RGBA texture
  expands it like a class and the palette texture is 42 texels wide.
  Tested in `ground-tint.test.ts` ("a tint with field parcels").

- **The shore gives way to exact water.** On a tint with `hasShore`,
  `setShore({ fromM, toM })` draws the water's outermost texels as the land
  beside them up to `fromM` from the camera and as water from `toM` on;
  `setShore(undefined)`, as at first, as water everywhere. RangeError unless
  `0 <= fromM < toM`. Such a tint compiles its own program (`-shore` on the
  key); one without marks keeps its own to the letter. In the RGBA texture a
  shore texel has the land's colour with the water's alpha 0, so the choice
  needs no second texture. For a later patch such a program has the define
  `GROUND_FAR_WATER` and the value `groundFarWater`: 1 on the water beyond `toM`, 0 up to
  `fromM`, on land and while no shore is set. It falls to 0 over the last
  `GROUND_FAR_WATER_FADE_M` (1500 m) before the window's edge, where a mirrored bright sky
  would else end in a hard line.

## Tests

- `ground-tint.test.ts` - texel bytes and order, colour space and mipmaps,
  unknown class bytes, the size check, the water's mark in both modes, the patch on three.js's own standard shader and its uniforms, the error for each missing chunk, a
  chained hook, the cache key, the switch, `dispose`, the fade check; a later tint reaching the program
  compiled for an earlier one, and a stale handle being inert; the shore in both modes.

## Looks: class and palette textures

- `groundClassTexture(tint)`: the class raster as an R8 `DataTexture`, `NearestFilter` both ways, no mips (filtering would blend class indices), `unpackAlignment` 1 (odd widths). RangeError when the classes do not match the size.
- `groundPaletteTexture(tint)`: the MIXED palette, one row of linear RGBA float texels (`FloatType`, `NoColorSpace`), palette length wide, nearest, no mips, holding look 0's palette (decoded from sRGB by `THREE.Color`) until `setLookWeights` mixes. RangeError without look palettes, with more than 4, or with rows of different lengths.
- `applyGroundTint` on a tint with `lookPalettes` builds those two textures instead of the RGBA one and compiles a separate program (cache key `|ground-tint-looks`). Per fragment it filters BY HAND: the four class texels around the sample (clamped to the raster, as the fixed texture's clamp-to-edge wrap), each mapped through the mixed palette (an index past it reads as 0, the neutral), then mixed bilinearly. A class edge therefore blends colours, never indices.
- `AppliedGroundTint.setLookWeights(weights)`: one weight per look, each finite and >= 0, not normalised (the caller sums to 1); rewrites the palette row on the CPU as `sum(w_k * palette_k)` in linear light and marks it for upload (a few dozen texels, never the raster). RangeError for a wrong count or value, and on a tint without looks.
- `AppliedGroundTint.setNeutral(rgb)`: the fade-to neutral, sRGB 0xRRGGBB; works on both kinds of tint. RangeError for anything else.
- `dispose` frees whichever textures it built and nulls `groundTint`, `groundClasses` and `groundPalette`.
- **Magnified, it matches the fixed tint**: at a weight of 1 the hand filter gives what the fixed texture's linear filter gives, across a class edge too (within the rounding of a GPU sRGB decode against a CPU one, held at 3/255 by the browser check). **Minified it does not**: the class raster has no mips (a mip would average indices), and a renderer's anisotropy cannot apply to a hand-filtered sample, so far ground aliases where the fixed tint averages. Whether that shimmer shows on a phone is a field check.
- Why the palette is mixed on the CPU and not per fragment: one texel fetch per class sample instead of one per look, sixteen fetches for four looks against four, and no per-look uniforms (a phone stage has 256 uniform vectors).
- Tests: `ground-tint.test.ts` ("applyGroundTint with looks"); the compile, the edge and the frame equality in a real WebGL 2 context: `looks-programs.spec.js` in the OSM demo.

## Natural ground: the `natural` option

- `applyGroundTint(material, tint, { natural })` draws the classes as meadow,
  field, wood and rock (`natural-ground/`) in colours of their own. The tint's
  looks are left out then: natural ground has one palette.
- It defines `GROUND_NATURAL`. `groundPaint` is then natural ground past the
  raster too, as open land, so the plain neutral shows only with the tint off.
- Another program (`-natural` in the cache key). The caller holds and frees the
  `NaturalGround`; disposing of the tint frees its raster.
- Tests: `natural-ground/natural-ground.test.ts`.
