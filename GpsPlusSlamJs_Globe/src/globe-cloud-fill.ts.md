# globe-cloud-fill.ts - the clouds' light at a low sun, beside the ground's

- Purpose: the land's sky fill holds a floor while the sun is low
  (`sky-level.ts`), about thirty times the light the real zenith gives there, so
  that it can be seen. The marched clouds had the real zenith alone and stood
  over lit land as dark blue holes. They get the land's fill on their own white.
- Public API:
  - `cloudFill(sunUp, ambientShare)` - the least luminance of the sky's light
    on a cloud, over the sun's radiance, for the sine of the sun's height and
    the light the app's ground has beside it (a share of the sun's radiance).
    RangeError for a height that is not finite or a share under 0.
  - `cloudDip(sunUp)` - how much longer the deck has the sun than the ground,
    a sine: 0.03 at a low sun (a deck 3 km up).
  - `CLOUD_FILL` - the constants.
  - `GLOBE_CLOUD_FILL_GLSL` - the twins `globeCloudFill` and `globeCloudDip`,
    with the chunks of `sky-level.ts` and `globe-sun-air.ts` they use.
- Invariants & assumptions:
  - In shade, a cloud's crown and its underside at rest are at least as bright
    as open land of albedo 0.3. A deep hollow's underside may be darker.
  - From a 20 degree sun up both are 0: the day's clouds stay.
  - A least brightness, not more light: a brighter real sky is left alone.
- Example: `cloudFill(0, 0)` is about 0.019 (the sky's share 0.2 x the floor
  0.5 x the clouds' 0.6 / pi).
- Tests: `globe-cloud-fill.test.ts` (against the land at any low sun, with the
  fault without it; the day; the refusals).
