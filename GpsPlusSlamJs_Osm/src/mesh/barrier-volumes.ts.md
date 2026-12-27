# `barrier-volumes.ts` — barriers as drawn geometry

## Purpose

Turns solid OSM barriers into extruded volumes so the demo can **draw** them.
`barriers.ts` says how tall a wall is and `nav/obstacles.ts` blocks agents
with that answer; this puts the wall on screen.

## Public API

- `buildBarriers(features, options): BarrierVolume[]`
  - `features` — any `Iterable<OsmFeature>`. Anything `isSolidBarrier` rejects
    is ignored.
  - `options.frame` — the scene's `EnuFrame`. Required; thickness is metres, so
    a metric frame is unavoidable for the footprint.
  - `options.heightFor?` - lifts a barrier a bridge carries
    ([`ground-for.ts`](ground-for.ts.md)). Such a barrier is cut into pieces of
    at most 12 m: a segment stands level at its middle, and one from bank to
    bank would be metres off at both ends.
  - `options.groundHeightM?` — `(position: LatLng) => number`, sampled once per
    **segment** at the segment's midpoint. Defaults to flat zero.
  - Returns one `BarrierVolume` per feature that produced at least one quad:
    `{ feature, heightM, mesh }`.
- `inShortPieces(line, frame): LatLng[]` - `line` with points added so
  that no piece is longer than 12 m. Also used by
  [`bridge-decks.ts`](bridge-decks.ts.md) to look at a barrier piece by piece.
- `BarrierVolume`, `BuildBarriersOptions` — the types above.

**Error modes: none.** Nothing here throws. A feature whose geometry cannot form
a line is skipped, matching `buildBuildings` and the rest of the package — the
planet contains relations that cannot be closed, and a degenerate barrier must
cost itself and nothing else.

## Invariants & assumptions

- **The centreline comes from `barrierCentrelines` in `barriers.ts`.** That
  function is shared with `nav/obstacles.ts` precisely so the drawn wall and the
  indexed wall cannot drift. Do not re-derive it here — the rules about which
  rings of which geometry kinds count are easy to get wrong.
- **The GATES come from the same feature list, and that is what keeps the gap
  drawn as well as indexed**. `buildBarriers` calls `gateOpenings` over the
  features it was handed, exactly as `buildObstacleIndex` does over the ones it
  was handed; both then pass the result into `barrierCentrelines`, whose `gates`
  parameter is required rather than optional so neither can forget. A gap drawn
  but not indexed is an agent detouring through a visible opening; a gap indexed
  but not drawn is an agent walking through a visible wall.
  `site-barriers.test.ts` asserts the drawn set and the indexed set are equal on
  real data at all eight sites.
- **`heightM` on the volume is the same number the index records.** A pinned
  property, not a coincidence: both go through `resolveBarrier`.
- **One extrusion per segment, one ground sample per segment.** Falls out of
  `barrierFootprints` emitting per-segment quads, and it is what makes a wall
  follow a hillside. One sample per feature is the artefact `buildings.ts`
  records as having torn Cologne Cathedral's spires off the model.
- **A non-finite ground sample falls back to 0** rather than propagating. `NaN`
  vertices reach three.js, which draws nothing and reports no error.
- **Roof shape is always `flat`.** A 0.5 m-wide quad has no roof form worth
  generating.
- Meshes are merged **per feature**, because the demo colours and chunks by
  feature key.

## Examples

```ts
const frame = enuFrameAt({ lat: 50.9413, lng: 6.9583 });
const volumes = buildBarriers(features, {
  frame,
  groundHeightM: (p) => field.heightAt(frame.toEnu(p)),
});
// Drawn with the buildings, no toggle; coloured per kind by
// `barrierColour`:
const drawn = [...buildingVolumes, ...volumes];
```

## Tests

- `barrier-volumes.test.ts` — defaults per tag (2 m wall, 6 m city wall), a
  tagged `height` winning, terrain offset, per-segment slope following, the skip
  paths, and the carried feature key.
- `barrier-volumes.property.test.ts` — over arbitrary ways and tags: **drawn iff
  indexed**, **drawn height equals indexed height**, and every vertex inside
  `[ground, ground + heightM]`. These carry the inspectability that drawing
  without a separate layer gives up.
- `barriers.test.ts` covers `barrierCentrelines` and the tag resolution it
  depends on; `barrier-shape.test.ts` and `barrier-shape.property.test.ts` cover
  the quad geometry.

No test data required — the fixtures are hand-built ways.
