/**
 * Which kind of ground lies where, and how two of them meet: the shader of a
 * natural ground around the surfaces of `kinds/`.
 *
 * NEAR BY every border is drawn from the class raster itself. The nine texels
 * around a place vote with the weights of a smooth curve, so a border is a
 * rounded line and not a staircase, and the place is moved by noise before,
 * so it wanders as grass does. FAR AWAY, where a texel is smaller than a
 * pixel, the filtered picture of the same colours takes over.
 *
 * @see blend.ts.md
 */
import {
  GROUND_SHORE_BASE,
  GROUND_CLASS_NAMES,
} from "../../mesh/ground-tint.js";
import { BARE_GROUND } from "../../mesh/bare-ground.js";
import {
  byteOf,
  FIELD_BYTES,
  glslRgb,
  GROUND_BYTES,
  MEADOW_BYTES,
  MEADOW_MARGIN_BYTE,
} from "./kind.js";
import { GROUND_KINDS } from "./kinds/index.js";
import { NOISE_LAYERS } from "./layers.js";

const WATER = GROUND_CLASS_NAMES.indexOf("water") + 1;

/** One array per property of the kinds, indexed by their number. */
const traits = (
  name: string,
  of: (kind: (typeof GROUND_KINDS)[number]) => number,
): string =>
  `const float ${name}[${GROUND_KINDS.length}] = float[](${GROUND_KINDS.map((k) => of(k).toFixed(3)).join(", ")});`;

export const NATURAL_GROUND_VERTEX_DECLARE = `
attribute float groundHollow;
varying vec4 vNaturalGround;
varying float vNaturalGroundY;`;

export const NATURAL_GROUND_VERTEX = `
vNaturalGround = vec4( normalize( mat3( modelMatrix ) * objectNormal ), groundHollow );`;

export const NATURAL_GROUND_VERTEX_PLACE = `
vNaturalGroundY = ( modelMatrix * vec4( transformed, 1.0 ) ).y;`;

/** What every kind may use. */
const SHARED = /* glsl */ `
struct GroundPlace {
  vec3 tone;      // the colour of this byte, linear
  int value;      // the byte of the class raster
  int detail;     // the byte beside it, 0 where it is not this kind's own
  vec2 p;         // metres on the pattern, fixed on the Earth
  vec2 at;        // metres east and north in the scene
  float seen;     // how many metres one pixel covers
  vec4 broad;     // noise of hundreds of metres, each channel 0 to 1
  vec4 mid;       // of 5 to 40 metres
  vec4 small;     // of 0.3 to 5 metres
  vec4 fine;      // of 1 to 30 centimetres
  vec2 rock;      // beds along the height, runs down the slope
  float steep;    // 1 - the normal's up
  float damp;     // -1 a dry crest, 1 a wet hollow
  float relief;   // the light on tufts, from the noise toward the sun
};
float groundHash( float a, float b ) { return fract( sin( a * 12.9898 + b * 78.233 ) * 43758.5453 ); }
// Lush and dry: what water does to everything that grows.
vec3 groundLife( vec3 c, float damp ) {
  c *= mix( vec3( 1.0 ), vec3( 0.76, 0.87, 0.78 ), smoothstep( 0.05, 0.85, damp ) );
  return c * mix( vec3( 1.0 ), vec3( 1.26, 1.11, 1.02 ), smoothstep( 0.05, 0.85, -damp ) );
}
// Blades and tufts; they leave with the noise's own small pictures.
float groundTufts( GroundPlace g, float rough ) {
  return clamp( 1.0 + rough * ( g.relief + 0.46 * ( g.fine.a - 0.5 ) + 0.22 * ( g.small.g - 0.5 ) ), 0.5, 1.5 );
}`;

/** The uniforms and the functions; `hasShore` as in the tint's own shader. */
export function naturalGroundGlsl(hasShore: boolean): string {
  const meadow = MEADOW_BYTES[0]!;
  return /* glsl */ `
uniform sampler2D groundCells;
uniform sampler2D groundNoise;
uniform vec4 groundTones[${GROUND_BYTES}];
uniform vec4 groundLayers[${NOISE_LAYERS.length}];
uniform float groundEastScale;
uniform vec3 groundSun;
uniform vec3 groundClimate; // dryness, tree line m, height of y = 0 m
varying vec4 vNaturalGround;
varying float vNaturalGroundY;
${traits("GROUND_RAGGED", (k) => k.raggedM)}
${traits("GROUND_SOFT", (k) => k.softM)}
${traits("GROUND_WEAR", (k) => k.wear)}
${traits("GROUND_ROCK", (k) => k.rockFrom)}
${traits("GROUND_GREEN", (k) => k.green)}
${SHARED}
${GROUND_KINDS.map((kind) => kind.glsl).join("\n")}
vec3 groundOfKind( int kind, GroundPlace g ) {
${GROUND_KINDS.map((kind, i) => `  if ( kind == ${i} ) return ground_${kind.name}( g );`).join("\n")}
  return g.tone;
}
vec2 groundOnLayer( vec4 layer, vec2 p ) {
  return vec2( layer.x * p.x - layer.y * p.y, layer.y * p.x + layer.x * p.y ) + layer.zw;
}
vec2 groundTurned( vec4 layer, vec2 d ) {
  return vec2( layer.x * d.x - layer.y * d.y, layer.y * d.x + layer.x * d.y );
}
// Two cuts from different corners of the picture, chosen by a slower noise and
// laid over each other where the choice changes: its tile never shows.
vec4 groundVaried( vec4 layer, vec2 p, float pick, vec2 dx, vec2 dy ) {
  float k = pick * 20.0;
  float i = floor( k );
  vec2 uv = groundOnLayer( layer, p );
  vec2 gx = groundTurned( layer, dx );
  vec2 gy = groundTurned( layer, dy );
  // Most of the ground lies in one cut alone, and is then read once.
  float over = smoothstep( 0.3, 0.7, k - i );
  if ( over >= 1.0 ) i += 1.0;
  vec4 a = textureGrad( groundNoise, uv + sin( vec2( 3.0, 7.0 ) * i ), gx, gy );
  if ( over <= 0.0 || over >= 1.0 ) return a;
  vec4 b = textureGrad( groundNoise, uv + sin( vec2( 3.0, 7.0 ) * ( i + 1.0 ) ), gx, gy );
  return mix( a, b, over );
}
int groundKindAt( int value ) { return int( groundTones[ value ].w ); }

void groundNatural( inout vec3 paint, inout float land, vec2 uv, vec2 enu ) {
  // PAST THE RASTER lies open land: its slopes and hollows are known there too.
  vec2 edge = min( enu - groundOrigin, groundOrigin + groundSize - enu );
  float painted = smoothstep( 0.0, max( groundFade, 0.01 ), min( edge.x, edge.y ) );
  paint = mix( groundTones[ 0 ].rgb, paint, painted );
  land = mix( 1.0, land, painted );
  ivec2 cells = textureSize( groundCells, 0 );
  float texelM = groundSize.x / float( cells.x );
  vec2 p = vec2( enu.x * groundEastScale, enu.y );
  vec2 dx = dFdx( p );
  vec2 dy = dFdy( p );
  GroundPlace g;
  g.p = p;
  g.at = enu;
  g.seen = max( length( dx ), length( dy ) );
  float near = 1.0 - smoothstep( 0.7, 1.7, g.seen / texelM );

  // THE NOISE, from the widest to the finest, each carried by the one before.
  vec4 wide = texture2D( groundNoise, groundOnLayer( groundLayers[ 0 ], p ) );
  vec4 half_ = texture2D( groundNoise, groundOnLayer( groundLayers[ 1 ], p ) );
  g.broad = clamp( 0.5 + 0.72 * ( wide - 0.5 ) + 0.55 * ( half_ - 0.5 ), 0.0, 1.0 );
  // By its smooth part only: fine noise would fold the next one into curls.
  vec2 carried = p + 70.0 * ( textureLod( groundNoise, groundOnLayer( groundLayers[ 1 ], p ), 5.0 ).rg - 0.5 ) + 150.0 * ( textureLod( groundNoise, groundOnLayer( groundLayers[ 0 ], p ), 5.0 ).rg - 0.5 );
  g.mid = texture2D( groundNoise, groundOnLayer( groundLayers[ 2 ], carried ) );
  g.small = vec4( 0.5 );
  g.fine = vec4( 0.5 );
  g.relief = 0.0;
  // Which cut lies where: the noise without its own detail, for a choice that
  // changes within a metre would draw its outlines as swirls.
  vec2 pick = textureLod( groundNoise, groundOnLayer( groundLayers[ 2 ], carried ), 5.0 ).rg;
  if ( g.seen < 1.6 ) {
    g.small = groundVaried( groundLayers[ 3 ], p, pick.x, dx, dy );
    g.small = mix( g.small, vec4( 0.5 ), smoothstep( 0.5, 1.6, g.seen ) );
  }
  vec2 toSun = normalize( vec2( groundSun.x, -groundSun.z ) + vec2( 1e-4, 0.0 ) );
  if ( g.seen < 0.22 ) {
    float close = 1.0 - smoothstep( 0.07, 0.22, g.seen );
    g.fine = mix( vec4( 0.5 ), groundVaried( groundLayers[ 4 ], p, pick.y, dx, dy ), close );
    // The same noise a little nearer to the sun is the slope of a tuft to it.
    float tuft = g.small.g - groundVaried( groundLayers[ 3 ], p + toSun * 0.25, pick.x, dx, dy ).g;
    float blade = g.fine.a - mix( 0.5, groundVaried( groundLayers[ 4 ], p + toSun * 0.03, pick.y, dx, dy ).a, close );
    g.relief = close * ( 0.42 * tuft + 0.24 * blade );
  }

  // THE LAND: how steep it is, and where its water goes.
  vec3 up = normalize( vNaturalGround.xyz );
  g.steep = 1.0 - up.y;
  float heightM = vNaturalGroundY + groundClimate.z;
  g.damp = clamp( 0.60 * vNaturalGround.w - 0.9 * smoothstep( 0.04, 0.25, g.steep )
    + 1.05 * ( g.broad.r - 0.5 ) + 0.55 * ( g.mid.r - 0.5 ) + 0.25 * ( g.small.r - 0.5 ), -1.0, 1.0 );
  // Beds and runs, on slopes only: level rock lies within one bed.
  vec2 fall = normalize( up.xz + vec2( 1e-4, 0.0 ) );
  vec2 bedUv = vec2( ( heightM + 12.0 * g.mid.g ) / 250.0, dot( p, vec2( 0.7071 ) ) / 1700.0 );
  vec2 runUv = vec2( dot( p, vec2( fall.y, fall.x ) ) / 190.0, heightM / 1300.0 );
  vec4 bedStep = vec4( dFdx( bedUv ), dFdy( bedUv ) );
  vec4 runStep = vec4( dFdx( runUv ), dFdy( runUv ) );
  g.rock = vec2( 0.5 );
  float sloping = smoothstep( 0.01, 0.03, g.steep );
  if ( sloping > 0.0 ) {
    g.rock.x = mix( 0.5, textureGrad( groundNoise, bedUv, bedStep.xy, bedStep.zw ).g, sloping );
    g.rock.y = mix( 0.5, textureGrad( groundNoise, runUv, runStep.xy, runStep.zw ).g, sloping );
  }

  // FAR AWAY the filtered colours, which say by themselves how green they are.
  float greenness = clamp( ( paint.g - paint.b ) / max( paint.g, 0.01 ) * 1.6, 0.0, 1.0 ) * step( paint.r * 0.72, paint.g ) * land;
  vec3 far = mix( paint, groundLife( paint, g.damp ), greenness );
  vec3 colour = far;
  ivec2 here = clamp( ivec2( uv * vec2( cells ) ), ivec2( 0 ), cells - 1 );
  int own = painted > 0.0 ? int( texelFetch( groundCells, here, 0 ).r * 255.0 + 0.5 ) : 0;
  ${hasShore ? `if ( own >= ${GROUND_SHORE_BASE} ) own = groundShoreNear() > 0.5 ? own - ${GROUND_SHORE_BASE} : ${WATER};` : ""}
  int kind = groundKindAt( own );
  float worn = 0.0;

  if ( near > 0.0 ) {
    // THE VOTE of the nine texels around the place, moved by noise.
    float ragged = kind < 0 ? 0.0 : GROUND_RAGGED[ kind ];
    vec2 moved = enu + ragged * ( 5.0 * ( g.mid.rg - 0.5 ) + 3.2 * ( g.small.rg - 0.5 ) + 0.5 * ( g.fine.ga - 0.5 ) );
    vec2 at = ( moved - groundOrigin ) / groundSize * vec2( cells );
    vec2 cell = floor( at );
    vec2 f = at - cell - 0.5;
    vec3 wx = vec3( 0.5 * ( 0.5 - f.x ) * ( 0.5 - f.x ), 0.75 - f.x * f.x, 0.5 * ( 0.5 + f.x ) * ( 0.5 + f.x ) );
    vec3 wy = vec3( 0.5 * ( 0.5 - f.y ) * ( 0.5 - f.y ), 0.75 - f.y * f.y, 0.5 * ( 0.5 + f.y ) * ( 0.5 + f.y ) );
    ivec3 keys = ivec3( -1 );
    vec3 votes = vec3( 0.0 );
    for ( int j = 0; j < 3; j ++ ) {
      for ( int i = 0; i < 3; i ++ ) {
        ivec2 to = ivec2( cell ) + ivec2( i - 1, j - 1 );
        bool outside = any( lessThan( to, ivec2( 0 ) ) ) || any( greaterThanEqual( to, cells ) );
        vec2 t = outside ? vec2( 0.5 ) : texelFetch( groundCells, to, 0 ).rg * 255.0 + 0.5;
        float w = wx[ i ] * wy[ j ];
        int v = int( t.x );
        int d = int( t.y );
        ${hasShore ? `if ( v >= ${GROUND_SHORE_BASE} ) { v = groundShoreNear() > 0.5 ? v - ${GROUND_SHORE_BASE} : ${WATER}; d = 0; }` : ""}
        // The outline of a meadow is the meadow's own grass.
        if ( v == ${MEADOW_MARGIN_BYTE} ) v = ${meadow};
        bool isGarden = v == ${byteOf("residential")} || v == ${byteOf("farmyard")};
        bool isField = v == ${byteOf("farmland")} || v >= ${FIELD_BYTES[0]!} && v <= ${FIELD_BYTES.at(-1)!};
        if ( ! isGarden && ! isField ) { worn += w * float( d ) / 255.0; d = 0; }
        // Two gardens are two grounds, so their border is a line as well.
        int key = v + 256 * d;
        if ( key == keys.x || keys.x < 0 ) { keys.x = key; votes.x += w; }
        else if ( key == keys.y || keys.y < 0 ) { keys.y = key; votes.y += w; }
        else if ( key == keys.z || keys.z < 0 ) { keys.z = key; votes.z += w; }
      }
    }
    if ( votes.y > votes.x ) { votes.xy = votes.yx; keys.xy = keys.yx; }
    if ( votes.z > votes.y ) { votes.yz = votes.zy; keys.yz = keys.zy; }
    if ( votes.y > votes.x ) { votes.xy = votes.yx; keys.xy = keys.yx; }
    g.value = keys.x % 256;
    g.detail = keys.x / 256;
    g.tone = groundTones[ g.value ].rgb;
    kind = groundKindAt( g.value );
    vec3 close = groundOfKind( kind, g );
    // THE SECOND GROUND only within the seam, which a pixel's width softens.
    int other = keys.y < 0 ? -1 : groundKindAt( keys.y % 256 );
    float softM = min( kind < 0 ? 0.1 : GROUND_SOFT[ kind ], other < 0 ? 0.1 : GROUND_SOFT[ other ] );
    float seam = ( votes.x - votes.y ) * texelM * 0.7 + softM * ( g.fine.a - 0.5 );
    float share = keys.y < 0 ? 0.0 : 0.5 - 0.5 * smoothstep( 0.0, max( softM, g.seen ), max( seam, 0.0 ) );
    if ( share > 0.01 ) {
      int value = g.value;
      int detail = g.detail;
      g.value = keys.y % 256;
      g.detail = keys.y / 256;
      g.tone = groundTones[ g.value ].rgb;
      close = mix( close, groundOfKind( other, g ), share );
      g.value = value;
      g.detail = detail;
    }
    colour = mix( far, close, near );
    land = mix( land, kind < 0 ? share * step( 0.0, float( other ) ) : 1.0 - share * step( float( other ), -0.5 ), near );
  }
  if ( kind < 0 ) { paint = colour; return; }

  // WORN beside paths: first the grass gets thin and pale, then earth shows.
  float wear = worn * GROUND_WEAR[ kind ] * near;
  if ( wear > 0.02 ) {
    float bare = smoothstep( 0.50, 0.80, wear + 0.42 * ( g.small.r - 0.5 ) + 0.24 * ( g.mid.r - 0.5 ) + 0.20 * ( g.fine.g - 0.5 ) );
    g.tone = groundTones[ ${BARE_GROUND.earth} ].rgb;
    vec3 thin = mix( colour, colour * vec3( 1.20, 1.07, 0.98 ), smoothstep( 0.05, 0.5, wear ) );
    colour = mix( thin, ground_earth( g ), 0.85 * bare );
  }

  // THIN GRASS near the tree line, and above it stone.
  float green = GROUND_GREEN[ kind ];
  float alpine = smoothstep( groundClimate.y - 450.0, groundClimate.y + 250.0, heightM + 220.0 * ( g.mid.r - 0.5 ) );
  colour = mix( colour, ${glslRgb(0xaaa274)}, 0.7 * alpine * green );
  // BARE ROCK where no soil holds.
  float ledge = g.steep + 0.11 * ( g.mid.r - 0.5 ) + 0.07 * ( g.small.r - 0.5 ) + 0.05 * ( g.broad.g - 0.5 );
  float high = smoothstep( groundClimate.y + 150.0, groundClimate.y + 750.0, heightM + 350.0 * ( g.mid.g - 0.5 ) + 250.0 * ( g.broad.g - 0.5 ) );
  float from = mix( GROUND_ROCK[ kind ], min( GROUND_ROCK[ kind ], 0.03 ), high * green );
  float rock = smoothstep( from, from + 0.09, ledge );
  if ( rock > 0.01 ) {
    g.value = ${BARE_GROUND.rock};
    g.tone = groundTones[ ${BARE_GROUND.rock} ].rgb;
    colour = mix( colour, ground_rock( g ), rock );
  }
  paint = colour;
}`;
}
