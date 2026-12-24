# `ground-base-colour.ts`

## Purpose

One formula for the ground's colour around a city that an app draws inside the
globe. The globe's tiles (`globe-surface-material.ts` in the Globe package) and
the app's own ground both compile it, so both sides of the city's edge compute
the same colour. It is here and not in the Globe package because the app needs
it before it loads any of the globe's code.

## Public API

- `GROUND_BASE_GLSL`: two GLSL functions, all colours linear.
  - `groundBaseColour(near, satellite, land, landMix, seaMix, picture, gain)`.
    `near` is the city's ground without any land use, `satellite` the imagery's
    texel, `land` the imagery's mask (1 land, 0 water). `landMix` and `seaMix`
    go from `near` (0) to what the satellite sees (1): water is
    `satellite * gain`; land is in the painted map's colours at `picture` 0 and
    `satellite * gain` at 1. `gain` is per channel.
  - `groundMapColour(satellite, near)`: the picture's land in the map's
    brightness. Plain text, no error modes.

## Invariants & assumptions

- No imports.
- City and globe have lights and exposures of their own: the same colour comes
  out differently on the two sides by the `gain`, the globe's light over the
  city's. The base carries it (the satellite picture is lifted by it) and the
  globe divides the whole base by it. So the globe shows its pure imagery where
  mix and `picture` are complete.
- The map's brightness: a dark forest a fifth of the neutral's, open land the
  neutral's, bright sand and snow as bright as they are. The hue is half the
  picture's and half the neutral's, for bright ground the picture's alone.

## Examples

```ts
import { GROUND_BASE_GLSL } from 'gps-plus-slam-app-framework/visualization/ground-base-colour';
shader.fragmentShader = shader.fragmentShader.replace(
  '#include <common>',
  `#include <common>\n${GROUND_BASE_GLSL}`
);
```

## Tests

`globe-surface-material.test.ts` ("the ground around a city") for the globe's
side; the OSM demo's `ground-base.test.ts` holds both sides to this text and
its values.

No test data required.
