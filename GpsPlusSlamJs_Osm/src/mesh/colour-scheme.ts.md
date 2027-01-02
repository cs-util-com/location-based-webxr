# `colour-scheme.ts`

## Purpose

Every colour `buildCity` paints, as one value, so a consumer can switch the
whole look of a city. OsmDemo carries ten named schemes; every other consumer builds
without one and gets `DEFAULT_CITY_COLOUR_SCHEME`.

## Public API

- `CityColourScheme` - every field required:
  - `honourColourTags` - keep `building:colour` / `roof:colour`, and mix a
    barrier's `colour` tag in; false paints over them.
  - `roadsBySurface` - car roads take a `surface` colour before their class.
  - `variedRoads` - asphalt has the tone of its class, streets differ by name
    and wear, a mapped `surface:colour` shows (`road-tones.ts`; default false).
  - `ground` - the neutral ground (the tint's unclassified texels and blend
    target, and the ground material with the tint off).
  - `walls`, `pitchedRoofs`, `flatRoofs` - the seeded tone lists.
  - `houseColours` - read mapped colours as house colours, words as house tones
    and loud numbers calmed (`house-colours.ts`); the default takes them as
    written.
  - `honourBarrierTags`, `flatTownRoofs`, `tagSoftening` - whether barriers
    keep colour tags too, the roofs of a flat-roofed or tall town, and how far a tagged building colour is softened (defaults: true, empty, 0).
  - `towerWalls`, `towerFromM`, `honourMaterialTags`, `materialWalls`,
    `wallJitterL` - the wall rules of `building-palette.ts` (a tower list
    from a height, material tags, a seeded L* jitter); all off in the
    default (`towerWalls` is `walls`, `towerFromM` infinite, the flag false,
    no materials, jitter 0).
  - `roads` (per `highway`), `roadSurfaces` (per `surface`), `sidewalk`,
    `defaultRoad`, `markings` (zebra paint, raw like the roads), `trackBed`
    and `trackRail` (railway tracks, raw too).
  - `barriers` (per `BarrierKind`), `barrierMaterials`.
  - `trees` (per `TreeKey`), `landUse` (per `GroundClass`).
  - `fieldTones` (exactly `FIELD_TONE_COUNT`, 10), `meadowTones` (exactly
    `MEADOW_TONE_COUNT`, 4), `fieldBoundary`: the ground tint's parcel and
    meadow tones and their boundary colour. The default derives them from
    its farmland and meadow (`field-parcels.ts.md`).
  - `forestBroadleafTones`, `forestNeedleTones` - the forest tile crowns'
    tones (`three/forest-renderer.ts` picks one per tree by its colour seed),
    1..`FOREST_MAX_TONES` each; the default is the forest look's six
    broadleaf and four darker conifer greens. `buildCity` never reads them.
  - It is the union of `PaletteColours`, `RoadColours` and `BarrierColours`,
    the parts each colour function reads, so a scheme can be passed straight
    to `seededBuildingColours`, `roadColour` and `barrierColour`.
- `DEFAULT_CITY_COLOUR_SCHEME` - today's colours, frozen, built by spreading
  each module's own default (`DEFAULT_PALETTE_COLOURS`,
  `DEFAULT_ROAD_COLOURS`, `DEFAULT_BARRIER_COLOURS`, `TREE_PALETTE`,
  `DEFAULT_GROUND_RGB`, `DEFAULT_LAND_USE_RGB`), never a copy of them.
- `validateCityColourScheme(unknown) -> CityColourScheme` - throws
  `RangeError` naming the first problem: not an object, a flag not boolean,
  a colour that is not an integer in 0..0xffffff (a hole in a sparse list
  included), an empty tone list, a
  forest tone list over `FOREST_MAX_TONES`, a field or meadow tone list not
  of its exact count, a map
  that is not a `Map`, a map missing one of the default's keys, or holding a
  key the default does not have, a `flatTownRoofs` that is not a list (an
  empty one is allowed), a `tagSoftening` outside 0..1, a `towerFromM` that is not a number above
  0 (infinite is allowed), a `wallJitterL` outside 0..`MAX_WALL_JITTER_L`
  (20) or not finite, a `materialWalls` that is not a `Map`, or one with a
  key that is empty, untrimmed, not lower case or holding a `;` list (the
  palette looks up the trimmed, lower-case first entry of a tag's list, so
  such a key would never be read) or a value that is not a colour.
  Returns its argument unchanged.
- `PAINTED_CITY_PALETTE` - the painted land cover's ground-facing colours,
  frozen, typed `GroundTintLook`: `ground` (the green-olive base
  `0xa9b56a`), `landUse` (every class of the default's map, in its order,
  each the tone of its nearest kind), `fieldTones` (the painted-ground
  prototype's ten parcel tones, in its order), `meadowTones` (four greens
  around the meadow tone) and `fieldBoundary` (`0x928843`, the prototype's
  translucent stroke laid over its first field tone, taken opaque). Spread
  it over a scheme: `{ ...DEFAULT_CITY_COLOUR_SCHEME, ...PAINTED_CITY_PALETTE }`
  keeps today's buildings, roads and trees.
- `PAINTED_TONES` - the palette's named tones (`base`, `meadow`, `field`,
  `paleField`, `village`, `built`, `scrub`, `forest`, `orchard`, `pitch`,
  `water`, `town`, `clay`, `court`), frozen. A land-use class takes: homes and farmyards `village`;
  farmland `field`; meadow, grass, park and cemetery `meadow`; orchard and
  allotments `orchard`; wood `forest`; scrub and wetland `scrub`; sand
  `paleField`; sport, pitch and playground `pitch`; water, town, clay and court
  their own; every other class (zoning, hard surfaces) `built`. `village` is also what a
  consumer can use for plates on the painted ground.
- `MAX_WALL_JITTER_L` (module-local) - 20, the largest `wallJitterL`.
- `FOREST_MAX_TONES` - 16, the longest forest tone list (the renderer's
  uniform array per look).

## Invariants & assumptions

- **No optional fields**: a missing colour is an error, not a fallback, so a
  scheme can never look half switched. A scheme is written as
  `{ ...DEFAULT_CITY_COLOUR_SCHEME, walls: [...], roads: new Map(...) }`.
- **Strict keys**: an extra map key is refused, because it is a typo that
  would never be read. `materialWalls` is the exception: its keys are
  `building:material` values, an open set, so any normalised key is allowed.
- **Colour space**: all values are sRGB hex. Building chunks (walls, roofs,
  barriers) are converted to linear light by `buildCity`; road chunks stay
  raw (a road hex renders lighter than the same hex on a wall); tree colours
  are converted by the renderer (three's `setRGB` in sRGB). The land-use
  tint's colour space follows its renderer (`three/ground-tint.ts`).
- The modules import no scheme: each colour function takes its own part with
  a module-local default, and this file composes them, so there is no import
  cycle.

## Examples

```ts
import { buildCity, DEFAULT_CITY_COLOUR_SCHEME } from "osm-h3/mesh";

const blueprint = {
  ...DEFAULT_CITY_COLOUR_SCHEME,
  honourColourTags: false,
  walls: [0xb8cce4],
  ground: 0x1b2a4a,
};
const city = buildCity(features, ground, {
  window,
  roads: true,
  colours: blueprint,
});
```

## Tests

- `colour-scheme.test.ts` - validation cases (the wall rules' fields too,
  and a scheme using them that passes), the buildCity boundary, the
  linear-versus-raw rule for a scheme's colours, trees from a scheme, the
  default forest tones and their cap, the parcel tones' counts and their
  derivation from the default's farmland and meadow, the colour tag rule for
  buildings and barriers, `roadsBySurface` at the Heidelberg fixture; the
  painted city palette spread over the default validates and carries only
  the five ground-facing fields, every land-use class takes one of
  `PAINTED_TONES`, and every tone, land-use mapping, parcel/meadow array
  and boundary value of the palette is pinned.
- `colour-scheme.property.test.ts` - any well-shaped scheme validates (with
  forest lists of 1-16 tones,
  arbitrary tower, material and jitter values); with tags painted over and
  the jitter off every building colour is a scheme tone; every road
  colour comes from the scheme.
- `colour-identity.test.ts` - the default, absent or explicit, reproduces
  the golden digests recorded before schemes at twelve sites, and a scheme
  with other forest tones still does (a city build never reads them).

## `MAX_CITY_LOOKS`

- `MAX_CITY_LOOKS = 4`: the most schemes one `buildCity` bakes (`CityOptions.looks`, `city.ts.md` "Looks"). Defined here, the lightest module both the mesh side and `three/ground-tint.ts` (its palette texture height) can import; `city.ts` re-exports it.
