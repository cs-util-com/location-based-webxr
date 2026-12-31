# `relief-water.ts`

## Purpose

A city's exact water on the globe's relief: the shared water (`open-water-view.ts`)
and the relief cut open where it lies. The water is level and the relief shows the raw
heights, which hold bridges and banks as ridges: uncut they stand out of a river like
islands. The heights themselves stay as they are, because a page reads the ground from
them (the Tour Editor stands what a creator places on it).

## Public API

- `createReliefWaterCut({ renderer, maskPx })` - one per view; it may outlive a city.
  - `patch(tiles)` - every model the tile set loads from now on can be cut. Before the
    haze's patch, which has to be the last.
  - `open(geometry, root, camera)` - once per frame: cuts where `geometry`, in the
    frame of `root`, lies near the camera. `close()`, `isOpen`, `dispose()`.
- `createReliefWater({ root, cut, look, paint?, haze? })` - the `CityWaterLayer` that
  `createGlobeCity`'s `createWater` returns:
  - `show(built)` - another water, undefined for none;
  - `setShare(share)` - fades with the city, 0 to 1;
  - `step(camera, atMs)` - once per frame, before the relief is drawn;
  - `dispose()`.
  - `haze` gets the drawn object once, to put the page's air on it: the water mirrors
    the haze's sky, and one flat light without.
- `cityWaterQuality(tier, reducedMotion)` - `{ look, maskPx }`: low is still water,
  medium and high move; the mask has 1024 points a side, 2048 on high. Less motion
  asked of the system is still water on every tier.
- `RELIEF_CUT` - from 650 m the ground comes back grain by grain, at 800 m it is whole.

A shader of the relief without one of three.js's anchors throws when it is compiled,
naming the anchor.

## Invariants & assumptions

- **Cut only under whole water.** While the city fades in, is hidden, is another place's
  or has its water out of reach, the ground is closed. A hole shows the coarse globe.
- **The cut ends where the water begins to fade** (`WATER_NEAR.surface.fromM`).
- **A tile without its picture yet is not cut.** The stand-in for the picture takes two
  textures, and with the street map and the mask that would be 17 on a phone that reads
  16 (`globe-sea.samplers.test.ts` counts them). It is cut once its picture is there.
- **A bank keeps its ground:** a point is cut only where all four texels round it are
  water, so at the bank the ground reaches up to a texel under the water.
- **The mask goes with the camera:** 1800 m a side, drawn again after 100 m or for other
  water. That is 0.9 m a point at 2048 and 1.8 m at 1024, one byte each. A mask over all
  of a city's 4.8 km would need seven times the memory for the same grain.
- The mask is one draw of the surface from straight above, in the frame of the city.
- The distance is the ground's own to the camera, so the cut and the water, whose fade
  goes by the same measure, end together.
- Past 800 m the raw ground stands out of the water again where it is higher.

## Example

```ts
const cut = createReliefWaterCut({ renderer, maskPx });
cut.patch(relief.tiles);
air.haze(relief.tiles);
createGlobeCity({
  // ...
  createWater: (root) =>
    createReliefWater({ root, cut, look, haze: (o) => air.hazeObject(o) }),
});
```

## Tests

`relief-water.test.ts` - when the mask is drawn again, the city's frame, open and
closed in every state, the fade, the tiers, the shader's key, and that the folder takes
no value from the rest of the package. The picture itself was looked at in a browser.
