# globe-cloud-fill.ts - the clouds' light at a low sun, beside the ground's

- Purpose: the land's sky fill holds a floor while the sun is low
  (`sky-level.ts`), about thirty times the light the real zenith gives there, so
  that it can be seen. The marched clouds had the real zenith alone and stood
  over lit land as dark blue holes. They get the land's fill on their own white.
- Public API:
  - `cloudFill(sunUp, ambientShare, aloft)` - the least luminance of the sky's light
    on a cloud, over the sun's radiance, for the sine of the sun's height and
    the light the app's ground has beside it (a share of the sun's radiance),
    seen from `aloft` (`aloftShare` of the camera's height). RangeError for a
    height that is not finite, a ground's share under 0, or an `aloft` outside
    0..1.
  - `cloudDip(sunUp)` - how much longer the deck has the sun than the ground,
    a sine: 0.03 at a low sun (a deck 3 km up).
  - `GLOBE_CLOUD_FILL_GLSL` - the twins `globeCloudFill` and `globeCloudDip`,
    with the chunks of `sky-level.ts` and `globe-sun-air.ts` they use.
- Invariants & assumptions:
  - In shade, a cloud's crown and its underside at rest are at least as bright
    as open land of albedo 0.3 while the sun is up. After sunset the fill's
    white falls to a quarter (0.15) at 4 degrees down: the land is near black
    then, and the clouds were by far the brightest thing in the view. A deep hollow's underside may be darker.
  - From the street (up to 1.5 km) the fill is 0 and whole from 8 km up: before
    the bright evening sky a dark cloud is right, and with the fill a sunset had
    pale ones.
  - From a 20 degree sun up both are 0: the day's clouds stay.
  - A least brightness, not more light: a brighter real sky is left alone.
- Example: `cloudFill(0, 0, 1)` is about 0.019 (the sky's share 0.2 x the floor
  0.5 x the clouds' 0.6 / pi).
- Tests: `globe-cloud-fill.test.ts` (against the land at any low sun, with the
  fault without it; the dusk; the street; the day; the refusals).
