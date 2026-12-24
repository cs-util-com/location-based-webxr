/**
 * The base colour of the land around a city drawn inside the globe: one
 * formula for the globe's tiles and for the city's own ground, so both sides
 * of the city's edge compute the same colour. Near the city it is the
 * city's neutral, around it the satellite picture in the painted map's
 * brightness, and from far out the picture as it is. The two sides have
 * lights of their own: the gain is the globe's light over the city's, per
 * channel, which the base carries and the globe takes out again. It lives here because
 * the city's page needs it before it loads any of the globe's code.
 *
 * @see ground-base-colour.ts.md
 */

/**
 * `groundMapColour(satellite, near)`: the picture's land in the painted map's
 * brightness. The picture keeps its hue; its light goes from a dark forest
 * (a fifth of the neutral's) to the neutral's for open land, and bright sand
 * and snow stay as bright as they are.
 *
 * `groundBaseColour(near, satellite, land, landMix, seaMix, picture, gain)`:
 * linear colours; `land` is 1 on land and 0 on water (the imagery's own
 * mask), the two mixes go from the neutral (0) to what the satellite sees (1):
 * the water times `gain`, the land in the map's colours (`picture` 0) or
 * times `gain` too (1).
 */
export const GROUND_BASE_GLSL = /* glsl */ `
vec3 groundMapColour( vec3 satellite, vec3 near ) {
  float light = max( dot( satellite, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0001 );
  float level = max( dot( near, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0001 );
  float open = smoothstep( -4.6, -3.0, log( light ) );
  float bright = smoothstep( 0.2, 0.5, light );
  vec3 hue = mix( satellite / light, near / level, 0.5 * ( 1.0 - bright ) );
  return hue * max( level * mix( 0.2, 1.0, open ), min( light * 1.4, 0.9 ) );
}
vec3 groundBaseColour( vec3 near, vec3 satellite, float land, float landMix, float seaMix, float picture, vec3 gain ) {
  vec3 seen = mix( groundMapColour( satellite, near ), satellite * gain, max( picture, 1.0 - land ) );
  return mix( near, seen, mix( seaMix, landMix, land ) );
}`;
