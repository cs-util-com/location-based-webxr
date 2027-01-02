# `mesh/meadow-tufts.ts`

## Purpose

Says where tufts of grass and flowers stand round the user: few and large, close together
along paths, fences and trunks, loose in the open. `three/meadow-tufts.ts` draws them.

## Public API

- `buildMeadowTufts(features, { frame, groundHeightM?, box, centre }) -> MeadowTufts`:
  plants within 300 m of `centre` and inside `box`, both in the metres of `frame`. Empty
  buffers where nothing grows, beyond 85 degrees of latitude and for a box without an
  inside; a tuft whose height is no number is left out. Never throws.
- `MeadowTufts`: `tufts`, 8 bytes each, and `blocks` of 32 m, 6 numbers each. The type has
  the fields.
- `TUFT_KIND`: `turf`, `tall`, `ears`, `daisy`, `bloom`, `leaf`; the page's table of shapes
  has the same order. `TUFT_FIELDS`, `TUFT_BLOCK_FIELDS`, `TUFT_BLOCK_M`,
  `TUFT_HEIGHT_UNIT_M`: how the buffers are read. Package-internal but for the type.

```ts
const { tufts, blocks } = buildMeadowTufts(features, { frame, box, centre });
```

## Invariants & assumptions

- **The same tufts at every visit.** Each comes from its own cell of 1.6 m of a grid on the
  Earth, in bands of 0.1 degrees of latitude, and the raster lies on that grid too.
- **Nothing on a road, a rail, water or a pitch, or in a house.** Two rasters of 0.8 m hold
  the ground and how thick grass stands; each clearance adds half a texel.
- **The ground decides what grows** (`GROWTH`): lawns short, meadows high. A tuft carries
  the palette value of the paint under it, a meadow's own tone too.
- **Unmapped ground grows wild,** except between houses, in the sea, in deserts and in the
  ice. The climate (`region/climate.ts`) also picks the flowers and how much grass is in ear.
- **Clumps and gaps:** soft noise over the grid; an even spread reads as a pattern. A patch
  has one or two colours of flowers.
- **No edge:** from 200 m to 300 m of `centre` the tufts thin out to none. A page plants
  again when its user moves.
- Cost in the demo's worker, first build, with a browser that draws in software beside it:
  0.10 to 0.12 s and 0.14 to 0.22 MB (New York, Tokyo, open hills). A circle of 700 m took
  0.38 to 0.57 s.

## Tests

`meadow-tufts.test.ts`: what is kept free, thick and thin places, short and high, the same
from another origin, slopes, the paint's value, flowers, wild ground, the thin end, nothing
to plant. `meadow-tufts.property.test.ts`: any lawn, road, house and slope.
