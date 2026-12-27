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
roadHeightAt? })` - per track the part `"bed"` (where it has one) and the part
  `"rails"`, in input order.
  - No bed: a tram, a track with `embedded` other than `no`, one that is also
    a road, and a monorail, which is one beam 0.8 m wide instead of two rails.
  - `rankStepM` is that of `buildRoads`; the heights below follow it.
  - `roadHeightAt(p, maxM)` is `RoadGround.highestAt` (`road-surface.ts`).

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
  than 0.5 m over the track is a bridge, and is not climbed.
- **A track is divided only where the ground needs it.** The map puts points
  hundreds of metres apart on a straight track. A piece is halved while the
  ground rises over 5 cm above it or falls over 12 cm below it, on its middle
  or either edge, looked at every 4 m, and while its edges twist by over 30 cm
  (a twisted bed comes up between its rails), down to pieces of 1.5 m. On flat ground
  nothing is added.
- A way without two different points brings nothing; a height that is not a
  number reads as 0; a line that turns back on itself keeps finite corners.
- Not drawn: sleepers, masts, wires, platforms' edges, signals.

## Measured

On measured heights (12 m posts), one map cell per city. "Buried" is the share
of the beds under the drawn ground, for the tracks that lie on the ground.

- As built: Cologne 52,878 triangles, 0.5 % buried; London 6,774, 0.1 %; Tokyo
  23,262, 0.5 %; Heidelberg 4,388, 0.6 %.
- The shortest piece decides: at 3 m instead of 1.5 m about a fifth fewer
  triangles, but 2.0 to 2.7 % buried (London 0.8 %).
- The other limits hardly do, in Cologne:
  - 2, 3 or 5 cm of ground over the bed: 0.4 to 0.5 % buried, 65,946, 59,592
    and 52,314 triangles.
  - 6, 12 or 25 cm under it: no difference, 65,640, 59,592 and 55,260
    triangles.
  - A look every 2, 4 or 8 m: the same within 0.1 %.
- Rails under a bed, their own or another track's where two meet: with the
  rails at 3.5, 6, 8 and 10 cm 1.1, 0.6, 0.5 and 0.4 % in Cologne, 2.3, 0.8,
  0.6 and 0.4 % in Heidelberg. With a twist limit of 10, 20 or 35 cm at 8 cm
  Heidelberg has 0.3 to 0.4 %; without one its single tracks drew dashes.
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
bed on a cross slope; the bridge; the road under and over a tram.
`rail-tracks.property.test.ts`: any line, gauge and ground give finite
corners near the line; bed, squares, roads, paint and rails keep their order at
every `rankStepM`. `city.test.ts` "draws tracks in the road chunks" and "lays a
tram's rails on its road" hold the wiring.
