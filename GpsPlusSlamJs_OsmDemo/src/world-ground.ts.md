# `world-ground.ts`

## Purpose

How the ground's colours and the light change with the camera's distance while
the globe stands around the city. Pure numbers;
[`ground-base.ts`](./ground-base.ts.md) and
[`world-globe.ts`](./world-globe.ts.md) draw them.

## Public API

- `WORLD_GROUND`: the constants of the colours, each explained at its
  field.
- `worldGroundAt(distanceM) -> WorldGround`: `landMix` and `seaMix` (0 the
  city's neutral, 1 what the satellite sees), `picture` (the satellite's land
  in the map's colours, 0, or as it is, 1), `paint` (the weight of the painted
  map and of the houses' own colours), `edgeM` (the painted map's soft
  edge) and `lift` (how much of the globe's light over `gainMax` the city has
  taken: none to 2 km, all from 8 km).

Any number is taken; under 1 m counts as 1 m.

## Invariants & assumptions

- Distances run from the camera to its target; every blend goes by equal
  factors of the distance and is eased.
- Up to 1.5 km the ground is the city's own: neutral, whole paint, a 40 m edge.
- **The land keeps the map's brightness.** The satellite picture is dark (a
  forest reflects a few percent), so land that went over into it at 3 to 15 km
  turned dark while the city stayed bright. The picture gives the hue and the
  pattern; the brightness stays the painted map's up to 60 km. From 600 km on
  the Earth is the picture as it is.
- The base leaves the neutral from 2 to 8 km, before the map and the houses go
  (10 to 30 km), so that nothing goes over into plain green.
- The painted map and the houses go together. Houses that stayed were a cut-out
  patch on bare land, showed through the clouds and vanished at one blow.
- The land's soft edge is wide (4.5 km from 16 km on), as the ground square is a
  few kilometres across. The painted water has a narrow one (600 m at most):
  under the wide edge New York had no rivers from 3 km up. Beyond it the
  heights draw the water ([`ground-base.ts`](./ground-base.ts.md)).
- `gainMin` and `ratioMax` only guard the ratio of the two sides' light
  ([`ground-base.ts`](./ground-base.ts.md)) against a sky without any. What is
  over `gainMax` is real: at the horizon the globe's light is 40 to 90 times
  the city's.
- Known limits: a river above the sea's height ends at the painted map's edge,
  as the heights do not tell it from a valley. The land's pattern outside the
  city has pixels of about 2.4 km, the finest picture served, so a wood or a
  town is a soft blot there.

## Examples

```ts
worldGroundAt(1000); // { landMix: 0, seaMix: 0, picture: 0, paint: 1, edgeM: 40 }
worldGroundAt(30_000); // { landMix: 1, seaMix: 1, picture: 0, paint: 0, edgeM: 4500 }
```

## Tests

`world-ground.test.ts`: street level, the base before the map leaves, the map
gone at 30 km, the picture from 60 to 600 km, the edge, no jump on the way out.
`world-ground.property.test.ts`: at any distance each weight in its range and
none turning back.

No test data required.
