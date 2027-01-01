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
  - `open({ geometry, box, rim }, root, camera)` - once per frame: cuts where that water, in the
    frame of `root`, lies inside its box, finest near the camera.
  - `setHole(on)` - whether `open` makes a hole (the default). Without one the relief is
    whole and lies behind the water in depth everywhere.
  - `close()` - whole, and where it was in depth; `isOpen` - whether there is a hole;
    `dispose()`.
- `createReliefWater({ root, cut, look, map, haze? })` - the `CityWaterLayer` that
  `createGlobeCity`'s `createWater` returns:
  - `show(built)` - another water, undefined for none;
  - `setShare(share)` - fades with the city, 0 to 1;
  - `step(camera, atMs)` - once per frame, before the relief is drawn;
  - `dispose()`.
  - `map` is the street map's water on the relief: its colour (`paint`), and from where
    to where the map fades out, metres from the camera.
  - `haze` gets the drawn object once, to put the page's air on it: the water mirrors
    the haze's sky, and one flat light without.
- `cityWaterQuality(tier, reducedMotion)` - `{ look, maskPx }`: low is still water,
  medium and high move; the mask has 1024 points a side, 2048 on high. Less motion
  asked of the system is still water on every tier.
- `cityWaterRim(heightM)` - how the water ends inside its box, `{ leanM, fadeM }`: from
  `leanM` before the end it takes the map's colour, over the last `fadeM` it fades. 200 and
  60 m up to 1,000 m over the city's origin, growing evenly to 600 and 300 m at 2,500 m.

A shader of the relief without one of three.js's anchors throws when it is compiled,
naming the anchor.

## Invariants & assumptions

- **Cut only under whole water.** While the city fades, is hidden, is another place's
  or has its water out of reach, the ground is closed. A hole shows the coarse globe.
- **While the city fades, its ground stays behind the water in depth,** everywhere under
  it. The editor's city fades out from 20 km up, where its water is still nearly opaque:
  ground that is only closed hides the river at once. It goes by the city's share, not by
  a height: the share follows the height over the ellipsoid, and a town high in the
  mountains is nearer than that. At share 0 the ground is untouched.
- **The river is water as far as the city is drawn, from any height.** The street map
  fades out 2.4 km from the camera, and beyond it the relief is dark and shows no river.
  An end by the camera's distance would lie across the river in the middle of the city.
  The city itself is gone at 30 km, the surface at 35.
- **The water ends at the box it was built for, not at a fixed distance:** on some sides
  the map data ends after 1.3 km instead of 2.4.
- **The rim is narrow near the ground and wide from high up.** The data may end 300 m from
  the camera, and a wide rim greys the river there; a narrow one seen from 2,500 m is a
  straight line across a lake. The water and the cut get the same rim in the same frame.
- **The cut ends where the water begins to fade,** and there the water has the map's
  colour already: what stands out of it does not show, and no name shines through dark
  water. Where the map has faded out the water stays dark, like the ground there.
- **The relief lies 30 m farther back in depth where the water fades** (`BEHIND_M`, along
  the view): it is whole there, and its ridges would hide the fading water at once, in a
  straight line. Only the depth moves, so the ground looks the same. Water behind a bank
  may show through it by as much, in that strip only; close to the camera by at most a
  tenth of the way to the ground.
- **The same where the water fades with its distance,** 20 to 35 km from the camera,
  sideways too: no hole there, and the relief lies a hundredth of the way farther back.
  Closed without that, the relief's coarse far tiles cover the river at once.
- **A tile without its picture yet is not cut.** The stand-in for the picture takes two
  textures, and with the street map and the mask that would be 17 on a phone that reads
  16 (`globe-sea.samplers.test.ts` counts them). It is cut once its picture is there.
- **A bank keeps its ground:** a point is cut only where all four texels round it are
  water, so at the bank the ground reaches up to a texel under the water.
- **One texture, two pictures of the water** from straight above, in the frame of the
  city: red is 1800 m a side round the camera (0.9 m a point at 2048, 1.8 m at 1024), for
  a bank seen from close by; green is all of the city's box, at most 4.8 km (2.3 m and
  4.7 m a point), for what is farther. One texture because the relief has no unit left for
  another; two bytes a point. Both are drawn again for other water and after
  100 m, or after a tenth of the camera's height where that is more.

## Example

```ts
const cut = createReliefWaterCut({ renderer, maskPx });
cut.patch(relief.tiles);
air.haze(relief.tiles);
createGlobeCity({
  // ...
  createWater: (root) =>
    createReliefWater({ root, cut, look, map, haze: (o) => air.hazeObject(o) }),
});
```

## Tests

`relief-water.test.ts` - when the mask is drawn again, the city's frame, open and
closed in every state, the fade, the two pictures of the mask, the end at the city's edge and far away and the depth there, the depth while the city
fades (the shader's own sums are run), any height, the tiers, the shader's key, and that the folder takes
no value from the rest of the package.

`relief-water.property.test.ts` - the rim is one the water takes at any height, and only
ever widens with it.
