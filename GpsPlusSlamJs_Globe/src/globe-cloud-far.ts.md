# globe-cloud-far.ts - the far clouds at a low sun

- Purpose: how large a piece of the cloud field a far pixel reads. Near the
  horizon a pixel is many kilometres long on the deck and one wide. Read for its
  width, neighbouring rows met unrelated clouds and the far clouds broke into
  rows of dots.
- Public API:
  - `cloudGrazing(slope, share)` - the pixel's size over its width,
    1 / sqrt(slope), with the least slope 0.02. RangeError for either outside
    0..1.
  - `cloudLimbSlope(day, share)` - the slope of a view ray up to which the
    clouds fade towards the horizon: 0.03 by day, 0.07 at a low sun. RangeError
    for a share outside 0..1.
  - `CLOUD_FAR` - the constants, chosen by eye.
  - `GLOBE_CLOUD_FAR_GLSL` - the twins `globeCloudGrazing` and
    `globeCloudLimbSlope`.
- Invariants & assumptions:
  - `share` is the low sun's (`lowSunShare`): at 0 nothing changes, so by day
    the far clouds still have the rows of dots, less visibly.
  - The size is the mean of length and width: with the full length the field
    would blur sideways too, and the far clouds would be one veil.
  - The edges are not softened by the pixel's size, so from high up they are a
    pixel wide. A column is 59 m thick at the cover's threshold already: a
    flatter slope there turned the thin air under the threshold into cloud (a
    cover of 5 % became 19 % near by and 60 % from high up).
- Example: `cloudGrazing(0.04, 1)` is 5.
- Tests: `globe-cloud-far.test.ts`.
