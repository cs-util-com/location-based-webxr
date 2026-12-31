# `ground-fog-looks.ts`

## Purpose

What the ground fog (`ground-fog.ts`) looks like: the two looks, their light and
their hour, and the shader function that draws them.

## Public API

- `GROUND_FOG_LOOKS`: `m4`, the default, has few great banks with wide gaps in a
  stronger clean haze; `m2` has banks over about half the land and little haze.
- `groundFogChoice(text) -> 'm4' | 'm2' | undefined`: what a switch asks for.
  `off` is undefined, `m2` is `m2`, and anything else, also nothing, is `m4`.
- `groundFogLight({ level, sun, sunUp }, into)`: the fog's colour from the light on
  the ground: as bright as a white level surface, without a hue by day, warmer and
  a little brighter from a flat sun, and dark at night.
- `groundFogCoverAt(cover, { sunUp, sunEast })`: a look's cover at an hour: 1.3
  times in the morning, 0.6 times under a high summer sun. By the sun alone.
- `GROUND_FOG_STEPS`: `full` takes three steps through the banks, `light` one.
  No page uses `light` yet: it is for a phone that turns out too slow.
- `GROUND_FOG_ENDS`: the fog thins out between 7 and 14.5 km from the middle of the
  city.
- `GROUND_FOG_DRIFT`: the speeds of the `banks` and of the `gaps` between them, x east
  and z south, m/s: the one place to change them. 34 m/s for a bank is 3.3 pixels a
  second from 10 km (a lens of 50 degrees on 900 pixels); at a wind's 4 m/s a bank
  up to 12 km wide seems to stand.
- `groundFogGlsl(steps)`: `vec3 atmGroundLayer(surface, eye, dir, way)` with its
  uniforms, for `HazeGroundLayer.glsl`.

## How it is drawn

- **The clean haze** thins with the height over the valley's floor and is summed
  along the view in closed form, so it costs no step.
- **The banks** are a sum of steps along the way beyond the edge. How much of a step
  lies under a bank's top is worked out, not sampled, so three steps show no rim.
  Where a bank stands is a noise over a coarser one that drifts another way.
- **Water has banks too,** told by the map of the heights: by the water that is
  painted, a bank would have the river's outline.
- **It ends in a circle inside the map of the land** (40 km wide, and up to 2 km off
  the city's middle). Beyond the map no valley is known: a fog there was a flat
  grey pattern to the horizon, and the map's square showed in it.
- **Lookups per pixel:** none with the fog off, one inside the city and beyond the
  circle, two where the
  view stays over the highest bank, and in a bank at most 8 with `full` (1 edge, 3
  land, 4 noise), 6 where the view goes down steeply, and 4 with `light`.

## Tests

`ground-fog-looks.test.ts`: the light by the sun's height, white by day; the cover
through a day without a step; the switch; one texture; the circle inside the land's map; the early ways out and the
steps; the drift's speed seen from 10 km, and that the shader has it from the constant.
`ground-fog.property.test.ts`: a light and a cover that are never negative. What it looks like is seen only in a browser.
