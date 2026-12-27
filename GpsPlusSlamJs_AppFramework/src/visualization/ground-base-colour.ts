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

/** The heights drawn as sea: tiles give the open sea as 0 m, and harbours
 *  and tidal rivers in places as -1 or -2 m. */
const SEA_FROM_M = -2.5;
/** With more land than this below them, the country lies under its sea. */
const LOW_COUNTRY_SHARE = 0.02;

/**
 * Inhabited land under its sea, [south, west, north, east] in degrees, and
 * `groundWater`'s `low` there. Most of it lies less than `SEA_FROM_M` deep, as
 * tidal rivers elsewhere do, so only the place tells them apart. In a region
 * the imagery's kilometre mask bounds the sea too: its shore gets straight
 * steps, sea a few texels wide can become land, and a tidal river narrower than
 * a texel is lost. The German coast stays out for the Weser, Antwerp for its
 * docks, King's Lynn for the Great Ouse.
 */
const LOW_REGIONS: readonly (readonly [
  number,
  number,
  number,
  number,
  1 | 2,
])[] = [
  [29.6, -90.6, 30.3, -89.7, 2], // New Orleans
  [51.6, 4.0, 53.0, 5.9, 1], // Holland and the IJssel lake's polders
  [53.0, 4.6, 53.5, 7.2, 1], // Friesland and Groningen
  [51.0, 2.7, 51.6, 4.2, 1], // Flanders and Zeeland
  [44.6, 11.9, 45.25, 12.6, 1], // the Po delta
  [52.4, -0.3, 52.95, 0.3, 1], // the Fens
];

/**
 * `groundWater`'s `low` of the known region a place (degrees) is in. 0 outside
 * them, where the heights decide (`isLowCountry`: 1).
 */
export function lowRegionMark(at: {
  readonly lat: number;
  readonly lng: number;
}): 0 | 1 | 2 {
  const region = LOW_REGIONS.find(
    ([south, west, north, east]) =>
      at.lat >= south && at.lat <= north && at.lng >= west && at.lng <= east
  );
  return region?.[4] ?? 0;
}

/**
 * Whether the land of `heights` (m) lies lower than its sea in places, as
 * behind dikes: a height alone then does not say what is water. Reads every
 * `step`th height; NaN is not counted.
 */
export function isLowCountry(heights: ArrayLike<number>, step = 1): boolean {
  let low = 0;
  let known = 0;
  for (let i = 0; i < heights.length; i += step) {
    const height = heights[i]!;
    if (Number.isNaN(height)) continue;
    known += 1;
    if (height < SEA_FROM_M) low += 1;
  }
  return low > known * LOW_COUNTRY_SHARE;
}

/**
 * `groundSeaAt(heightM)`: how much a height is the sea's, 0 to 1.
 *
 * `groundWater(coarse, sea, level, low, heightM)`: the water at a place, 0 to 1. The
 * imagery's own mask (`coarse`) has kilometre texels, so the heights draw the
 * shore: water is what lies at the sea's height, and a level surface (`level`
 * 1) near the mask's water, a lake. In a low country (`low` 1) a height counts
 * only near the mask's water, and with `low` 2 not from a metre under the sea
 * on: those are the streets behind the dike (a level surface there still
 * counts). Where the mask is sure, it is right,
 * but not on uneven ground a few metres over the sea: a coast's own texel.
 *
 * `groundMapColour(satellite, near)`: the picture's land in the painted map's
 * brightness. The picture keeps its hue; its light goes from a dark forest
 * (a fifth of the neutral's) to the neutral's for open land, and bright sand
 * and snow stay as bright as they are.
 *
 * `groundBaseColour(near, sea, satellite, clear, land, landMix, seaMix,
 * picture, gain)`: linear colours; `land` is 1 on land and 0 on water, `clear`
 * the imagery's own mask: a texel that is half water has the water's dark
 * colour, which the land does not take. The two mixes go from the neutral (0)
 * to the land in the map's colours and the water in the map's `sea` (1), and
 * `picture` (1) from there to the satellite's own, times `gain`.
 */
export const GROUND_BASE_GLSL = /* glsl */ `
float groundSeaAt( float heightM ) {
  return smoothstep( -3.0, -2.0, heightM ) * ( 1.0 - smoothstep( 0.25, 0.75, heightM ) );
}
float groundWater( float coarse, float sea, float level, float low, float heightM ) {
  float by = smoothstep( 0.1, 0.4, coarse );
  float dike = mix( 1.0, smoothstep( -1.25, -0.75, heightM ), max( 0.0, low - 1.0 ) );
  low = min( low, 1.0 );
  float shore = max( sea * mix( 1.0, by, low ) * dike, level * by );
  float dry = smoothstep( 1.0, 2.0, heightM ) * ( 1.0 - smoothstep( 10.0, 30.0, heightM ) ) * ( 1.0 - max( level, low ) );
  return max( shore, smoothstep( 0.9, 1.0, coarse ) * ( 1.0 - dry ) );
}
vec3 groundMapColour( vec3 satellite, vec3 near ) {
  float light = max( dot( satellite, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0001 );
  float level = max( dot( near, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0001 );
  float open = smoothstep( -4.6, -3.0, log( light ) );
  float bright = smoothstep( 0.2, 0.5, light );
  vec3 hue = mix( satellite / light, near / level, 0.5 * ( 1.0 - bright ) );
  return hue * max( level * mix( 0.2, 1.0, open ), min( light * 1.4, 0.9 ) );
}
vec3 groundBaseColour( vec3 near, vec3 sea, vec3 satellite, float clear, float land, float landMix, float seaMix, float picture, vec3 gain ) {
  vec3 map = mix( near, groundMapColour( satellite, near ), max( 0.0, 2.0 * clear - 1.0 ) );
  vec3 seen = mix( mix( sea, map, land ), satellite * gain, picture );
  return mix( near, seen, mix( seaMix, landMix, land ) );
}`;
