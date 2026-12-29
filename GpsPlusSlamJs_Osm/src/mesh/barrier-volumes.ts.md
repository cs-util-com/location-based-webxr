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
    ([`ground-for.ts`](ground-for.ts.md)).
  - `options.groundHeightM?` — `(position: LatLng) => number`, sampled at both
    ends of every segment and every 6 m between. Defaults to flat zero.
  - Returns one `BarrierVolume` per feature that produced at least one quad:
    `{ feature, heightM, mesh, water?, place? }`; `water` marks a fountain's water surface
    ([`fountain-basin.ts`](./fountain-basin.ts.md)). `place` is the outline and the
    top of a filled wall that is mapped as a building or a part of one, for a
    marker on it.
- `BarrierVolume`, `BuildBarriersOptions` — the types above.
- `RETAINED_REACH_M` - see the retaining wall below.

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
- **An untagged retaining wall is drawn up to the ground it holds**
  (`retainedHeight`), along each segment: the height `RETAINED_REACH_M` (6 m) to
  its left, never below its 1 m. Its low side is mapped on the right,
  and where the ground there is higher the wall keeps 1 m. `heightM` stays
  1 m, for the index knows no terrain and 1 m already blocks the step.
  - A step in the ground is a slope about 12 m wide in the terrain, with the
    wall in its middle, so the wall covers the upper half of the drop and the
    lower half stays a slope.
  - **Not where a tunnel opens in it** (`tunnelEnds`, [`tunnel-mouths.ts`](tunnel-mouths.ts.md)):
    as wide as the frame of the mouth it stays at its default height, or it would
    close the tunnel. In Porto eight tracks run into one wall 5 to 6 m high. Only where
    the wall crosses the tunnel's axis within 4 m of its end; a wall beside the way
    into it grows as usual, and a wall that does not grow is not cut.
- **The top follows the ground** ([`sloped-walls.ts`](sloped-walls.ts.md)): the
  wall has its height over the ground at both ends of a segment and wherever the
  ground bends between them. Level per segment, a wall up a hill stood up to 29 m
  too high at one end and was buried at the other.
- **A wall mapped by its outline is filled** (`wallArea`), also when it is tagged
  as a building, which `buildBuildings` then leaves out. One with a gate mapped in
  its outline and no `building` keeps the line round it, which shows the opening.
  The points of the lines tell, not their number, which a gate can leave as it was.
- **An unknown ground height is that of the nearest known point before it** on
  its segment, else after it, else 0. `NaN` vertices reach three.js, which draws
  nothing and reports no error.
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
  tagged `height` winning, a retaining wall reaching the ground it holds but not in front of a tunnel, terrain offset, per-segment slope following, the skip
  paths, and the carried feature key.
- `barrier-volumes.property.test.ts` — over arbitrary ways and tags: **drawn iff
  indexed**, **drawn height equals indexed height**, and every vertex inside
  `[ground, ground + heightM]`. These carry the inspectability that drawing
  without a separate layer gives up.
- `barriers.test.ts` covers `barrierCentrelines` and the tag resolution it
  depends on; `barrier-shape.test.ts` and `barrier-shape.property.test.ts` cover
  the quad geometry.

No test data required — the fixtures are hand-built ways.
