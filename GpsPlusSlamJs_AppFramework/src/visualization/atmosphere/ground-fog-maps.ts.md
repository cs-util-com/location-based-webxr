# `ground-fog-maps.ts`

## Purpose

All that the ground fog looks up, in one texture of 288 by 258 half floats: the
land's map and the map of the city's edge side by side, and a noise that repeats
in the channel both leave free.

One texture, because a fragment program may read only 16 on many phones, and the
globe's relief reads up to 15 without the fog. With more than 16 it does not link
there, and the globe is not drawn. **One combination is still too many:** a street map
laid over a relief tile whose own picture is not loaded yet, under the fog (17).
No page draws it; one that wants to must share another texture first.

## Public API

- `createFogMaps() -> { texture, setEdge, setLand }`: `setEdge` takes
  `FOG_EDGE_CELLS` (96) squared numbers, `setLand` `FOG_LAND_CELLS` (192) squared
  times three. RangeError for another size. The caller disposes `texture`.
- `FOG_MAPS_GLSL`: `fogNoiseAt(at)`, repeating after 1; `fogLandTexel(at)` and
  `fogEdgeTexel(at)`, a place from 0 to 1, clamped to their own part.
- `evenlySpread(values)`: each value's place among all, so that a threshold is the
  share of the land below it.

## Invariants and assumptions

- **No part shows in another:** the lookups stay half a texel inside theirs, and the
  noise has its first texels again around it.
- **No mipmaps:** a coarser level would mix the parts. The fog is smooth over many
  texels, so nothing shimmers.
- Half floats hold whole metres exactly up to 2048 and every 4 m up to 8192, which
  is finer than the fog's rims.

## Tests

`ground-fog-maps.test.ts`: the parts kept apart, the noise around its border, a
wrong size, the even spread. `ground-fog.property.test.ts`: the even spread keeps
the order.
