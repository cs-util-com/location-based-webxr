# cloud-soft-light.ts

## Purpose

The soft light of the marched clouds: light scattered many times inside a cloud,
shaded by the clouds that stand toward the sun. The slab (`cloud-slab.ts`) and
the globe's spherical cloud shell light their clouds with it, and are mixed over
a band of heights, so formulas, constants and reads are here once.

Why: the column's own light is a flat top's, which falls with the sun's height,
and lights each column through itself alone. At a low sun a cloud field was dull
grey, with no sunny and no shaded side.

## Public API

- `CLOUD_SOFT_LIGHT`: the constants, chosen by eye at a low and a high sun.
- `cloudSoftScatter(depth, cosToSun, hollow)`: the light leaving a cloud, as a
  share of a white surface's facing the sun: an even part that fades as
  1 / (1 + 0.12 x depth) and a small forward lobe that goes as e^(-0.25 x depth),
  less in a hollow. RangeError for a negative depth, a cosine outside -1..1 or a
  hollow outside 0..1.
- `cloudSoftSunShare(sunY)`: the sun's light by its height: whole from a few
  degrees up, none below the horizon.
- `cloudSoftSunDepth(column, { heightM, sunY, thickness?, footprintKm? })`: the
  cloud between a point and the sun: 3 columns at growing distances, at most
  12 km away. `CloudSoftColumn` is the drawer's column.
- `cloudSoftHollow(rawM, aroundM)`: how deep a column stands under the smoothed
  cloud around it, 0 to 1.
- `cloudSoftFill(sky, least)`: the sky's light raised to a luminance of at least
  `least`, in a soft blue, for a scene that lights its ground at dusk by more
  than the real sky gives. RangeError for a `least` under 0.
- `cloudSoftLit(input)`: the light of a sunlit top and of an underside.
- `CLOUD_SOFT_LIGHT_GLSL`: the twins (`atmSoftScatter`, `atmSoftSunShare`,
  `atmSoftFill`, `atmSoftSunDepth`, `atmSoftHollow`, `atmSoftLit`, `atmSoftPhase`), include
  guarded, without a uniform or a texture. Its drawer defines `atmSoftColumn`.

## Invariants and assumptions

- **The reads are made where a view ray enters a cloud**, at most twice a ray: 3
  columns toward the sun and 1 for the hollow, never at every step.
- **The columns take the lit point's cover** (`threshold`), not the cloud map
  again: they lie within a few km, where a map of 5 to 10 km a texel hardly
  changes. The map's reads were half of the light's cost.
- A deck scaled in thickness has its density divided by as much, so the depth,
  and with it the light, stays.
- The light changes the colour only, never what is drawn.
- With no cloud toward the sun and no own depth, top and underside are alike.

## Example

```ts
const side = cloudSoftSunDepth(columnToward, { heightM: 120, sunY: 0.15 });
const { over, under } = cloudSoftLit({
  sun,
  sky,
  side,
  column: 4,
  sunY: 0.15,
  cosToSun: 0.3,
  hollow: 0.2,
});
```

## Tests

`cloud-soft-light.test.ts`: the slow fade, the bounds, the forward lobe's cap,
the hollow; a higher neighbour counted and a lower one not, the number and reach
of the reads, the scaled deck; the horizon; top against foot; every constant in
the GLSL. The marches that use it: `cloud-slab.test.ts` ("the soft light on the
slab") and the Globe package's `globe-cloud-shell-volume-pass.test.ts`.

## Import path

`gps-plus-slam-app-framework/visualization/atmosphere/cloud-soft-light`, a built
subpath of the published package, for the Globe package.
