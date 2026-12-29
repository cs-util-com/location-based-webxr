# `src/mesh/bridge-surfaces.ts`

## Purpose

The closed surface of a bridge. A map draws a bridge as separate lines, and
between them one looked down on the river. Here the ways that run side by side
take one height, and the ground between them is filled from edge to edge.

## Public API

Inside `mesh/` only.

- `levelDecks(ways, outlines?) -> Deck[]` - the settled lines of
  [`bridge-decks.ts`](bridge-decks.ts.md), in pieces of at most 12 m, with one
  height across each bridge. A ramp (`isRamp`, from
  [`bridge-ramps.ts`](bridge-ramps.ts.md)) keeps its heights and changes none.
- `stripsOf(deck) -> DeckCorner[][]` - the triangles of the surface that belong
  to one way: under it, and to the edges of the ways beside it. None for a way
  that runs alone.
- `buildBridgeSurfaces(features, { surfaceFor }) -> BridgeSurface[]` - the same
  as one mesh per way, facing up, `SURFACE_DROP_M` under the ways.
- `nearestOn(lines, p, reach)`, `heightOn(point)` - the nearest point of some
  decks, the higher of two equally near, and its height.
- `isInside(rings, at)` - whether a point is in an area, by parity: not in its
  holes, but on an island in one.
- `halfWidthM(way)`, `levelOf(way)` - half a way's drawn width, and its layer
  (1 without the tag).
- `outlinesAt(p, outlines)`, `isOfOther(p, own, q, outlines)` - the outlines a
  point lies in, and whether two points belong to two outlined bridges.
- `boxOf`, `isNear`, `segmentsOf`, `BRIDGE_REACH_M`, `ALONG`, `AHEAD`, `SURFACE_DROP_M`,
  `TRACK_WIDTH_M`.

## The rule

1. **The same bridge** is, from a way outwards on each side, every bridge way
   that runs along it (up to 30 degrees off) until the first gap between two
   edges that is wider than 6 m. Tracks count, 3 m wide:
   they lie on the bridge too, but for a monorail. A way that the map divides
   counts once.
   - **Two mapped outlines are two bridges** when more than 0.5 m between them
     is in neither. Outlines that touch or overlap are parts of one: a railway
     bridge mapped in three parts keeps one surface.
2. **Another `layer` is another bridge**, unless the heights say the opposite.
   A promenade mapped over the roadway but settled under it is one with it, or
   the surface would hide it. Less than 0.25 m says nothing. A bridge without
   the tag counts as layer 1.
3. **One height**: the mean of the ways beside each other, the wider counting
   more. Within 30 m of where the land holds a way of its
   layer each way goes back to its own height, or it
   would leave a step to its road. Where two ways meet, both take the mean; where a
   way with none beside it leaves the bridge, it takes the height of the bridge.
4. **The surface** of a way runs from its middle to its edge, and on to the near
   edge of the next way. Each corner lies as low as the lowest way over it, or
   it would cover a track beside a higher one. A ramp has only the gaps. Both ways at a gap draw it,
   so a map built cell by cell shows it whichever way it has.

The outline of a bridge (`man_made=bridge`), where the map has one, is drawn
too, at the height of the ways in it: see `bridge-decks.ts.md` and
[`city.ts`](city.ts.md), which also gives both an underside and leaves streets
free.

## Invariants & assumptions

- **A bridge of one way keeps its look**, and so does flat ground. It has more
  triangles, for its ribbon is divided into the pieces of step 1.
- **Nothing is invented**: no pier, no arch, no railing.
- The result does not depend on the order of the features.
- `levelDecks` sets the heights of its points once, all from the old ones.

## How the numbers were chosen

All of them come from ten river and city bridges. A pair of motorway bridges
without outlines, less than 6 m apart, is not among them and would be joined.

The places: Cologne, Heidelberg, Hamburg, Prague, Budapest, Paris, London, New
York, Tokyo and Lucerne, with the mapped outlines as the truth.

- **The gap, 6 m**: the share of the outlines that is covered, and the share of
  the fill at an outline that lies inside it. The outlines were taken out of the
  data first, so this is the guess alone. None: 59 %. 3 m: 67 and 99 %. 4 m: 69
  and 98 %. 6 m: 73 and 98 %. 8 m: 74 and 96 %. 10 m: 75 and 94 %. 15 m: 75 and
  91 %. After 6 m hardly more is covered. What stays open is the rim: kerbs and
  railings.
- **Two outlines, 0.5 m**: 559 of 640 points between ways of two outlines have
  nothing open between them, 78 have more than half a metre. Those are 0.2 % of
  all points with a way beside them, most in Hamburg.
- **Denied layers, 0.25 m**: every limit from 0 to 2 m covers 73.3 to 73.4 %.
  The heights of ways side by side on two layers differ by up to 0.25 m either
  way about equally often (Tokyo 125 and 202 points, New York 363 and 339), so
  that much is noise.
- **The angle** from 10 to 45 degrees gives the same within 0.2 points.
- **No limit on the height difference**: limits of 0.5 to 9 m cover 65 to 72 %
  and fill no less that is wrong, so a difference is no sign of two bridges.
  Settled alone, ways of one bridge lie 0.2 to 1 m apart (median by city).
- **The fade, 30 m**: 15, 30 and 60 m give the same picture; the share of the
  ways under a surface changes by at most 0.6 points.
- **The drop, 10 cm**: the share of the bridge ways' area under a surface at 2,
  5, 10 and 20 cm. Cologne 0.4, 0.2, 0.1, 0.0 %. Hamburg 4.9, 2.8, 1.6, 0.8 %.
  New York 3.4, 2.6, 2.4, 2.0 %. Paris 1.6, 1.2, 0.7, 0.4 %. What is left in
  New York are decks over each other.

## Examples

```ts
const ground = withBridgeDecks(cityGround(frame, field), features);
const surfaces = buildBridgeSurfaces(features, ground);
```

## Tests

`bridge-surfaces.test.ts`: closed from edge to edge with a tram and an
underside, the ways above it between banks of two heights, one height in the
middle and the old one at the banks, two bridges that stay two, layers the
heights deny, a street without headroom, one way alone and flat ground, the
order, a divided way, a bridge that ends beside, a wide way behind a narrow one,
roads that lead onto it, a narrow path under it, two cells, a street of another
cell, a steep bank, a branch that leaves, the zebra crossings off, and mapped
outlines (rim, crossing bridge, own layer, twins, none without a way, none for a
building). `bridge-surfaces.property.test.ts`: random ways side
by side, on any layer, with unknown ground under some: finite vertices, the same
in any order, and at the banks where they were.
