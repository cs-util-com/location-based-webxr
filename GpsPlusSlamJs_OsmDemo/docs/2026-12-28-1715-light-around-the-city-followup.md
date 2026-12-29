# Shadows, trunks and the three trials around the city: what is open

- **Frame time on a phone** with `cityShadows`, `treeform=trunk`, `cityhaze`,
  `fartown`, `streetlight` and `nightbase`: unmeasured. The first two are on by
  default on every device, a phone with the smaller shadow maps;
  `cityShadows=off` and `treeform=crown` switch them off. The trials are off
  everywhere without their keys.
- **Trees cast no shadow** ([`city-shadows.ts`](../src/city-shadows.ts.md)): they
  only receive the houses'. Their cost in the shadow maps is unmeasured.
- **Trunks on far trees:** each far tree has 26 triangles instead of 20, in every
  loaded cell: 369,000 more in central Paris. Beyond a few hundred metres the
  crown alone would do.
- **The far town where a city really ends at the edge**
  ([`city-surroundings.ts`](../src/city-surroundings.ts.md)): the loaded cells
  cannot say what lies beyond them. The satellite picture's colour could.
- **The bounds of the town share, and the haze's density and height,** were set by
  eye on three cities and not swept.
- **The night's correction lifts the haze as well**
  ([`night-base.ts`](../src/night-base.ts.md)): the haze is mixed in before the
  tone curve, so far land in full haze takes the correction for dark colours too,
  while the sky behind it is drawn with the plain curve. Worked out for full
  haze: linear (0.12, 0.06, 0.04) shows as (85, 48, 25) in the sky and as
  (97, 69, 56) on the land. Not seen in a picture so far, where the haze is never
  full. Should it show: weight the correction by what the haze leaves of the
  surface.
- **Joining the lamps of all cells** (`joinStreetLights`) runs on the page's thread
  whenever a cell arrives: about 60 ms for 21,000 lights on a desktop processor,
  250 ms for 105,000. On a phone it is unmeasured.
- **Country roads glow at night** when the map has no `lit` tag for them. Whether a
  road runs through a town could come from the built-up ground.
