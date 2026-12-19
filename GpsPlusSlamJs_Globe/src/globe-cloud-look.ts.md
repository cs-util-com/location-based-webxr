# globe-cloud-look.ts

- Purpose: from far away the clouds look flat, since the cloud map is one
  layer of white with no sunny and no shaded side. This module holds four
  versions of the far clouds to compare by link, and the formulas of the new
  ones, in TypeScript and in GLSL.
- The versions (`GLOBE_CLOUD_LOOKS`):
  - **A:** the look without any of this, and the default.
  - **B:** `cloudRelief` 1, the shading from the coverage's screen-space
    gradient. Its strength changes with the zoom (the gradient is per pixel).
  - **C:** `cloudSunShade` 8: the map at a point against the map 16 km and
    45 km along the ground toward the sun. More cloud toward the sun is the
    shaded side, less is the sunny side. The two distances are fixed on the
    ground, so the same cloud gets the same shading at any zoom, as far as
    the screen still resolves it.
  - **D:** C, plus `cloudHaze` 0.12 (coverage under that fades out) and
    `seaBlue` 1 (open water about 7 of 255 levels bluer;
    added, since the map's sea is nearly black and a factor does not show).
- Public API:
  - `cloudLookId(text)`: the version a link names, in either case; A for
    anything else.
  - `createCloudLookUniforms()`: the four uniforms (`uCloudSunShade`,
    `uCloudSunKm`, `uCloudHaze`, `uSeaBlue`) at version A. The surface's
    uniforms object spreads them in; the shell shares them.
  - `applyCloudLook(uniforms, look)`: sets a look live, with `uCloudRelief`;
    nothing is compiled again.
  - `cloudSunSide`, `cloudSunTint`, `sunwardPoint`, `cloudHazeCut`,
    `CLOUD_SUN_SHADE`: the formulas, for the tests.
  - `GLOBE_CLOUD_LOOK_GLSL`: the GLSL twins, for a program's global scope,
    after `GLOBE_CLOUD_FILTER_GLSL`. The program must declare `uClouds`.
- Invariants & assumptions:
  - At version A the tint is white, the haze cut passes the coverage on and
    nothing is added to the sea, and the two extra reads are skipped: the picture
    is the one from before, pixel for pixel.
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
    1,500 km, at about three times the cost: 0.2 to 2.2 ms a frame over A
    against 0 to 0.6 ms (integrated laptop GPU, provisional).
  - The shading reads the map before the cut, so it does not depend on it.
  - Only the far clouds read this: the surface's paint and the shell
    (`GLOBE_CLOUD_GLSL`). The near volumes have their own light. The clouds'
    shadow on the ground reads the map without the cut.
- The values were chosen by eye from a sweep (strength 2 to 14, distances
  8/24 to 40/120 km, haze 0.08 to 0.28, at 28,000, 10,000 and 3,000 km):
  at strength 4 and below C was hard to tell from A.
- Example:

  ```ts
  applyCloudLook(globe.surfaceUniforms, GLOBE_CLOUD_LOOKS[cloudLookId("C")]);
  ```

- Tests: `globe-cloud-look.test.ts` (the pick, A's values, the even map, the
  sign, the bounds, the distance on the ground, the haze cut, the constants in
  the GLSL); the terms in their programs in `globe-surface-material.test.ts`
  and `globe-cloud-shell.test.ts`; in the browser
  `labs/globe/globe-look.smoke.spec.mjs`.
