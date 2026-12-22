# `world-haze.ts`

## Purpose

The globe's haze on the demo's materials for one frame, while the globe draws
around the city (`?world`, a trial). Uniforms only, so nothing compiles.

## Public API

- `takeGlobeHaze(rig, sky, strength, exposureRatio, cameraHeightM) -> () => void`: gives the
  demo's haze the globe's sky, the extinction at the camera's height times
  `strength`, and no veil and no rim of its own. A haze built with the mean
  density along the view (`AtmosphereRigOptions.hazeAlongView`) has it
  switched on for the frame, as the globe's haze has it. `cameraHeightM`,
  the camera's true height over the ellipsoid, is the city's ground for the
  frame (its y up; none at 0 m or below). The returned function puts every
  value back. Does not throw.

## Invariants & assumptions

- Whole at every distance: the globe beside the city has the whole haze as
  soon as it is drawn, so a share would show as an edge.
- The veil's colour is premultiplied by its strength, so both are set to zero.
- The mean density along the view on both sides: the globe's haze takes it
  (`world-globe.ts`), so the city's must, or the land on either side of the
  square's edge takes a different haze from about 10 km up. The Mie share
  of its ratio uses the globe sky's `atmMieExtinction`, while the extinction
  is the demo's visibility at the camera's height; both are the same air
  unless the two visibilities differ.
- The mean starts at the camera's true height on both sides: the globe's
  haze has it as its ground (`globe-view-air.ts`), the city's gets it here.
  The sky's observer is rounded in steps; started from it, the way ended
  hundreds of metres above or below the land and its haze jumped at every
  step. As a ground it also cuts the city's way at the ground sphere, as the
  globe's is.
- `exposureRatio` is the globe's exposure over the city's: the haze is light of
  its own and must come out as bright on both sides, unlike the ground, whose
  colours carry the difference themselves (`ground-base.ts`).

## Examples

```ts
const back = takeGlobeHaze(
  view.atmosphere,
  sky,
  strength,
  far / near,
  altitudeM,
);
renderer.render(scene, camera);
back();
```

## Tests

`world-haze.test.ts`: the veil's colour out and back, the same brightness with
two unequal exposures, the globe's sky and its whole strength, the mean
density along the view on for the frame and back off after it (and left
absent on a haze without the option), and the camera's true height as the
ground for the frame and the old ground back after it.

No test data required.
