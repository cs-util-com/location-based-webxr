# globe-rim.ts - the colour of the Earth's rim at a low sun

- Purpose: beside a low sun the air at the limb is several times brighter than
  the tone curve can show, and the curve turns that white: a wide white band
  with a hard step to the ground. One factor for all three channels holds it
  under that brightness. Used by the space pass (`globe-atmosphere.ts`).
- Public API:
  - `rimColour(colour, most)` - the radiance with its brightest channel under
    `most`: unchanged up to 0.4 of it, then ever closer to it. RangeError for a
    `most` not above 0.
  - `rimGivesWay(cosToSun)` - how far what lies behind the air gives way to it:
    0 up to 1.5 radii of the sun's disc from its centre, 1 from 2 radii on.
  - `RIM` - `most` 0.8 (times the exposure: where three's neutral curve starts
    to take the colour away) and `linear` 0.4.
  - `GLOBE_RIM_GLSL` - the twins `globeRimColour` and `globeRimGivesWay`.
- Invariants & assumptions: the hue stays; brighter air is never drawn darker.
  The caller mixes it in by the sun's height. The sun's size is the sky's own
  (`GLOBE_SKY.sunDiameterDeg`); one set with the sky's `setLook` is not followed.
- Example: `rimColour([4, 2, 1], 0.8)` is about `[0.80, 0.40, 0.20]`.
- Tests: `globe-rim.test.ts`.
