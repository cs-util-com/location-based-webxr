# map-look.ts

## Purpose

The map look is a painted-map reading of the physical scene: a brighter
exposure, a hemisphere fill under the sun, and a horizon haze built from
`AtmosphereHaze`'s veil, density scale and rim. One weight sets it, from 0
(today's physical look) to 1 (the full map look). The module computes what
each existing writer of a part of the look is given at a weight. It writes
no scene, fog or material. The one object it owns is the fill light,
because nothing else owns one.

`altitudeBlend` is the smoothstep band a descending camera blends by. The
globe's sky hand-over uses it for its ground-sky weight, so the globe and a
ground app can blend by one curve.

## Public API

- `MapLook`: the type of one look: `exposureOffsetEv`, `fill` and `haze`, as
  listed under `MAP_LOOK`. A look is an input: `mapLookParameters` and the
  fill's `setIntensity` check the whole of it on every call and throw a
  RangeError that names the value. The ranges: `sunRatio` finite and at least
  0; `startRatio` in [0, 1); `densityKneeWeight` in (0, 1]; every colour an
  integer in [0, 0xffffff]; an exposure offset finite, or `null` (not
  measured).
- `MAP_LOOK`: the default look, deeply frozen (the sources of its values:
  below).
  - `exposureOffsetEv`: `{ neutral: 2.15, aces: null }`, the EV added to
    the app's natural-light exposure compensation at weight 1, per tone
    curve.
  - `fill`: `skyColour` 0xb8d0f0 and `groundColour` 0x6e5f3e (sRGB light
    colours, as three.js takes them), and `sunRatio` 0.75 / 4.6, the
    fill's intensity over the sun's at weight 1.
  - `haze`: `veilColour` 0xdcdfd6 (the display colour the far haze should
    show), `startRatio` 0.55 (the fog's start over the draw distance at
    weight 1), and `densityKneeWeight` 0.5.
- `OLD_TOWN_LOOK`: a second look, deeply frozen: a soft, warm daylight for a
  hand-tinted old town. It differs from `MAP_LOOK` in the fill (cream
  `skyColour` 0xf4e8d2, sand `groundColour` 0xb89f74, `sunRatio` 0.45) and in
  the haze (warm `veilColour` 0xe0d6bf, `startRatio` 0.6).
- `checkedMapLook(look)`: returns the look, or throws that RangeError. For an
  app that keeps a look and has to refuse it before it changes anything else.
- `mapLookParameters(weight, toneCurve, { todayStartRatio, look }?)`: returns
  `{ exposureOffsetEv, veil, densityScale, hazeStartRatio? }`.
  - `exposureOffsetEv` is linear in the weight. It is exposure
    compensation, added where the app sets its natural-light compensation
    (`SkyAtmosphere.setExposureCompensation`), never to
    `renderer.toneMappingExposure`, which would also brighten emissive
    materials.
  - `veil` is `{ colour, strength: weight }`, or `null` at weight 0.
    `colour` is a display hex. `AtmosphereHaze.setVeil` takes the
    premultiplied scene-linear colour that the caller's tone curve shows as
    this display colour: the caller inverts its own tone curve at its
    exposure, then multiplies by the strength.
  - `densityScale` is `max(0, 1 - weight / densityKneeWeight)`.
  - `hazeStartRatio` is returned only when the caller gives
    `todayStartRatio`: `today * (1 - weight) + startRatio * weight`, exact
    at both ends. Each app has its own draw distance and fog start, so the
    weight-0 end is the caller's; a caller without a fog start (the globe)
    gives none.
  - `look` is the look whose values are given; `MAP_LOOK` when left out.
  - The fill's intensity is not here: its one formula is `mapLookFill`'s.
  - RangeError for a weight that is not finite or outside [0, 1], for an
    unknown tone curve, for a curve without a measured offset (`'aces'`,
    at every weight, so no guessed value ships), and for a given
    `todayStartRatio` outside [0, 1), and for a look with a value out of
    range.
- `altitudeBlend(altitudeKm, { edgeKm, widthKm })`: 0 at and above
  `edgeKm`, 1 at and below `edgeKm - widthKm`, smoothstep between.
  - RangeError for a non-finite altitude, an edge that is not finite and
    positive, or a width not in (0, edgeKm].
- `mapLookFill(scene)`: returns `{ light, setIntensity, dispose }`.
  - `light` is a `HemisphereLight` named `map-look-fill`, created at
    intensity 0 and out of the scene.
  - `setIntensity(sunIntensity, weight, look?)` sets the light's two colours
    to the look's and its intensity to `sunIntensity * sunRatio * weight`
    (`MAP_LOOK` when left out), so one light serves every look. The light joins the scene at the
    first weight above 0 and stays there, at intensity 0 for weight 0,
    until `dispose`. RangeError for a sun intensity that
    is not finite and at least 0, a bad weight, or a look with a value out
    of range; nothing changes then.
    Error after `dispose`.
  - `dispose()` removes and disposes the light; idempotent.

## Where each constant comes from

The values were measured by comparing the app's ground scene with a painted
prototype scene of the same place, under Neutral tone mapping, one part of
the look at a time.

- `exposureOffsetEv.neutral` 2.15: the EV that brings the lit ground's
  lightness to the prototype's under the Neutral curve.
- `exposureOffsetEv.aces` `null`: open. One EV offset cannot give the same
  lightness under two curves, and the ACES one is not measured. A
  measurement under ACES fills it.
- `fill.skyColour`, `fill.groundColour` and `fill.sunRatio`: the
  prototype's hemisphere light and its intensity over its sun's (0.75 over
  4.6). The ratio ties the fill to the sun, so it fades at dusk with it.
- `haze.veilColour` 0xdcdfd6: the prototype's fog colour.
- `haze.startRatio` 0.55: the fog start over the draw distance that matched
  the prototype's far fade in the comparison.
- `haze.densityKneeWeight` 0.5: provisional. The near ground keeps its
  colour only when the physical extinction is close to gone (a density
  scale of 0.2 still cost about 3 units of chroma), so the extinction has
  to reach 0 well before weight 1. Only the ends were measured; a
  measurement at mid weights moves the knee.

The values of `OLD_TOWN_LOOK` were chosen by eye on OsmDemo's `oldtown` colour
scheme (`warmworld` is lit the same), not measured against a reference. One value was changed at a time, on
a desktop GPU, over an old town seen from 260 m and a river plain seen from
1500 m, in clear air:

- `fill.sunRatio` 0.45. Seen at 0.1, 0.3 and 0.6 with the sun low (17:00): the
  darkest twentieth of the picture lies at 54, 69 and 86 of 255. At 0.1 the
  roofs turned from the sun go deep brown; at 0.6 the two sides of a roof
  start to look alike. A value under 0.3 or over 0.6 would change the verdict.
- `haze.startRatio` 0.6. Seen at 0.3 and 0.85: at 0.3 the haze reaches a river
  2 km away and greys it, at 0.85 there is hardly any haze at the far edge.
- `haze.densityKneeWeight` 0.5, as in `MAP_LOOK`: 0.1 and 1 look the same by
  day, because the weight is 1 then. It only matters in the evening.
- `exposureOffsetEv.neutral` 2.15, as in `MAP_LOOK`: at 1.8 the cream walls
  turn grey, at 2.5 they and the streets lose their tone to white.

Provisional: the density knee and the linear ramps of every other value
between the measured ends (weight 0 and weight 1). A comparison at mid
weights changes them.

## Invariants and assumptions

- Weight 0 is today's look exactly: offset 0, no veil, density scale 1,
  the caller's start ratio, and no fill light until the first weight above
  0 (after that the light stays, dark at weight 0).
- Every parameter is monotone in the weight and stays inside the range its
  writer accepts (property tests).
- `altitudeBlend` equals the clamped Hermite ease of
  `(edgeKm - altitudeKm) / widthKm` bit for bit, so the globe's ground-sky
  weight did not change by moving here. It rises with the descent and its
  slope is at most 1.5 / width per km.
- The fill joining the scene changes the light count, which recompiles
  the lit materials. It joins once, at its first weight above 0, and never
  leaves before `dispose`, so that happens at most once per fill, not at
  each crossing of weight 0.

## Examples

```ts
const w = altitudeBlend(altitudeKm, { edgeKm: 3, widthKm: 2 });
const p = mapLookParameters(w, 'neutral', { todayStartRatio: 0.66 });
// Natural light only: the compensation, never toneMappingExposure.
sky.setExposureCompensation(baseCompensationEv + p.exposureOffsetEv);
haze.setDensityScale(p.densityScale);
fill.setIntensity(sun.intensity, w);
```

The veil goes to `AtmosphereHaze.setVeil` as a premultiplied
scene-linear colour: invert the app's own tone curve at its exposure to
find the scene colour that shows as `p.veil.colour`, multiply it by
`p.veil.strength`, and pass the strength. OsmDemo's haze veil does this
for the Neutral curve (`veilSceneColour` in `haze-veil.ts`, blended by
`veil-blend.ts`). A plain sRGB-to-linear conversion is not enough: it
ignores the tone curve and the exposure.

## Tests

- `map-look.test.ts`: the frozen constants; the old town look's softer, warmer
  fill, its own parameters and fill, and `MAP_LOOK` whenever no look is given; weight 0 is today's parameters
  and weight 1 the full look; no fill ratio; the start ratio only when
  given, exact at both ends and linear; the density knee; the veil
  strength; ACES refused at every weight; every refusal;
  `altitudeBlend`'s ends, its bit-for-bit
  equality with a reference ease over several bands, and its refusals; the
  fill's colours, its ratio to the sun, joining the scene at the first
  weight above 0 and staying dark at 0, refusals that change nothing, and
  dispose; a look with a value out of range, refused by both, and the ends of
  each range accepted.
- `map-look.property.test.ts` (fast-check): monotone parameters in their
  writers' ranges, a veil exactly when the weight is above 0, and
  `altitudeBlend`'s monotony, range and slope bound.
