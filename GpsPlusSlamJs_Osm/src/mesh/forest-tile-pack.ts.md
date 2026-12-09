# `mesh/forest-tile-pack.ts`

## Purpose

The 16-byte record of one forest tree (four 32-bit words, one `uvec4`
attribute on the GPU): encode, decode, and rewrite the ground height.

## Public API

- Constants: `FOREST_TREE_BYTES` 16, `FOREST_TREE_WORDS` 4,
  `FOREST_MAX_OFFSET_M` 327.67 (the Int16 centimetre range),
  `FOREST_MAX_HEIGHT_M` 25.5, `FOREST_MAX_WIDTH_M` 12.75.
- Types: `ForestLeaf` (`broad` | `needle`), `ForestSource` (`wood` |
  `orchard` | `row` | `hedge`), `ForestTreeFields` (x, y, groundM, heightM,
  widthM, leaf, source, colourSeed, yawRad, rank, dither, slot),
  `PackedForestTrees { words, clamped }`.
- `packForestTrees(trees) → { words, clamped }`: the records in order, and
  how many trees had their height or width clamped (each counted once).
- `writeForestTree(words, index, tree) → boolean`: one record; true when it
  clamped. Every field is checked before the first store, so a rejected
  write leaves the record as it was.
- `decodeForestTree(words, index) → ForestTreeFields`.
- `forestTreeGround(words, index)`, `setForestTreeGround(words, index,
groundM)`: word 1 alone (a re-height touches nothing else).
- `forestTreeCount(words)`.
- RangeError for: a position past the record's range after rounding to the
  centimetre; any non-finite value; a negative height or width; a byte field
  (colour seed, rank, dither, slot) that is not a whole number 0-255; an
  unknown leaf or source; an index outside the buffer; a buffer that is not
  whole records.

## Invariants & assumptions

- Layout: word 0 x (bits 0-15) and y (16-31) as signed centimetres east and
  north of the tile centre in the tile's frame; word 1 the ground height as
  Float32 bits; word 2 height in decimetres (0-7), width in 5 cm steps (8-15),
  kind (16-23: bit 0 needle, bits 1-2 source in the order wood, orchard, row,
  hedge), colour seed (24-31); word 3 yaw in 1/256 turns (0-7), rank (8-15),
  dither seed (16-23), batch slot (24-31).
- Quantisation: position to half a centimetre, height to 5 cm, width to
  2.5 cm, yaw to half of 1/256 turn. Heights over 25.5 m and widths over
  12.75 m saturate and are counted, never wrapped into a small tree.
- One integer view: three.js turns each typed view of an interleaved buffer
  into its own GL buffer at the full stride, so a mixed layout would upload
  about three times the bytes.
- No frame: the page places a record by `forestTileTransform`.

## Examples

```ts
const { words, clamped } = packForestTrees([tree]);
const back = decodeForestTree(words, 0); // within quantisation of `tree`
setForestTreeGround(words, 0, 312.5);
```

## Tests

- `forest-tile-pack.test.ts`: record size, round trip, sign at the range
  ends, the exact bit layout, clamps counted once, every RangeError, index and
  length errors, an empty pack, a rejected write that leaves the record
  untouched.
- `forest-tile-pack.property.test.ts`: round trip within quantisation over
  random trees, clamped trees counted.
