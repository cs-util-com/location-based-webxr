# `mesh/barrier-colours.ts`

## Purpose

The colour of a drawn barrier (wall, city wall, retaining wall, fence,
hedge): a muted palette per kind, overridden by a tagged material except on
a hedge. A tagged `colour` that parses is mixed in at half, so a tagged red
fence reads red without shouting, when the colour scheme's
`honourColourTags` and `honourBarrierTags` are both on (the default).

Barriers have no toggle and ride in the building chunks, so the AR shell and
the colour-space conversion apply to them as to buildings.

## Public API

- `barrierColour(tags): Rgb` - packed sRGB `0xrrggbb`.
- `BARRIER_KIND_RGB` - `Map<BarrierKind, Rgb>`: hedge `0x6a785d`, wall
  `0xa59e93`, city wall `0x9b9081`, retaining wall `0x9d9d98`, fence
  `0x7d7366`.
- `BARRIER_MATERIAL_RGB` - `Map<string, Rgb>`: brick, stone and dry stone,
  sandstone, concrete, wood, metal, chain link and steel.
- `TAGGED_BARRIER_COLOUR_SHARE` (0.5).

## Invariants & assumptions

- **Order:** the kind colour (a wall's for tags of no solid kind); replaced
  by the material colour (`material`, then `fence_type`, then `wall` on a wall
  only) except on a hedge; then a parseable `colour`, else `building:colour`,
  mixed in at half when the scheme honours barrier colour tags.
- **A hedge keeps its green whatever material is tagged**, because a hedge
  is leaves; a tagged `colour` still mixes into it.
- **The mix is in linear light**, as `THREE.Color.lerp` mixes, and the result
  is returned as sRGB. Building chunks are converted to linear afterwards
  (`linearChunkColours`), so the drawn colour is the mixed one.
- **Named colours are mixed like hex**: the library's one colour parser,
  `parseOsmColour`, reads hex and its named-colour table (see
  `feature-colours.ts.md`), so a `colour=red` fence is as reddish as a
  `colour=#ff0000` one.
- The tables are `Map`s, so prototype names (`material=constructor`) find
  nothing and fall back to the kind colour.
- Cosmetic only: nothing in navigation or scoring reads it. Sizes are not
  here; they have one source, `resolveBarrier` (`barriers.ts`).

## Examples

```ts
barrierColour({ barrier: "fence", fence_type: "wood" }); // 0x8a7660
barrierColour({ barrier: "wall", material: "brick" }); // 0x9a7262
barrierColour({ barrier: "hedge", material: "brick" }); // 0x6a785d, still the hedge's
```

## Tests

`barrier-colours.test.ts` - each kind, the material order, the hedge rule,
unknown materials and prototype names, the half mix in linear light against
an independent computation, `building:colour`, and unparseable colours.

`barrier-colours.property.test.ts` - untagged colours stay muted (chroma at
most 56) and mid-light (luma 100 to 170); a tagged colour lands between base
and tag per channel; any tag soup gives a deterministic 24-bit colour.

## Colour schemes

- `barrierColour(tags, colours?)` takes an optional `BarrierColours`;
  absent, `DEFAULT_BARRIER_COLOURS` (the two maps above).
- `honourColourTags` false mixes no tagged `colour` in; materials still
  colour from
  the scheme's `barrierMaterials`. Tags of no solid kind take the scheme's
  wall colour.
- `honourBarrierTags` false (default true) leaves barriers out of
  `honourColourTags`, for a scheme that keeps the colour tags of buildings
  only.
