# `world-haze.ts`

## Purpose

The globe's haze on the demo's materials for one frame, while the globe draws
around the city. Uniforms only, so nothing compiles.

## Public API

- `globeAirFrame(city, relief, altitudeM) -> { shareClouds, visibilityKm, hazeShare }`: what the
  globe's air is stepped with each frame: the city's visibility
  (`hazeVisibilityKm` of its atmosphere, read at the call) the cloud
  shell's share from the globe's relief and `hazeShareAt`. Does not throw.
- `hazeShareAt(altitudeM)`: how much of the haze stays at a camera height: all
  up to 800 m, a fifth from 6 to 80 km, all again from 3000 km on, where the
  same air is the Earth's blue rim.
- `takeGlobeHaze(haze, globeSky, strength, exposureRatio, cameraHeightM) -> () => void`:
  gives `haze`, the demo's, the globe's sky (`globeSky`, the `HazeSource` the
  globe's own haze reads: `GlobeViewAir.hazeSource()`), the extinction of that
  sky's visibility at the camera's height times `strength` (and `strength`
  as the scale of the mean along the view), and no veil and no rim of its own. A haze built with the mean
  density along the view (`AtmosphereRigOptions.hazeAlongView`) has it
  switched on for the frame, as the globe's haze has it, and reads the light
  along the view from the globe sky's two tables. `cameraHeightM`,
  the camera's true height over the ellipsoid, is the city's ground for the
  frame (its y up; none at 0 m or below). The returned function puts every
  value back. Does not throw.

## Invariants & assumptions

- **One air on both sides of the city's edge.** Everything of the air,
  visibility included, comes from `globeSky`; the demo's own visibility is
  not read here. The demo hands its visibility to the globe's sky
  (`globeAirFrame`, stepped by `world-globe.ts`). Two visibilities would show
  as a border: with the city in 9 km and the globe in 60 km, seen from 900 m
  up, the city 8 km away has 64 % haze (green) and the land right behind it
  18 %.
- The share is one number for both sides (`world-globe.ts` hands it to both),
  or it would show as an edge. From above, the whole haze lay over the land as
  a blue veil from about 10 km up; a fifth leaves haze towards the horizon
  only, where the way through the air is long.
- The veil's colour is premultiplied by its strength, so both are set to zero.
- The mean density along the view on both sides: the globe's haze takes it
  (`world-globe.ts`), so the city's must, or the land on either side of the
  square's edge takes a different haze from about 10 km up. The Mie share
  of the mean uses the globe sky's `atmMieExtinction`.
- The mean starts at the camera's true height on both sides: the globe's
  haze has it as its ground (`globe-view-air.ts`), the city's gets it here.
  The sky's observer is rounded in steps: a way that starts from it ends
  hundreds of metres above or below the land, and its haze jumps at every
  step. As a ground it also cuts the city's way at the ground sphere, as the
  globe's is.
- `exposureRatio` is the globe's exposure over the city's: the haze is light of
  its own and must come out as bright on both sides, unlike the ground, whose
  colours carry the difference themselves (`ground-base.ts`).

## Examples

```ts
const globeSky = air.hazeSource(); // null where there is no ground sky
const back =
  globeSky === null
    ? undefined
    : takeGlobeHaze(
        view.atmosphere.haze,
        globeSky,
        strength,
        far / near,
        altitudeM,
      );
renderer.render(scene, camera);
back?.();
```

## Tests

`world-haze.property.test.ts`: the share by height, in its range and without a
jump. `world-haze.test.ts`: the city's visibility handed to the globe's air as it
is at that frame, with the cloud shell's share; never less haze behind the
city's edge than before it, and the extinction of the globe sky's visibility
at the camera's height (four visibilities, four heights, four edges from right
under the camera to 14 km over the ground, three visibilities of the
demo's own), the veil's colour out and back, the same brightness with
two unequal exposures, the globe's sky and its whole strength, the mean
density along the view on for the frame and back off after it (and left
absent on a haze without the option), the globe sky's two light tables for the
frame and its own after it, and the camera's true height as the
ground for the frame and the old ground back after it.

No test data required.
