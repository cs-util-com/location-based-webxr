# rail-tracks.ts

## Purpose

Draws the railway tracks of the map: a ballast bed with two rails, and for a
tram two rails in the street. One predicate says what a track is, for the
drawing and for the bridges (`bridge-decks.ts`).

## Public API

Inside the package; `buildCity` is the caller.

- `isRailTrack(feature)` - a way tagged `railway=` `rail`, `light_rail`,
  `subway`, `tram`, `narrow_gauge`, `funicular`, `monorail` or `preserved`,
  not below the surface (`isBelowSurface`), without `disused=yes`,
  `abandoned=yes` or `area=yes`. Lines that are gone or planned are other
  values of `railway` and are not drawn.
- `isTrackKind(tags)` - one of those `railway` values, in use or not: what
  `bridge-decks.ts` takes for a way that carries a deck.
- `railGaugeM(tags)` - metres between the rails: the first number of `gauge`,
  1.435 m where it is missing or not between 0.3 and 3 m.
- `buildRailTracks(features, { frame, groundHeightM?, heightFor?,
roadHeightsAt?, rankStepM? })` - per track the part `"bed"` (where it has one) and the part
  `"rails"`, in input order.
  - No bed: a tram, a track with `embedded` other than `no`, one that is also
    a road, and a monorail, which is one beam 0.8 m wide instead of two rails.
  - `rankStepM` is that of `buildRoads`; the heights below follow it.
  - `roadHeightsAt(p, track)` gives the ground of the roads at a point that
    this track can lie in (`RoadGround.heightsAt`, `road-surface.ts`).
  - `covers()` of a part is the strip of ground the whole track takes, for the
    surface of a bridge over it (`city.ts`).
- `isMonorail(feature)` - one beam: it carries nothing else
  (`bridge-decks.ts`).

## Invariants and assumptions

- **No two things at one height with two colours.** Every bed has one height
  over the ground and one colour, every rail another. So the many tracks of a
  station overlap at switches without flicker, and need no order.
- **Bed and rails share their cross-sections**, so the rails are 9.5 cm
  over the bed, on a slope across the track too.
- **Heights over the road ground**, in the order of `roads.ts`, at its usual
  `rankStepM`: the bed at -1.5 cm, under every road (0 and up) and square, so a level crossing stays a
  street; rails in a street at 3.5 cm, over every road and its paint (2.5 cm),
  rails on a bed at 8 cm.
- **On a bridge** a track lies on its deck (`heightFor`). A surface drawn some
  centimetres under the ways of a bridge stays under the bed.
- **In a road** the rails take the road's own height where that is higher: a
  road is straight between its points and can lie over the ground. A road more
  than 0.5 m over the track is another level, and is not climbed. `buildCity`
  offers a track on land only roads on land, and one on a bridge only roads on
  bridges, however low the bridge is.
- **At a level crossing the bed keeps under the road**: it lies on the lower of
  ground and road, a straight piece may not come over the road's ground, and a
  ridge along the track does not lift it there.
- **A track is divided only where the ground needs it.** The map puts points
  hundreds of metres apart on a straight track. A piece is halved while the
  ground rises over 5 cm above it or falls over 12 cm below it, on its middle
  or either edge, looked at every 4 m, and while its edges twist by over 30 cm
  (a twisted bed comes up between its rails), down to pieces of 1.5 m. On flat ground
  nothing is added.
- A way without two different points brings nothing; a height that is not a
  number reads as 0; a line that turns back on itself keeps finite corners.
- A track in a covered station hall (`covered=yes`) is drawn: it is on the
  ground, and the hall's roof hides it or not.
- Not drawn: sleepers, masts, wires, platforms' edges, signals.

## Known limits

- **Rails come up through a road bridge less than 6 cm over the track**: they
  are 8 cm over the ground, the road up to 2 cm over its own.
- **At the edge of a map cell** a tram does not know a street that only the
  neighbour cell holds. Its rails then lie on the ground and can be hidden by a
  street that lies higher (`city-parts.property.test.ts`).
- **A road that lies over 0.5 m under the ground** it was mapped on is not
  looked at; it is not seen there either. Along the edge of one that lies less
  deep, up to 1.5 m of the bed can lie over it.
- **Near the banks of a wide railway bridge** the ground of one track can lie
  higher than that of the next, and the surface under the one covers the bed of
  the other where they meet.

## Measured

On measured heights (12 m posts), one map cell per city, tracks that lie on the
ground. "Buried" is the share of the beds under the drawn ground. Every sweep
changes one value and keeps the others as built: 5 cm of ground over the bed,
12 cm under it, 30 cm of twist, a look every 4 m, pieces from 1.5 m.

- As built: Cologne 52,878 triangles, 0.5 % buried; London 6,774, 0.1 %; Tokyo
  23,262, 0.5 %; Heidelberg 4,388, 0.6 %; New York 1,554, 3.3 %.
- The shortest piece decides: 3 m instead of 1.5 m saves 12 to 21 % of the
  triangles, but 2.0 to 2.7 % are buried (London 0.8 %).
- Ground over the bed, Cologne: at 2, 3, 5 and 8 cm 66,330, 60,054, 52,878 and
  46,260 triangles; 0.4, 0.4, 0.5 and 1.3 % buried.
- The others hardly matter, in Cologne: ground under the bed 6, 12 or 25 cm
  58,686, 52,878 and 48,840 triangles, a look every 2, 4 or 8 m 53,598, 52,878
  and 52,362, all at 0.5 % buried.
- Rails under a bed, their own or another track's where two meet:
  - with the rails 3.5, 6, 8 and 10 cm up: Cologne 0.9, 0.5, 0.4 and 0.3 %,
    Heidelberg 1.1, 0.5, 0.4 and 0.3 %;
  - with 10, 20, 30, 50 cm of twist and no limit: Heidelberg 0.3, 0.4, 0.4, 0.4
    and 0.6 %, Cologne always 0.4 %. Without a limit single tracks drew dashes.
- **Dividing a piece where it misses most, not at its middle, was tried and
  dropped**: 9 % fewer triangles in Cologne, 3 % in New York, 8 % in Heidelberg
  and 18 % in Lucerne, for a second rule of where to divide.
- With the ground read from Mapterhorn at zoom 12, and closed bridge surfaces;
  what stands above is from the tiles a zoom finer, which show the same (Cologne
  7 % more triangles, rails under a bed 0.38 and 0.36 %):
  - Beds over the road at level crossings, share of the crossings' area:
    Cologne 5 %, London 1 %, New York 7 %, Heidelberg 5 %, Hamburg 17 %, Tokyo
    12 %. Nearly all of that in Hamburg and Tokyo are roads that lie under the
    ground there. Before the bed kept to the road it was 14 to 63 %.
  - Beds on bridges under the bridges' closed surface: London, Tokyo,
    Heidelberg and Hamburg at most 0.06 %, Cologne 2.8 %, near the banks. New
    York 19 %: a subway on the lower deck, under a road on the upper one.
  - Time of `buildRailTracks`, fastest of nine: 6 ms (Heidelberg) to 86 ms
    (Cologne), at most 3 % of `buildCity`.
- The widths, judged on pictures of a bridge from 420 m and a station from
  130 m. Rails 10 cm wide: gone at the bridge; 30 cm: they crowd the station.
  Bed 1.0 m wider than the gauge: thin lines at the bridge; 2.4 m: neighbours
  run into one sheet. So 18 cm and 1.6 m.

## Examples

```ts
const parts = buildRailTracks(features, { frame, groundHeightM });
for (const { part, mesh } of parts) draw(mesh, part === "bed" ? grey : dark);
```

## Tests

`rail-tracks.test.ts`: every kind drawn and none of the gone, planned or
buried ones; which have a bed; the gauge; one beam; faces up; finite on broken
input; the ground followed on ridges aslant to the track; the rails over their
bed on a cross slope; the bridge; the road under and over a tram; the bed under a
road in a dip, under a sunken one and across a ridge; the strip it covers.
`rail-tracks.property.test.ts`: any line, gauge and ground give finite
corners near the line; bed, squares, roads, paint and rails keep their order at
every `rankStepM`. `city.test.ts` holds the wiring: the
road chunks, a tram on its road, on land and on a bridge, and a track under a
low road bridge.
