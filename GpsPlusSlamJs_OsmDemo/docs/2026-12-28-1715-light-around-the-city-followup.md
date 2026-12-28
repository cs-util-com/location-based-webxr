# Shadows, trunks and the three trials around the city: what is open

- **Frame time on a phone** with `cityShadows`, `treeform=trunk`, `cityhaze`,
  `fartown`, `streetlight` and `nightbase`: unmeasured. The first two are off there until it
  is known, and the trials are off everywhere.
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
- **Country roads glow at night** when the map has no `lit` tag for them. Whether a
  road runs through a town could come from the built-up ground.
