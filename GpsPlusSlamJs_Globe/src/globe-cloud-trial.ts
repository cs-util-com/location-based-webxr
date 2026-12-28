/**
 * Four trial looks for the globe's volume clouds, each off by default and
 * each its own switch, so that today's clouds and a trial can be compared
 * from the same camera:
 *
 * - **sunSide**: the clouds between a lit point and the sun shade it. The
 *   shell's own light looks only up its own column, so at a low sun no
 *   cloud has a dark side.
 * - **scatter**: the light inside a cloud fades slowly with the depth, as
 *   light scattered many times does, and hollows between the billows are
 *   darker than the crowns.
 * - **tall**: the clouds as rounded heaps up to about 2 km high instead of a
 *   thin sheet, so that the light has a form to show.
 * - **ice**: the high layer as drawn-out streaks on one curved sheet, in
 *   place of its ray march.
 *
 * The ideas were compared in the open-source renderer Cloud Atlas
 * (github.com/Michalogene/cloud-atlas, MIT); no code of it is used here.
 *
 * This file holds the switches, the arithmetic (CPU twins of the GLSL) and
 * the shader text; `globe-cloud-shell-volume-pass.ts` draws with it.
 *
 * @see globe-cloud-trial.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

/** Which trials are drawn, each 0 (off) to 1 (whole). */
export interface CloudTrial {
  readonly sunSide: number;
  readonly scatter: number;
  readonly tall: number;
  readonly ice: number;
}

/** Today's clouds: every trial off. */
export const CLOUD_TRIAL_OFF: CloudTrial = Object.freeze({
  sunSide: 0,
  scatter: 0,
  tall: 0,
  ice: 0,
});

/**
 * The slab's ceiling and fade (km) while a trial of the light is on: the
 * trials light the shell only, so the shell keeps the clouds down to 10 km
 * instead of giving them up between 40 and 15 km.
 */
export const CLOUD_TRIAL_SLAB = Object.freeze({ ceilingKm: 10, fadeKm: 5 });

/** The constants of the trials' light. */
export const CLOUD_TRIAL_LIGHT = {
  /** Points toward the sun, per entry into a cloud. */
  sunReads: 3,
  /** Entries into a cloud a ray lights this way; later ones keep the last. */
  entries: 2,
  /** The farthest point toward the sun (km): a sun at the horizon. */
  maxReachKm: 12,
  /** How fast the direct light goes with the depth in the way. */
  directRate: 0.25,
  /** The light a wholly shaded point keeps without `scatter`. */
  shadedFloor: 0.3,
  /** The slow fade of light scattered many times: 1 / (1 + rate x depth). */
  slowRate: 0.12,
  /** The share of the light that spreads evenly. */
  even: 0.8,
  /** How much a hollow takes from the light. */
  hollow: 0.45,
  /** The height (m, unscaled) over which a hollow counts whole. */
  hollowM: 160,
} as const;

/** The heaps of the `tall` trial. */
export const CLOUD_TRIAL_TALL = {
  /** The height a heap can add to the sheet (km), where the deck is thin. */
  riseKm: 1.8,
  /** The noise over the threshold at which a heap has its whole height. */
  fullExcess: 0.35,
  /** The share of the height the billows carve. */
  billow: 0.55,
  /** The excess (share of the whole) up to which the rim stays thin. */
  rim: 0.12,
  /** How near (m) a miss is looked at again half way between two steps. */
  nearM: 400,
  /** Reads that close in on a flank the ray enters. */
  refine: 3,
  /** Steps past the last one, where closing in ended it early. */
  extra: 3,
  /** The march's steps: the ray crosses a thicker deck. */
  steps: 12,
} as const;

/** One period of the streaks, in the high layer's lattice cells. */
export const CLOUD_ICE = {
  /** The texture's side (texels). */
  size: 512,
  /** Lattice cells a period spans on the layer (one cell is 6 km). */
  tileCells: 16,
  /** The wider read that hides the period (whole periods of the lattice). */
  wideCells: 64,
  /** Steps along the wind when the streaks are drawn out. */
  steps: 40,
  /** The optical depth of the densest streak seen from straight above. */
  depth: 0.9,
} as const;

function requireShare(name: string, v: number): void {
  if (!(v >= 0 && v <= 1)) {
    throw new RangeError(`the ${name} must be in 0..1, got ${v}`);
  }
}

/** The trials as given; RangeError for one that is not a number in 0..1. */
export function requireCloudTrial(trial: CloudTrial): CloudTrial {
  requireShare("sunSide", trial.sunSide);
  requireShare("scatter", trial.scatter);
  requireShare("tall", trial.tall);
  requireShare("ice", trial.ice);
  return trial;
}

/** Whether a trial changes the shell's clouds, so the slab must not mix in. */
export const cloudTrialShapesShell = (trial: CloudTrial): boolean =>
  trial.sunSide > 0 || trial.scatter > 0 || trial.tall > 0;

/**
 * What a column stands higher (m) by the `tall` trial for its noise's
 * `excess` over the threshold: a half ellipse behind a thin rim, round on
 * top, carved by the billows (`billow` 0 a crease, 1 a crown). 0 where
 * the noise is under the threshold, so the cover stays.
 */
export function cloudTallRiseM(excess: number, billow: number): number {
  requireShare("billow", billow);
  const e = Math.min(Math.max(excess, 0) / CLOUD_TRIAL_TALL.fullExcess, 1);
  const r = Math.min(e / CLOUD_TRIAL_TALL.rim, 1);
  const round = Math.sqrt(e * (2 - e)) * r * r * (3 - 2 * r);
  return (
    CLOUD_TRIAL_TALL.riseKm *
    1000 *
    round *
    (1 - CLOUD_TRIAL_TALL.billow * (1 - billow))
  );
}

/**
 * `sunside`, `scatter`, `tall` and `ice`, comma-separated, as a page's link names
 * them; unknown names are left out, null or none gives `CLOUD_TRIAL_OFF`.
 */
export function cloudTrialFromNames(names: string | null): CloudTrial {
  const on = new Set((names ?? "").toLowerCase().split(","));
  const share = (name: string) => (on.has(name) ? 1 : 0);
  return {
    sunSide: share("sunside"),
    scatter: share("scatter"),
    tall: share("tall"),
    ice: share("ice"),
  };
}

/**
 * The share of the direct sun a point keeps with `depth` of cloud between
 * it and the sun, without `scatter`: 1 in the open, never under
 * `shadedFloor`.
 *
 * @throws RangeError for a negative or NaN depth.
 */
export function cloudSunSideLight(depth: number): number {
  if (!(depth >= 0))
    throw new RangeError(`the depth must be >= 0, got ${depth}`);
  const { shadedFloor, directRate } = CLOUD_TRIAL_LIGHT;
  return shadedFloor + (1 - shadedFloor) * Math.exp(-directRate * depth);
}

/** Henyey and Greenstein's phase function, 1 for even scattering. */
const phase = (c: number, g: number): number =>
  (1 - g * g) / Math.max(1 + g * g - 2 * g * c, 1e-3) ** 1.5;

/**
 * The sun's light leaving a cloud toward the eye, as a share of the light
 * of a white surface facing the sun: a forward lobe that goes fast with the
 * `depth` in the way and an even part that goes slowly, less in a hollow
 * (`hollow` 0 a crown, 1 a deep hollow). `cosToSun` is the cosine between
 * the view ray and the sun.
 *
 * @throws RangeError for a depth, a hollow or a cosine out of range.
 */
export function cloudScatterLight(
  depth: number,
  cosToSun: number,
  hollow = 0,
): number {
  requireShare("hollow", hollow);
  if (!(depth >= 0))
    throw new RangeError(`the depth must be >= 0, got ${depth}`);
  if (!(cosToSun >= -1 && cosToSun <= 1)) {
    throw new RangeError(`the cosine must be in -1..1, got ${cosToSun}`);
  }
  const L = CLOUD_TRIAL_LIGHT;
  const lobe =
    Math.min(phase(cosToSun, 0.6), 4) * Math.exp(-L.directRate * depth);
  const even = L.even / (1 + L.slowRate * depth);
  return (0.15 * lobe + even) * (1 - L.hollow * hollow);
}

/**
 * The heaps of the `tall` trial, for the shell's `shellNode` (which adds
 * them where `uTall` is above 0). Three reads of the lattice.
 */
export const CLOUD_TRIAL_TALL_GLSL = /* glsl */ `
// Round mounds between sharp creases: one octave of the live field folded at
// its mean.
float trialBillowOctave( vec2 p, vec4 b, vec2 patchAt ) {
  vec2 q = vec2( b.x * p.x - b.y * p.y, b.y * p.x + b.x * p.y ) + b.zw + patchAt;
  vec2 i = floor( q );
  vec2 f = q - i;
  f = f * f * ( 3.0 - 2.0 * f );
  float v = textureLod( uLattice, ( i + f + 0.5 ) / ATM_LIVE_SIZE, 0.0 ).r;
  return min( abs( v - ATM_LIVE_LATTICE_MEAN ) * 3.0, 1.0 );
}
// Twin of cloudTallRiseM, its billows faded to their mean once they are
// smaller than the footprint.
float trialTallRise( vec2 pKm, float footprintKm, float excess ) {
  if ( excess <= 0.0 ) return 0.0;
  bool first = uFieldWeights.x >= uFieldWeights.y;
  float cell = first ? uCells.x : uCells.y;
  vec4 wide = first ? uBasis[1] : uBasisB[1];
  vec4 fine = first ? uBasis[2] : uBasisB[2];
  vec4 tiny = first ? uBasis[3] : uBasisB[3];
  vec2 p = pKm / cell;
  float blur = footprintKm / cell;
  float a = mix( trialBillowOctave( p, wide, vec2( 57.0, 131.0 ) ), 0.5, smoothstep( 0.5, 2.0, blur / ATM_LIVE_CELL[1] ) );
  float b = mix( trialBillowOctave( p, fine, vec2( 211.0, 19.0 ) ), 0.5, smoothstep( 0.5, 2.0, blur / ATM_LIVE_CELL[2] ) );
  float c = mix( trialBillowOctave( p, tiny, vec2( 389.0, 277.0 ) ), 0.5, smoothstep( 0.5, 2.0, blur / ATM_LIVE_CELL[3] ) );
  float e = min( excess / ${glslFloat(CLOUD_TRIAL_TALL.fullExcess)}, 1.0 );
  return ${glslFloat(CLOUD_TRIAL_TALL.riseKm * 1000)} * smoothstep( 0.0, ${glslFloat(CLOUD_TRIAL_TALL.rim)}, e ) * sqrt( e * ( 2.0 - e ) ) * ( 1.0 - ${glslFloat(CLOUD_TRIAL_TALL.billow)} * ( 1.0 - 0.5 * a - 0.3 * b - 0.2 * c ) );
}
`;

/**
 * The trials' light, for the shell's march after `shellNode`. Uniforms
 * `uSunSide` and `uScatter`; both 0 leaves the march's light as it is.
 */
export const CLOUD_TRIAL_LIGHT_GLSL = /* glsl */ `
float trialPhase( float c, float g ) {
  return ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * c, 1e-3 ), 1.5 );
}
// Twin of cloudSunSideLight.
float trialSunSide( float depth ) {
  return ${glslFloat(CLOUD_TRIAL_LIGHT.shadedFloor)} + ${glslFloat(1 - CLOUD_TRIAL_LIGHT.shadedFloor)} * exp( -${glslFloat(CLOUD_TRIAL_LIGHT.directRate)} * depth );
}
// Twin of cloudScatterLight.
float trialScatter( float depth, float cosToSun, float hollow ) {
  float lobe = min( trialPhase( cosToSun, 0.6 ), 4.0 ) * exp( -${glslFloat(CLOUD_TRIAL_LIGHT.directRate)} * depth );
  float even = ${glslFloat(CLOUD_TRIAL_LIGHT.even)} / ( 1.0 + ${glslFloat(CLOUD_TRIAL_LIGHT.slowRate)} * depth );
  return ( 0.15 * lobe + even ) * ( 1.0 - ${glslFloat(CLOUD_TRIAL_LIGHT.hollow)} * hollow );
}
// The cloud between a point p (h metres up in the deck) and the sun, as an
// optical depth: the columns at a few points of the sun's ray, each counted
// where it stands higher than the ray there.
float trialSunDepth( vec3 p, float h, float mu, float viewFootprintKm ) {
  float deckKm = uDeckTopKm - uDeckBaseKm;
  float reach = min( max( deckKm - h * 0.001, 0.05 ) / max( mu, 0.02 ), ${glslFloat(CLOUD_TRIAL_LIGHT.maxReachKm)} );
  float depth = 0.0;
  float from = 0.0;
  for ( int i = 0; i < ${CLOUD_TRIAL_LIGHT.sunReads}; i++ ) {
    float share = float( i + 1 ) / ${glslFloat(CLOUD_TRIAL_LIGHT.sunReads)};
    float to = reach * share * share;
    float raw; float height; float noise; float threshold;
    shellNode( p, uSun, mix( from, to, 0.5 ), max( viewFootprintKm, 0.4 * ( to - from ) ), raw, height, noise, threshold );
    float inside = clamp( ( min( raw, deckKm * 1000.0 ) - height ) / ( SHELL_SOFT * uThickness ), 0.0, 1.0 );
    depth += SHELL_SIGMA / uThickness * inside * ( to - from ) * 1000.0;
    from = to;
  }
  return depth;
}
// How deep a column stands under the smooth height of the clouds around it:
// 0 a crown, 1 a hollow. One read with the fine octaves faded out.
float trialHollow( vec3 p, float rawHere ) {
  float raw; float height; float noise; float threshold;
  float cell = uFieldWeights.x >= uFieldWeights.y ? uCells.x : uCells.y;
  shellNode( p, normalize( cross( p, vec3( 0.3, 0.2, 0.9 ) ) ), 0.0, 6.0 * cell, raw, height, noise, threshold );
  return clamp( 0.35 + ( raw - rawHere ) / ( ${glslFloat(CLOUD_TRIAL_LIGHT.hollowM)} * uThickness * max( uNoiseShare, 0.2 ) + 700.0 * uTall ), 0.0, 1.0 );
}
`;

/**
 * The streaks' texture, drawn once: sparse tufts of the live field's
 * lattice (`uLattice`), smeared along a wind that turns slowly over the
 * tile. Red the streaks, green a soft veil. Every read wraps at the tile.
 */
export const CLOUD_ICE_BAKE_GLSL = /* glsl */ `
uniform sampler2D uLattice;
varying vec2 vUv;
float tileNoise( vec2 uv, float cells, vec2 patchAt ) {
  vec2 q = uv * cells;
  vec2 i = floor( q );
  vec2 f = q - i;
  f = f * f * ( 3.0 - 2.0 * f );
  ivec2 a = ivec2( mod( i, cells ) + patchAt );
  ivec2 b = ivec2( mod( i + 1.0, cells ) + patchAt );
  return mix(
    mix( texelFetch( uLattice, a, 0 ).r, texelFetch( uLattice, ivec2( b.x, a.y ), 0 ).r, f.x ),
    mix( texelFetch( uLattice, ivec2( a.x, b.y ), 0 ).r, texelFetch( uLattice, b, 0 ).r, f.x ), f.y );
}
void main() {
  vec2 uv = vUv;
  float streak = 0.0;
  float veil = 0.0;
  float sum = 0.0;
  for ( int k = 0; k < ${CLOUD_ICE.steps}; k++ ) {
    float w = exp( -2.5 * float( k ) / ${glslFloat(CLOUD_ICE.steps)} );
    float tuft = smoothstep( 0.6, 0.95, tileNoise( uv, 96.0, vec2( 40.0, 300.0 ) ) );
    float fine = smoothstep( 0.55, 0.95, tileNoise( uv, 220.0, vec2( 420.0, 60.0 ) ) );
    streak += w * ( 0.6 * tuft + 0.4 * fine );
    veil += w * tileNoise( uv, 24.0, vec2( 700.0, 500.0 ) );
    sum += w;
    float turn = 2.6 * ( tileNoise( uv, 4.0, vec2( 200.0, 700.0 ) ) - 0.5 );
    uv -= 0.0028 * vec2( cos( turn ), sin( turn ) );
  }
  gl_FragColor = vec4( clamp( 2.4 * streak / sum, 0.0, 1.0 ), clamp( 1.6 * veil / sum - 0.4, 0.0, 1.0 ), 0.0, 1.0 );
}`;

/**
 * The ice sheet in place of the high layer's march, for a ray that crosses
 * the layer's middle at `p` (model km) after `t` km: premultiplied colour
 * and alpha. The cover is the high layer's, from the cloud map.
 */
export const CLOUD_ICE_GLSL = /* glsl */ `
uniform sampler2D uIceStreaks;
vec4 iceSheet( vec3 p, float t, float slant, vec3 dir, vec3 sunT, vec3 zenith ) {
  vec2 pKm = globeShellChartKm( p ) / uCells.x;
  vec4 b = uBasis[0];
  vec2 q = vec2( b.x * pKm.x - b.y * pKm.y, b.y * pKm.x + b.x * pKm.y ) + b.zw;
  float footprint = t * uPixelAngle / max( slant, 0.1 );
  float cover = shellMap( globeShellMapUv( p ), footprint, length( normalize( p ).xy ) ) * uCloudOpacity * uCoverGain * uShellIn;
  float texelKm = ATM_LIVE_CELL[0] * uCells.x * ${glslFloat(CLOUD_ICE.tileCells)} / ${glslFloat(CLOUD_ICE.size)};
  float lod = log2( max( footprint / texelKm, 1.0 ) );
  vec2 near = textureLod( uIceStreaks, q / ${glslFloat(CLOUD_ICE.tileCells)}, lod ).rg;
  vec2 wide = textureLod( uIceStreaks, q.yx * vec2( 1.0, -1.0 ) / ${glslFloat(CLOUD_ICE.wideCells)}, max( lod - 2.0, 0.0 ) ).rg;
  float region = smoothstep( 0.8 - 2.0 * cover, 1.2 - 2.0 * cover, wide.g );
  float depth = ${glslFloat(CLOUD_ICE.depth)} * region * ( near.r * ( 0.5 + 0.8 * wide.r ) + 0.12 * near.g ) / max( slant, 0.25 );
  float alpha = ( 1.0 - exp( -depth ) ) * smoothstep( 0.0, SHELL_LIMB_SLOPE, slant );
  float lobe = min( trialPhase( dot( dir, uSun ), 0.7 ), 6.0 );
  vec3 light = ATM_RADIANCE_SCALE * sunT * ( 0.16 + 0.05 * lobe ) + zenith * SHELL_SKY_AMBIENT;
  return vec4( light * alpha, alpha );
}
`;
