# city-look.ts

## Purpose

The city's look on the page: one owner for the colours the drawn city wears
and how bright its neutral surfaces are. It holds the scheme of the mesh
being drawn (through what it last followed), the time-of-day look weights,
the shared look mix (`LookMix`), the plates' colour, the fixed scheme's
brightness trim and the noon gain, so a rebuilt city, a new set of weights
and a scheme switch all read the same held values. `BuildingView` owns one
and draws the city only through it.

The state the app is ABOUT (the chosen scheme, the sun) lives in the Redux
store; this module holds three.js objects and what was last drawn from that
state, which is why it is a class and not store state.

## Public API

- `new CityLook({ root, setGroundColours, expectGround, setLandUseLookWeights })`
  - `root`: the city's `Object3D`; buildings, roads, plates and trees are
    drawn under it.
  - `setGroundColours(ground, slope, water)`: the ground material colour (sRGB
    `0xrrggbb`), slope colours (linear) and the water (sRGB).
  - `expectGround(ground, water)`: the ground's and the water's colour until the
    first city (sRGB).
  - `setLandUseLookWeights(weights | undefined)`: the land-use tint's weights.
- `mix` - the shared `LookMix` every look material of a time-of-day build reads.
- `lookWeights` - the weights last set, undefined while a fixed scheme is drawn.
- `drawnScheme` - the scheme last followed (`AR_COLOUR_SCHEME` for a build
  that names none), undefined before the first.
- `neutralSurfaceFactor` - the noon gain times the trim, as buildings and
  roads wear it.
- `followScheme(scheme, lookWeights)` - follows the scheme a part was BUILT
  in: `"timeofday"` takes `lookWeights`; any other name (unknown names fall
  back to `AR_COLOUR_SCHEME`, as `colourSchemeOf` does) clears the weights and
  sets that scheme's ground, slope, plates and brightness trim.
- `expectScheme(scheme, lookWeights)` - the scheme of the city still to come:
  only the empty ground takes its colour, and `drawnScheme` and `lookWeights`
  stay undefined. Does nothing once a scheme was followed. `RangeError` for
  weights `mixedPageLook` refuses.
- `setLookWeights(weights | undefined)` - with weights: the trim weights go
  to the mix (`mixedPageLook`), the material trim to 1, and the land-use
  tint, the drawn trees, the drawn plates and the ground follow. Undefined
  clears the blend (the land-use tint's weights too). `RangeError` for
  weights `mixedPageLook` refuses, before any write.
- `setBrightnessTrim(trim)` - `RangeError` outside
  `MIN_BRIGHTNESS_TRIM`-`MAX_BRIGHTNESS_TRIM`; returns whether it changed.
- `setSurfaceGain(gain)` - the noon gain (`surfaceGainAt`); `RangeError`
  unless positive and finite, and then nothing changes.
- `draw(city, layers, context)` - brings the root to the `PlacedCity` through
  `city-parts.ts`: a part is on the mix only when it was built as the blend AND
  weights are held, new trees mixed then; the plates in the held colour; the
  neutral surfaces at the held gain times trim. Returns `{added, stats}`.
- `clear()` - removes and disposes the drawn city and what `city-parts.ts`
  keeps for the next one. A city that comes back is emptied by a `draw` of no
  parts instead.
  The context omits `plateColour` and `looks`: this module decides both, so a
  caller cannot pass a plate colour that disagrees with the mesh.

## Invariants & assumptions

- Under look weights the material trim is 1: each look's trim is folded into
  the mix's weights, and a trim on the material too would brighten twice.
- A fixed build always gets its own scheme's trim back (`followScheme`).
- The page calls `followScheme` for every new part BEFORE drawing it, so the
  held plate colour and weights belong to the newest part.
- Plates are found by `userData[LANDUSE_PLATE_TAG]` (`mesh-layers.ts`);
  their colour is not touched by the surface gain.
- Every setter is a uniform, colour or material write, never a rebuild.
- **The trees re-mix in steps:** `setLookWeights` re-mixes the drawn trees'
  colours (a write per tree instance, the costly part of a sun step) only
  once a weight has moved by `TREE_MIX_STEP` (1/255, one step of an 8-bit
  colour channel) since their last mix, or once the weights reach a plateau
  (a weight of exactly 1) the last mix had not, so a plateau shows its look
  exactly; the other layers follow every call. A newly drawn mesh always
  mixes its trees at the held weights, and the next move is measured from
  them (the view clears the root before a draw, so every drawn tree is at
  them).
- **When the step gate saves work:** the timelapse plays 18 degrees of sun
  (12 to -6) in T seconds, so at 60 fps a frame moves a weight by about
  18 / (60 T w) across a blend w degrees wide. That stays under one step
  only for T > 76.5 / w: about 26 s in the 3 degree day to golden blend,
  38 s in the 2 degree golden to dusk blend, 51 s in the 1.5 degree dusk to
  blue blend, twice that at 30 fps. A shorter timelapse re-mixes the trees
  on every frame of a blend. The real clock (`?now=1`) steps every 10 s;
  near the horizon the sun moves about 0.15 to 0.25 degrees a minute, so a
  clock step inside a blend moves a weight by about two steps or more and
  re-mixes every time, which at one mix per 10 s costs nothing that shows.

## Examples

```ts
const look = new CityLook({
  root: group,
  setGroundColours: (g, s) => view.setGroundColours(g, s),
  expectGround: (g, w) => landUse.expectGround(g, w),
  setLandUseLookWeights: (w) => landUse.setLookWeights(w),
});
look.followScheme(mesh.colourScheme, weights);
const { stats } = look.draw(placedCity, layers, context);
look.setLookWeights([0, 0.5, 0.5, 0]); // a sun step: no rebuild
```

## Tests

`city-look.test.ts`: a time-of-day mesh drawn after a trimmed fixed build
(material colour equals the gain, mix `(0, trimGolden, 0, 0)`, look
attributes and no `color`, mixed plates); a following fixed build gets its
trim back and its plain colours; moving weights recolours the drawn plates,
ground and land use; the trees re-mix only after a step, always on reaching
a plateau, and measure the next move from the weights a draw used; bad
weights change nothing; the expected ground is the one the first part brings,
and a drawn city is not touched by it. Two source-text checks pin
that `BuildingView` and `main.ts` route through this module, since neither
can run in the unit suite. The first test was seen to fail with the reset of
the trim to 1 removed.
