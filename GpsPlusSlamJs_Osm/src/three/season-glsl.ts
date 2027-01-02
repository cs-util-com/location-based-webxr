/**
 * The shader text of the year (`season-look.ts`): what a leaf's colour is this
 * week, where snow lies, how the high meadows pale and where frost is left.
 * Arithmetic only, no texture: the walls and the ground have few units to spare.
 *
 * @see season-glsl.ts.md
 */

/** The noise repeats after this many metres, so a moved origin shows the same. */
export const SEASON_PERIOD_M = 4096;

/** What a surface is to the year. */
const SEASON_SURFACE = Object.freeze({
  other: 0,
  house: 1,
  road: 2,
  crown: 3,
  ground: 4,
  /** The land around the city, drawn in the globe's own space. */
  tile: 5,
});
export type SeasonSurface = keyof typeof SEASON_SURFACE;

/** Uniforms both stages read. */
const UNIFORMS = `
uniform vec4 seasonFoot; // autumn, winter, blossom, fresh at the foot
uniform vec4 seasonTop; // the same at the top
uniform vec4 seasonLeaves; // on, turning, red, 1 over the height between them
uniform vec4 seasonHeights; // foot, snow line, tree line, metres over the sea
uniform vec4 seasonSnow; // on, how much lies in the town, frost, how far it melts
uniform vec4 seasonPlace; // height of y = 0, metres east and north, sun's side`;

const LEAF_COLOUR = `
/** A leaf tree's colour: "own" is its number, 0 to 1, the same at every visit. */
vec3 seasonLeafColour( vec3 tone, float own, float leafy, float blooms, float heightM ) {
  if ( seasonLeaves.x * leafy <= 0.0 ) return tone;
  vec4 year = mix( seasonFoot, seasonTop, clamp( ( heightM - seasonHeights.x ) * seasonLeaves.w, 0.0, 1.0 ) );
  if ( year.x + year.y + year.z + year.w <= 0.0 ) return tone;
  float kind = fract( own * 7.13 + 0.31 );
  float turns = step( fract( own * 3.71 + 0.17 ), seasonLeaves.y );
  float bright = dot( tone, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Young leaves: lighter and yellower.
  tone = mix( tone, vec3( 0.2, 0.27, 0.055 ) * ( 0.7 + 2.6 * bright ), 0.7 * year.w * turns );
  // Each tree turns in its own week.
  float turned = smoothstep( 0.0, 0.5, year.x * 1.5 - own );
  float red = smoothstep( 1.0 - seasonLeaves.z - 0.12, 1.0 - seasonLeaves.z + 0.12, kind );
  vec3 yellow = mix( vec3( 0.47, 0.34, 0.07 ), vec3( 0.55, 0.27, 0.05 ), fract( own * 11.3 ) );
  vec3 rust = mix( vec3( 0.42, 0.14, 0.045 ), vec3( 0.3, 0.13, 0.06 ), fract( own * 17.9 ) );
  vec3 autumn = mix( yellow, rust, red ) * ( 0.8 + 2.6 * bright );
  tone = mix( tone, autumn, 0.9 * turned * turns );
  // Winter without snow: full crowns in a quiet olive, no bare twigs.
  vec3 quiet = mix( vec3( 0.135, 0.125, 0.062 ), vec3( 0.16, 0.115, 0.07 ), kind ) * ( 0.6 + 2.2 * bright );
  tone = mix( tone, quiet, year.y * turns );
  // A tree flowers whole or not at all, each in its own days.
  float flowers = step( 1.0 - blooms, fract( own * 13.7 + 0.5 ) ) * smoothstep( 0.0, 0.3, year.z * 1.3 - fract( own * 5.3 ) );
  // More than white: light also comes through petals.
  vec3 petal = mix( vec3( 1.1, 0.96, 0.95 ), vec3( 1.1, 0.64, 0.74 ), step( 0.3, fract( own * 31.0 ) ) );
  return mix( tone, petal, 0.9 * flowers );
}`;

/** For the vertex stage of every tree. */
export const SEASON_TREE_VERTEX_HEAD = `${UNIFORMS}
varying vec3 vSeasonTree; // height in the crown, leafy, metres over the sea
${LEAF_COLOUR}`;

/** Of the single trees: which are no conifers (1). A crown without it stays green. */
export const SEASON_LEAF_ATTRIBUTE = "seasonLeafy";

/** The single trees, instanced; their seeded turn gives each its number. */
export const SEASON_SINGLE_TREE = `
vSeasonTree = vec3( position.y, ${SEASON_LEAF_ATTRIBUTE}, seasonPlace.x );
#ifdef USE_INSTANCING
vSeasonTree.z += ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).y;
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
vColor.rgb = seasonLeafColour( vColor.rgb, fract( atan( instanceMatrix[ 0 ].z, instanceMatrix[ 0 ].x ) * 2.5464791 + 8.0 ), ${SEASON_LEAF_ATTRIBUTE}, 0.22, vSeasonTree.z );
#endif
#endif`;

const FOREST_OWN = (tree: string): string =>
  `fract( float( ${tree}.seed ) * 0.618034 + ${tree}.dither * 0.0127 )`;

/** The woods near the eye (\`forestT\` is their decoded tree). */
export const SEASON_WOODS_TREE = `
vSeasonTree = vec3( position.y, forestT.needle ? 0.0 : 1.0, forestT.base.y + seasonPlace.x );
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
vColor.rgb = seasonLeafColour( vColor.rgb, ${FOREST_OWN("forestT")}, vSeasonTree.y, 0.03, vSeasonTree.z );
#endif`;

/** The woods far off, one quad a tree (\`t\`). */
export const SEASON_FAR_TREE = `
vSeasonTree = vec3( position.y * 0.5 + 0.5, t.needle ? 0.0 : 1.0, t.base.y + seasonPlace.x );
vForestTone = seasonLeafColour( vForestTone, ${FOREST_OWN("t")}, vSeasonTree.y, 0.03, vSeasonTree.z );`;

/** Noise, and how much snow lies at a height; for every fragment stage. */
const SNOW = `
float seasonHash( vec2 at ) {
  vec3 p = fract( vec3( at.xyx ) * 0.1031 );
  p += dot( p, p.yzx + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}
/** Soft noise, 0 to 1, in cells of "size" metres (a power of two). */
float seasonNoise( vec2 at, float size ) {
  float cells = ${SEASON_PERIOD_M.toFixed(1)} / size;
  vec2 p = at / size;
  vec2 from = floor( p );
  vec2 way = p - from;
  way *= way * ( 3.0 - 2.0 * way );
  vec2 a = mod( from, cells );
  vec2 b = mod( from + 1.0, cells );
  return mix(
    mix( seasonHash( a ), seasonHash( vec2( b.x, a.y ) ), way.x ),
    mix( seasonHash( vec2( a.x, b.y ) ), seasonHash( b ), way.x ), way.y );
}
/** How much lies at a height; "uneven" moves the line, metres. */
float seasonLies( float heightM, float uneven ) {
  float line = smoothstep( seasonHeights.y - 80.0, seasonHeights.y + 220.0, heightM + uneven );
  return seasonSnow.x * max( line, seasonSnow.y );
}
/** Whether the year shows at this height at all. */
bool seasonWhite( float heightM ) {
  return seasonSnow.x > 0.0 && ( seasonSnow.y > 0.0 || heightM > seasonHeights.y - 380.0 );
}
const vec3 SEASON_WHITE = vec3( 0.93, 0.95, 0.985 );
/** Snow on a crown: a cap with a ragged edge, whole on the crowns of leaf trees. */
float seasonCap( vec3 tree, float up, float ragged ) {
  float reach = mix( 0.5, 0.4, tree.y );
  float at = 0.62 * tree.x + 0.38 * ( up * 0.5 + 0.5 ) + 0.16 * ( ragged - 0.5 );
  // Some lies on every twig, or the sides would be black beside the snow.
  return max( 0.05 + 0.15 * tree.y, smoothstep( reach - 0.07, reach + 0.1, at ) );
}`;

/** The far woods' fragment: the cap by the height on the quad. */
export const SEASON_FAR_TREE_HEAD = `${UNIFORMS}
varying vec3 vSeasonTree;
${SNOW}`;
export const SEASON_FAR_TREE_SNOW = `
if ( seasonWhite( vSeasonTree.z ) ) {
  float up = ( vec4( n, 0.0 ) * viewMatrix ).y;
  tone = mix( tone, SEASON_WHITE, 0.9 * seasonLies( vSeasonTree.z, 0.0 ) * seasonCap( vSeasonTree, up, 0.5 + 0.5 * sin( p.x * 9.0 ) ) );
}`;

/** Declarations for the lit materials of a surface. */
export function seasonFragmentHead(surface: SeasonSurface): string {
  return `
#define SEASON_SURFACE ${SEASON_SURFACE[surface]}
${UNIFORMS}
uniform vec3 seasonEye;
#if SEASON_SURFACE == 5
uniform mat3 seasonFromGlobe;
#endif
#if SEASON_SURFACE == 3
varying vec3 vSeasonTree;
#endif
${SNOW}
float seasonFrost = 0.0;`;
}

/** After the normal is known, before the light falls on the surface. */
export const SEASON_SURFACE_GLSL = `
{
  // From the eye in the city's space: a place on the globe is too far from its
  // middle for the shader's precision.
  vec3 seasonWay = ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
  vec3 seasonUp = ( vec4( normal, 0.0 ) * viewMatrix ).xyz;
  float seasonNear = 1.0;
  #if SEASON_SURFACE == 5
  seasonWay = seasonFromGlobe * seasonWay;
  seasonUp = seasonFromGlobe * seasonUp;
  #endif
  vec3 seasonAt = seasonEye + seasonWay;
  #if SEASON_SURFACE == 5
  // The Earth curves away under the city's level space, and its climate is
  // that of the city only so far.
  seasonAt.y += dot( seasonAt.xz, seasonAt.xz ) / 12742000.0;
  seasonNear = 1.0 - smoothstep( 60000.0, 180000.0, length( seasonAt.xz ) );
  #endif
  float heightM = seasonAt.y + seasonPlace.x;
  vec2 at = vec2( seasonAt.x + seasonPlace.y, seasonPlace.z - seasonAt.z );
  float fineSeen = 1.0 - smoothstep( 0.4, 2.5, length( fwidth( at ) ) );
  #if SEASON_SURFACE == 4 || SEASON_SURFACE == 5
  float highest = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
  float watery = smoothstep( 0.0, 0.12 * highest, diffuseColor.b - 0.97 * diffuseColor.g );
  float green = smoothstep( 0.0, 0.25 * highest, diffuseColor.g - max( 0.94 * diffuseColor.r, diffuseColor.b ) );
  // Above the woods the grass is short and pale, with more and more stones: the
  // last single trees stand higher than where that begins.
  if ( seasonSnow.x > 0.0 && heightM > seasonHeights.z - 610.0 ) {
    float uneven = 300.0 * ( seasonNoise( at, 512.0 ) - 0.5 ) + 120.0 * ( seasonNoise( at, 64.0 ) - 0.5 );
    float pale = smoothstep( seasonHeights.z - 400.0, seasonHeights.z + 50.0, heightM + uneven );
    float stony = smoothstep( seasonHeights.z - 150.0, seasonHeights.z + 700.0, heightM + uneven );
    float patch_ = 0.55 * seasonNoise( at, 32.0 ) + 0.3 * seasonNoise( at, 8.0 ) + 0.15 * mix( 0.5, seasonNoise( at, 2.0 ), fineSeen );
    float bare = smoothstep( 0.72 - 0.5 * stony, 0.86 - 0.5 * stony, patch_ + 0.9 * ( 0.92 - seasonUp.y ) );
    vec3 meadow = vec3( 0.34, 0.31, 0.165 ) * ( 0.85 + 0.3 * patch_ );
    vec3 stone = vec3( 0.34, 0.33, 0.315 ) * ( 0.7 + 0.6 * patch_ );
    vec3 high = mix( meadow, stone, bare * max( stony, 0.35 * pale ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, high, 0.9 * pale * green * seasonNear );
  }
  #endif
  if ( seasonWhite( heightM ) ) {
    float patchy = seasonNoise( at, 8.0 );
    float fine = mix( 0.5, seasonNoise( at, 1.0 ), fineSeen );
    // Later on the slopes that face the noon sun.
    float uneven = 200.0 * ( seasonNoise( at, 256.0 ) - 0.5 ) + 110.0 * ( patchy - 0.5 ) - 170.0 * seasonUp.z * seasonPlace.w;
    float lies = seasonLies( heightM, uneven ) * seasonNear;
    #if SEASON_SURFACE == 3
    lies *= seasonCap( vSeasonTree, seasonUp.y, 0.5 * patchy + 0.5 * seasonNoise( at + seasonAt.y, 1.0 ) );
    #elif SEASON_SURFACE == 2
    // Cleared and driven on: slush between the tracks.
    float slush = smoothstep( 0.45, 0.75, 0.6 * seasonNoise( at, 4.0 ) + 0.4 * fine );
    diffuseColor.rgb *= 1.0 - 0.3 * lies;
    lies *= 0.12 + 0.55 * slush;
    #elif SEASON_SURFACE == 1
    // It slides off the steepest roofs, and off a slope as a whole: noise drawn
    // from above would run down a steep one in streaks.
    lies *= smoothstep( 0.3, 0.52, seasonUp.y );
    #elif SEASON_SURFACE == 4 || SEASON_SURFACE == 5
    lies *= smoothstep( 0.56, 0.78, seasonUp.y + 0.14 * ( patchy - 0.5 ) ) * ( 1.0 - watery );
    #else
    lies *= smoothstep( 0.5, 0.8, seasonUp.y );
    #endif
    vec3 white = SEASON_WHITE * ( 0.95 + 0.1 * seasonNoise( at, 16.0 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, white, 0.96 * lies );
  }
  #if SEASON_SURFACE == 1 || SEASON_SURFACE == 3 || SEASON_SURFACE == 4 || SEASON_SURFACE == 5
  if ( seasonSnow.z > 0.0 ) {
    float rime = 0.9 + 0.4 * ( mix( 0.5, seasonNoise( at, 0.5 ), fineSeen ) - 0.5 );
    #if SEASON_SURFACE == 1
    rime *= 0.6 * smoothstep( 0.35, 0.6, seasonUp.y );
    #elif SEASON_SURFACE == 3
    rime *= 0.7 * smoothstep( 0.3, 0.9, vSeasonTree.x );
    #else
    rime *= green;
    #endif
    seasonFrost = seasonSnow.z * rime * seasonNear;
  }
  #endif
}`;

/**
 * After the light has fallen: frost stays where the sun has not reached. The
 * light that came is read back from what the surface gave, so the shadow maps
 * need no second look.
 */
export const SEASON_FROST_GLSL = `
#if NUM_DIR_LIGHTS > 0 && ( SEASON_SURFACE == 1 || SEASON_SURFACE == 3 || SEASON_SURFACE == 4 || SEASON_SURFACE == 5 )
if ( seasonFrost > 0.0 ) {
  const vec3 seasonLuma = vec3( 0.2126, 0.7152, 0.0722 );
  vec3 own = max( diffuseColor.rgb, vec3( 0.004 ) );
  float fell = dot( reflectedLight.directDiffuse / own, seasonLuma ) * PI;
  float sunned = smoothstep( 0.015, 0.09, fell / max( 1e-4, dot( directionalLights[ 0 ].color, seasonLuma ) ) );
  float left = 0.75 * seasonFrost * ( 1.0 - sunned * seasonSnow.w );
  vec3 rimed = mix( vec3( 1.0 ), vec3( 0.7, 0.76, 0.84 ) / own, left );
  reflectedLight.directDiffuse *= rimed;
  reflectedLight.indirectDiffuse *= rimed;
}
#endif`;
