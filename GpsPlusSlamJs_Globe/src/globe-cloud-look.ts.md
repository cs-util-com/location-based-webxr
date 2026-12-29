# globe-cloud-look.ts

- Purpose: from far away the clouds look flat, since the cloud map is one
  layer of white with no sunny and no shaded side. This module holds the far
  clouds' one look, which every page draws with no link key, and its
  formulas, in TypeScript and in GLSL.
- The look (`GLOBE_CLOUD_LOOK`):
  - `cloudSunShade` 8: the map at a point against the map 16 km
    (`cloudSunNearKm`) and 45 km (`cloudSunFarKm`) along the ground toward
    the sun. More cloud toward the sun is the shaded side, less is the sunny
    side. The two distances are fixed on the ground, so the same cloud gets
    the same shading at any zoom, as far as the screen still resolves it.
    A per-pixel gradient would change the shading's strength with the
    zoom.
  - `cloudHaze` 0.12: coverage under that fades out, which takes the map's
    grey floor off the sea.
  - `seaBlue` 1: open water about 7 of 255 levels bluer; added, since the
    map's sea is nearly black and a factor does not show.
- Public API:
  - `GLOBE_CLOUD_LOOK`: the values above, frozen, under the lab's hash
    names.
  - `createCloudLookUniforms()`: the uniforms (`uCloudSunShade`,
    `uCloudSunKm`, `uCloudHaze`, `uSeaBlue` at `GLOBE_CLOUD_LOOK`, and
    `uCloudLowSun` at 0), new
    objects on each call. The surface's uniforms object spreads them in;
    the shell shares them. They stay uniforms, not constants in the shader,
    so the lab can try another value by link with no recompile
    (`#cloudSunShade=`, `#cloudSunNearKm=`, `#cloudSunFarKm=`,
    `#cloudHaze=`, `#seaBlue=`).
  - `cloudSunSide`, `cloudSunTint`, `sunwardPoint`, `cloudHazeCut`,
    `CLOUD_SUN_SHADE`: the formulas, for the tests.
  - `CLOUD_LOW_SUN`, `cloudLowSunLift(sunUp)`, `cloudLowSunAlpha(alpha, lift)`,
    `cloudLowSunShare(altitudeKm, volumeFromKm)`: the low sun's lift, below.
    `cloudLowSunShare` throws a RangeError for a height that is not finite or a
    start that is not positive.
  - `GLOBE_CLOUD_LOOK_GLSL`: the GLSL twins, for a program's global scope,
    after `GLOBE_CLOUD_FILTER_GLSL`. The program must declare `uClouds`.
- The low sun's lift (`uCloudLowSun`, 0 none to 1):
  - Why: the map's clouds are lit as a flat surface, so their light falls with
    the sun's height. The volume that takes them over is lit softly and stays
    bright, so at a sun 9 degrees up the clouds lit up between 1,050 and 800 km,
    to more than twice the picture's mean light.
  - What: the clouds' white times the soft light over the flat one, through a fit
    of the clear air above 3 km (within 10 % of the framework's model for a sun
    from 3 to 15 degrees), so the colour meets too. 1 for a high sun (from about
    30 degrees) and at night: the day side from orbit is unchanged.
  - Where: from 3,000 km down, whole at the height the volume starts
    (`globe-cloud-step.ts`); above, the picture is the map's own.
  - On the cloud shell a thin cloud's alpha rises with the lift
    (`cloudLowSunAlpha`): the shell is blended after the tone mapping, where
    bright thin cloud counts for less than in the ground's paint.
  - `meanLight` 0.6 and `shellAlpha` 1.2 were chosen by the mean light of the
    picture along the descent, at two places.
- Invariants & assumptions:
  - With `cloudSunShade` 0 the tint is white and the two extra reads are
    skipped; with `cloudHaze` 0 the coverage passes as it is; with
    `seaBlue` 0 nothing is added to the sea. All three at 0 is the picture
    of the plain cloud map, which the pixel smokes measured before this
    look (`withPreRound4Look` pins it).
  - The shading is 0 on an even map and changes sign when the sun changes
    sides. It is eased (`s / sqrt(1 + s * s)`), so a high strength shows no
    edge where it saturates.
  - It fades out where the sun stands nearly overhead (no side is the sunny
    one) and on the night side.
  - The haze cut leaves every coverage from `cloudHaze` up as it was. Under
    it the map cannot tell haze from the thinnest cloud, so both fade. 0.12
    covers the map's grey floor over the sea; at 0.28 thin cloud fields
    visibly went too. It cuts over land as well: a cut that stopped at the
    coast would draw the coast into the clouds.
  - The two extra reads are plain bilinear fetches. Through the B-spline
    (four fetches each) the picture was the same to the eye, down to
    1,500 km, at about three times the cost.
  - The shading reads the map before the cut, so it does not depend on it.
  - Only the far clouds read this: the surface's paint and the shell
    (`GLOBE_CLOUD_GLSL`). The near volumes have their own light. The clouds'
    shadow on the ground reads the map without the cut.
- Accepted costs:
  - The thinnest clouds vanish under the haze cut, with the haze.
  - The two extra reads cost 0 to 0.6 ms a frame over the flat clouds,
    measured on an integrated laptop GPU (provisional). The cost on a phone
    is not measured yet.
- The values were chosen by eye from a sweep (strength 2 to 14, distances
  8/24 to 40/120 km, haze 0.08 to 0.28, at 28,000, 10,000 and 3,000 km):
  at strength 4 and below the shading was hard to tell from the flat
  clouds.
- Example:

  ```ts
  // Every surface starts at the look; a lab tries another strength:
  globe.surfaceUniforms.uCloudSunShade.value = 6;
  ```

- Tests: `globe-cloud-look.test.ts` (the low sun's lift against the framework's
  light and air, its bounds, its way in; the starting values, the even map, the
  sign, the bounds, the distance on the ground, the haze cut, the constants
  in the GLSL); the terms in their programs and the shell sharing the
  surface's look uniforms in `globe-surface-material.test.ts` and
  `globe-cloud-shell.test.ts`; in
  the browser `labs/globe/globe-look.smoke.spec.mjs`.
