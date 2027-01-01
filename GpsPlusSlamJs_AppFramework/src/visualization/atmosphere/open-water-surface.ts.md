# `open-water-surface.ts`

## Purpose

The open water of a map as one material: sea, river, canal and pond in one mesh,
drawn near the camera over a painted ground.

## Public API

- `new OpenWaterSurface({ near: { fromM, toM }, rim? })` - whole up to `fromM` from the
  camera, gone from `toM` on. RangeError unless `0 <= fromM < toM`.
  - `rim: { leanM, fadeM, map: { paint, fromM, toM } }` - the soft end of a mesh that is
    cut off at a box: `leanM` inside its nearest side the water begins to take `paint`, the
    colour of the map it ends on, has all of it at `fadeM` and fades from there. Where that
    map itself has faded out (`fromM` to `toM` from the camera) the water keeps its own
    colour. RangeError unless `0 < fadeM < leanM` and `0 <= fromM < toM`.
  - `setRimReach({ leanM, fadeM })` - another width of the rim while it is drawn, such as
    one that grows with the camera's height. RangeError unless `0 < fadeM < leanM`.
  - `setRimBox({ minX, minZ, maxX, maxZ })` - that box, in the geometry's metres. A surface
    with a rim is not drawn before it has one.
  - `material` - transparent, writes no depth.
  - `setTime(seconds)` - the clock of the waves. RangeError for a time that is not
    finite.
  - `setPatternOrigin(x, z)` - where the geometry's origin lies in the pattern,
    metres.
  - `setPaint(rgb)` - the colour of the painted water below, sRGB `0xrrggbb`.
  - `uniforms`, `dispose()`.
- `OPEN_WATER_ATTRIBUTES` - the names of what the geometry says per vertex: `waves`
  (the waves' length as a share of the open sea's), `shoreM` (metres to the bank),
  `surf` (how much foam lies there), `wake` (0 to 1) and `flow` (metres a second
  along x and z). A geometry without them has no waves: all are needed.

## How it works

- **Patches of noise that float.** Each place shows a patch of `water-noise.ts` for
  5 s. While it lives the current and the wind carry it and it changes from one
  surface to another; at its birth and death it is invisible. Two generations
  overlap. Their contrast is evened out, so nothing pulses.
- The clock runs ahead or behind from place to place, by slow noise read at the
  vertices, so neighbours show different parts and no repeat is seen from far up.
- A third read is ripples within 150 m and gusts beyond; it is at zero in between.
- Foam: thin threads at banks, in wakes and on the steepest waves. In a wake they cover
  nearly all of the water below them, elsewhere at most 60 %: wakes are what shows that a
  river streams, and they lie in the shade of bridges.
- **A light line along the bank**, by `surf`: about 20 cm wide, torn by the waves that
  arrive, coming and going by 30 cm in 10 s; at the sea a second, fainter one 2 m
  farther out. It fades out while a pixel grows from 5 to 17 cm, and is not held at a
  least width: from far up it would be a drawn outline.
- What a pixel is too coarse to show widens the sun's glitter instead.
- **It mirrors the sky that is drawn over it:** `atmHazeDrawnSky` of `atmosphere-haze.ts`,
  with the pale veil at the horizon, and under a globe the globe's sky. The baked
  environment has neither, and waves that mirror it have no pale crests. Without the haze,
  or with it in `'fog'` mode, the environment is mirrored. Clouds are not mirrored.
- Three reads of the waves for each pixel, a fourth within 5 m of a bank, one of the
  sky, and one of the environment for the light from all sides.

## Invariants & assumptions

- **Why a patched `MeshStandardMaterial` and not a shader of its own:** three hands it
  the scene's environment and every light, and the cloud shadows and the haze patch
  it like the ground beside it. So both stand in the same light where they meet. The
  first directional light is the sun; the others are not read.
- three's light sums are taken out: water is a dark body under a mirror.
- **Time is wrapped in double precision,** each part at its own period. The count of
  lives starts again after 1024 (85 minutes), and the luck of a patch is a multiple of
  1/1024, so nothing jumps there.
- **The pattern belongs to the place, not to the geometry's frame:** whoever moves the
  origin says so with `setPatternOrigin`. Whole precision within 20 km.
- **No edge at the hand-over:** from 0.4 times `fromM` on the water leans towards the
  paint's colour in the same light. Seen flat, the fade alone is a few pixels high,
  and there the lean is even on the screen instead of in metres. With the haze the water
  keeps its mirror as it leans, so the paint below has to mirror the sky as well: its
  material names its water to the haze (`ATM_HAZE_WATER`), or at sunset bright waves end
  at dark paint.
- **The colour before the fade at a rim as well,** or the map's names shine through dark
  water. All of the rim's code stands behind the define `WATER_RIM`, so a surface without
  a rim compiles to the program it had.
- The surface is horizontal (world +y up) and seen from above. The wind has one
  fixed direction and strength.
- Vertices at most about 35 m apart: wind and clocks are straight between them.
- three compiles both stages with `highp`; what needs it says so itself.

## Example

```ts
const water = new OpenWaterSurface({ near: { fromM: 800, toM: 1300 } });
geometry.setAttribute(OPEN_WATER_ATTRIBUTES.shoreM, shoreM);
// ... and the other four
scene.add(new THREE.Mesh(geometry, water.material));
// Each frame:
water.setTime(seconds);
```

## Tests

`open-water-surface.test.ts` - the attributes and uniforms, three's light sums gone,
far pixels end first, the rim and a program without one, the lean to the paint, the foam of wakes, no range, cloud shadows and haze, the drawn sky in the
mirror, every chunk it needs, the
clocks after a day and at the end of their count. How it looks is not tested.
