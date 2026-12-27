# `src/mesh/bridge-surfaces.ts`

## Purpose

The closed surface of a bridge. A map draws a bridge as separate lines, and
between them one looked down on the river. Here the ways that run side by side
take one height, and the ground between them is filled from edge to edge.

## Public API

Inside `mesh/` only.

- `levelDecks(ways) -> Deck[]` - the settled lines of
  [`bridge-decks.ts`](bridge-decks.ts.md), in pieces of at most 12 m, with one
  height across each bridge.
- `stripsOf(deck) -> DeckCorner[][]` - the triangles of the surface that belong
  to one way: under it, and to the edges of the ways beside it. None for a way
  that runs alone.
- `buildBridgeSurfaces(features, { surfaceFor }) -> BridgeSurface[]` - the same
  as one mesh per way, facing up, `SURFACE_DROP_M` under the ways.
- `nearestOn(lines, p, reach)`, `heightOn(point)` - the nearest point of some
  decks, the higher of two equally near, and its height.
- `boxOf`, `isNear`, `segmentsOf`, `BRIDGE_REACH_M`, `ALONG`, `SURFACE_DROP_M`.

## The rule

1. **The same bridge** is, from a way outwards on each side, every bridge way
   that runs along it (up to 30 degrees off) until the first gap between two
   edges that is wider than 6 m. Tracks count, 3 m wide: they are not drawn,
   but they lie on the bridge. A way that the map divides counts once.
2. **Another `layer` is another bridge**, unless the heights say the opposite.
   A promenade mapped over the roadway but settled under it is one with it, or
   the surface would hide it. A bridge without the tag counts as layer 1.
3. **One height**: the mean of the ways beside each other, the wider counting
   more. Within 30 m of where the land holds a way of its
   layer each way goes back to its own height, or it
   would leave a step to its road. Where two ways meet, both take the mean.
4. **The surface** of a way runs from its middle to its edge, and on to the near
   edge of the next way. Each way brings its own part, so a map built cell by
   cell has every part once.

The outline of a bridge (`man_made=bridge`), where the map has one, is drawn
too, at the height of the ways in it: see `bridge-decks.ts.md` and
[`city.ts`](city.ts.md), which also gives both an underside and leaves streets
free.

## Invariants & assumptions

- **A bridge of one way does not change**, and neither does flat ground.
- **Nothing is invented**: no pier, no arch, no railing.
- The result does not depend on the order of the features.
- `levelDecks` sets the heights of its points once, all from the old ones.

## How the numbers were chosen

Measured at ten river and city bridges (Cologne, Heidelberg, Hamburg, Prague,
Budapest, Paris, London, New York, Tokyo, Lucerne), with the mapped outlines as
the truth.

- **The gap, 6 m**: covered share of the outlines, and the share of the filled
  ground that lies inside one. 0 m: 58 %. 3 m: 66 and 99 %. 6 m: 71 and 99 %.
  8 m: 73 and 97 %. 12 m: 74 and 94 %. 30 m: 75 and 83 %. 6 m is the last value
  with 99 %. What stays uncovered is the rim: kerbs and railings.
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
roads that lead onto it, a narrow path under it, two cells, the zebra crossings off, and mapped outlines (rim, crossing bridge, none without a
way, none for a building). `bridge-surfaces.property.test.ts`: random ways side
by side, on any layer, with unknown ground under some: finite vertices, the same
in any order, and at the banks where they were.
