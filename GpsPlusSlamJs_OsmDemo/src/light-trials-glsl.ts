/**
 * The shader text of the light trials (`light-trials.ts`): what is put into
 * every lit material once a link names `try=`.
 *
 * @see light-trials-glsl.ts.md
 */

/** Uniforms, noise, and the reads of the two pictures from above. */
export const TRIAL_HEAD_GLSL = `
uniform vec4 ltA; // corners, bounce, worn, glass
uniform vec4 ltB; // season, snow, wet, lamps
uniform vec4 ltC; // flood, leaves, moon
uniform vec4 ltYear; // autumn, bare, blossom, dry
uniform vec4 ltPlace; // snow line, datum, night, sine of the sun's height
uniform vec3 ltSun;
uniform vec3 ltSunLight;
uniform sampler2D ltPlan;
uniform sampler2D ltLamps;
uniform vec4 ltSquare;
uniform mat4 ltTileFrom;
float ltHash( vec2 at ) {
  vec3 p = fract( vec3( at.xyx ) * 0.1031 );
  p += dot( p, p.yzx + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}
float ltNoise( vec2 at ) {
  vec2 from = floor( at );
  vec2 way = at - from;
  way *= way * ( 3.0 - 2.0 * way );
  return mix(
    mix( ltHash( from ), ltHash( from + vec2( 1.0, 0.0 ) ), way.x ),
    mix( ltHash( from + vec2( 0.0, 1.0 ) ), ltHash( from + 1.0 ), way.x ), way.y );
}
float ltCloudy( vec2 at ) {
  return 0.55 * ltNoise( at ) + 0.3 * ltNoise( at * 2.7 + 7.3 ) + 0.15 * ltNoise( at * 6.1 + 3.1 );
}
/** Sky share, height of the houses around, ground height, top; and how far inside. */
float ltInside( vec2 at ) {
  vec2 away = abs( at - ltSquare.xy ) / ltSquare.z;
  return ltSquare.w * ( 1.0 - smoothstep( 0.86, 0.98, max( away.x, away.y ) ) );
}
vec2 ltUv( vec2 at ) {
  vec2 place = ( at - ltSquare.xy ) / ( 2.0 * ltSquare.z );
  return vec2( place.x, -place.y ) + 0.5;
}
vec4 ltPlanAt( vec2 at ) { return texture2D( ltPlan, ltUv( at ) ); }
float ltLampAt( vec2 at ) { return texture2D( ltLamps, ltUv( at ) ).r; }
const vec3 LT_WARM = vec3( 1.0, 0.66, 0.34 );
/** The colour of a leaf tree this week; x of tree is its own number. */
vec3 ltLeafTone( vec3 tone, float own, float needle, vec2 at ) {
  float leaf = ( 1.0 - needle ) * min( 1.0, ltB.x );
  if ( leaf <= 0.0 ) return tone;
  float bright = dot( tone, vec3( 0.3, 0.59, 0.11 ) );
  float turned = smoothstep( 0.0, 0.45, ltYear.x * 1.45 - own );
  float kind = fract( own * 7.13 + 0.37 * ltNoise( at / 60.0 ) );
  vec3 gold = vec3( 0.62, 0.37, 0.06 );
  vec3 rust = vec3( 0.45, 0.17, 0.05 );
  vec3 ochre = vec3( 0.5, 0.33, 0.12 );
  vec3 autumn = kind < 0.45 ? mix( ochre, gold, kind / 0.45 ) : mix( gold, rust, smoothstep( 0.5, 1.0, kind ) );
  tone = mix( tone, autumn * ( 0.4 + 1.7 * bright ), 0.88 * turned * leaf );
  tone = mix( tone, vec3( 0.2, 0.165, 0.14 ) * ( 0.7 + 0.6 * own ), ltYear.y * leaf );
  float flowers = step( 0.72, fract( own * 13.7 ) ) * ltYear.z * leaf;
  vec3 petal = mix( vec3( 0.85, 0.8, 0.76 ), vec3( 0.8, 0.45, 0.52 ), step( 0.5, fract( own * 31.0 ) ) );
  return mix( tone, petal, 0.85 * flowers );
}
/** Whether a bare crown has a twig here. */
bool ltTwig( vec3 at, float own, float up, float needle, float seen ) {
  float gone = ltYear.y * min( 1.0, ltB.x ) * ( 1.0 - needle );
  if ( gone <= 0.01 ) return true;
  // Twigs run upward: the pattern is drawn out along the height.
  float s = 7.0;
  vec3 p = at * vec3( s, 0.3 * s, s ) + own * 40.0;
  float a = abs( ltNoise( p.xy + 0.35 * p.z ) - 0.5 );
  float b = abs( ltNoise( p.zy * 1.1 - 0.4 * p.x + 9.0 ) - 0.5 );
  float line = min( a, b );
  float wide = mix( 0.5, 0.1 + 0.09 * ( 1.0 - up ), gone );
  float far = smoothstep( 0.12, 0.5, seen * s );
  float dither = ltHash( floor( gl_FragCoord.xy ) );
  return mix( step( line, wide ), step( dither, mix( 1.0, 0.42, gone ) ), step( 0.5, far ) ) > 0.5;
}
float ltSnowAt( vec3 at, float up, float rough ) {
  float high = at.y + ltPlace.y + 260.0 * ( ltCloudy( at.xz / 420.0 ) - 0.5 ) + rough * 90.0;
  // Above 1 the link asks for a town in snow, as a weather report would.
  float lies = max( smoothstep( ltPlace.x - 60.0, ltPlace.x + 240.0, high ), smoothstep( 1.0, 1.5, ltB.y ) );
  return min( 1.0, ltB.y ) * lies * smoothstep( 0.42, 0.78, up + 0.12 * rough );
}
`;

/** A tree far off, one quad: after the varyings of its shader. */
export const FAR_TREE_GLSL = `
#ifdef LT_FAR
void ltFarTree( inout vec3 tone, inout vec3 light, vec3 n, vec2 p ) {
  float needle = vLtTree.z;
  float up = vLtTree.y;
  tone = ltLeafTone( tone, vLtTree.x, needle, vec2( vLtTree.x * 900.0 ) );
  float gone = ltYear.y * min( 1.0, ltB.x ) * ( 1.0 - needle );
  if ( gone > 0.0 && ltHash( floor( p * 9.0 ) + vLtTree.x * 77.0 ) < 0.45 * gone ) discard;
  float lies = max( smoothstep( 1.0, 1.5, ltB.y ), 0.0 ) * min( 1.0, ltB.y );
  tone = mix( tone, vec3( 0.82, 0.86, 0.92 ), 0.75 * lies * smoothstep( 0.35, 0.95, up ) );
  float through = min( 1.0, ltC.y ) * pow( max( 0.0, dot( vForestF, -normalize( ( viewMatrix * vec4( ltSun, 0.0 ) ).xyz ) ) ), 2.0 );
  light += ltSunLight * tone * vec3( 1.6, 2.2, 0.7 ) * through * ( 1.0 - 0.7 * needle );
  light *= 1.0 - 0.45 * min( 1.0, ltC.y ) * ( 1.0 - up );
}
#endif
`;

/**
 * What the surface is: its colour, how shiny, and what it gives off. After the
 * normal is known and before the light falls on it.
 */
export const SURFACE_GLSL = `
vec3 ltAt = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
vec3 ltUp3 = ( vec4( normal, 0.0 ) * viewMatrix ).xyz;
#if LT_KIND == 5
ltAt = ( ltTileFrom * vec4( ltAt, 1.0 ) ).xyz;
ltUp3 = mat3( ltTileFrom ) * ltUp3;
ltAt.y += dot( ltAt.xz, ltAt.xz ) / 12742000.0;
#endif
float ltSeen = length( fwidth( ltAt ) );
float ltAwayM = length( vViewPosition );
vec2 ltOut = length( ltUp3.xz ) > 0.05 ? normalize( ltUp3.xz ) : vec2( 0.0 );
bool ltUpright = abs( ltUp3.y ) < 0.35;
float ltIn = ltInside( ltAt.xz );
vec4 ltHere = vec4( 1.0, 0.0, ltAt.y, ltAt.y );
#if LT_KIND != 5
if ( ltIn > 0.0 ) ltHere = ltPlanAt( ltAt.xz + ltOut * ( ltUpright ? 2.2 : 0.0 ) );
#endif
float ltHigh = max( 0.0, ltAt.y - ltHere.z );
float ltPuddle = 0.0;
float ltSnowy = 0.0;
float ltGlassy = 0.0;
#ifdef LT_FRONTS
ltGlassy = frontGlass;
#endif

#if LT_KIND == 3
{
  float own = vLtTree.x;
  float needle = vLtTree.z;
  diffuseColor.rgb = ltLeafTone( diffuseColor.rgb, own, needle, ltAt.xz );
  if ( !ltTwig( ltAt, own, vLtTree.y, needle, ltSeen ) ) discard;
  // Leaves in clumps: darker gaps between them.
  float clump = ltNoise( ltAt.xz * 1.3 + ltAt.y * 1.1 ) * 0.6 + 0.4 * ltNoise( ltAt.zy * 2.9 + ltAt.x );
  float near = 1.0 - smoothstep( 0.15, 0.7, ltSeen );
  diffuseColor.rgb *= mix( 1.0, 0.62 + 0.76 * clump, min( 1.0, ltC.y ) * near );
}
#endif

#if LT_KIND == 1
if ( ltA.z > 0.0 ) {
  float worn = min( 1.0, ltA.z );
  float own = ltHash( floor( diffuseColor.rg * 512.0 ) );
  vec3 before = diffuseColor.rgb;
  float light = dot( before, vec3( 0.3, 0.59, 0.11 ) );
  float red = ( before.r - before.b ) / max( 0.02, before.r );
  if ( ltUpright ) {
    float along = dot( ltAt.xz, vec2( -ltOut.y, ltOut.x ) );
    // Plaster: large soft stains, and streaks where rain ran down.
    float stain = ltCloudy( vec2( along, ltAt.y ) / 4.5 + own * 50.0 ) - 0.5;
    float streak = ltNoise( vec2( along * 1.9, ltAt.y * 0.12 + own * 9.0 ) );
    streak = smoothstep( 0.55, 1.0, streak ) * ltNoise( vec2( along * 0.3, 4.0 ) );
    float close = 1.0 - smoothstep( 0.35, 1.4, ltSeen );
    diffuseColor.rgb *= 1.0 + worn * close * ( 0.24 * stain - 0.11 * streak );
    // Splashed, darker plinth.
    diffuseColor.rgb *= 1.0 - worn * close * 0.22 * exp( -ltHigh * 1.6 ) * ( 0.6 + 0.8 * ltNoise( vec2( along * 1.1, 1.0 ) ) );
    // Brick, where the wall is brick red: courses of 7.5 cm, by the metre further off.
    float brick = smoothstep( 0.42, 0.6, red ) * ( 1.0 - smoothstep( 0.3, 0.5, light ) );
    if ( brick > 0.0 ) {
      float fine = 1.0 - smoothstep( 0.012, 0.05, ltSeen );
      vec2 at = vec2( along / 0.25, ltAt.y / 0.0833 );
      at.x += 0.5 * mod( floor( at.y ), 2.0 );
      vec2 joint = abs( fract( at ) - 0.5 );
      float gap = max( smoothstep( 0.44, 0.47, joint.x ), smoothstep( 0.36, 0.42, joint.y ) );
      float tone = ltHash( floor( at ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, mix( before * ( 0.72 + 0.56 * tone ), vec3( 0.42, 0.38, 0.33 ), gap ), worn * brick * fine );
      vec2 band = vec2( along / 1.4, ltAt.y / 0.5 );
      diffuseColor.rgb *= 1.0 + worn * brick * close * 0.22 * ( ltNoise( band * 1.6 ) - 0.5 );
    }
  } else if ( ltUp3.y > 0.35 ) {
    bool pitched = ltUp3.y < 0.985;
    float close = 1.0 - smoothstep( 0.5, 2.6, ltSeen );
    if ( pitched ) {
      // Rows of tiles across the slope, each tile a little different.
      float slope = length( ltUp3.xz );
      float down = ltAt.y / max( 0.05, slope );
      float along = dot( ltAt.xz, vec2( -ltOut.y, ltOut.x ) );
      vec2 at = vec2( along / 0.3, down / 0.36 );
      float fine = 1.0 - smoothstep( 0.05, 0.2, ltSeen );
      float row = fract( at.y );
      float tone = ltHash( floor( at ) + own * 91.0 );
      diffuseColor.rgb *= 1.0 + worn * fine * ( 0.3 * ( tone - 0.5 ) - 0.34 * smoothstep( 0.72, 1.0, 1.0 - row ) - 0.12 * smoothstep( 0.8, 1.0, abs( fract( at.x ) - 0.5 ) * 2.0 ) );
      float patchy = ltCloudy( vec2( along / 3.2, down / 2.1 ) + own * 31.0 ) - 0.5;
      float moss = smoothstep( 0.2, -0.75, ltUp3.z ) * smoothstep( 0.52, 0.8, ltCloudy( ltAt.xz / 1.9 + own * 17.0 ) );
      diffuseColor.rgb *= 1.0 + worn * close * 0.42 * patchy;
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.14, 0.07 ), worn * close * 0.4 * moss );
    } else {
      // Flat roofs: sheets with seams, dust and dried puddles.
      vec2 sheet = ltAt.xz / vec2( 7.0, 2.4 );
      vec2 seam = abs( fract( sheet ) - 0.5 );
      float fine = 1.0 - smoothstep( 0.1, 0.4, ltSeen );
      float line = max( smoothstep( 0.48, 0.495, seam.x ), smoothstep( 0.465, 0.49, seam.y ) );
      float dirt = ltCloudy( ltAt.xz / 2.6 + own * 23.0 ) - 0.5;
      diffuseColor.rgb *= 1.0 + worn * close * ( 0.3 * dirt + 0.12 * ( ltHash( floor( sheet ) + own * 7.0 ) - 0.5 ) - 0.1 * fine * line );
    }
  }
}
#endif

#if LT_KIND == 2
if ( ltA.z > 0.0 ) {
  float worn = min( 1.0, ltA.z ) * ( 1.0 - smoothstep( 0.4, 1.8, ltSeen ) );
  float mended = step( 0.8, ltHash( floor( ltAt.xz / vec2( 7.0, 4.5 ) + 0.3 * ltNoise( ltAt.xz / 3.0 ) ) ) );
  float crack = 1.0 - smoothstep( 0.0, 0.025, abs( ltCloudy( ltAt.xz / 5.0 ) - 0.5 ) );
  float stain = ltCloudy( ltAt.xz / 3.4 ) - 0.5;
  diffuseColor.rgb *= 1.0 + worn * ( 0.2 * stain - 0.12 * mended - 0.3 * crack * ( 1.0 - smoothstep( 0.03, 0.15, ltSeen ) ) );
}
#endif

#if LT_KIND == 4 || LT_KIND == 5
{
  // Grass pales in winter: only what is green.
  float green = smoothstep( 0.0, 0.06, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) );
  float light = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, light * vec3( 1.12, 1.0, 0.62 ), 0.6 * green * ltYear.w * min( 1.0, ltB.x ) );
}
#endif

if ( ltB.z > 0.0 && ltUp3.y > 0.6 && LT_KIND != 3 && LT_KIND != 5 ) {
  float wet = min( 1.0, ltB.z );
  #if LT_KIND == 4
  float green = smoothstep( 0.0, 0.05, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) );
  float hard = 1.0 - green;
  #elif LT_KIND == 1
  float hard = ltUp3.y > 0.985 ? 0.35 : 0.1;
  #else
  float hard = 1.0;
  #endif
  float hollow = ltCloudy( ltAt.xz / 3.7 + 0.35 * ltNoise( ltAt.xz * 0.9 ) );
  ltPuddle = wet * hard * mix( smoothstep( 0.52, 0.6, hollow ), 0.45, smoothstep( 0.15, 0.9, ltSeen ) );
  float damp = wet * mix( 0.35, 0.82, hard );
  diffuseColor.rgb *= 1.0 - 0.52 * damp;
  ltPuddle = max( ltPuddle, 0.34 * damp * hard );
  LT_ROUGH = mix( LT_ROUGH, 0.3, damp * hard );
} else if ( ltB.z > 0.0 && ltUpright ) {
  float along = dot( ltAt.xz, vec2( -ltOut.y, ltOut.x ) );
  diffuseColor.rgb *= 1.0 - 0.2 * min( 1.0, ltB.z ) * ( 0.4 + 0.6 * ltNoise( vec2( along * 0.8, ltAt.y * 0.2 ) ) );
}

if ( ltB.y > 0.0 ) {
  float rough = ltNoise( ltAt.xz * 0.8 ) - 0.5;
  #if LT_KIND == 3
  ltSnowy = ltSnowAt( ltAt, ltUp3.y * 0.6 + 0.35, 2.0 * ( ltNoise( ltAt.xz * 2.1 + ltAt.y ) - 0.5 ) ) * smoothstep( 0.25, 0.7, vLtTree.y ) * ( 1.0 - 0.7 * ltYear.y * min( 1.0, ltB.x ) * ( 1.0 - vLtTree.z ) );
  #elif LT_KIND == 2
  // Cleared: thin slush between dark wheel tracks.
  float track = ltCloudy( ltAt.xz / vec2( 2.2, 2.0 ) );
  ltSnowy = ltSnowAt( ltAt, ltUp3.y, rough ) * mix( 0.16, 0.72, smoothstep( 0.42, 0.72, track ) );
  diffuseColor.rgb *= 1.0 - 0.35 * ( ltSnowy > 0.0 ? 1.0 : 0.0 );
  #elif LT_KIND == 6
  ltSnowy = 0.0;
  #else
  ltSnowy = ltSnowAt( ltAt, ltUp3.y, rough );
  #if LT_KIND == 4
  // Thinner under eaves and between houses that keep it off.
  ltSnowy *= mix( 1.0, smoothstep( 0.1, 0.5, ltHere.x + 0.25 * rough ), ltIn );
  #endif
  #endif
  float drift = ltCloudy( ltAt.xz / 9.0 ) - 0.5;
  vec3 white = vec3( 0.88, 0.88, 0.89 ) * ( 1.0 + 0.14 * drift );
  diffuseColor.rgb = mix( diffuseColor.rgb, white, 0.95 * ltSnowy );
  LT_ROUGH = mix( LT_ROUGH, 0.75, ltSnowy );
}
`;

/** The street lamps' light on ground, walls and crowns. */
export const LAMP_GLSL = `
if ( ltB.w > 0.0 && ltIn > 0.0 ) {
  float lamp = ltUp3.y > 0.35 ? ltLampAt( ltAt.xz ) : ltLampAt( ltAt.xz + ltOut * 2.5 );
  // Most of it goes down: walls take it up to some height, roofs none.
  float reach = ltUpright ? exp( -pow( ltHigh / 6.5, 2.0 ) ) : 1.0 - smoothstep( 3.0, 9.0, ltHigh );
  #if LT_KIND == 3
  reach = exp( -ltHigh / 7.0 ) * ( 0.35 + 0.65 * max( 0.0, -ltUp3.y + 0.4 ) );
  #endif
  float strong = 1.0 - exp( -1.5 * lamp );
  totalEmissiveRadiance += ltB.w * ltIn * 0.85 * strong * reach * LT_WARM * ( diffuseColor.rgb + 0.015 );
}
`;

/** Floodlights at the foot of churches and other great old houses. */
export const FLOOD_GLSL = `
#ifdef LT_FRONTS
if ( ltC.x > 0.0 ) {
  bool grand = mod( floor( vFrontSize.w * 255.0 + 0.5 ), 2.0 ) > 0.5;
  if ( grand && ltUpright ) {
    float along = dot( ltAt.xz, vec2( -ltOut.y, ltOut.x ) );
    float lamp = 0.5 + 0.5 * cos( along * 6.2832 / 6.0 );
    float beam = mix( pow( lamp, 2.0 ), 1.0, smoothstep( 0.0, 9.0, ltHigh ) );
    float up = ( 0.75 * exp( -ltHigh / 14.0 ) + 0.4 * exp( -ltHigh / 90.0 ) ) * ( 0.35 + 0.75 * beam );
    totalEmissiveRadiance += ltC.x * 0.85 * up * vec3( 1.0, 0.74, 0.44 ) * diffuseColor.rgb * ( 1.0 - ltGlassy );
  }
}
#endif
`;

/**
 * What the light does once it has fallen: less of the sky in corners and
 * lanes, the sun thrown back by the ground, light through leaves, and
 * reflections in glass and wet ground.
 */
export const LIGHT_AFTER_GLSL = `
{
  float ltSkyHere = 1.0;
  if ( ltIn > 0.0 && LT_KIND != 5 ) {
    float rise = ltHere.y > 0.5 ? clamp( ltHigh / ( 1.15 * ltHere.y + 1.0 ), 0.0, 1.0 ) : 1.0;
    ltSkyHere = ltUpright ? mix( ltHere.x, 1.0, rise * rise * ( 3.0 - 2.0 * rise ) ) : mix( ltHere.x, 1.0, smoothstep( 1.0, 3.0, ltHigh ) );
    ltSkyHere = mix( 1.0, ltSkyHere, ltIn );
  }
  if ( ltA.x > 0.0 ) {
    float k = min( 1.0, ltA.x );
    float dark = mix( 1.0, 0.18 + 0.82 * ltSkyHere, k );
    #if LT_KIND == 1
    // The line where the wall meets the ground.
    if ( ltUpright ) dark *= 1.0 - 0.45 * k * ltIn * exp( -ltHigh / 0.7 );
    #endif
    reflectedLight.indirectDiffuse *= dark;
    reflectedLight.indirectSpecular *= dark * dark;
    reflectedLight.directDiffuse *= mix( 1.0, dark, 0.45 );
  }
  if ( ltA.y > 0.0 && ltPlace.w > 0.0 && LT_KIND != 5 ) {
    // The sunlit ground throws its light up at walls, eaves and crowns; a
    // narrow lane has little of it.
    float up = ltUpright ? exp( -ltHigh / 14.0 ) : max( 0.0, -ltUp3.y ) * exp( -ltHigh / 20.0 );
    float open = smoothstep( 0.3, 0.9, ltHere.x );
    float away = 1.0 - max( 0.0, dot( ltUp3, ltSun ) );
    reflectedLight.indirectDiffuse += ltA.y * 0.25 * up * open * away * ltPlace.w * ltSunLight * vec3( 1.0, 0.91, 0.79 ) * diffuseColor.rgb;
  }
  #if LT_KIND == 3
  if ( ltC.y > 0.0 ) {
    float k = min( 1.0, ltC.y );
    // Darker inside and below, and lit through against the sun.
    float inner = mix( 0.5, 1.12, smoothstep( 0.0, 0.85, vLtTree.y ) );
    reflectedLight.indirectDiffuse *= mix( 1.0, inner, k );
    vec3 look = normalize( ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz );
    float against = pow( max( 0.0, dot( look, ltSun ) ), 2.0 );
    float back = max( 0.0, -dot( ltUp3, ltSun ) ) * 0.5 + 0.5;
    reflectedLight.directDiffuse += k * ( 1.0 - 0.75 * vLtTree.z ) * ltSunLight * diffuseColor.rgb * vec3( 1.35, 1.45, 0.6 ) * ( 0.03 + 0.32 * against ) * back * smoothstep( 0.0, 0.1, ltPlace.w ) * smoothstep( 0.1, 0.8, vLtTree.y );
  }
  #endif
  #ifdef USE_ENVMAP
  vec3 ltView = normalize( vViewPosition );
  #if LT_KIND == 1
  if ( ltA.w > 0.0 && ltUpright && ltGlassy > 0.02 ) {
    vec3 pane = ltUp3;
    #ifdef LT_FRONTS
    // No two panes stand quite alike, so each shows another piece of sky.
    vec2 cell = floor( vFrontAt ) + vFrontSize.w * 77.0;
    float many = smoothstep( 0.3, 1.0, max( fwidth( vFrontAt.x ), fwidth( vFrontAt.y ) ) );
    pane = normalize( pane + ( 1.0 - many ) * 0.05 * ( vec3( ltHash( cell ), ltHash( cell + 3.1 ), ltHash( cell + 6.7 ) ) - 0.5 ) );
    #endif
    vec3 eye = ( vec4( ltView, 0.0 ) * viewMatrix ).xyz;
    float facing = max( 0.0, dot( eye, pane ) );
    float share = 0.13 + 0.87 * pow( 1.0 - facing, 3.0 );
    // One pane shows the sky, the next a dark room.
    #ifdef LT_FRONTS
    share *= mix( 0.35 + 1.5 * pow( ltHash( cell + 1.7 ), 1.5 ), 1.0, many );
    #endif
    vec3 way = reflect( -eye, pane );
    vec3 sky = getIBLRadiance( ltView, ( viewMatrix * vec4( pane, 0.0 ) ).xyz, 0.06 );
    // The houses across the street stand before the lower sky.
    float skyline = ltIn * smoothstep( 0.0, 0.2, ( ltHere.y - ltHigh ) / 22.0 - way.y + 0.05 * ( ltHash( floor( ltAt.xz / 9.0 ) ) - 0.5 ) );
    vec3 across = vec3( 0.42, 0.37, 0.32 ) * ( irradiance * 0.32 + 0.12 * ltSunLight * max( 0.0, ltPlace.w ) );
    vec3 seen = mix( sky, across, clamp( skyline, 0.0, 1.0 ) );
    float sun = pow( max( 0.0, dot( way, ltSun ) ), 900.0 ) * ( 1.0 - ltIn * step( 0.5, skyline ) );
    reflectedLight.indirectSpecular += min( 1.0, ltA.w ) * ltGlassy * share * ( seen * 1.5 + sun * 60.0 * ltSunLight );
    reflectedLight.indirectDiffuse *= 1.0 - 0.5 * ltGlassy * share * min( 1.0, ltA.w );
  }
  #endif
  #if LT_KIND != 3 && LT_KIND != 5
  if ( ltPuddle > 0.01 && ltAwayM < 700.0 ) {
    vec3 eye = ( vec4( ltView, 0.0 ) * viewMatrix ).xyz;
    vec3 face = normalize( vec3( 0.03 * ( ltNoise( ltAt.xz * 9.0 ) - 0.5 ), 1.0, 0.03 * ( ltNoise( ltAt.zx * 9.0 ) - 0.5 ) ) );
    vec3 way = reflect( -eye, face );
    way.y = max( way.y, 0.01 );
    float share = 0.06 + 0.94 * pow( 1.0 - max( 0.0, dot( eye, face ) ), 4.0 );
    vec3 seen = getIBLRadiance( ltView, ( viewMatrix * vec4( face, 0.0 ) ).xyz, mix( 0.35, 0.04, smoothstep( 0.3, 0.9, ltPuddle ) ) );
    vec3 lamps = vec3( 0.0 );
    if ( ltIn > 0.0 && ltAwayM < 260.0 ) {
      // The mirrored ray over the town from above: a house in its way is what
      // the water shows, a lamp on its way is a streak.
      float hit = 0.0;
      float step_ = 1.6;
      float far = 1.0 + ltHash( gl_FragCoord.xy ) * 1.2;
      vec2 flat_ = way.xz;
      for ( int i = 0; i < 12; i ++ ) {
        vec2 at = ltAt.xz + flat_ * far;
        float high = ltAt.y + way.y * far;
        vec4 there = ltPlanAt( at );
        if ( hit < 0.5 && there.w > high + 0.3 && there.w - there.z > 1.5 ) hit = 1.0;
        if ( hit < 0.5 ) lamps += ltLampAt( at ) * exp( -pow( ( high - there.z - 4.5 ) / 2.2, 2.0 ) ) * step_ * 0.22;
        far += step_;
        step_ *= 1.32;
      }
      vec3 house = vec3( 0.36, 0.32, 0.28 ) * ( irradiance * 0.3 + 0.1 * ltSunLight * max( 0.0, ltPlace.w ) ) + LT_WARM * 0.05 * ltPlace.z;
      seen = mix( seen, house, hit );
    }
    reflectedLight.indirectSpecular += ltPuddle * share * seen * 1.3 + ( 0.25 + share ) * ltPuddle * lamps * LT_WARM * ltPlace.z * 0.55;
  }
  #endif
  #endif
}
`;
