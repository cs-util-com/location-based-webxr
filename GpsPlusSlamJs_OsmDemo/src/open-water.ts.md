# `open-water.ts`

## Purpose

The exact water near the camera and the fountains' jets, as the 3D view holds
them: two draws over the painted ground, the hand-over to the paint farther out,
and the answer to whether any of it moves in this picture.

## Public API

- `new OpenWaterView(parent, look)` - `look` is `still` or `moving`; for `paint`
  the view makes none.
  - `show(built, placed, withModels?)` - draws a worker reply's water. `placed` is the
    frame it was built in (`placement`) and its `shift` into the frame of now. The same
    `built` again only moves it; undefined draws none.
  - `follow(camera, isWanted)` - once per frame, before the draw. `isWanted` is
    whether the painted ground is there to lie on. The surface is hidden when all
    of it is farther than it is drawn.
  - `isShown` - whether the surface is drawn, over the paint's shore.
  - `advance(atMs)`, `seconds` - the clock of waves and jets.
  - `wantsFrame(camera)` - whether moving water or a jet is near and in the
    picture. Asked after the draw; false in the `still` look.
  - `setPaint(rgb)` - the scheme's painted water, sRGB: far off the surface leans
    towards it, so that no edge shows at the hand-over.
  - `dispose()`.
- `WATER_NEAR` - three ranges in metres from the camera: the paint's `shore`
  (500 to 800), the `surface` (800 to 1300), the `jets` (250 to 400).
- `WATER_MOVES_M` - 450: nearer water moves.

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
- **No flicker.** The surface lies 2 cm over the ground's own triangles, which are drawn
  a little farther back (`GROUND_OFFSET`), writes no depth and is drawn before all
  other blended things.
- **No offset on the water itself.** Pulled towards the camera it covered the roads
  6 cm over it at flat angles, and low bridges sank.
- **A frame is asked for only by what is seen.** The worker names spheres of about
  100 m that hold the water; one of them within `WATER_MOVES_M` and in the
  picture is enough. Water behind a house still counts.
- Beside the globe the view draws every frame anyway once the page has loaded
  (`world-trial.ts`), so the question matters where the globe is not there.
- The clock steps by 0.1 s at most, so that waves go on where they stopped.
- One material for the view's life: a program is linked once.
- Nothing of it casts or receives shadows.
- With the points of interest switched off, the jets on their models go too; those of
  mapped basins stay, and a basin with such a point in it gets its own jet instead.

## Example

```ts
const water = new OpenWaterView(content.root, "moving");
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

`open-water.test.ts` - near and in view or not, jets, those on a hidden model, a basin with a point in it, the still look, the clock
after a pause, the shift, waves that stay when the frame moves, freed buffers and the kept material, the order of the
ranges, the order of ground, water and road by depth. `building-view-content.test.ts` - the lines of the view that ask.
