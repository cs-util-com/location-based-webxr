/**
 * The globe's surface patch: night lights on the dark side, a glint on the
 * water, and the clouds, as one string patch on three's physical shader,
 * shared by every tile. The clouds drift east over the ground with the
 * globe's clock, so they read as a layer of their own.
 *
 * @see globe-surface-material.ts.md
 */
import * as THREE from "three";

import { GLOBE_CLOUD_FILTER_GLSL } from "./globe-cloud-filter.js";
import {
  GLOBE_CLOUD_LOOK_GLSL,
  createCloudLookUniforms,
  type GlobeCloudLookUniforms,
} from "./globe-cloud-look.js";
import {
  GLOBE_SEA_DECLARATIONS_GLSL,
  GLOBE_SEA_FRAGMENT_GLSL,
  createGlobeSeaUniforms,
  type GlobeSeaOptions,
  type GlobeSeaUniforms,
} from "./globe-sea.js";
import { smoothstep } from "./globe-ease.js";
import { GROUND_BASE_GLSL } from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import { SKY_FILL, SKY_LEVEL_GLSL } from "./sky-level.js";
import { SUN_AIR_GLSL } from "./globe-sun-air.js";
import { normalizeBearingDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";

/**
 * The heights (km) the night map's lights fade over. Its texel is many
 * kilometres wide, so from low down one texel is a grey wash over the view.
 */
export const NIGHT_LIGHTS_FADE_KM = { low: 15, high: 60 } as const;

/** The night map's share at a camera height: 1 high up, 0 near the ground. */
export function nightLightsShare(observerKm: number): number {
  if (!Number.isFinite(observerKm)) return 1;
  const { low, high } = NIGHT_LIGHTS_FADE_KM;
  return smoothstep((observerKm - low) / (high - low));
}

/** The patch's tunables (lab parameters; the phone round sets them). */
export const GLOBE_SURFACE_TUNING = {
  /**
   * Night-light radiance per unit of the (sRGB-decoded) map: 0.7, the
   * tuned look (1 before).
   */
  nightGain: 0.7,
  /** Water's roughness, where the mask says water and no cloud covers it. */
  waterRoughness: 0.35,
  /** How far a full cloud whitens the ground. */
  cloudOpacity: 0.8,
  /**
   * The sky fill's share of the diffuse light: 1 - the relief's direct share,
   * the terrain lab's 0.8. The rest is the sun's direct diffuse.
   */
  skyShare: 1 - 0.8,
} as const;

/**
 * The clouds' eastward drift FAR OUT, in degrees of longitude per scene
 * second: a lab parameter, sized so the layer visibly moves within a few
 * seconds at real time (0.75 x the first 0.5, which read too fast).
 * Nearer the ground the drift falls with the camera's altitude
 * (`globe-cloud-drift.ts`: one rate was too slow far out and too fast
 * near the clouds). Real weather moves about a degree an hour; this is
 * for reading the clouds as a layer, not physics.
 */
export const GLOBE_CLOUD_DRIFT_DEG_PER_S = 0.375;

/** Every tile's program is the same one: three shares it by this key. */
export const GLOBE_SURFACE_CACHE_KEY = "gps-plus-slam-globe-surface-v20";

/** The one uniforms object every tile's shader reads. */
export interface GlobeSurfaceUniforms
  extends GlobeSeaUniforms, GlobeCloudLookUniforms {
  readonly uSunEcef: { value: THREE.Vector3 };
  readonly uNight: { value: THREE.Texture };
  readonly uClouds: { value: THREE.Texture };
  readonly uNightGain: { value: number };
  readonly uWaterRoughness: { value: number };
  readonly uCloudOpacity: { value: number };
  /** How far east the clouds have drifted, radians in [0, 2π). */
  readonly uCloudLonOffset: { value: number };
  /**
   * 1 reads the cloud map through the B-spline (`globe-cloud-filter.ts`),
   * 0 bilinearly: shared by every reader.
   */
  readonly uCloudCubic: { value: number };
  /**
   * The reference image's looks, each 0 (off, the look before) to 1: a
   * cool blue grade over the ground (item 1); a soft blue-grey night
   * side, a softer terminator and warm city lights (item 3). The far
   * clouds' look is `globe-cloud-look.ts`.
   */
  readonly uGrade: { value: number };
  readonly uTwilight: { value: number };
  /**
   * The sky fill: its floor (`SKY_FILL.floor`; 0 is the look before, the fill
   * then being the flat globe's own direct term) and its share of the diffuse
   * light (`GLOBE_SURFACE_TUNING.skyShare`).
   */
  readonly uSkyFloor: { value: number };
  readonly uSkyShare: { value: number };
  /**
   * The relief's share of the pixels in the altitude band
   * (`carrierShareAt`): 0 draws the globe alone, 1 the relief alone.
   */
  readonly uCarrierShare: { value: number };
  /**
   * The sun light's radiance (its colour times intensity), kept by the
   * surface every time the sun is set: the sky fill's light, by role rather
   * than as the scene's first directional light.
   */
  readonly uSunRadiance: { value: THREE.Vector3 };
  /**
   * How much the air dims the sun on the ground by each pixel's own sun
   * height (`globe-sun-air.ts`), 0 (the look before) to 1. A view whose sun
   * already carries the air at one place leaves it 0.
   */
  readonly uSunAir: { value: number };
  /**
   * The clouds' paint in the ground's colour: 1 paints them into the
   * surface (the look before), 0 leaves the ground its own colour for a
   * page that draws them on their own shell (`globe-cloud-shell.ts`).
   */
  readonly uCloudInSurface: { value: number };
  /**
   * The flat cloud layer's share by altitude (`globe-cloud-flat-fade.ts`),
   * 1 the look before: the water's glint is masked only by this much of
   * the cloud (`uCloudInSurface` and the shell already carry it).
   */
  readonly uCloudFlat: { value: number };
  /**
   * The globe's first look: the imagery pyramid's level 0, the whole Earth
   * in two tiles (west and east of Greenwich, north at the top), which a
   * material without a map (the first look's sphere, `globe-surface.ts`)
   * shows once `uDayReady` is 1. The tiles are drawn only once their
   * imagery is in, so until then there was only the atmosphere's veil over
   * black (measured 7 s of one blue in a smoke).
   */
  readonly uDayWest: { value: THREE.Texture };
  readonly uDayEast: { value: THREE.Texture };
  readonly uDayReady: { value: number };
  /**
   * The soft cloud shadow on the ground, 0 (none) to 1: the share of the
   * diffuse colour a full cloud on the shell toward the sun takes away.
   */
  readonly uCloudShadow: { value: number };
  /** The cloud shell's height above the ground (m), for the shadow's offset. */
  readonly uCloudShellM: { value: number };
  /**
   * The ground around a city that an app draws into the hole of the globe
   * (`ground-base-colour.ts` in the framework): 0 is off, the look before. The city's neutral
   * (linear), the direction of its centre (ECEF, the geodetic normal), the
   * mix from the neutral to the imagery, and how much darker the city's light
   * shows a colour: the neutral is divided by it, so both sides look alike.
   * Between the two distances of `uGroundReturn`, metres along the ground,
   * the neutral goes over to the imagery in the map's colours at any mix.
   * `uGroundPicture` 1 is the imagery as it is, everywhere: the look from far
   * out. The water has the map's colour (`uGroundSea`, linear) until then; on
   * the relief its shore comes from the heights (`globe-relief-water.ts`).
   */
  readonly uGroundOn: { value: number };
  readonly uGroundNear: { value: THREE.Vector3 };
  readonly uGroundSea: { value: THREE.Vector3 };
  readonly uGroundAt: { value: THREE.Vector3 };
  readonly uGroundMix: { value: number };
  readonly uGroundPicture: { value: number };
  readonly uGroundGain: { value: THREE.Vector3 };
  readonly uGroundReturn: { value: THREE.Vector2 };
}

/**
 * How the patch is compiled: `band` for a page that draws a relief;
 * `fill` (with `band`) when the globe fills the relief's gaps through the
 * stencil, where it never discards; `sea` compiles the sea
 * (`globe-sea.ts`), its waves fixed by the quality.
 */
export interface GlobeSurfacePatchOptions {
  readonly band?: boolean;
  readonly fill?: boolean;
  readonly sea?: GlobeSeaOptions;
}

/**
 * The shared uniforms, over the two global maps (equirect, north at the
 * top). The maps live ONLY here, never on a material: the tile renderer
 * disposes every texture it finds on a tile's material when the tile
 * unloads, which would blank them for every other tile. The water mask is
 * not a map: it is each imagery tile's alpha.
 */
export function createGlobeSurfaceUniforms(textures: {
  night: THREE.Texture;
  clouds: THREE.Texture;
  dayWest?: THREE.Texture;
  dayEast?: THREE.Texture;
}): GlobeSurfaceUniforms {
  return {
    ...createGlobeSeaUniforms(),
    ...createCloudLookUniforms(),
    uSunEcef: { value: new THREE.Vector3(1, 0, 0) },
    uNight: { value: textures.night },
    uClouds: { value: textures.clouds },
    uNightGain: { value: GLOBE_SURFACE_TUNING.nightGain },
    uWaterRoughness: { value: GLOBE_SURFACE_TUNING.waterRoughness },
    uCloudOpacity: { value: GLOBE_SURFACE_TUNING.cloudOpacity },
    uCloudLonOffset: { value: 0 },
    uCloudCubic: { value: 1 },
    uGrade: { value: 0 },
    uTwilight: { value: 0 },
    uSkyFloor: { value: SKY_FILL.floor },
    uSkyShare: { value: GLOBE_SURFACE_TUNING.skyShare },
    uCarrierShare: { value: 0 },
    uSunRadiance: { value: new THREE.Vector3(0, 0, 0) },
    uSunAir: { value: 0 },
    uCloudInSurface: { value: 1 },
    uCloudFlat: { value: 1 },
    uDayWest: { value: textures.dayWest ?? new THREE.Texture() },
    uDayEast: { value: textures.dayEast ?? new THREE.Texture() },
    uDayReady: { value: 0 },
    uCloudShadow: { value: 0 },
    uCloudShellM: { value: 0 },
    uGroundOn: { value: 0 },
    uGroundNear: { value: new THREE.Vector3() },
    uGroundSea: { value: new THREE.Vector3() },
    uGroundAt: { value: new THREE.Vector3(1, 0, 0) },
    uGroundMix: { value: 1 },
    uGroundPicture: { value: 0 },
    uGroundGain: { value: new THREE.Vector3(1, 1, 1) },
    uGroundReturn: { value: new THREE.Vector2(0, 1) },
  };
}

/**
 * The clouds' drift at a scene instant (epoch ms, the globe clock's), for a
 * rate in degrees per scene second: radians east, wrapped into [0, 2π). An
 * absolute function of the instant, so a pinned time gives the same clouds
 * on every load. Exact to about 1e-7 rad at today's epoch for rates up to
 * 10 °/s. RangeError for a non-finite instant or rate.
 */
export function cloudLonOffsetRad(sceneMs: number, degPerS: number): number {
  if (!Number.isFinite(sceneMs) || !Number.isFinite(degPerS)) {
    throw new RangeError(
      `cloud drift needs a finite instant and rate, got ${sceneMs}, ${degPerS}`,
    );
  }
  const deg = normalizeBearingDeg((degPerS * sceneMs) / 1000);
  // A tiny negative remainder can round up to exactly 360.
  return deg >= 360 ? 0 : (deg * Math.PI) / 180;
}

/**
 * Which carrier keeps a pixel in the band's cross-fade, for a dither value
 * `d` in [0, 1) and the relief's `share`: the globe (`side` 0) keeps
 * `d >= share`, the relief (`side` 1) keeps `d < share`, so every pixel
 * goes to exactly one. The shader's `globeFadeKeeps`.
 */
export function globeFadeKeeps(d: number, share: number, side: 0 | 1): boolean {
  return side === 0 ? d >= share : d < share;
}

/**
 * The band's dither: interleaved gradient noise of the pixel's position
 * (Jimenez 2014), a fixed pattern in [0, 1) that spreads any share
 * evenly over the screen, and the split `globeFadeKeeps`. The side is
 * the define `GLOBE_FADE_SIDE`: 0 (the globe's tiles) unless a material
 * defines 1 (the relief's tiles).
 */
export const GLOBE_FADE_GLSL = /* glsl */ `
#ifndef GLOBE_FADE_SIDE
#define GLOBE_FADE_SIDE 0
#endif
float globeFadeDither() {
  return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
}
bool globeFadeKeeps( float d, float share ) {
#if GLOBE_FADE_SIDE == 0
  return d >= share;
#else
  return d < share;
#endif
}`;

/**
 * The band's code is compiled only where a relief exists: the globe's tiles
 * of a page with a relief (`GLOBE_BAND`) and the relief's own tiles
 * (`GLOBE_FADE_SIDE` 1). The plain globe draws the program from before.
 */
const BAND_GUARD = "#if defined( GLOBE_BAND ) || GLOBE_FADE_SIDE == 1";

/**
 * First in the fragment's work: a pixel the other carrier owns is dropped.
 * Not on a globe that fills the relief's gaps (`GLOBE_FILL`): it keeps
 * every pixel the stencil lets through, and a discard would turn off the
 * GPU's early depth and stencil tests for its whole shader.
 */
const FRAGMENT_FADE = /* glsl */ `
#if ( defined( GLOBE_BAND ) && !defined( GLOBE_FILL ) ) || GLOBE_FADE_SIDE == 1
if ( !globeFadeKeeps( globeFadeDither(), uCarrierShare ) ) discard;
#endif`;

const VERTEX_DECLARATIONS = /* glsl */ `
varying vec3 vGeoNormal;`;

/**
 * The OBJECT-space normal: GeneratedSurfacePlugin writes the geodetic
 * ellipsoid normal there and gives a tile only a translation, so it is an
 * ECEF direction whatever tiles.group's placement in the world (an app may
 * re-centre it; a world normal would then misplace the maps).
 */
const VERTEX_NORMAL = /* glsl */ `
vGeoNormal = objectNormal;`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vGeoNormal;
uniform vec3 uSunEcef;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform float uNightGain;
uniform float uWaterRoughness;
uniform float uCloudOpacity;
uniform float uCloudLonOffset;
uniform float uGrade;
uniform float uTwilight;
uniform float uSkyFloor;
uniform float uSkyShare;
uniform float uCarrierShare;
uniform vec3 uSunRadiance;
uniform float uSunAir;
uniform float uCloudInSurface;
uniform float uCloudFlat;
uniform sampler2D uDayWest;
uniform sampler2D uDayEast;
uniform float uDayReady;
uniform float uCloudShadow;
uniform float uCloudShellM;
uniform float uGroundOn;
uniform vec3 uGroundNear;
uniform vec3 uGroundSea;
uniform vec3 uGroundAt;
uniform float uGroundMix;
uniform float uGroundPicture;
uniform vec3 uGroundGain;
uniform vec2 uGroundReturn;
${GROUND_BASE_GLSL}
${GLOBE_CLOUD_FILTER_GLSL}
${GLOBE_CLOUD_LOOK_GLSL}
const vec3 GLOBE_WARM_LIGHTS = vec3( 1.4, 0.95, 0.5 );
// Added, not multiplied: the map's open sea is nearly black, so a factor of
// 1.35 moved it by one level of 255, while it would overdo shallow water.
const vec3 GLOBE_SEA_BLUE = vec3( 0.0, 0.002, 0.016 );
${SKY_LEVEL_GLSL}
${SUN_AIR_GLSL}
${GLOBE_FADE_GLSL}`;

/**
 * The clouds' sample and shade, shared by the surface and the cloud shell
 * (`globe-cloud-shell.ts`): from the geodetic normal `vGeoNormal`
 * the latitude and longitude (the longitude's gradients by whichever of two
 * wraps changes less across the pixel, Tarini's method), the clouds read
 * `uCloudLonOffset` further west so they drift east. Then the far
 * clouds' look (`globe-cloud-look.ts`): the tint toward the sun
 * (`globeCloudSun`, white when off) from the map as it is, and the haze cut
 * from the coverage every later term reads.
 */
export const GLOBE_CLOUD_GLSL = /* glsl */ `
vec3 globeN = normalize( vGeoNormal );
float globeU = atan( globeN.y, globeN.x ) * 0.15915494309189535 + 0.5;
float globeV = asin( clamp( globeN.z, -1.0, 1.0 ) ) * 0.3183098861837907 + 0.5;
float globeU2 = fract( globeU + 0.5 );
vec2 globeDx1 = vec2( dFdx( globeU ), dFdx( globeV ) );
vec2 globeDy1 = vec2( dFdy( globeU ), dFdy( globeV ) );
vec2 globeDx2 = vec2( dFdx( globeU2 ), globeDx1.y );
vec2 globeDy2 = vec2( dFdy( globeU2 ), globeDy1.y );
bool globeWrap = fwidth( globeU2 ) < fwidth( globeU );
vec2 globeDx = globeWrap ? globeDx2 : globeDx1;
vec2 globeDy = globeWrap ? globeDy2 : globeDy1;
vec2 globeUv = vec2( globeU, globeV );
float globeCloud = globeCloudCubic( uClouds, globeUv - vec2( uCloudLonOffset * 0.15915494309189535, 0.0 ), globeDx, globeDy );
vec3 globeCloudSun = globeCloudSunTint( globeCloud, globeN, uSunEcef, uCloudLonOffset * 0.15915494309189535, globeDx, globeDy ) * globeCloudLowSun( dot( globeN, uSunEcef ) );
globeCloud = globeCloudHazeCut( globeCloud );
`;

/**
 * After the overlay's colour is in diffuseColor: the water from the tile's
 * alpha (the imagery tiles carry the water mask there, 1 on land and 0 on
 * water, so the glint follows the imagery's own coastline at the imagery's
 * resolution; the alpha is then set back to opaque), the shared cloud
 * block (`GLOBE_CLOUD_GLSL`), and the night map sampled with its
 * gradients. The clouds are painted into the ground's colour only by
 * `uCloudInSurface`; a page with the cloud shell sets it to 0 and the
 * ground keeps its colour. The soft shadow (`uCloudShadow`) reads the
 * cloud where the sun's ray through this point crosses the shell,
 * `uCloudShellM` above: the point moved toward the sun by h / (R
 * sin(elevation)) radians, the elevation floored at 0.05 so a low sun
 * reaches no further than 20 h. By day only, after the paint, before the
 * grade. The ground around a city (`uGroundOn`) comes first of all: it stands
 * for the imagery there.
 */
const FRAGMENT_SAMPLES = /* glsl */ `
float globeWater = 1.0 - diffuseColor.a;
diffuseColor.a = 1.0;
${GLOBE_CLOUD_GLSL}
#ifndef USE_MAP
// No imagery on this tile yet: the first look, by longitude, with the
// longitude's own gradients so the halves meet without a seam.
vec2 globeDayUv = vec2( fract( globeU * 2.0 ), globeV );
vec4 globeDay = globeU < 0.5
  ? textureGrad( uDayWest, globeDayUv, globeDx * 2.0, globeDy * 2.0 )
  : textureGrad( uDayEast, globeDayUv, globeDx * 2.0, globeDy * 2.0 );
diffuseColor.rgb = mix( diffuseColor.rgb, globeDay.rgb, uDayReady );
globeWater = mix( globeWater, 1.0 - globeDay.a, uDayReady );
#endif
vec3 groundSheen = vec3( 1.0 );
// 1 on land, 0 on water, whatever is drawn there: for a page's own patch.
float globeLand = 1.0 - globeWater;
if ( uGroundOn > 0.0 ) {
  float groundAway = smoothstep( uGroundReturn.x, uGroundReturn.y, length( globeN - uGroundAt ) * 6371000.0 );
  float groundClear = 1.0 - globeWater;
#ifdef GLOBE_RELIEF_WATER
  if ( uGroundPicture < 1.0 ) globeWater = mix( globeReliefWater( globeWater ), globeWater, uGroundPicture );
#endif
  diffuseColor.rgb = groundBaseColour( uGroundNear, uGroundSea, diffuseColor.rgb, groundClear, 1.0 - globeWater, mix( uGroundMix, 1.0, groundAway ), 1.0, uGroundPicture, uGroundGain ) / uGroundGain;
  groundSheen = mix( 1.0 / uGroundGain, vec3( 1.0 ), uGroundPicture );
  globeLand = 1.0 - globeWater;
  // Painted water is as matte as the city's: waves and glint come with the picture.
  globeWater *= uGroundPicture;
}
vec3 globeNight = textureGrad( uNight, globeUv, globeDx, globeDy ).rgb;
diffuseColor.rgb += GLOBE_SEA_BLUE * ( uSeaBlue * globeWater );
diffuseColor.rgb = mix( diffuseColor.rgb, globeCloudSun, globeCloud * uCloudOpacity * uCloudInSurface );
float globeSunUp = dot( globeN, uSunEcef );
float globeShellShadow = 0.0;
if ( uCloudShadow > 0.0 && globeSunUp > 0.0 ) {
  vec3 globeShellN = normalize( globeN + uSunEcef * ( uCloudShellM / ( 6371000.0 * max( globeSunUp, 0.05 ) ) ) );
  vec2 globeShellUv = vec2( atan( globeShellN.y, globeShellN.x ) * 0.15915494309189535 + 0.5, asin( clamp( globeShellN.z, -1.0, 1.0 ) ) * 0.3183098861837907 + 0.5 );
  globeShellShadow = globeCloudCubic( uClouds, globeShellUv - vec2( uCloudLonOffset * 0.15915494309189535, 0.0 ), globeDx, globeDy ) * uCloudOpacity;
}
diffuseColor.rgb *= 1.0 - uCloudShadow * globeShellShadow;
float globeLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, globeLuma * vec3( 0.7, 0.88, 1.2 ), uGrade * 0.7 );`;

/** Water, where no cloud covers it, is smooth: the sun's glint. */
const FRAGMENT_GLINT = /* glsl */ `
roughnessFactor = mix( roughnessFactor, uWaterRoughness, globeWater * ( 1.0 - globeCloud * uCloudFlat ) );`;

/**
 * The twilight look on a diffuse colour, by the sun's height `globeNdl` (the
 * cosine of its zenith angle at the normal): a faint blue-grey night side and
 * a soft band just past the terminator. Shared by the surface and the cloud
 * shell.
 */
export const GLOBE_TWILIGHT_GLSL = /* glsl */ `
totalEmissiveRadiance += uTwilight * diffuseColor.rgb * ( vec3( 0.06, 0.09, 0.16 ) * ( 1.0 - smoothstep( -0.25, 0.05, globeNdl ) ) + vec3( 0.35, 0.3, 0.3 ) * smoothstep( -0.12, 0.0, globeNdl ) * ( 1.0 - smoothstep( 0.0, 0.12, globeNdl ) ) );`;

/**
 * The lights fade in across the terminator (sun 4.6° above to 6.9° below
 * the horizon) and dim under cloud; the twilight look warms them, lights the
 * night side faintly blue-grey (from the ground's own colour) and adds a soft
 * band just past the terminator.
 */

const FRAGMENT_NIGHT = /* glsl */ `
float globeNdl = dot( globeN, uSunEcef );
totalEmissiveRadiance += globeNight * mix( vec3( 1.0 ), GLOBE_WARM_LIGHTS, uTwilight ) * uNightGain * ( 1.0 - smoothstep( -0.12, 0.08, globeNdl ) ) * ( 1.0 - 0.8 * globeCloud * uCloudInSurface );
${GLOBE_TWILIGHT_GLSL}`;

/**
 * The sky fill, the relief's light: the direct diffuse keeps `1 - share` and
 * the sky gives `share` x the shared sky level at the geodetic sun height, in
 * the sun's radiance, through three's Lambert. On flat ground with the sun
 * above the floor that is the direct term again; below it the sky holds the
 * floor and fades through the twilight. The specular (the water's glint) is
 * untouched. The relief's tiles take the full `uSkyShare`; the globe's own
 * tiles take it only as far as the relief has the pixels (`uCarrierShare`),
 * so the globe's look above the band is unchanged and the two agree where
 * they meet.
 */
const FRAGMENT_SKY_FILL = /* glsl */ `
${BAND_GUARD}
#if GLOBE_FADE_SIDE == 0
float globeSkyShare = uSkyShare * uCarrierShare;
#else
float globeSkyShare = uSkyShare;
#endif
reflectedLight.directDiffuse *= 1.0 - globeSkyShare;
reflectedLight.indirectDiffuse += globeSkyShare * skyLevelOf( globeNdl, uSkyFloor ) * uSunRadiance * BRDF_Lambert( material.diffuseContribution );
#endif`;

/**
 * The ground around a city has the city's light on its colour (its base is
 * divided by the gain), so its sheen, three's specular on a matte ground, is
 * divided too.
 */
const FRAGMENT_GROUND_SHEEN = /* glsl */ `
reflectedLight.directSpecular *= groundSheen;`;

/**
 * The sun through the air, on the direct light and its highlight alone: a
 * slope that faces a low sun would else take the whole of an exposure that
 * climbed for the evening, and turn white. The clouds painted into the ground
 * have an air of their own (`globeCloudLowSun`).
 */
const FRAGMENT_SUN_AIR = /* glsl */ `
if ( uSunAir > 0.0 ) {
  vec3 globeAir = mix( vec3( 1.0 ), globeSunThroughAir( globeNdl ), uSunAir * ( 1.0 - globeCloud * uCloudInSurface ) );
  reflectedLight.directDiffuse *= globeAir;
  reflectedLight.directSpecular *= globeAir;
}`;

/**
 * `code` inserted right after `anchor` in a shader source. Throws, naming
 * the anchor, when it is missing or repeated (a three upgrade that renamed a
 * chunk), rather than silently dropping the code. Shared by the surface and
 * the cloud shell.
 */
export function afterChunk(
  source: string,
  anchor: string,
  code: string,
): string {
  const parts = source.split(anchor);
  if (parts.length !== 2) {
    throw new Error(
      `globe surface: "${anchor}" occurs ${parts.length - 1} times in the shader, expected once`,
    );
  }
  return `${parts[0]}${anchor}${code}${parts[1]}`;
}

/** `code` inserted right before `anchor`, on `afterChunk`'s terms. */
function beforeChunk(source: string, anchor: string, code: string): string {
  return afterChunk(source, anchor, "").replace(anchor, `${code}\n${anchor}`);
}

/**
 * Patches a physical-shader source in place: the uniforms, the geodetic
 * normal varying and the three terms, each after its chunk. Throws, naming
 * the chunk, when an anchor is missing or repeated (a three upgrade that
 * renamed one), rather than silently dropping a term.
 */
export function patchGlobeSurfaceShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniforms: GlobeSurfaceUniforms,
  options: GlobeSurfacePatchOptions = {},
): void {
  let vs = shader.vertexShader;
  vs = afterChunk(vs, "#include <common>", VERTEX_DECLARATIONS);
  vs = afterChunk(vs, "#include <beginnormal_vertex>", VERTEX_NORMAL);
  let fs = shader.fragmentShader;
  const { sea } = options;
  fs = afterChunk(
    fs,
    "#include <common>",
    sea
      ? FRAGMENT_DECLARATIONS + GLOBE_SEA_DECLARATIONS_GLSL
      : FRAGMENT_DECLARATIONS,
  );
  fs = afterChunk(fs, "#include <clipping_planes_fragment>", FRAGMENT_FADE);
  fs = afterChunk(fs, "#include <alphamap_fragment>", FRAGMENT_SAMPLES);
  fs = afterChunk(fs, "#include <roughnessmap_fragment>", FRAGMENT_GLINT);
  fs = afterChunk(fs, "#include <emissivemap_fragment>", FRAGMENT_NIGHT);
  fs = afterChunk(
    fs,
    "#include <lights_fragment_end>",
    FRAGMENT_GROUND_SHEEN + FRAGMENT_SUN_AIR + FRAGMENT_SKY_FILL,
  );
  if (sea) {
    fs = beforeChunk(fs, "#include <opaque_fragment>", GLOBE_SEA_FRAGMENT_GLSL);
  }
  shader.vertexShader = vs;
  const defines = [
    options.band ? "#define GLOBE_BAND" : "",
    options.band && options.fill ? "#define GLOBE_FILL" : "",
    sea ? "#define GLOBE_SEA" : "",
    sea ? `#define GLOBE_SEA_OCTAVES ${sea.waveOctaves}` : "",
  ].filter(Boolean);
  shader.fragmentShader =
    defines.length > 0 ? `${defines.join("\n")}\n${fs}` : fs;
  Object.assign(shader.uniforms, uniforms);
}

/**
 * Makes `material` draw the globe's surface: the patch on compile, and one
 * program key for all of them (its own for a page with a relief, `band`).
 * Material.copy does not carry these hooks, so a clone needs this again.
 */
export function applyGlobeSurface(
  material: THREE.MeshStandardMaterial,
  uniforms: GlobeSurfaceUniforms,
  options: GlobeSurfacePatchOptions = {},
): void {
  material.onBeforeCompile = (shader) =>
    patchGlobeSurfaceShader(shader, uniforms, options);
  const band = options.band
    ? `${GLOBE_SURFACE_CACHE_KEY}-band${options.fill ? "-fill" : ""}`
    : GLOBE_SURFACE_CACHE_KEY;
  const key = options.sea ? `${band}-sea${options.sea.waveOctaves}` : band;
  material.customProgramCacheKey = () => key;
}
