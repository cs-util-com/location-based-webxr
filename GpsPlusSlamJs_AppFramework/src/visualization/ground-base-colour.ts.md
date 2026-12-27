# `ground-base-colour.ts`

## Purpose

One formula for the ground's colour around a city that an app draws inside the
globe. The globe's tiles (`globe-surface-material.ts` in the Globe package) and
the app's own ground both compile it, so both sides of the city's edge compute
the same colour. It is here and not in the Globe package because the app needs
it before it loads any of the globe's code.

## Public API

- `GROUND_BASE_GLSL`: GLSL functions, all colours linear, heights in metres
  over the sea.
  - `groundBaseColour(near, sea, satellite, clear, land, landMix, seaMix,
picture, gain)`. `near` is the city's ground without any land use, `sea` the
    painted map's water, `satellite` the imagery's texel, `clear` its own mask
    (1 land, 0 water), `land` what the place is (1 land, 0 water). `landMix`
    and `seaMix` go from `near` (0) to the base (1): at `picture` 0 water is
    `sea` and land is in the painted map's colours, at 1 both are
    `satellite * gain`. `gain` is per channel. The colour of a texel that is
    half water or more is not used for land, which takes `near`.
  - `groundWater(coarse, sea, level, low, heightM)`: the water at a place, 0 to
    1; each term below. `low` is 0, 1 in a low country, 2 as at
    New Orleans.
  - `groundSeaAt(heightM)`: how much a height is the sea's (about -2 to 0.5 m).
  - `groundMapColour(satellite, near)`: the picture's land in the map's
    brightness. Plain text, no error modes.

- `lowRegionMark({ lat, lng })`: the mark of the known region of inhabited land
  under its sea the place, in degrees, is in: 2 for New Orleans, 1 for Holland,
  Friesland and Groningen, Flanders and Zeeland, the Po delta and the Fens, 0
  elsewhere, where the heights decide (`isLowCountry`: 1).
- `isLowCountry(heights, step = 1)`: whether more than 2 % of the heights
  (every `step`th is read) lie under -2.5 m. No finite height gives false.

## Invariants & assumptions

- No imports.
- **The heights draw the shore, not the imagery.** The imagery's mask has texels
  of about 2.4 km, so a river was a row of dark blobs. The height tiles are a
  hundred times finer and loaded anyway. Water is a height at the sea's level
  (this finds coasts, harbours and tidal rivers) or, only near the mask's
  water, a level surface (a lake). A mask that is sure of its water stays right,
  except on uneven ground 1 to 30 m over the sea: there the texel lies half on
  a coast.
- In a low country (the Netherlands) fields lie at the sea's height too, so a
  height counts only near the mask's water.
- **The regions are a list because no height tells them apart.** New Orleans'
  streets are stored at -1 to -2 m, as New York's tidal rivers are. The cost, where
  no app paints the water: the sea's shore follows the kilometre mask there, in
  straight steps, sea up to a few texels wide can become land (the Western
  Scheldt's south bank and an arm of it), and a tidal river narrower than a
  texel is land. So a coast with such a river (the Weser, the Elbe) is not listed, and the boxes
  end before Antwerp's docks and the Great Ouse at King's Lynn.
- **At New Orleans (mark 2) no height under about -1 m counts as the sea's.**
  A level surface near the mask's water and the sure mask still make water at
  any height. The globe measures how level its tile is, the city's ground
  passes 0, so a flat street near the lake can differ between the two. The mask's
  blur reaches over the dike, and the lake is stored at 0 to -0.5 m, the streets
  behind it at -1.5 to -2 m. At -0.5 m parts of the lake became land, at -2 m
  streets became water. Nowhere else: Gouda's lakes lie at -2 m and the sea at
  Vlissingen at -1 m.
- Not found: a river above the sea's height where no app paints it, and a lake
  smaller than the mask's texel.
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
its values. `ground-base-colour.property.test.ts`: holes in the heights do not
count. The demo's `ground-base-glsl.test.ts` runs these functions on numbers.

No test data required.
