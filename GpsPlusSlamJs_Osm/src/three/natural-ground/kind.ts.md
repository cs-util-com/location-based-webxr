# `kind.ts`

## Purpose

What one kind of natural ground is, and the bytes of the class raster that the
kinds divide among them. The kinds themselves are one file each in `kinds/`
([`kinds.md`](kinds.md)).

## Public API

- `GroundKind` - `name`, `tones` (a colour per byte), `raggedM`, `softM`,
  `wear`, `rockFrom`, `green`, `glsl`.
- `byteOf(cls)`, `tonesOf({ class: colour })` - from a class to its byte.
- `FIELD_BYTES`, `MEADOW_BYTES`, `FIELD_MARGIN_BYTE`, `MEADOW_MARGIN_BYTE`,
  `GROUND_BYTES` - the bytes after the classes.
- `glslRgb(0xrrggbb)` - the colour as a linear `vec3` in GLSL.

## Invariants & assumptions

- Every byte but water's belongs to exactly one kind (`tones.test.ts`).
- A kind's GLSL function gives `g.tone` on average. The picture for the
  distance has only the tones, so a kind that is brighter than its tone
  changes its colour as one walks up to it.

## Tests

`tones.test.ts`, "the kinds".
