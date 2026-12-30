/**
 * Trials of the ground's surface (`?try=`, `ground-trial-keys.ts`): colours
 * from measured reflectance, and a structure of several sizes on them. A patch
 * of the ground's lit material, written into the hook of the land-use tint
 * (`GROUND_SURFACE` in `osm-h3/three`), so every later patch sees its colour.
 *
 * ONE NOISE TEXTURE with mipmaps feeds all of it: far away each sample goes
 * over into its mean by itself, so nothing shimmers.
 *
 * @see ground-trial.ts.md
 */
import * as THREE from "three";
import type { GroundTint, Heightfield } from "osm-h3";
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";

import {
  groundTrialOf,
  type GroundPalette,
  type GroundTrialChoice,
} from "./ground-trial-keys.js";

interface Palette {
  readonly ground: number;
  /** By `GROUND_CLASS_NAMES`' place plus one. */
  readonly classes: Readonly<Record<number, number>>;
  readonly fields: readonly number[];
  readonly meadows: readonly number[];
  readonly margin: number;
}

/**
 * The colour of leaves, dead stalks and soil under daylight from a canopy
 * reflectance model, mixed per land use and lifted to the map's brightness.
 * Their hue and saturation are the measured ones.
 */
const NATURAL: Palette = {
  ground: 0x818850,
  classes: {
    1: 0xa1977f,
    7: 0x92816e,
    8: 0xb5976c,
    9: 0x79844e,
    10: 0x74814b,
    11: 0x717f4b,
    12: 0x6c7c4b,
    13: 0x757f4e,
    14: 0x74814c,
    15: 0x40492f,
    16: 0x67673f,
    17: 0x66704a,
    18: 0xc9b896,
    19: 0x79844e,
    21: 0x68804a,
    23: 0xb39a78,
  },
  fields: [
    0xb5976c, 0xb89e78, 0x838a69, 0x678050, 0x88796a, 0xbca285, 0x5a7349,
    0x908e59, 0x72824f, 0xac955f,
  ],
  meadows: [0x79844e, 0x828850, 0x6c7d4a, 0x8f8c56],
  margin: 0x7a7d4b,
};
const PALETTES: Readonly<Record<Exclude<GroundPalette, "today">, Palette>> = {
  natural: NATURAL,
  lush: {
    ...NATURAL,
    ground: 0x75834e,
    classes: {
      ...NATURAL.classes,
      9: 0x6c7f4b,
      10: 0x6a7e4a,
      11: 0x687c49,
      14: 0x6a7e4a,
    },
    meadows: [0x6c7f4b, 0x73844d, 0x627848, 0x7b864f],
  },
  summer: {
    ...NATURAL,
    ground: 0x928e59,
    classes: {
      ...NATURAL.classes,
      9: 0x8d8c57,
      10: 0x868a55,
      11: 0x868a55,
      12: 0x858455,
      14: 0x8d8c57,
    },
    meadows: [0x8d8c57, 0x9e905b, 0x798451, 0xa7935e],
    margin: 0x8a7a4f,
  },
};

/**
 * How much lighter the map shows the land than a photo's exposure would: its
 * walls and streets are pale, and the midday light is dim.
 */
const LIFT = 1.75;
/**
 * The picture's tone curve makes a colour of this brightness about half as
 * saturated again; so much of it is left here, and the picture has the
 * measured one.
 */
const CALM = 0.66;

function lifted(rgb: number, by = LIFT): number {
  const colour = new THREE.Color(rgb).multiplyScalar(by);
  const light = 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
  colour.lerp(new THREE.Color(light, light, light), 1 - CALM);
  colour.r = Math.min(1, colour.r);
  colour.g = Math.min(1, colour.g);
  colour.b = Math.min(1, colour.b);
  return colour.getHex();
}

const SIDE = 256;

/** Four tileable fields: broad, middle, points, blades; each uniform 0..255. */
function noiseTexture(): THREE.DataTexture {
  let state = 0x2f6e2b1;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const value = (cell: number) => {
    const n = SIDE / cell;
    const grid = Float32Array.from({ length: n * n }, random);
    const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    return (x: number, y: number) => {
      const [i, j] = [Math.floor(x / cell), Math.floor(y / cell)];
      const [u, v] = [smooth(x / cell - i), smooth(y / cell - j)];
      const at = (a: number, b: number) => grid[(b % n) * n + (a % n)]!;
      return (
        (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
        (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
      );
    };
  };
  const fbm = (cells: readonly (readonly [number, number])[]) => {
    const parts = cells.map(([cell, weight]) => [value(cell), weight] as const);
    const out = new Float32Array(SIDE * SIDE);
    for (let i = 0; i < out.length; i++) {
      for (const [f, w] of parts)
        out[i]! += w * f(i % SIDE, Math.floor(i / SIDE));
    }
    return out;
  };
  /** By rank, so that a threshold is a share of the area. */
  const even = (field: Float32Array) => {
    const order = [...field.keys()].sort((a, b) => field[a]! - field[b]!);
    const out = new Uint8Array(field.length);
    order.forEach(
      (at, rank) => (out[at] = Math.floor((rank / field.length) * 256)),
    );
    return out;
  };
  const broad = even(
    fbm([
      [64, 0.45],
      [32, 0.3],
      [16, 0.17],
      [8, 0.08],
    ]),
  );
  const middle = even(
    fbm([
      [32, 0.3],
      [16, 0.3],
      [8, 0.22],
      [4, 0.18],
    ]),
  );
  // Short strokes over one another, each of one lightness: a mat of blades.
  const mat = fbm([
    [4, 0.5],
    [2, 0.5],
  ]);
  for (let k = 0; k < 7000; k++) {
    const [x, y, turn] = [random() * SIDE, random() * SIDE, random() * Math.PI];
    const [length, tone] = [5 + random() * 11, random() * 1.3];
    const bend = (random() - 0.5) * 0.12;
    for (let s = 0; s < length; s += 0.7) {
      const at = turn + bend * s;
      const px = Math.floor(x + Math.cos(at) * s + SIDE) % SIDE;
      const py = Math.floor(y + Math.sin(at) * s + SIDE) % SIDE;
      mat[py * SIDE + px] = tone * (0.55 + (0.45 * s) / length);
    }
  }
  const blades = even(mat);
  const points = new Uint8Array(SIDE * SIDE);
  for (let k = 0; k < 420; k++) {
    const [x, y, r] = [random() * SIDE, random() * SIDE, 1.2 + random() * 1.6];
    const bright = 0.7 + 0.3 * random();
    for (let j = -3; j <= 3; j++) {
      for (let i = -3; i <= 3; i++) {
        const [px, py] = [Math.floor(x) + i, Math.floor(y) + j];
        const d = Math.hypot(px - x, py - y);
        const v = 255 * bright * Math.min(1, Math.max(0, r + 0.5 - d));
        const at = ((py + SIDE) % SIDE) * SIDE + ((px + SIDE) % SIDE);
        points[at] = Math.max(points[at]!, v);
      }
    }
  }
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) {
    data.set([broad[i]!, middle[i]!, points[i]!, blades[i]!], i * 4);
  }
  const texture = new THREE.DataTexture(data, SIDE, SIDE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX_DECLARE = `
attribute float groundHollow;
varying vec4 vSurf;`;
const VERTEX = `
vSurf = vec4( normalize( mat3( modelMatrix ) * objectNormal ), groundHollow );`;

const FRAGMENT = /* glsl */ `
#ifdef GROUND_TINT
#define GROUND_SURFACE
uniform sampler2D surfNoise;
uniform vec3 surfSun;
uniform vec4 surfClimate; // dryness, tree line m, base height m, strength
varying vec4 vSurf;

vec2 surfTurn( vec2 p ) { return vec2( 0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y ); }
float surfBand( float d, float half_, float seen ) {
  return ( 1.0 - smoothstep( half_, half_ + max( seen, 0.03 ), abs( d ) ) ) * min( 1.0, 2.0 * half_ / max( seen, 0.001 ) );
}
vec3 surfCalm( vec3 c ) { return mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, ${CALM} ) * 1.2; }
float surfHash( float a, float b ) { return fract( sin( a * 12.9898 + b * 78.233 ) * 43758.5453 ); }

vec3 groundSurface( vec3 paint, float land, vec2 uv, vec2 p ) {
  ivec2 cells = textureSize( groundSurfaceMap, 0 );
  float texelM = groundSize.x / float( cells.x );
  float seen = max( length( dFdx( p ) ), length( dFdy( p ) ) );
  vec4 broad = texture2D( surfNoise, p / 1370.0 );
  vec4 mid = texture2D( surfNoise, surfTurn( p ) / 173.0 );
  vec4 small = texture2D( surfNoise, p.yx / 23.0 );
  vec4 fine = texture2D( surfNoise, surfTurn( p.yx ) / 2.9 );
  // Its tile of 23 m would show as a grid from far away.
  small = mix( small, vec4( 0.5 ), smoothstep( 0.2, 0.8, seen ) );
  float strength = surfClimate.w;

  // WHAT LIES HERE. The warped place reads its four texels; the class with the
  // most weight wins, so a border is a ragged line and not a blur of 2 m.
  vec2 at = uv * vec2( cells ) - 0.5;
  vec4 own = texelFetch( groundSurfaceMap, clamp( ivec2( floor( at + 0.5 ) ), ivec2( 0 ), cells - 1 ), 0 ) * 255.0;
  float near = 0.0;
#ifdef SURF_EDGES
  int kind0 = int( own.r + 0.5 );
  float wild = kind0 == 8 || kind0 >= 28 && kind0 <= 37 ? 0.35 : kind0 == 1 || kind0 == 7 ? 0.22 : kind0 == 2 || kind0 >= 19 && kind0 <= 27 ? 0.08 : 1.0;
  at += wild * ( ( mid.rg - 0.5 ) * 7.0 + ( small.rg - 0.5 ) * 2.6 + ( fine.ga - 0.5 ) * 0.5 ) / texelM;
  near = land * ( 1.0 - smoothstep( 0.6, 1.6, seen / texelM ) );
#endif
#if defined( SURF_EDGES ) || defined( SURF_YARDS )
  vec2 from = floor( at );
  vec2 part = at - from;
  ivec2 c = ivec2( from );
  vec4 t0 = texelFetch( groundSurfaceMap, clamp( c, ivec2( 0 ), cells - 1 ), 0 ) * 255.0;
  vec4 t1 = texelFetch( groundSurfaceMap, clamp( c + ivec2( 1, 0 ), ivec2( 0 ), cells - 1 ), 0 ) * 255.0;
  vec4 t2 = texelFetch( groundSurfaceMap, clamp( c + ivec2( 0, 1 ), ivec2( 0 ), cells - 1 ), 0 ) * 255.0;
  vec4 t3 = texelFetch( groundSurfaceMap, clamp( c + ivec2( 1, 1 ), ivec2( 0 ), cells - 1 ), 0 ) * 255.0;
  vec4 share = vec4( ( 1.0 - part.x ) * ( 1.0 - part.y ), part.x * ( 1.0 - part.y ), ( 1.0 - part.x ) * part.y, part.x * part.y );
  vec4 kinds = floor( vec4( t0.r, t1.r, t2.r, t3.r ) + 0.5 );
  // Two yards are two kinds, so a hedge runs straight and not in steps.
  vec4 homes = vec4( equal( kinds, vec4( 1.0 ) ) ) + vec4( equal( kinds, vec4( 7.0 ) ) );
  vec4 ids = kinds + 256.0 * homes * floor( vec4( t0.a, t1.a, t2.a, t3.a ) + 0.5 );
  vec4 votes = vec4(
    dot( share, vec4( equal( ids, ids.xxxx ) ) ), dot( share, vec4( equal( ids, ids.yyyy ) ) ),
    dot( share, vec4( equal( ids, ids.zzzz ) ) ), dot( share, vec4( equal( ids, ids.wwww ) ) ) );
  float best = max( max( votes.x, votes.y ), max( votes.z, votes.w ) );
  vec4 texel = votes.x == best ? t0 : votes.y == best ? t1 : votes.z == best ? t2 : t3;
  if ( any( equal( kinds, vec4( 20.0 ) ) ) ) near = 0.0;
#else
  vec4 texel = own;
#endif
  int kind = int( texel.r + 0.5 );
  vec3 colour = mix( paint, texelFetch( groundSurfaceTones, ivec2( kind, 0 ), 0 ).rgb, near );
  if ( kind == 20 ) return paint;

  bool isField = kind == 8 || kind >= 28 && kind <= 37;
  bool isMeadow = kind == 0 || kind == 9 || kind >= 38 && kind <= 41;
  bool isLawn = kind == 10 || kind == 11 || kind == 14 || kind == 19 || kind == 21;
  bool isWild = kind == 12 || kind == 13 || kind == 16 || kind == 17 || kind == 42 || kind == 43;
  bool isHome = kind == 1 || kind == 7;
  bool isPaved = kind >= 2 && kind <= 6 || kind == 22 || kind >= 24 && kind <= 27;
  bool isSand = kind == 18 || kind == 23;
  float green = isMeadow || isWild ? 1.0 : isLawn ? 0.6 : isField ? 0.3 : 0.0;
  float turn = ( texel.g - 1.0 ) / 254.0 * 3.14159265;
  float across = texel.g < 0.5 ? p.x : dot( p, vec2( -sin( turn ), cos( turn ) ) );
  // Strips are cut across a field's longest edge, and worked along themselves.
  if ( isField ) across = dot( p, vec2( cos( turn ), sin( turn ) ) );
  float seed = texel.a;
  vec3 up = normalize( vSurf.xyz );
  float steep = 1.0 - up.y;
  float heightM = groundHeightOver();
  vec3 straw = surfCalm( vec3( 0.50, 0.385, 0.165 ) );

#ifdef SURF_YARDS
  // THE YARDS: each house has a lawn, a bed, gravel or paving of its own, with
  // a hedge where two meet and paving at its walls.
  if ( isHome ) {
    float pick = surfHash( seed, 3.0 );

    vec3 lawn = mix( surfCalm( vec3( 0.205, 0.280, 0.105 ) ), surfCalm( vec3( 0.310, 0.330, 0.135 ) ), surfHash( seed, 7.0 ) ) * ( 0.88 + 0.24 * small.g );
    lawn = mix( lawn, straw * 0.8, 0.75 * surfClimate.x );
    vec3 beds = mix( surfCalm( vec3( 0.110, 0.155, 0.062 ) ), surfCalm( vec3( 0.21, 0.155, 0.105 ) ), step( 0.5, surfHash( seed, 5.0 ) ) );
    vec3 gravel = surfCalm( vec3( 0.50, 0.445, 0.360 ) ) * ( 0.9 + 0.2 * fine.a );
    float greenYard = seed > 0.5 ? step( pick, 0.78 - 0.5 * surfClimate.x )
      : smoothstep( 0.33, 0.42, mid.r * 0.7 + small.r * 0.3 - 0.3 * surfClimate.x );
    vec4 same = vec4( equal( floor( vec4( t0.a, t1.a, t2.a, t3.a ) + 0.5 ), vec4( floor( seed + 0.5 ) ) ) );
    float line = smoothstep( 0.12, 0.45, 1.0 - dot( share, same ) );
    // Beds lie along the borders and in a few spots, each half a metre and more.
    float bed = smoothstep( 0.80, 0.84, small.r * 0.55 + small.g * 0.25 + fine.g * 0.10 + 0.42 * smoothstep( 0.0, 0.2, line ) );
    vec3 yard = mix( gravel, mix( lawn, beds, bed * 0.75 ), greenYard );
    yard = mix( yard, surfCalm( vec3( 0.080, 0.120, 0.046 ) ), line * 0.8 * ( 1.0 - 0.75 * smoothstep( 0.4, 1.5, seen ) ) * step( 0.35, surfHash( seed, 11.0 ) ) );
    colour = mix( colour, yard, 0.9 );
  }
#endif

#ifdef SURF_CLIMATE
  // DRYNESS as the satellite sees it here, and thin grass near the tree line.
  float alpine = smoothstep( surfClimate.y - 500.0, surfClimate.y + 250.0, heightM + 200.0 * ( mid.r - 0.5 ) );
  colour = mix( colour, straw * ( 0.7 + 0.35 * dot( colour, vec3( 0.2126, 0.7152, 0.0722 ) ) / 0.38 ), ( isField ? 0.35 : green ) * min( 0.92, surfClimate.x + 0.4 * alpine ) );
#endif

  float damp = 0.0;
#ifdef SURF_HOLLOWS
  // WATER GATHERS in hollows and runs off crests and steep sunny slopes.
  damp = clamp( vSurf.w, -1.0, 1.0 ) * 0.55 - 0.9 * smoothstep( 0.04, 0.25, steep );
#endif
#ifdef SURF_PATCHES
  damp += ( broad.r - 0.5 ) * 1.15 + ( mid.r - 0.5 ) * 0.55 + ( small.r - 0.5 ) * 0.3;
#endif
  float lush = smoothstep( 0.05, 0.75, damp ) * strength;
  float dry = smoothstep( 0.05, 0.75, -damp ) * strength;
  colour *= mix( vec3( 1.0 ), vec3( 0.75, 0.86, 0.72 ), min( 1.0, lush * green ) );
  colour *= mix( vec3( 1.0 ), vec3( 1.32, 1.12, 1.04 ), min( 1.0, dry * green ) );
#ifdef SURF_PATCHES
  if ( isField || isHome || isPaved || isSand ) colour *= 1.0 + 0.16 * strength * ( mid.g - 0.5 ) + 0.14 * strength * ( broad.g - 0.5 );
#endif

#ifdef SURF_ROWS
  if ( isField ) {
    float q = across + ( small.r - 0.5 ) * 0.25;
    float pick = surfHash( seed, texel.r );
    // A drill's own width a shade lighter and darker, two wheel tracks in every
    // third, and the rows of the crop close by.
    float swath = 6.0 + 3.0 * floor( pick * 3.0 );
    float side = abs( fract( q / ( 2.0 * swath ) ) - 0.5 ) * 2.0 * swath - 0.5 * swath;
    colour *= 1.0 + 0.075 * clamp( side / max( 0.5, seen ), -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.35, 1.0, seen / swath ) );
    float rut = mod( q, 3.0 * swath ) - 1.5 * swath;
    float track = max( surfBand( rut - 0.9, 0.22, seen ), surfBand( rut + 0.9, 0.22, seen ) );
    colour = mix( colour, surfCalm( vec3( 0.255, 0.195, 0.135 ) ), 0.62 * track * step( 0.25, pick ) );
    float rowM = pick > 0.6 ? 0.75 : 0.38;
    float row = 0.5 + 0.5 * cos( 6.2831853 * q / rowM );
    colour *= 1.0 + ( row - 0.5 ) * 0.5 * ( 1.0 - smoothstep( 0.15, 0.5, seen / rowM ) );
  }
  if ( isMeadow && texel.g > 0.5 ) {
    // MOWN: about two meadows in five, some with the hay still in lines.
    float pick = surfHash( seed, 2.0 );
    if ( pick < 0.42 ) {
      float q = across + ( small.r - 0.5 ) * 0.8;
      float wave = clamp( ( abs( fract( q / 9.0 ) - 0.5 ) * 9.0 - 2.25 ) / max( 0.4, seen ), -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.15, 0.9, seen ) ) * ( 0.5 + mid.g );
      colour *= vec3( 1.13, 1.08, 1.04 ) * ( 1.0 + 0.045 * wave );
      if ( pick < 0.13 ) colour = mix( colour, straw * 1.08, 0.7 * surfBand( mod( q, 4.5 ) - 2.25 + ( fine.g - 0.5 ) * 0.5, 0.5, seen ) * smoothstep( 0.1, 0.35, small.g ) );
    }
  }
  if ( kind == 21 && texel.g > 0.5 ) {
    // A PITCH is cut across its long side.
    float along = dot( p, vec2( cos( turn ), sin( turn ) ) );
    colour *= 1.0 + 0.07 * clamp( ( abs( fract( along / 11.0 ) - 0.5 ) * 11.0 - 2.75 ) / max( 0.2, seen ), -1.0, 1.0 ) * ( 1.0 - smoothstep( 1.5, 5.0, seen ) );
  }
#endif

#ifdef SURF_FLOWERS
  if ( isMeadow || kind == 43 || kind == 12 ) {
    float pick = surfHash( seed, 9.0 );
    vec3 petal = pick < 0.45 ? vec3( 0.80, 0.58, 0.06 ) : pick < 0.8 ? vec3( 0.78, 0.76, 0.66 ) : vec3( 0.42, 0.22, 0.46 );
    float many = smoothstep( 0.45, 0.85, mid.g * 0.6 + small.r * 0.4 ) * step( 0.3, surfHash( seed, 4.0 ) ) * ( 1.0 - 0.8 * surfClimate.x );
    float points = max( texture2D( surfNoise, p / 2.3 ).b, texture2D( surfNoise, surfTurn( p ) / 3.4 ).b );
    colour = mix( colour, petal, clamp( many * ( 0.05 + points * 1.1 ), 0.0, 0.92 ) );
  }
#endif

#ifdef SURF_WORN
  if ( !isHome && !isPaved && !isField && kind != 18 ) {
    float worn = texture2D( groundSurfaceMap, uv ).b;
    float bare = smoothstep( 0.42, 0.72, worn + ( small.r - 0.5 ) * 0.5 + ( fine.g - 0.5 ) * 0.22 + ( mid.r - 0.5 ) * 0.25 );
    vec3 earth = surfCalm( vec3( 0.285, 0.222, 0.152 ) ) * ( 0.85 + 0.3 * fine.g );
    colour = mix( colour, mix( colour * vec3( 1.22, 1.08, 1.0 ), earth, bare ), max( bare * 0.85, 0.6 * smoothstep( 0.1, 0.5, worn ) ) );
  }
#endif
#if defined( SURF_WORN ) || defined( SURF_YARDS )
  if ( isHome ) {
    float paved = smoothstep( 0.55, 0.62, texture2D( groundSurfaceMap, uv + 0.25 * ( small.rg - 0.5 ) / vec2( cells ) ).b ) * ( surfHash( texel.a, 13.0 ) > 0.35 ? 1.0 : 0.25 );
    vec2 slab = abs( fract( vec2( across, dot( p, vec2( cos( turn ), sin( turn ) ) ) ) / 0.8 ) - 0.5 ) * 0.8;
    float joint = surfBand( 0.4 - max( slab.x, slab.y ), 0.018, seen );
    colour = mix( colour, vec3( 0.46, 0.425, 0.370 ) * ( 0.92 + 0.16 * small.g ) * ( 1.0 - 0.35 * joint ), 0.85 * paved );
  }
#endif

#ifdef SURF_ROCK
  // BARE ROCK where nothing holds on the slope, loose stones below it and high up.
  float bareAt = steep + 0.10 * ( mid.r - 0.5 ) + 0.07 * ( small.r - 0.5 );
  float high = smoothstep( surfClimate.y + 150.0, surfClimate.y + 700.0, heightM + 350.0 * ( mid.g - 0.5 ) + 250.0 * ( broad.g - 0.5 ) );
  float rock = max( smoothstep( 0.20, 0.29, bareAt ), high * smoothstep( -0.03, 0.06, bareAt - 0.03 ) );
  // Broad beds along the height, broken up, and streaks where water runs down.
  float beds = texture2D( surfNoise, vec2( ( heightM + 14.0 * mid.g ) / 290.0, dot( p, vec2( 0.7071 ) ) / 1900.0 ) ).g;
  vec2 down = normalize( up.xz + vec2( 0.0001, 0.0 ) );
  float runs = texture2D( surfNoise, vec2( dot( p, vec2( down.y, down.x ) ) / 210.0, heightM / 1500.0 ) ).g;
  float face = 0.35 * beds + 0.40 * runs + 0.25 * small.g;
  vec3 stone = mix( vec3( 0.175, 0.165, 0.150 ), vec3( 0.430, 0.405, 0.365 ), smoothstep( 0.1, 0.9, face ) ) * ( 0.85 + 0.3 * fine.g );
  colour = mix( colour, stone, rock * ( isPaved || isHome ? 0.0 : 0.92 ) );
#endif

#ifdef SURF_GRAIN
  // TUFTS: the same noise a little toward the sun is their slope to it. Blades
  // close by; both leave with their mip levels.
  vec2 toSun = normalize( vec2( surfSun.x, -surfSun.z ) + vec2( 0.0001, 0.0 ) );
  float rough = isPaved ? 0.25 : isField ? 0.8 : isLawn || isHome ? 0.45 : 1.0;
  float tuft = small.g - texture2D( surfNoise, ( p + toSun * 0.28 ).yx / 23.0 ).g;
  float blade = fine.a - texture2D( surfNoise, surfTurn( ( p + toSun * 0.03 ).yx ) / 2.9 ).a;
  colour *= clamp( 1.0 + rough * ( 0.45 * tuft + 0.30 * blade + 0.62 * ( fine.a - 0.5 ) + 0.26 * ( small.g - 0.5 ) ), 0.45, 1.6 );
#endif
  return colour;
}
#endif`;

interface GroundTrial {
  install(
    material: THREE.MeshStandardMaterial,
    sun: { value: THREE.Vector3 },
  ): void;
  recolour(tint: GroundTint): GroundTint;
  neutral(rgb: number): number;
  setTerrain(
    field: Heightfield | undefined,
    geometry: THREE.BufferGeometry,
  ): void;
  setPicture(
    texture: THREE.DataTexture,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): void;
}

/** Height over (or under) the ground 48 m around, 3 m of it for 1. */
function hollowsOf(geometry: THREE.BufferGeometry): Float32Array {
  const at = geometry.getAttribute("position").array as Float32Array;
  const side = Math.round(Math.sqrt(at.length / 3));
  const out = new Float32Array(side * side);
  const z = (r: number, c: number) => at[(r * side + c) * 3 + 2]!;
  for (let r = 0; r < side; r++) {
    for (let c = 0; c < side; c++) {
      const next = Math.min(side - 1, c + 1);
      const gap =
        Math.abs(at[(r * side + next) * 3]! - at[(r * side + next - 1) * 3]!) ||
        12;
      const k = Math.max(1, Math.min(5, Math.round(48 / gap)));
      if (r < k || c < k || r >= side - k || c >= side - k) continue;
      const mean = (z(r - k, c) + z(r + k, c) + z(r, c - k) + z(r, c + k)) / 4;
      const scale = (48 / (k * gap)) ** 2 / 3;
      out[r * side + c] = Math.max(-1, Math.min(1, (mean - z(r, c)) * scale));
    }
  }
  return out;
}

/** The tree line, metres, by latitude: about 4000 m at 25 degrees, 700 at 65. */
const treeLineM = (lat: number) => {
  const away = Math.abs(lat);
  return away < 30 ? 3900 : Math.max(0, 3900 - (away - 30) * 105);
};

function createGroundTrial(
  search: string,
  choice: GroundTrialChoice,
): GroundTrial {
  const { parts, palette, strength } = choice;
  const params = new URLSearchParams(search);
  const lat = Number(params.get("lat") ?? 45);
  const own = palette === "today" ? undefined : PALETTES[palette];
  const climate = new THREE.Vector4(
    Number(params.get("dry") ?? 0),
    treeLineM(lat),
    0,
    strength,
  );
  const recoloured = (row: readonly number[]): number[] =>
    own === undefined
      ? [...row]
      : row.map((rgb, i) => {
          if (i === 0) return lifted(own.ground);
          if (i >= 28 && i <= 37) return lifted(own.fields[i - 28]!, 1.35);
          if (i >= 38 && i <= 41) return lifted(own.meadows[i - 38]!);
          if (i >= 42) return lifted(own.margin);
          const mapped = own.classes[i];
          if (mapped === undefined) return rgb;
          return lifted(mapped, i === 1 || i === 7 || i === 18 ? 1.2 : LIFT);
        });
  return {
    install(material, sun) {
      const uniforms = {
        surfNoise: { value: noiseTexture() },
        surfSun: sun,
        surfClimate: { value: climate },
      };
      chainShaderPatch(
        material,
        (shader) => {
          Object.assign(shader.uniforms, uniforms);
          const where = "ground trial";
          shader.vertexShader = insertAfterAnchor(
            insertAfterAnchor(
              shader.vertexShader,
              "#include <common>",
              VERTEX_DECLARE,
              where,
            ),
            "#include <defaultnormal_vertex>",
            VERTEX,
            where,
          );
          const defines = [...parts]
            .map((part) => `#define SURF_${part.toUpperCase()}`)
            .join("\n");
          shader.fragmentShader = insertAfterAnchor(
            shader.fragmentShader,
            "#include <common>",
            `\n${defines}\nvarying float vSurfHeight;\nfloat groundHeightOver() { return vSurfHeight; }\n${FRAGMENT}`,
            where,
          );
          shader.vertexShader = insertAfterAnchor(
            insertAfterAnchor(
              shader.vertexShader,
              "#include <common>",
              "\nvarying float vSurfHeight;\nuniform vec4 surfClimate;",
              where,
            ),
            "#include <begin_vertex>",
            "\nvSurfHeight = position.z + surfClimate.z;",
            where,
          );
        },
        "ground-trial",
      );
    },
    recolour: (tint) => ({
      ...tint,
      palette: recoloured(tint.palette),
      ...(tint.lookPalettes === undefined
        ? {}
        : { lookPalettes: tint.lookPalettes.map(recoloured) }),
    }),
    neutral: (rgb) => (own === undefined ? rgb : lifted(own.ground)),
    setTerrain(field, geometry) {
      const from = performance.now();
      climate.z = field?.datum ?? 0;
      geometry.setAttribute(
        "groundHollow",
        new THREE.BufferAttribute(hollowsOf(geometry), 1),
      );
      console.info(
        `ground trial: hollows ${(performance.now() - from).toFixed(0)} ms`,
      );
    },
    setPicture(texture, from, to) {
      if (!parts.has("climate") || params.has("dry")) return;
      const { data, width, height } = texture.image as unknown as {
        data: Uint16Array;
        width: number;
        height: number;
      };
      const sum = [0, 0, 0];
      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const x = from.x + ((col + 0.5) / width) * (to.x - from.x);
          const y = from.y + ((row + 0.5) / height) * (to.y - from.y);
          if (Math.hypot(x, y) > 6000) continue;
          const i = (row * width + col) * 4;
          if (THREE.DataUtils.fromHalfFloat(data[i + 3]!) < 0.9) continue;
          for (let k = 0; k < 3; k++)
            sum[k]! += THREE.DataUtils.fromHalfFloat(data[i + k]!);
        }
      }
      if (sum[1] === 0) return;
      const red = sum[0]! / sum[1]!;
      // Half dry at most: red soil and roofs look the same from space.
      climate.x = 0.55 * THREE.MathUtils.clamp((red - 0.7) / 0.9, 0, 1);
      console.info(
        `ground trial: red over green ${red.toFixed(3)}, dryness ${climate.x.toFixed(2)}`,
      );
    },
  };
}

const search = typeof window === "undefined" ? "" : window.location.search;
const choice = groundTrialOf(search);

/** The trial this page's link asks for. */
export const groundTrial: GroundTrial | undefined =
  choice && createGroundTrial(search, choice);
