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
  city's neutral, 1 the satellite picture), `paint` (the painted classes'
  weight, water excepted) and `edgeM` (the painted map's soft edge).
- `worldBrightnessAt(light, distanceM)`: the factor on both exposures for a
  step of `worldlight`.

Any number is taken; under 1 m counts as 1 m.

## Invariants & assumptions

- Distances run from the camera to its target; every blend goes by equal
  factors of the distance and is eased.
- Up to 1.5 km the ground is the city's own: neutral, whole paint, a 40 m edge.
- The land reaches the satellite picture at 15 km, the water already at 2 km:
  the globe's water has its colour from the first frame, and a sea that began
  as green land would show the square.
- The brightness changes nothing under 8 km and from 60 km on.
- `satelliteGain` is the ratio of the two sides' light (2.2); between 1.8 and
  2.8 it was the value with the smallest step at the square's edge.

## Examples

```ts
worldGroundAt(1000); // { landMix: 0, seaMix: 0, paint: 1, edgeM: 40 }
worldGroundAt(15_000); // { landMix: 1, seaMix: 1, paint: 0, edgeM: 1000 }
worldBrightnessAt(3, 20_000); // the third step, whole
```

## Tests

`world-ground.test.ts`: street level, 15 km and beyond, the water from 2 km, no
jump on the way out, the brightness steps and their range.

No test data required.
