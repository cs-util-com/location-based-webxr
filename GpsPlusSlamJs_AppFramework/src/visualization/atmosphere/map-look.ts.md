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

- `MAP_LOOK`: the constants, deeply frozen (their sources: below).
  - `exposureOffsetEv`: `{ neutral: 2.15, aces: null }`, the EV added to
    the exposure compensation at weight 1, per tone curve.
  - `fill`: `skyColour` 0xb8d0f0, `groundColour` 0x6e5f3e, and `sunRatio`
    0.75 / 4.6, the fill's intensity over the sun's at weight 1.
  - `haze`: `veilColour` 0xdcdfd6, `startRatio` 0.55 (the fog's start over
    the draw distance at weight 1), and `densityKneeWeight` 0.5.
- `mapLookParameters(weight, toneCurve, { todayStartRatio })`: returns
  `{ exposureOffsetEv, fillRatio, veil, densityScale, hazeStartRatio }`.
  - The exposure offset and the fill ratio are linear in the weight.
  - `veil` is `{ colour, strength: weight }`, or `null` at weight 0.
    `colour` is a display hex; the caller converts it to the premultiplied
    linear colour `AtmosphereHaze.setVeil` takes.
  - `densityScale` is `max(0, 1 - weight / densityKneeWeight)`.
  - `hazeStartRatio` runs linearly from the caller's `todayStartRatio` to
    `startRatio`. Each app has its own draw distance and fog start, so the
    weight-0 end is the caller's.
  - RangeError for a weight that is not finite or outside [0, 1], for an
    unknown tone curve, for a curve without a measured offset (`'aces'`,
    at every weight, so no guessed value ships), and for a
    `todayStartRatio` outside [0, 1).
- `altitudeBlend(altitudeKm, { edgeKm, widthKm })`: 0 at and above
  `edgeKm`, 1 at and below `edgeKm - widthKm`, smoothstep between.
  - RangeError for a non-finite altitude, an edge that is not finite and
    positive, or a width not in (0, edgeKm].
- `mapLookFill(scene)`: returns `{ light, setIntensity, dispose }`.
  - `light` is a `HemisphereLight` named `map-look-fill`, created at
    intensity 0 and out of the scene.
  - `setIntensity(sunIntensity, weight)` sets the intensity to
    `sunIntensity * sunRatio * weight`. The light joins the scene at a
    weight above 0 and leaves it at 0. RangeError for a sun intensity that
    is not finite and at least 0, or a bad weight; nothing changes then.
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

Provisional: the density knee and the linear ramps of every other value
between the measured ends (weight 0 and weight 1). A comparison at mid
weights changes them.

## Invariants and assumptions

- Weight 0 is today's look exactly: offset 0, fill ratio 0 with the light
  out of the scene, no veil, density scale 1, the caller's start ratio.
- Every parameter is monotone in the weight and stays inside the range its
  writer accepts (property tests).
- `altitudeBlend` equals the clamped Hermite ease of
  `(edgeKm - altitudeKm) / widthKm` bit for bit, so the globe's ground-sky
  weight did not change by moving here. It rises with the descent and its
  slope is at most 1.5 / width per km.
- The fill's joining and leaving the scene changes the light count at the
  blend's edge, which recompiles the lit materials once there. That is the
  price of weight 0 being today's scene light for light.

## Examples

```ts
const w = altitudeBlend(altitudeKm, { edgeKm: 3, widthKm: 2 });
const p = mapLookParameters(w, 'neutral', { todayStartRatio: 0.66 });
renderer.toneMappingExposure = baseExposure * 2 ** p.exposureOffsetEv;
// setVeil takes a scene-linear colour premultiplied by its strength.
const veil =
  p.veil && new THREE.Color(p.veil.colour).multiplyScalar(p.veil.strength);
haze.setVeil(veil && [veil.r, veil.g, veil.b], p.veil?.strength ?? 0);
haze.setDensityScale(p.densityScale);
fill.setIntensity(sun.intensity, w);
```

## Tests

- `map-look.test.ts`: the frozen constants; weight 0 is today's parameters
  and weight 1 the full look; the density knee; the linear start ratio and
  veil strength; ACES refused at every weight; every refusal;
  `altitudeBlend`'s ends, its bit-for-bit
  equality with a reference ease over several bands, and its refusals; the
  fill's colours, its ratio to the sun, joining the scene once, refusals
  that change nothing, and dispose.
- `map-look.property.test.ts` (fast-check): monotone parameters in their
  writers' ranges, a veil exactly when the weight is above 0, and
  `altitudeBlend`'s monotony, range and slope bound.
