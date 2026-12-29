# `open-water-surface.ts`

## Purpose

The open water of a map as one material for one mesh: sea, harbour, river, pond
and basin. A `MeshPhysicalMaterial` with water's index of refraction, patched with
the waves, the wind and the foam of `open-water-waves.ts`; the sky's mirror image,
the sun's glitter, haze and cloud shadows come from three.js and the page.

## Public API

- `new OpenWaterSurface({ near?, banks? })`
  - `near: { fromM, toM }`: whole up to `fromM` from the camera, gone from `toM`
    on, blended over what lies below. The material is transparent then and writes
    no depth; past `toM` a pixel ends before any wave is computed. RangeError
    unless `0 <= fromM < toM`. Changeable in `uniforms.uWaterNear`.
  - `banks: true`: foam along the banks, from the geometry's `shoreM`.
  - `material` (named `open-water`; its `color` is what one sees in the depth),
    `uniforms`, `update(seconds)` (RangeError for a negative or non-finite step),
    `dispose()`.
- `WATER_SIZE_ATTRIBUTE` (`waterSize`): over 0 and up to 1, the same on all of one
  body of water.
- `WATER_SHORE_ATTRIBUTE` (`shoreM`): metres to the nearest bank. Only asked for
  with `banks`.

## Invariants & assumptions

- The surface is horizontal (world +y up) and seen from above. Not for instanced or
  batched meshes.
- **`waterSize` is required.** A geometry without it reads 0, and the water is not
  drawn sensibly.
- **Far water leans to the viewer.** Of waves too small to see, those that face the
  viewer show the most, so the mirror is tilted by their variance: without it the
  far water is a bright sheet of the horizon's colour.
- Ruffled water is darker, which keeps the wind's patches visible from high above,
  where little sky is mirrored.
- **The waves shade the water's own colour** (`OPEN_WATER.relief`), not only its
  mirror image. Under a map's dim sky the mirror image alone leaves the water
  flat from above; under a bright one more than this looks blotchy.
- Foam ends where a pixel is longer than 1.6 m, before it could flicker.
- Each set of options has its own program. Haze and cloud shadows chain after it.
- A chunk three.js no longer has throws at the first compile, by name.

## Example

```ts
const water = new OpenWaterSurface({
  near: { fromM: 800, toM: 1300 },
  banks: true,
});
haze.applyToObject(new THREE.Mesh(geometry, water.material));
water.update(dtSeconds); // each frame
```

## Tests

`open-water-surface.test.ts` - the reflection of water, the attributes, no banks
unless asked, the near range, a program per set of options, the haze, each missing
chunk by name, the clock.
