# `tones.ts`

## Purpose

The colour of each byte of the class raster, for the climate of a place. One
list for the far picture and the surface near by, so the two are one ground.

## Public API

- `GroundClimate` - `dryness` (0 green all year, 1 desert), `treeLineM`.
- `groundClimateAt({lat, lng})` - from `region/climate.ts`. `RangeError` for no
  place on Earth.
- `naturalGroundPalette(scheme, climate)` - one sRGB colour a byte. Water and
  laid ground keep the scheme's.
- `groundKindOf(byte)` - the kind's number in the shader, -1 for water.

## Invariants & assumptions

- What grows fades to straw by its kind's `green`, and from a dryness of 0.6 to
  the colour of desert soil. Stone and sand keep theirs.
- No list of places: the climate alone decides.

## Tests

`tones.test.ts`.
