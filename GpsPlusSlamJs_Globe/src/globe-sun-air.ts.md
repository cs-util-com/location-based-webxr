# globe-sun-air.ts - the low sun on the land

- Purpose: how much sunlight is left after its way through the air, by the
  sun's height, for the globe's surface shader (`globe-surface-material.ts`)
  and for a page that matches its own ground to the globe (OsmDemo's
  `world-globe.ts`). The view's exposure climbs as the light falls (about 4 at
  a 40 degree sun, 160 at one degree under the horizon). Level ground loses
  the same to the angle, a slope that faces the sun does not: with a white sun
  it was drawn 7 (5 degrees) to 40 times too bright, as white streaks on
  every hill, also after sunset.
- Public API:
  - `sunThroughAir(sunUp)` - `[r, g, b]`, each 0 to 1, for the sine of the
    sun's height: 1 from 20 degrees up, 0 once the sun has set. RangeError for
    a height that is not finite.
  - `levelGroundLight(sunUp, { share, floor, carrier })` - the light of level
    ground over the sun's radiance: the sun through the air and the sky's fill,
    the fill only as far as the relief is drawn (`carrier`). RangeError as
    above.
  - `lowSunShare(sunUp)` - 1 at and below 8 degrees, 0 from 20 up, eased.
    RangeError as above.
  - `aloftShare(altitudeKm)` - how far the camera is off the street: 0 up to
    1.5 km, 1 from 8 km up, eased in the height's logarithm.
  - `lowSunAdaptationShare(sunUp, altitudeKm)` - the share of the calmer camera
    (`GLOBE_SKY_HAND_OVER.exposureAdaptation`): `lowSunShare` times
    `aloftShare`, so the street keeps its evening.
  - `SUN_AIR`, `LOW_SUN` - the constants.
  - `SUN_AIR_GLSL` - the shader's twins `globeSunThroughAir`, `globeLowSunShare`.
- Invariants & assumptions:
  - From 20 degrees up nothing changes, so the day's pictures stay.
  - The curve is a fit to the framework's `sunLight` for 60 km of visibility,
    over its value at 20 degrees: within 0.03 from 1 to 20 degrees. Thicker air
    is not followed.
  - The sun sets at the level horizon: a summit that still has light then is
    drawn without it.
- Example: `sunThroughAir(Math.sin(5 * Math.PI / 180))` is about
  `[0.40, 0.23, 0.09]`.
- Tests: `globe-sun-air.test.ts` (the day unchanged; the fit; the sunset; a
  slope towards the sun stays under the tone curve's knee at every low sun; the
  adaptation's steps; level ground's light with and without the relief; the shader's text).
