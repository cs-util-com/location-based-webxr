# `far-land-view.ts`

## Purpose

Draws the land around the city's ground, and says where the haze over it
begins and ends.

## Public API

- `new FarLandView(scene, groundMaterial, hazeFromM?)`
  - `set(land | undefined)` replaces the mesh or takes it away.
  - `setWaterColour(rgb)`: the scheme's water, sRGB.
  - `show(wanted)` shows or hides it and returns `{ centre, innerM, outerM }`,
    the haze's place while it is drawn, else `undefined`.
  - `dispose()` frees the mesh and the water's material, not the ground's.
- `FAR_LAND_VIEW_M`: 24 km, the camera's far plane while the land is drawn.
- `FAR_LAND_HAZE_FROM_M`: 6 km, where the haze begins; it is complete where the
  land ends (19,968 m).

## Invariants & assumptions

- **The land wears the ground's own material**, so every scheme, time of day and
  ground mode reaches it without a second set of colours. Land use, forests and
  roads end with the city's data.
- **The haze begins at 6 km.** Compared with 14 km in pictures of a hilly place
  and a plain: from 14 km on, the hills stay one flat green until they end; from
  6 km on, each range stands paler than the one before. `?farhaze=<metres>` is
  for such comparisons.
- **The haze does not depend on the time of day's veil** here: the land's end
  would otherwise stand as a hard edge whenever the veil is off.
- It cannot be picked: a click on it hits nothing.
- The far plane of 24 km covers the ring's corners only in part (28 km); those
  are behind the complete haze.
- With `BuildingView.setFarLand`, nothing here exists until the first land
  arrives, so a page without the switch has today's far plane and haze.

## Examples

```ts
const land = new FarLandView(scene, groundMaterial);
land.set(mesh);
const reach = land.show(true); // { centre, innerM: 6000, outerM: 19968 }
```

## Tests

`far-land-view.test.ts`: the mesh's place and materials, the replacement and
disposal; and through `BuildingView`, the far plane and the haze with the land,
without it, after it is taken away, with the dial moved, and with the ground
hidden.
