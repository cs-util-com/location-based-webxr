# `world-ground.ts`

## Purpose

How the ground's colours and the light change with the camera's distance while
the globe stands around the city (`?world`, a trial). Pure numbers;
[`ground-base.ts`](./ground-base.ts.md) and
[`world-globe.ts`](./world-globe.ts.md) draw them.

## Public API

- `WORLD_GROUND`: the constants of the colours, each explained at its
  field.
- `worldGroundAt(distanceM) -> WorldGround`: `landMix` and `seaMix` (0 the
  city's neutral, 1 the satellite picture), `paint` and `paintSea` (the
  painted map's weight on land and on water) and `edgeM` (the painted map's
  soft edge).
- `worldBrightnessAt(distanceM)`: the factor on both exposures at a distance
  (1.5 between 15 and 30 km, 1 under 8 km and from 60 km on).

Any number is taken; under 1 m counts as 1 m.

## Invariants & assumptions

- Distances run from the camera to its target; every blend goes by equal
  factors of the distance and is eased.
- Up to 1.5 km the ground is the city's own: neutral, whole paint, a 40 m edge.
- The land reaches the satellite picture at 15 km, the water already at 2 km:
  the globe's water has its colour from the first frame, and a sea that began
  as green land would show the square.
- The painted land fades from 3 to 15 km, the painted water later, from 10 to
  30 km. Water kept to the globe's distance ended in the straight line of the
  map's edge across a river: at a city on a river, from 15 km at a sun height
  of 60 degrees, a step of 14.3 at the map's edge, 16.4 at 20 km and 19.7 at
  30 km. With this fade: 12.6, 7.4 and 3.3. A fade from 15 to 30 km left 14.3
  at 15 km, over the limit of 14; from 10 km on the land is nearly gone, so
  the water still goes after it.
- The brightness is 1.5 between 15 and 30 km of camera distance (from the
  camera to the point it looks at, not its height), and changes nothing under
  8 km and from 60 km on. 1.5 is the middle of the three steps compared in
  pictures (1, 1.5 and 2.2); 2.2 burned snow out to white.
- `satelliteGain` is the ratio of the two sides' light (2.2); between 1.8 and
  2.8 it was the value with the smallest step at the square's edge.
- Other values, compared in pictures and at the edges:
  - The base's far end at 10 or 22 km instead of 15: the square's edge stays the
    same, only the place where the green goes moves.
  - The painted map's far edge at 500 m: twice the step at 8 km over a hilly
    place. At 1000 m the step there was 6.5 (at a sun height of 60 degrees);
    at 2000 m, reached at 8 km, it is 2.0, and the step at a city from 8 km
    falls from 16 to 14. At 3 and 5 km the map keeps its middle; only its
    border is softer.
- Known limits: the city's side has no glint on open water, so at a coast the
  square still shows inside the sun's reflection.
- The far land (`far-land-view.ts`) wears the ground's material and so this
  colour too. It is hidden as soon as the globe is drawn.

## Examples

```ts
worldGroundAt(1000); // { landMix: 0, seaMix: 0, paint: 1, paintSea: 1, edgeM: 40 }
worldGroundAt(30_000); // { landMix: 1, seaMix: 1, paint: 0, paintSea: 0, edgeM: 2000 }
worldBrightnessAt(20_000); // 1.5, the middle-distance lift
```

## Tests

`world-ground.test.ts`: street level, 15 km and beyond, the far edge from 8 km,
the painted water from 10 to 30 km, the water from 2 km, no jump on the way out, the brightness lift and its range.
`world-ground.property.test.ts`: at any distance each weight in its range and
none turning back, the brightness between 1 and 1.5.

No test data required.
