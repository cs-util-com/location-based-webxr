# `open-water-view.ts`

## Purpose

The exact water near the camera and the fountains' jets, as a 3D view holds
them: two draws over the ground, the hand-over to what lies below farther out,
and the answer to whether any of it moves in this picture. The drawing half of the
water of OsmDemo and of the Tour Editor (there through `relief-water.ts`);
`buildCityWater` of the Osm library is the building half.

## Public API

- `new OpenWaterView(parent, look, ground)` - `look` is `still` or `moving`.
  `ground.liftM` is how far over the levelled ground the surface is drawn,
  `ground.shiftBetween(built, now)` the way from one frame into another; an app whose
  frame never moves leaves it out. `ground.surface` is where the surface ends
  (`OpenWaterOptions` of the framework): left out it is `WATER_NEAR.surface`, over a
  painted ground. The box of its rim is the water's own `box`.
  - `show(built, placed, withModels?)` - draws a worker reply's water. `placed` is the
    frame it was built in (`placement`) and its `shift` into the frame of now. The same
    `built` again only moves it; undefined draws none.
  - `follow(camera, isWanted)` - once per frame, before the draw. `isWanted` is
    whether the ground it lies on is there. The surface is hidden when all
    of it is farther than it is drawn.
  - `isShown` - whether the surface is drawn, over the paint's shore.
  - `geometry` - the surface's triangles; another object after another water was
    shown. `relief-water.ts` draws its mask from them.
  - `advance(atMs)`, `seconds` - the clock of waves and jets.
  - `wantsFrame(camera)` - whether moving water or a jet is near and in the
    picture. Asked after the draw; false in the `still` look.
  - `setRimReach({ leanM, fadeM })` - how far inside its box the rim of `surface.rim` begins.
  - `setPaint(rgb)` - the scheme's painted water, sRGB: far off the surface leans
    towards it, so that no edge shows at the hand-over.
  - `dispose()`.
- `WATER_NEAR` - three ranges in metres from the camera: the paint's `shore`
  (500 to 800), the `surface` (800 to 1300), the `jets` (250 to 400).
- `WATER_MOVES_M` - 450: nearer water moves.
- `CityWater` - the worker's water, as far as this file reads it: the Osm library's
  type of that name fits. Written out, because this package does not depend on that
  library.
- `boxOf(built)` - where that water is cut off, in the axes of its surface.

`show` throws a `RangeError` for a jet that is not finite (`FountainSpray`).

## Invariants & assumptions

- **No hard line between surface and paint.** First the paint's shore turns from
  land to water, under the whole surface, then the surface fades over it. The
  other way round a rim of land shines through.
- **The waves stay in their place when the frame moves:** the pattern belongs to the
  frame of the first water shown. Beyond 20 km it begins anew, or far numbers would
  lose their last digits.
- The water is the framework's `OpenWaterSurface`; the mesh says at every vertex how
  long the waves are, where the bank is and how the water flows.
- **No flicker.** In OsmDemo the surface lies 2 cm over the ground's own triangles,
  which are drawn a little farther back (`GROUND_OFFSET`). It writes no depth and is
  drawn before all other blended things.
- **No offset on the water itself.** Pulled towards the camera it covered the roads
  6 cm over it at flat angles, and low bridges sank.
- **A frame is asked for only by what is seen.** The worker names spheres of about
  100 m that hold the water; one of them within `WATER_MOVES_M` and in the
  picture is enough. Water behind a house still counts.
- The clock steps by 0.1 s at most, so that waves go on where they stopped.
- One material for the view's life: a program is linked once.
- Nothing of it casts or receives shadows.
- With the points of interest switched off, the jets on their models go too; those of
  mapped basins stay, and a basin with such a point in it gets its own jet instead.

## Example

```ts
const water = new OpenWaterView(content.root, "moving", {
  liftM: WATER_LIFT_M,
  shiftBetween: partShift,
});
water.show(reply.openWater.built, {
  placement: reply.openWater,
  shift: partShift(reply.openWater, now),
});
// Each frame:
water.follow(camera, true);
water.advance(atMs);
// After the draw:
if (water.wantsFrame(camera)) requestFrameLater();
```

## Tests

`open-water-view.test.ts` - near and in view or not, jets, those on a hidden model, the still look, the clock
after a pause, the shift, waves that stay when the frame moves, freed buffers and the kept material, the order of the
ranges. OsmDemo's `open-water-layers.test.ts` - a basin with a point in it has one jet
(with the Osm library's own jets), and the order of ground, water and road by depth;
its `building-view-content.test.ts` - the lines of the view that ask.
