/**
 * The base colour of the land around a city drawn inside the globe: one
 * formula for the globe's tiles and for the city's own ground, so both sides
 * of the city's edge compute the same colour. Near the ground it is the
 * city's neutral, farther out the satellite picture. The two sides have
 * lights of their own: the city's picture is darker by one factor, the gain,
 * which the base carries and the globe takes out again. It lives here because
 * the city's page needs it before it loads any of the globe's code.
 *
 * @see ground-base-colour.ts.md
 */

/**
 * `groundBaseColour(near, satellite, land, landMix, seaMix, gain)`: linear
 * colours; `land` is 1 on land and 0 on water (the imagery's own mask), the
 * two mixes go from the neutral (0) to the satellite picture times `gain` (1).
 */
export const GROUND_BASE_GLSL = /* glsl */ `
vec3 groundBaseColour( vec3 near, vec3 satellite, float land, float landMix, float seaMix, float gain ) {
  return mix( near, satellite * gain, mix( seaMix, landMix, land ) );
}`;
