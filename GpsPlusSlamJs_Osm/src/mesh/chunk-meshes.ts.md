# `mesh/chunk-meshes.ts` — batching geometry so it can be culled

## Purpose

Groups per-feature meshes into spatial chunks and merges within each, so the
renderer has something it can frustum-cull — and carries a per-vertex colour
buffer so a chunk stays one draw call while its features stay differently
coloured.

## Public API

- `CHUNK_SIZE_M` (920) — the grain, taken from the H3 res-8 ladder.
- `MeshChunk` — `{ key, mesh, colors? }`.
- `chunkKeyFor(point, sizeM?): string`
- `chunkMeshes(items, meshOf, positionOf, sizeM?, colourOf?, shellRandOf?, roofOf?): MeshChunk[]`
- `interface RoofPaint` - `{ colour, vertexRanges }`, what `roofOf` returns
- `meshCentroidEnu(mesh): EnuPoint`
- `linearChunkColours(chunks): MeshChunk[]` — the chunks with their `colors`
  converted from sRGB to linear light (new arrays; the input is untouched; a
  chunk without colours passes through as is).

## Invariants & assumptions

- **Conservation is the whole claim.** Chunking changes _where_ triangles are
  batched and nothing else; a grouping bug that dropped geometry at a boundary
  would read as sparse OSM data rather than as a defect. Asserted directly.
- **It exists because one mesh cannot be culled in parts.** three frustum-culls
  per `Object3D`, so a merged 2.8 km city was all-or-nothing — which showed as
  geometry kilometres away still being drawn.
- **A metric grid, not literal H3 cells**. The purpose is culling, not
  indexing: a chunk only needs to be a compact group with a bounding box, and
  keying on real cells would mean a projection back to lat/lng per building for
  an alignment nothing downstream reads. The size comes from the H3 ladder so
  the grain still matches the guidance.
- **`Math.floor`, not `Math.trunc`.** Truncation folds −10 and +10 into the same
  cell, doubling the four chunks around the origin — which is exactly where the
  user is.
- **`meshCentroidEnu` returns ENU north, not the render frame's `−z`.** Mixing
  the frames would scatter each layer into a _different_ set of chunks —
  self-consistent per layer, and therefore invisible.
- **An empty input produces NO chunks**, not one empty chunk: an empty
  `BufferGeometry` is still a draw call and a disposal obligation.
- **Deterministic.** Chunks come out in first-seen order and merge in input
  order, because the demo's e2e suite compares rendered frames.
- **Colour is flat per feature and lives on the CHUNK, not on `MeshData`.** A
  chunk is one draw call and must stay one, so a chunk holding a hundred
  buildings of a dozen classes cannot use a per-material colour. Attaching it
  here rather than threading it through `MeshBuilder` keeps it at the one seam
  where per-feature colour meets per-chunk batching.
- **No `colourOf` means no colour buffer** — bytes and a shader define bought for
  nothing.
- **`roofOf` paints a feature's roof**: every vertex in one of the item's
  `vertexRanges` takes the roof colour, every other vertex the wall colour,
  whatever it faces. The ranges are the roof SURFACE `extrudeBuilding` reports
  (`buildRoof`'s `surfaceVertices`), so the floor of a floating part and the
  gable ends, both outside them, stay wall-coloured, while an onion's lower,
  downward-facing half is roof. A rule of "normal y above `1e-3`" drew that half
  grey; a vertical-face test inside the ranges kept gables wall-coloured, an
  epsilon that a nearly vertical slope could fall on either side of. Ranges are
  clamped to the item's own vertices, so a bad range cannot paint a neighbour.
  It relies on flat-shaded faces with their own vertices; it is read only with
  `colourOf`, and `undefined` for an item leaves it one colour.

- **`chunkMeshes` writes raw sRGB (byte / 255); `linearChunkColours` is the
  one conversion**. Building
  chunks go through it in `buildCity`, as the O1 and V2 labs built their
  colours through `THREE.Color`; road chunks and OsmDemo's plates stay raw
  (the chosen O3 look drew roads raw; unifying plates, ground
  and POI is filed in [a follow-up](../../docs/2026-11-08-0107-city-colour-space-unification-followup.md)).
  The conversion reads each value back to its byte and looks it up in a
  256-entry table, so it costs one rounding per channel, not a power.

## Examples

```ts
const buildings = chunkMeshes(
  volumes,
  (v) => v.mesh,
  (v) => meshCentroidEnu(v.mesh),
  undefined,
  (v) => coloursOf(v).wall,
  undefined,
  (v) => coloursOf(v).roof,
);
```

## Tests

`chunk-meshes.test.ts` — triangle conservation, nearby-together and
distant-apart grouping, the empty and degenerate cases, determinism, the key's
sign handling, the centroid's frame, and for colours: flat per feature, each
feature's colour on its own vertices, no buffer when uncoloured, and the buffer
sized to the merged vertex count; the roof colour on the non-vertical
vertices of the roof ranges only (a vertex outside them never paints, an
overlong range is clamped), and no change for a feature without one;
`linearChunkColours` converting known values (0x80 to 0.2158605), leaving its
input untouched and passing a chunk without colours through.
`s3db-parts.test.ts` checks the rule end to end through `buildCity`: onion,
gable ends, a floating flat part's floor, dome.

## Wall fronts

- **`chunkMeshes(..., frontsOf)`**, the ninth parameter: `(item) => Uint8Array | undefined`, an item's packed fronts (`wall-fronts.ts`). A chunk with at least one gets `wallFronts`, 12 bytes per vertex in merge order, zero for every item without. Without the parameter the key is absent.
- Tests: `chunk-meshes.test.ts` ("with wall fronts").

## Looks: K colour buffers from one merge

- **`chunkMeshes(..., looksOf)`**, the eighth parameter: `(item) => readonly LookPaint[]`, one `LookPaint { colour, roof? }` per look. With it every chunk also carries `lookColours`: one `Uint8Array` of `vertices * 3` per look, painted exactly as `colors` is (wall over the item's vertices, the look's roof over its roof ranges) but as the colour's sRGB BYTES. The geometry is merged once; only the fills repeat.
  - RangeError when `looksOf` is given without `colourOf`, when an item returns no looks, or when two items return different counts.
  - Without `looksOf` a chunk has no `lookColours` key at all: the default build is byte-identical (`colour-identity.test.ts`).
- **`chunkMeshes(..., glowOf)`**, the ninth parameter: the item's glow at night, 0 to 1, as `MeshChunk.glow`, one byte per vertex. Without it there is no `glow` key. RangeError for a glow outside 0 to 1.
- **Bytes, not floats**: four looks cost 12 B a vertex against 48 B as floats, and a normalised Uint8 attribute is what a shader reads. Each buffer is its own `ArrayBuffer`, so a worker can transfer them.
- **Decoding**: `LOOK_COLOUR_DECODE` is a 512-entry Float32Array, entries 0-255 the exact sRGB-to-linear value of a byte (the table `linearChunkColours` uses), 256-511 `byte / 255`. `decodeLookColours(codes, "linear" | "raw")` gives the Float32Array a fixed build carries: "linear" for building chunks (whose `colors` `linearChunkColours` converted), "raw" for road chunks (whose `colors` stay byte / 255). A renderer uploads the table as a 256x2 float texture for the same exact decode on the GPU.
- `linearChunkColours` converts `colors` only and keeps `lookColours` as they are (the same reference).
- Tests: `chunk-meshes.test.ts` ("K looks from one merge"), and over real sites `city-looks.property.test.ts`.
