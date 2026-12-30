/**
 * Sky-matched aerial perspective for three.js's own materials: distant geometry
 * fades toward the sky's colour IN ITS OWN VIEW DIRECTION (warm toward the sun,
 * blue away from it), with the air's per-channel extinction, replacing the
 * one-colour fog.
 *
 * HOW. An `onBeforeCompile` patch of three's fog chunks, applied per material:
 *
 * - vertex: a view-space position varying next to three's `vFogDepth`;
 * - fragment: the haze runs BEFORE `<tonemapping_fragment>`, in scene-linear
 *   light. (three applies its own fog AFTER tone mapping and the output
 *   colour-space conversion, i.e. in display space; aerial perspective is a
 *   physical mix and belongs in linear light.)
 *
 * The fade is `keep = T(d) · (1 − boundary)`, where `T = exp(−σ·d)` is the
 * physical transmittance and `boundary` is three's linear-fog ramp from
 * `fog.near` to `fog.far`. So `scene.fog` stays a `THREE.Fog` and keeps
 * carrying near/far: the fade still COMPLETES at the far plane (OsmDemo's
 * `setFarPlane` invariant), onto the same sky that is drawn behind the clip.
 *
 * THE THREE SILENT FAILURES THIS FILE GUARDS:
 *
 * - **Missing anchors throw `HazeAnchorError`** at compile time rather than
 *   leaving a haze-less material.
 * - **The program cache key keeps the previous patch's identity.** three's
 *   default key is `onBeforeCompile.toString()`; wrapping every material in
 *   the same haze function would otherwise make materials with DIFFERENT
 *   inner patches share one program.
 * - **Modes, for AR.** OsmDemo's AR reparents the same material instances into
 *   a second WebGL context, where the desktop sky's LUT render target does not
 *   exist. `setMode('fog')` selects three's stock fog and binds a neutral 1×1
 *   texture in the LUT's place; `'atmosphere'` restores it.
 *
 * Apply the haze LAST: a later plain assignment of `onBeforeCompile` replaces
 * it (it cannot be prevented from here).
 *
 * @see atmosphere-haze.ts.md
 */

import * as THREE from 'three';

import { ATMOSPHERE_COMMON_GLSL } from './atmosphere-glsl.js';
import type { AtmosphereUniforms } from './atmosphere-luts.js';
import { miePhase, rayleighPhase } from './atmosphere-scattering.js';
import {
  EARTH_ATMOSPHERE,
  mediumAt,
  mieExtinctionForVisibility,
  type Rgb,
} from './atmosphere-model.js';
import { smoothstep } from '../../utils/smoothstep.js';
import { glslFloat } from '../../utils/glsl-float.js';
import {
  chainShaderPatch,
  type ShaderPatch,
} from '../../utils/chain-shader-patch.js';
import {
  checkedVeilStrength,
  HORIZON_VEIL_GLSL,
  horizonVeilRise,
} from './horizon-veil.js';
import {
  HAZE_GROUND_LAYER_GLSL,
  type HazeGroundLayer,
} from './haze-ground-layer.js';

/** Thrown when three's shader no longer contains a chunk the patch hooks. */
export class HazeAnchorError extends Error {
  constructor(anchor: string) {
    super(
      `atmosphere haze: three's shader has no "${anchor}" (renamed by a three upgrade?)`
    );
    this.name = 'HazeAnchorError';
  }
}

/** The medium's extinction at the observer, per METRE (scene units). */
export function hazeExtinctionPerMetre(
  visibilityKm: number,
  observerAltitudeKm: number
): Rgb {
  const e = mediumAt(
    observerAltitudeKm,
    mieExtinctionForVisibility(visibilityKm)
  ).extinction;
  return [e[0] / 1000, e[1] / 1000, e[2] / 1000];
}

/** exp(−σ·d) per channel: the GLSL's physical term. */
export function hazeTransmittance(distanceM: number, extinctionPerM: Rgb): Rgb {
  return [
    Math.exp(-extinctionPerM[0] * distanceM),
    Math.exp(-extinctionPerM[1] * distanceM),
    Math.exp(-extinctionPerM[2] * distanceM),
  ];
}

/**
 * three's linear-fog ramp (GLSL `smoothstep(near, far, depth)`), which the
 * haze keeps as its boundary fade: 0 at `near`, exactly 1 at and beyond `far`.
 */
export function hazeBoundaryFade(
  depth: number,
  near: number,
  far: number
): number {
  if (!(far > near)) return depth >= far ? 1 : 0;
  return smoothstep(near, far, depth);
}

/**
 * How far a ray from `heightM` above a sphere of `radiusM` runs until it
 * meets the sphere; Infinity for one that passes over it. `down` is the part
 * of the unit ray that points down, -1 to 1. Written as a quotient: the
 * difference of two Earth radii has no digits left in 32 bits.
 */
export function hazeGroundDistance(
  down: number,
  heightM: number,
  radiusM: number
): number {
  const b = (radiusM + heightM) * down;
  const c = heightM * (2 * radiusM + heightM);
  const disc = b * b - c;
  return down > 0 && disc >= 0 ? c / (b + Math.sqrt(disc)) : Infinity;
}

/**
 * Two heights closer than this (km) count as one: the mean density along a
 * level way is the density at its height, without dividing by the rise.
 * 1 m: the closed forms lose no visible digits above it in 32 bits.
 */
export const HAZE_LEVEL_KM = 0.001;

/**
 * The mean of `exp(-h / scaleHeightKm)` for h running evenly from `fromKm`
 * to `toKm`: the mean density of an exponential layer along a straight way
 * between two heights. Within {@link HAZE_LEVEL_KM} it is the density at
 * `fromKm`. The GLSL twin is `atmHazeMeanExp`.
 */
export function hazeMeanDensity(
  fromKm: number,
  toKm: number,
  scaleHeightKm: number
): number {
  const rise = toKm - fromKm;
  if (Math.abs(rise) < HAZE_LEVEL_KM) return Math.exp(-fromKm / scaleHeightKm);
  return (
    (scaleHeightKm *
      (Math.exp(-fromKm / scaleHeightKm) - Math.exp(-toKm / scaleHeightKm))) /
    rise
  );
}

/** The area under the ozone tent from far below up to `km`, km. */
function ozoneArea(km: number): number {
  const w = EARTH_ATMOSPHERE.ozoneHalfWidthKm;
  const t = Math.min(
    1,
    Math.max(-1, (km - EARTH_ATMOSPHERE.ozoneCentreKm) / w)
  );
  return w * (t <= 0 ? 0.5 * (t + 1) ** 2 : 1 - 0.5 * (1 - t) ** 2);
}

/**
 * The mean of the ozone tent (0 to 1) along a straight way from `fromKm` to
 * `toKm`; within {@link HAZE_LEVEL_KM} the tent at `fromKm`. The GLSL twin is
 * `atmHazeMeanOzone`.
 */
export function hazeMeanOzone(fromKm: number, toKm: number): number {
  const rise = toKm - fromKm;
  if (Math.abs(rise) < HAZE_LEVEL_KM) {
    return Math.max(
      0,
      1 -
        Math.abs(fromKm - EARTH_ATMOSPHERE.ozoneCentreKm) /
          EARTH_ATMOSPHERE.ozoneHalfWidthKm
    );
  }
  return (ozoneArea(toKm) - ozoneArea(fromKm)) / rise;
}

/**
 * The mean extinction (per km) along a straight way from `fromKm` (the
 * camera) to `toKm` (the point seen), per channel. The height is taken as
 * running evenly along the way. Over the round earth it does not quite: a
 * long way near the horizon sags into thicker air, so its haze comes out too
 * thin. The share of haze is then off by at most 2 % of the whole for ways up
 * to 100 km. Within a fifth of the horizon's angle below the horizon it is
 * off by up to 5 % from 10 km up, 9 % from 20 km and 16 % from 45 km (red,
 * 60 km of visibility, ways of 200 to 700 km). The GLSL twin is
 * `atmHazeMeanExtinction`.
 */
export function hazeMeanExtinction(
  fromKm: number,
  toKm: number,
  mieExtinctionPerKm: number
): Rgb {
  const a = EARTH_ATMOSPHERE;
  const rayleigh = hazeMeanDensity(fromKm, toKm, a.rayleighScaleHeightKm);
  const mie =
    mieExtinctionPerKm * hazeMeanDensity(fromKm, toKm, a.mieScaleHeightKm);
  const ozone = hazeMeanOzone(fromKm, toKm);
  return [0, 1, 2].map(
    (c) =>
      a.rayleighScatteringPerKm[c]! * rayleigh +
      mie +
      a.ozoneAbsorptionPerKm[c]! * ozone
  ) as unknown as Rgb;
}

/**
 * The height (km) the mean along the view starts at: the ground's height
 * (`atmHazeGround.w`, the camera's true height) when a ground is set, the
 * synced observer's otherwise. The sky's observer is rounded in steps; the
 * ground cut is not, and a way that starts at one height and is cut at the
 * other ends above or below the ground. The GLSL twin is `atmH0`.
 */
export function hazeAlongViewStartKm(
  groundHeightM: number,
  observerAltitudeKm: number
): number {
  return groundHeightM > 0
    ? groundHeightM / 1000
    : Math.max(0, observerAltitudeKm);
}

/**
 * The height (m) a ray gains over `distanceM` from `heightM` above a sphere
 * of `radiusM`; `up` is the part of the unit ray that points up, -1 to 1.
 * Written as a quotient: the difference of two Earth radii has no digits
 * left in 32 bits. The GLSL computes the same in the haze's fragment.
 */
export function hazeRiseM(
  up: number,
  distanceM: number,
  heightM: number,
  radiusM: number
): number {
  const r0 = radiusM + heightM;
  const gain = distanceM * (2 * r0 * up + distanceM);
  const r1 = Math.sqrt(Math.max(0, r0 * r0 + gain));
  return gain === 0 ? 0 : gain / (r0 + r1);
}

/** The pieces the way is cut into for {@link hazeAlongViewLight}. */
const HAZE_LIGHT_STEPS = 4;

/**
 * The haze's colour stays that of a very thin air or a very short way when
 * there is none: the far fade and the rim still turn the ground into it. So the
 * colour counts at least this density, and each piece hides at least this share.
 */
const HAZE_LIGHT_LEAST_DENSITY = 1e-3;
const HAZE_LIGHT_LEAST_SHARE = 1e-6;
/** Per km; far above the air the densities are 0 in 32 bits: no 0 / 0. */
const HAZE_LIGHT_LEAST_EXTINCTION = 1e-20;

/** One line of sight for {@link hazeAlongViewLight}. */
export interface HazeLightRay {
  /** The part of the unit ray that points up at the camera, -1 to 1. */
  readonly up: number;
  /** The part of the sun's direction that points up at the camera. */
  readonly sunUp: number;
  /** The cosine between the ray and the sun's direction. */
  readonly sunCos: number;
  /** The camera's height (km), `hazeAlongViewStartKm`. */
  readonly fromKm: number;
  readonly wayKm: number;
}

/** The air for {@link hazeAlongViewLight}; the tables take a radius (km) and
 *  the cosine between the local up and the sun, for a sun of illuminance 1. */
export interface HazeLightAir {
  readonly mieExtinctionPerKm: number;
  /** Multiplier on the physical density. */
  readonly densityScale: number;
  /** The share of the sun that reaches a point. */
  readonly sun: (radiusKm: number, sunCosZenith: number) => Rgb;
  /** The light scattered more than once there. */
  readonly multiple: (radiusKm: number, sunCosZenith: number) => Rgb;
}

/** Where on the way (0 to 1) the piece `k` (may be a half) begins: finer
 *  toward the far end, which lies in the thick air when looking down. */
function hazeLightPlace(k: number): number {
  const left = Math.max(0, 1 - k / HAZE_LIGHT_STEPS);
  return 1 - left * Math.sqrt(left);
}

/**
 * The colour of the haze along a line of sight: the light the air on the way
 * scatters toward the camera, over the share of the ground it hides. Each
 * piece of the way has the mean density between its two heights and the
 * light at its middle. The sky seen from the camera is no stand-in for it:
 * from high up that sky is thin blue air, while the way down ends in the
 * dense air near the ground. Against a 300-step sum, looking down with the
 * sun 5 degrees up or more: within 0.05 stops for 95 of 100 rays, 0.44 at
 * worst (the sidecar has the lower suns). The GLSL twin is `atmHazeLight`.
 */
export function hazeAlongViewLight(ray: HazeLightRay, air: HazeLightAir): Rgb {
  const a = EARTH_ATMOSPHERE;
  const r0 = a.groundRadiusKm + ray.fromKm;
  const rayleighToEye = rayleighPhase(ray.sunCos);
  const mieToEye = miePhase(ray.sunCos, a.miePhaseG);
  const heightAt = (km: number) =>
    Math.max(
      0,
      ray.fromKm + hazeRiseM(ray.up, km, ray.fromKm, a.groundRadiusKm)
    );
  const light = [0, 0, 0];
  const share = [0, 0, 0];
  const through = [1, 1, 1];
  const density = Math.max(air.densityScale, HAZE_LIGHT_LEAST_DENSITY);
  for (let k = 0; k < HAZE_LIGHT_STEPS; k++) {
    const from = ray.wayKm * hazeLightPlace(k);
    const to = ray.wayKm * hazeLightPlace(k + 1);
    const middle = ray.wayKm * hazeLightPlace(k + 0.5);
    const low = heightAt(from);
    const high = heightAt(to);
    // A hair above the ground: on it, the tables' horizon has no digits.
    const height = Math.max(0.001, heightAt(middle));
    const sunCosZenith =
      (r0 * ray.sunUp + middle * ray.sunCos) / (a.groundRadiusKm + height);
    const radius = a.groundRadiusKm + height;
    const sun = air.sun(radius, sunCosZenith);
    const multiple = air.multiple(radius, sunCosZenith);
    const extinction = hazeMeanExtinction(low, high, air.mieExtinctionPerKm);
    const rayleighDensity = hazeMeanDensity(low, high, a.rayleighScaleHeightKm);
    const mie =
      a.mieAlbedo *
      air.mieExtinctionPerKm *
      hazeMeanDensity(low, high, a.mieScaleHeightKm);
    for (let c = 0; c < 3; c++) {
      const rayleigh = a.rayleighScatteringPerKm[c]! * rayleighDensity;
      const source =
        (sun[c]! * (rayleigh * rayleighToEye + mie * mieToEye) +
          multiple[c]! * (rayleigh + mie)) /
        Math.max(extinction[c]!, HAZE_LIGHT_LEAST_EXTINCTION);
      const kept = Math.min(
        Math.exp(-density * extinction[c]! * (to - from)),
        1 - HAZE_LIGHT_LEAST_SHARE
      );
      const weight = through[c]! * (1 - kept);
      light[c]! += weight * source;
      share[c]! += weight;
      through[c]! *= kept;
    }
  }
  return light.map((l, c) => l / share[c]!) as unknown as Rgb;
}

const VERTEX_PARS = /* glsl */ `#include <fog_pars_vertex>
#ifdef USE_FOG
varying vec3 vAtmViewPosition;
#endif`;

const VERTEX = /* glsl */ `#include <fog_vertex>
#ifdef USE_FOG
vAtmViewPosition = mvPosition.xyz;
#endif`;

const FRAGMENT_PARS = /* glsl */ `#include <fog_pars_fragment>
#ifdef USE_FOG
varying vec3 vAtmViewPosition;
uniform float atmHazeMode;
uniform vec3 atmHazeExtinction;
uniform sampler2D atmHazeSkyView;
uniform vec3 atmSunDirection;
uniform float atmObserverRadius;
uniform float atmRadianceToScene;
uniform vec3 atmHazeVeil;
uniform float atmHazeVeilOn;
uniform float atmHazeVeilRise;
uniform vec3 atmHazeSkyBalance;
uniform vec4 atmHazeRim;
uniform float atmHazeRimOn;
uniform vec4 atmHazeGround;
uniform float atmHazeGroundRadius;
${ATMOSPHERE_COMMON_GLSL}
${HORIZON_VEIL_GLSL}
#endif`;

/** The colour at the camera's height; the option reads it only switched off. */
const SKY_AT_CAMERA = /* glsl */ `  // The in-scatter colour is the sky in this direction, clamped just above
  // the horizon: below it the sky-view LUT holds the GROUND.
  vec3 atmDir = atmHorizonClampedDir(atmViewDir);
  vec3 atmHazeSky = texture2D(atmHazeSkyView, atmSkyViewUv(atmObserverRadius, atmDir, atmSunDirection)).rgb
    * atmRadianceToScene;`;

/** The comment on `SKY_COVER`; the option moves both below its switch. */
const SKY_COVER_NOTE = /* glsl */ `  // The app's own veil colour in place of the sky's, weighted by its
  // strength (atmHazeVeilOn) and premultiplied by it: strength 1 is the
  // veil alone, strength 0 (black) the sky colour unchanged.
  // The sky balance first (SkyAtmosphere.setSkyBalance), so the haze fades
  // toward the sky on screen; a veil replaces the balanced sky.`;

/** The sky balance and the veil over the haze's colour, whichever it is. */
const SKY_COVER = /* glsl */ `  atmHazeSky = atmHazeSky * atmHazeSkyBalance * (1.0 - atmHazeVeilOn * atmVeilWeight) + atmHazeVeil * atmVeilWeight;`;

const FRAGMENT_HAZE = /* glsl */ `#ifdef USE_FOG
if (atmHazeMode > 0.5) {
  // View direction in WORLD space: view-space position times the (rotation
  // part of the) view matrix transposed.
  vec3 atmViewDir = normalize((vec4(vAtmViewPosition, 0.0) * viewMatrix).xyz);
${SKY_AT_CAMERA}
${SKY_COVER_NOTE}
  // With a rise the veil falls off above the horizon exactly as the visible
  // sky's does, so what is fully hazed there is the sky behind it.
  float atmVeilWeight = atmHazeVeilRise > 0.0 ? atmHorizonVeilWeight(atmViewDir.y, atmHazeVeilRise) : 1.0;
${SKY_COVER}
  #ifdef FOG_EXP2
    float atmBoundary = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float atmBoundary = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  // The world's edge (setRim): the fade completes by the rim's outer radius
  // from its centre, measured in the world's horizontal plane. Branched
  // first: smoothstep is undefined for edges that do not rise, and a NaN
  // would survive a weight of 0. Inside, the strength weights it, so a rim
  // that follows a veil's strength fades in with it.
  if (atmHazeRimOn > 0.0) {
    vec3 atmWorld = cameraPosition + (vec4(vAtmViewPosition, 0.0) * viewMatrix).xyz;
    atmBoundary = max(atmBoundary, atmHazeRimOn * smoothstep(atmHazeRim.z, atmHazeRim.w,
      length(atmWorld.xz - atmHazeRim.xy)));
  }
  // The ground below (setGround): the way through the air ends at it, also
  // where a coarse mesh stands in for it a long way underneath.
  float atmHazeWay = length(vAtmViewPosition);
  if (atmHazeGround.w > 0.0) {
    float atmDown = -dot(atmViewDir, atmHazeGround.xyz);
    float atmB = (atmHazeGroundRadius + atmHazeGround.w) * atmDown;
    float atmC = atmHazeGround.w * (2.0 * atmHazeGroundRadius + atmHazeGround.w);
    float atmDisc = atmB * atmB - atmC;
    if (atmDown > 0.0 && atmDisc >= 0.0) atmHazeWay = min(atmHazeWay, atmC / (atmB + sqrt(atmDisc)));
  }
  vec3 atmHazeKeep = exp(-atmHazeExtinction * atmHazeWay) * (1.0 - atmBoundary);
  gl_FragColor.rgb = gl_FragColor.rgb * atmHazeKeep + atmHazeSky * (1.0 - atmHazeKeep);
}
#endif
#include <tonemapping_fragment>`;

/** The keep line of the haze without the option, swapped out with it. */
const KEEP_AT_CAMERA = /* glsl */ `  vec3 atmHazeKeep = exp(-atmHazeExtinction * atmHazeWay) * (1.0 - atmBoundary);`;

/**
 * The option's declarations: its switch, its scale, the two light tables, the
 * closed forms of the mean medium between two heights and the light along the
 * way (the TypeScript twins `hazeMeanDensity`, `hazeMeanOzone`,
 * `hazeMeanExtinction`, `hazeRiseM`, `hazeAlongViewLight`).
 */
const ALONG_VIEW_PARS = /* glsl */ `
uniform float atmHazeAlongView;
uniform float atmHazeAlongScale;
uniform sampler2D atmHazeTransmittanceLut;
uniform sampler2D atmHazeMultiScatteringLut;
const float ATM_HAZE_LEVEL_KM = ${glslFloat(HAZE_LEVEL_KM)};
float atmHazeMeanExp(float a, float b, float scale) {
  if (abs(b - a) < ATM_HAZE_LEVEL_KM) return exp(-a / scale);
  return scale * (exp(-a / scale) - exp(-b / scale)) / (b - a);
}
float atmHazeOzoneArea(float h) {
  float t = clamp((h - ATM_OZONE_CENTRE) / ATM_OZONE_HALF_WIDTH, -1.0, 1.0);
  return ATM_OZONE_HALF_WIDTH * (t <= 0.0 ? 0.5 * (t + 1.0) * (t + 1.0) : 1.0 - 0.5 * (1.0 - t) * (1.0 - t));
}
float atmHazeMeanOzone(float a, float b) {
  if (abs(b - a) < ATM_HAZE_LEVEL_KM) return max(0.0, 1.0 - abs(a - ATM_OZONE_CENTRE) / ATM_OZONE_HALF_WIDTH);
  return (atmHazeOzoneArea(b) - atmHazeOzoneArea(a)) / (b - a);
}
vec3 atmHazeMeanExtinction(float a, float b) {
  return ATM_RAYLEIGH_SCATTERING * atmHazeMeanExp(a, b, ATM_RAYLEIGH_SCALE_HEIGHT)
    + vec3(atmMieExtinction * atmHazeMeanExp(a, b, ATM_MIE_SCALE_HEIGHT))
    + ATM_OZONE_ABSORPTION * atmHazeMeanOzone(a, b);
}
// The height gained along the way; way, radius and result in one unit.
float atmHazeRise(float up, float way, float r0) {
  float gain = way * (2.0 * r0 * up + way);
  return gain / (r0 + sqrt(max(0.0, r0 * r0 + gain)));
}
const float ATM_HAZE_LIGHT_STEPS = ${glslFloat(HAZE_LIGHT_STEPS)};
float atmHazeLightPlace(float k) {
  float left = max(0.0, 1.0 - k / ATM_HAZE_LIGHT_STEPS);
  return 1.0 - left * sqrt(left);
}
// The haze's colour along a way of way km from the height h0 (km), in the
// tables' units: the light its air scatters here over the share it hides.
vec3 atmHazeLight(float up, float sunUp, float sunCos, float h0, float way) {
  float r0 = ATM_GROUND_RADIUS + h0;
  float rayleighToEye = atmRayleighPhase(sunCos);
  float mieToEye = atmMiePhase(sunCos);
  vec3 light = vec3(0.0);
  vec3 share = vec3(0.0);
  vec3 through = vec3(1.0);
  float density = max(atmHazeAlongScale, ${glslFloat(HAZE_LIGHT_LEAST_DENSITY)});
  float from = 0.0;
  float low = h0;
  for (float k = 0.0; k < ATM_HAZE_LIGHT_STEPS; k += 1.0) {
    float to = way * atmHazeLightPlace(k + 1.0);
    float middle = way * atmHazeLightPlace(k + 0.5);
    float high = max(0.0, h0 + atmHazeRise(up, to, r0));
    float radius = ATM_GROUND_RADIUS + max(0.001, h0 + atmHazeRise(up, middle, r0));
    float sunCosZenith = (r0 * sunUp + middle * sunCos) / radius;
    vec3 sun = ATM_RADIANCE_SCALE * atmSampleTransmittance(atmHazeTransmittanceLut, radius, sunCosZenith);
    vec3 multiple = atmSampleMultiScattering(atmHazeMultiScatteringLut, radius, sunCosZenith);
    vec3 rayleigh = ATM_RAYLEIGH_SCATTERING * atmHazeMeanExp(low, high, ATM_RAYLEIGH_SCALE_HEIGHT);
    float mieExtinction = atmMieExtinction * atmHazeMeanExp(low, high, ATM_MIE_SCALE_HEIGHT);
    float mie = ATM_MIE_ALBEDO * mieExtinction;
    vec3 extinction = rayleigh + vec3(mieExtinction) + ATM_OZONE_ABSORPTION * atmHazeMeanOzone(low, high);
    vec3 source = (sun * (rayleigh * rayleighToEye + vec3(mie * mieToEye)) + multiple * (rayleigh + vec3(mie))) / max(extinction, vec3(${HAZE_LIGHT_LEAST_EXTINCTION.toExponential(1)}));
    vec3 kept = min(exp(-density * extinction * (to - from)), vec3(1.0 - ${HAZE_LIGHT_LEAST_SHARE.toExponential(1)}));
    vec3 weight = through * (1.0 - kept);
    light += weight * source;
    share += weight;
    through *= kept;
    from = to;
    low = high;
  }
  return light / share;
}
`;

/**
 * With the option the extinction is the mean along the way: from the
 * camera's height (the ground's, when one is set) to the height of the point
 * the way ends at. The heights count over the round ground (atmHazeGround's
 * up and atmHazeGroundRadius), also when no ground cuts the way. The colour is
 * then the light along that same way (atmHazeLight), not the sky seen from the
 * camera's height, whose table is read only while the option is switched off;
 * the veil lies over either.
 */
const KEEP_ALONG_VIEW = /* glsl */ `  vec3 atmHazeSigma = atmHazeExtinction;
  if (atmHazeAlongView > 0.5) {
    float atmH0 = atmHazeGround.w > 0.0 ? atmHazeGround.w / 1000.0 : max(0.0, atmObserverRadius - ATM_GROUND_RADIUS);
    float atmUp = dot(atmViewDir, atmHazeGround.xyz);
    float atmRise = atmHazeRise(atmUp, atmHazeWay, atmHazeGroundRadius + atmH0 * 1000.0);
    atmHazeSigma = atmHazeAlongScale / 1000.0 * atmHazeMeanExtinction(atmH0, max(0.0, atmH0 + atmRise / 1000.0));
    atmHazeSky = atmHazeLight(atmUp, dot(atmSunDirection, atmHazeGround.xyz), dot(atmViewDir, atmSunDirection), atmH0, atmHazeWay / 1000.0)
      * atmRadianceToScene;
  } else {
${SKY_AT_CAMERA.replace('vec3 atmHazeSky =', 'atmHazeSky =')}
  }
${SKY_COVER_NOTE}
${SKY_COVER}
  vec3 atmHazeKeep = exp(-atmHazeSigma * atmHazeWay) * (1.0 - atmBoundary);`;

const FRAGMENT_PARS_ALONG_VIEW = FRAGMENT_PARS.replace(
  '\n#endif',
  `${ALONG_VIEW_PARS}\n#endif`
);
const FRAGMENT_HAZE_ALONG_VIEW = FRAGMENT_HAZE.replace(
  SKY_AT_CAMERA,
  '  vec3 atmHazeSky;'
)
  .replace(`${SKY_COVER_NOTE}\n`, '')
  .replace(`${SKY_COVER}\n`, '')
  .replace(KEEP_AT_CAMERA, KEEP_ALONG_VIEW);

/**
 * For a material that mirrors the sky (`userData.atmosphereHazeSky`): the sky
 * that is drawn, in a direction, with its veil and without its clouds and the
 * sun's disc. Read from the haze's uniforms, so it is the sky of the frame,
 * also while another one stands in. A rise of 0 is a veil on the ground alone.
 */
const DRAWN_SKY = /* glsl */ `
#ifdef USE_FOG
#define ATM_HAZE_DRAWN_SKY
vec3 atmHazeDrawnSky(vec3 dir) {
  vec3 sky = texture2D(atmHazeSkyView, atmSkyViewUv(atmObserverRadius, atmHorizonClampedDir(dir), atmSunDirection)).rgb
    * atmRadianceToScene;
  float veil = atmHorizonVeilWeight(dir.y, atmHazeVeilRise);
  return sky * atmHazeSkyBalance * (1.0 - atmHazeVeilOn * veil) + atmHazeVeil * veil;
}
#endif`;

/**
 * The same sky in painted water that names itself with `ATM_HAZE_WATER` (0 to
 * 1), under the haze. As much of it as waves too far away to be drawn mirror:
 * they tilt the water, so seen flat it is half a mirror and shows the sky some
 * 8 degrees up.
 */
const MIRROR_IN_PAINT = /* glsl */ `#if defined(USE_FOG) && defined(ATM_HAZE_WATER)
if (atmHazeMode > 0.5 && ATM_HAZE_WATER > 0.0) {
  vec3 atmMirrorDir = normalize((vec4(vAtmViewPosition, 0.0) * viewMatrix).xyz);
  float atmMirrorUp = sqrt(atmMirrorDir.y * atmMirrorDir.y + 0.02);
  float atmMirrorShare = 0.02 + 0.98 * pow(1.0 - min(atmMirrorUp, 1.0), 5.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, atmHazeDrawnSky(normalize(vec3(atmMirrorDir.x, atmMirrorUp, atmMirrorDir.z))), atmMirrorShare * ATM_HAZE_WATER);
}
#endif
`;

/** The haze's last line: what is kept of the surface under the haze. */
const HAZE_MIX = '  gl_FragColor.rgb = gl_FragColor.rgb * atmHazeKeep';

/**
 * With a ground layer its share goes into what is kept, before the mix. A
 * material that knows its water keeps the layer off it (`ATM_HAZE_LAND`).
 */
const KEEP_UNDER_LAYER = /* glsl */ `  float atmLayerKept = atmLayerKeep(cameraPosition, atmViewDir, atmHazeWay);
  #ifdef ATM_HAZE_LAND
    atmLayerKept = mix(1.0, atmLayerKept, ATM_HAZE_LAND);
  #endif
  atmHazeKeep *= atmLayerKept;
`;

/** A look of the app's own lies on the ground, so the air goes over it. */
const LAYER_LOOK = /* glsl */ `  #ifdef ATM_HAZE_LAND
    float atmLayerLand = ATM_HAZE_LAND;
  #else
    float atmLayerLand = 1.0;
  #endif
  gl_FragColor.rgb = atmLayerLook(gl_FragColor.rgb, cameraPosition, atmViewDir, atmHazeWay, atmLayerLand);
`;

const FRAGMENT_FOG = /* glsl */ `#ifdef USE_FOG
if (atmHazeMode < 0.5) {
#include <fog_fragment>
}
#endif`;

/**
 * Not the shared `insertAfterAnchor`: the haze goes BEFORE the tone mapping
 * chunk and AROUND the fog chunk, and a missing anchor is the public
 * {@link HazeAnchorError}.
 */
function replaceAnchor(
  source: string,
  anchor: string,
  replacement: string
): string {
  if (!source.includes(anchor)) throw new HazeAnchorError(anchor);
  return source.replace(anchor, replacement);
}

/**
 * The haze's uniforms. OWNED by the haze, never borrowed from an atmosphere:
 * patched materials capture these objects for good, so an atmosphere that is
 * disposed and rebuilt (the look-dev page's baseline switch, an app rebuilding
 * its sky) only needs a `sync`, never a re-patch.
 */
export interface HazeUniforms {
  [name: string]: THREE.IUniform;
  atmHazeMode: THREE.IUniform<number>;
  atmHazeExtinction: THREE.IUniform<THREE.Vector3>;
  atmHazeSkyView: THREE.IUniform<THREE.Texture>;
  atmMieExtinction: THREE.IUniform<number>;
  atmSunDirection: THREE.IUniform<THREE.Vector3>;
  atmObserverRadius: THREE.IUniform<number>;
  atmRadianceToScene: THREE.IUniform<number>;
  /** The veil colour, scene-linear (the units the haze blends in). */
  atmHazeVeil: THREE.IUniform<THREE.Vector3>;
  /** 1 while a veil is set, else 0. */
  atmHazeVeilOn: THREE.IUniform<number>;
  /** The veil's rise (`horizonVeilRise`); 0 = the full veil at every height. */
  atmHazeVeilRise: THREE.IUniform<number>;
  /** The sky balance's gain on the sky colour, (1, 1, 1) for none. */
  atmHazeSkyBalance: THREE.IUniform<THREE.Vector3>;
  /** The rim: centre x, centre z, inner and outer radius, metres. */
  atmHazeRim: THREE.IUniform<THREE.Vector4>;
  /** 1 while a rim is set, else 0. */
  atmHazeRimOn: THREE.IUniform<number>;
  /** The ground below: its up at the camera (world), and the height (m). */
  atmHazeGround: THREE.IUniform<THREE.Vector4>;
  /** The ground's radius, metres; the Earth's until `setGround`, for the
   *  mean along the view needs a round ground also where none is set. */
  atmHazeGroundRadius: THREE.IUniform<number>;
  // Only with the `alongView` option, through the index signature (an
  // optional member does not fit it): `atmHazeAlongView`, 1 for the mean
  // along the view, 0 for the density at the camera's height, and
  // `atmHazeAlongScale`, the multiplier on that mean (the density scale), and
  // `atmHazeTransmittanceLut` and `atmHazeMultiScatteringLut`, the tables the
  // light along the way is read from.
}

/** A round ground under the camera (`AtmosphereHaze.setGround`). */
export interface HazeGround {
  /** Up at the camera, a unit vector in the world's axes. */
  readonly up: { readonly x: number; readonly y: number; readonly z: number };
  /** The camera's height above it, metres; at 0 and below nothing is cut. */
  readonly heightM: number;
  readonly radiusM: number;
}

/** The edge of a world that ends (`AtmosphereHaze.setRim`). */
export interface HazeRim {
  /** The centre in the world's horizontal plane (x, z), metres. */
  readonly centre: { readonly x: number; readonly z: number };
  /** Where the fade toward the rim starts, metres from the centre. */
  readonly innerM: number;
  /** Where it is complete, metres from the centre. */
  readonly outerM: number;
  /** The weight of the rim's fade, in [0, 1]; 1 unless set lower. */
  readonly strength: number;
}

/** What the haze reads from an atmosphere (`SkyAtmosphere` satisfies it). */
export interface HazeSource {
  readonly sharedUniforms: AtmosphereUniforms;
  readonly visibilityKm: number;
}

export interface AtmosphereHazeOptions {
  readonly visibilityKm: number;
  readonly observerAltitudeKm?: number;
  /** Multiplier on the physical extinction; 1 = physical. */
  readonly densityScale?: number;
  /**
   * Compile in the mean density along the line of sight, and the light
   * scattered along it, in place of the density at the camera's height and
   * the sky's colour there (`setAlongView` switches it, on at
   * first). Off by default: the shader is then exactly the one without it.
   */
  readonly alongView?: boolean;
  /**
   * Compile in a low haze over the ground beyond an edge
   * (`haze-ground-layer.ts`). Without it the shader has no trace of it.
   */
  readonly groundLayer?: HazeGroundLayer | undefined;
}

/**
 * Which haze owns each patched material, and the hook and key it installed.
 * A material belongs to ONE haze: its compiled program captured that haze's
 * uniform objects, so a second haze must not silently skip it. The installed
 * hook and key are what let a re-apply notice that someone ASSIGNED a new
 * `onBeforeCompile` after the haze.
 */
interface Patch {
  readonly haze: AtmosphereHaze;
  readonly hook: THREE.Material['onBeforeCompile'];
  readonly key: () => string;
}
const OWNER = new WeakMap<THREE.Material, Patch>();

/** A line the fragment patch always adds: its presence means "already hazed". */
const HAZE_MARKER = 'uniform float atmHazeMode;';

const ATMOSPHERE_THICKNESS_KM =
  EARTH_ATMOSPHERE.topRadiusKm - EARTH_ATMOSPHERE.groundRadiusKm;

/**
 * @throws RangeError unless the rim's radii are finite, start at 0 or
 *   beyond, and rise.
 */
function checkedRimRadii(innerM: number, outerM: number): void {
  if (
    !(Number.isFinite(innerM) && Number.isFinite(outerM)) ||
    innerM < 0 ||
    !(outerM > innerM)
  ) {
    throw new RangeError(
      `the rim's radii must be finite, from 0, and rise, got ${innerM}, ${outerM}`
    );
  }
}

function validAltitude(km: number): number {
  if (!(Number.isFinite(km) && km >= 0 && km < ATMOSPHERE_THICKNESS_KM)) {
    throw new RangeError(
      `observer altitude must be in [0, ${ATMOSPHERE_THICKNESS_KM}) km, got ${km}`
    );
  }
  return km;
}

export class AtmosphereHaze {
  /** Shared objects: every patched material reads these. */
  readonly uniforms: HazeUniforms;
  private readonly neutral: THREE.DataTexture;
  private visibility: number;
  private observerAltitudeKm: number;
  private densityScale: number;
  private requested: 'atmosphere' | 'fog' = 'atmosphere';
  private skyView: THREE.Texture | undefined;
  private transmittance: THREE.Texture | undefined;
  private multiScattering: THREE.Texture | undefined;
  private veilColour: Rgb | null = null;
  private veilWeight = 0;
  private skyBalanceGain: Rgb | null = null;
  private rimState: HazeRim | null = null;
  private readonly alongView: boolean;
  private readonly groundLayer: HazeGroundLayer | undefined;

  constructor(options: AtmosphereHazeOptions) {
    mieExtinctionForVisibility(options.visibilityKm);
    this.visibility = options.visibilityKm;
    this.observerAltitudeKm = validAltitude(
      options.observerAltitudeKm ?? EARTH_ATMOSPHERE.defaultObserverAltitudeKm
    );
    this.densityScale = options.densityScale ?? 1;
    this.alongView = options.alongView === true;
    this.groundLayer = options.groundLayer;
    this.neutral = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.neutral.needsUpdate = true;
    this.uniforms = {
      atmHazeMode: { value: 0 },
      atmHazeExtinction: { value: new THREE.Vector3() },
      atmHazeSkyView: { value: this.neutral },
      atmMieExtinction: { value: mieExtinctionForVisibility(this.visibility) },
      atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
      atmObserverRadius: {
        value: EARTH_ATMOSPHERE.groundRadiusKm + this.observerAltitudeKm,
      },
      atmRadianceToScene: { value: 0 },
      atmHazeVeil: { value: new THREE.Vector3() },
      atmHazeVeilOn: { value: 0 },
      atmHazeVeilRise: { value: 0 },
      atmHazeSkyBalance: { value: new THREE.Vector3(1, 1, 1) },
      // Rising edges even while off (setRim keeps them rising).
      atmHazeRim: { value: new THREE.Vector4(0, 0, 0, 1) },
      atmHazeRimOn: { value: 0 },
      atmHazeGround: { value: new THREE.Vector4(0, 1, 0, 0) },
      atmHazeGroundRadius: { value: EARTH_ATMOSPHERE.groundRadiusKm * 1000 },
    };
    if (this.alongView) {
      this.uniforms.atmHazeAlongView = { value: 1 };
      this.uniforms.atmHazeAlongScale = { value: this.densityScale };
      this.uniforms.atmHazeTransmittanceLut = { value: this.neutral };
      this.uniforms.atmHazeMultiScatteringLut = { value: this.neutral };
    }
    this.updateExtinction();
  }

  /**
   * Copy the current atmosphere's state into the haze. Call after the
   * atmosphere changes (sun, visibility, exposure) or is replaced.
   */
  sync(source: HazeSource): void {
    const shared = source.sharedUniforms;
    this.uniforms.atmMieExtinction.value = shared.atmMieExtinction.value;
    this.uniforms.atmSunDirection.value.copy(shared.atmSunDirection.value);
    this.uniforms.atmObserverRadius.value = shared.atmObserverRadius.value;
    this.uniforms.atmRadianceToScene.value = shared.atmRadianceToScene.value;
    this.skyView = shared.atmSkyViewLut.value;
    if (this.alongView) {
      this.transmittance = shared.atmTransmittanceLut.value;
      this.multiScattering = shared.atmMultiScatteringLut.value;
    }
    // The observer's altitude comes from the atmosphere, like everything
    // else: the Mie term is ~3× thicker at 0.2 km than at 1.5 km.
    const altitude = validAltitude(
      shared.atmObserverRadius.value - EARTH_ATMOSPHERE.groundRadiusKm
    );
    mieExtinctionForVisibility(source.visibilityKm);
    if (
      source.visibilityKm !== this.visibility ||
      altitude !== this.observerAltitudeKm
    ) {
      this.visibility = source.visibilityKm;
      this.observerAltitudeKm = altitude;
      this.updateExtinction();
    }
    this.applyMode();
  }

  /**
   * `'atmosphere'` = sky-matched haze; `'fog'` = three's stock fog (AR, or no
   * atmosphere yet). Atmosphere mode takes effect only once a sync has
   * supplied a sky-view LUT; until then the haze stays on the stock fog.
   */
  setMode(mode: 'atmosphere' | 'fog'): void {
    this.requested = mode;
    this.applyMode();
  }

  /** The requested mode (in effect once a sync has supplied a LUT). */
  get mode(): 'atmosphere' | 'fog' {
    return this.requested;
  }

  private applyMode(): void {
    const atmosphere =
      this.requested === 'atmosphere' && this.skyView !== undefined;
    this.uniforms.atmHazeMode.value = atmosphere ? 1 : 0;
    this.uniforms.atmHazeSkyView.value = atmosphere
      ? this.skyView!
      : this.neutral;
    const {
      atmHazeTransmittanceLut: sun,
      atmHazeMultiScatteringLut: multiple,
    } = this.uniforms;
    if (sun === undefined || multiple === undefined) return;
    sun.value = atmosphere ? this.transmittance : this.neutral;
    multiple.value = atmosphere ? this.multiScattering : this.neutral;
  }

  /**
   * A haze colour of the app's own, in place of the sky in the view
   * direction: the distance then fades toward this one colour, at the same
   * physical rate and boundary fade. Scene-linear, the units the haze blends
   * in before tone mapping (so the caller decides what it shows on screen).
   * `null` returns to the sky's colour, the default. Only atmosphere mode
   * draws it; the stock fog (AR) keeps its own colour. A sync keeps it.
   *
   * `strength` weights it, for a blend of looks: the haze keeps
   * `1 - strength` of the sky colour and adds `colour`, which is therefore
   * PREMULTIPLIED by the strength (as `SkyAtmosphere.setHorizonVeil`'s):
   * strength 1, the default, is the veil alone, strength 0 with a black
   * colour the sky alone, and a blend never divides by a strength sum.
   *
   * `riseDeg` lets the veil fall off above the horizon as the visible sky's
   * does (the rise given to `SkyAtmosphere.setHorizonVeil`): a tower that
   * stands before the sky then fades toward the sky behind it. 0, the
   * default, keeps the full veil at every height.
   *
   * @throws RangeError for a colour that is not three finite values of at
   *   least 0, a strength outside [0, 1], or a rise `horizonVeilRise`
   *   refuses (nothing changes).
   */
  setVeil(colour: Rgb | null, strength = 1, riseDeg = 0): void {
    if (colour !== null && !colour.every((c) => Number.isFinite(c) && c >= 0)) {
      throw new RangeError(
        `haze veil must be three finite values of at least 0, got ${colour.join(', ')}`
      );
    }
    const weight =
      colour === null ? 0 : checkedVeilStrength(strength, 'haze veil');
    const rise = colour === null ? 0 : horizonVeilRise(riseDeg);
    this.veilColour =
      colour === null ? null : [colour[0], colour[1], colour[2]];
    this.veilWeight = weight;
    this.uniforms.atmHazeVeilOn.value = weight;
    this.uniforms.atmHazeVeilRise.value = rise;
    this.uniforms.atmHazeVeil.value.set(...(colour ?? [0, 0, 0]));
  }

  /** The strength {@link setVeil} set, 0 with no veil. */
  get veilStrength(): number {
    return this.veilWeight;
  }

  /** The veil colour set by {@link setVeil}, or `null` (the sky's colour). */
  get veil(): Rgb | null {
    return this.veilColour;
  }

  /**
   * The sky balance's gain on the sky colour the haze fades toward, so the
   * distance meets the balanced visible sky (`SkyAtmosphere.setSkyBalance`)
   * without a seam. `null`, the default, is (1, 1, 1). A set veil replaces
   * the balanced sky. A sync keeps it.
   *
   * @throws RangeError for a gain that is not three finite values of at
   *   least 0 (nothing changes).
   */
  setSkyBalance(gain: Rgb | null): void {
    if (gain !== null && !gain.every((c) => Number.isFinite(c) && c >= 0)) {
      throw new RangeError(
        `haze sky balance must be three finite values of at least 0, got ${gain.join(', ')}`
      );
    }
    this.skyBalanceGain = gain === null ? null : [gain[0], gain[1], gain[2]];
    const g = gain ?? [1, 1, 1];
    this.uniforms.atmHazeSkyBalance.value.set(g[0], g[1], g[2]);
  }

  /** The gain set by {@link setSkyBalance}, or `null` (none). */
  get skyBalance(): Rgb | null {
    return this.skyBalanceGain;
  }

  /**
   * The edge of a world that ends: a ground of a few km stops, and its edge
   * shows against the void unless the haze has covered it there. With a rim
   * the boundary fade also rises from `innerM` to complete at `outerM`,
   * measured from `centre` in the world's horizontal plane (x, z), so the
   * ground's edge and anything standing beyond it are fully hazed whatever
   * the draw distance. It only ever raises the fade. `null`, the default,
   * takes it off. Only atmosphere mode draws it. A sync keeps it.
   * `strength` (1 by default) weights the rim's fade, so a rim that follows
   * a veil's strength in a blend of looks fades in with it; 0 is off.
   *
   * @throws RangeError for a centre that is not finite, radii that are not
   *   finite, start below 0 or do not rise, or a strength outside [0, 1]
   *   (nothing changes).
   */
  setRim(
    centre: { readonly x: number; readonly z: number } | null,
    innerM = 0,
    outerM = 0,
    strength = 1
  ): void {
    if (centre === null) {
      this.rimState = null;
      this.uniforms.atmHazeRimOn.value = 0;
      return;
    }
    if (!(Number.isFinite(centre.x) && Number.isFinite(centre.z))) {
      throw new RangeError(
        `the rim's centre must be finite, got ${centre.x}, ${centre.z}`
      );
    }
    checkedRimRadii(innerM, outerM);
    checkedVeilStrength(strength, 'rim');
    this.rimState = {
      centre: { x: centre.x, z: centre.z },
      innerM,
      outerM,
      strength,
    };
    this.uniforms.atmHazeRim.value.set(centre.x, centre.z, innerM, outerM);
    this.uniforms.atmHazeRimOn.value = strength;
  }

  /** The rim set by {@link setRim}, or `null` (none). */
  get rim(): HazeRim | null {
    return this.rimState;
  }

  /**
   * The round ground under the camera: no pixel takes more haze than the way
   * to it. A globe's first tiles are so coarse that they lie tens of km under
   * the ground they stand for, and by their own distance they would show as
   * thick blue air. What stands above the ground keeps its own distance.
   * `null`, the default, takes it off. A sync keeps it.
   *
   * @throws RangeError for an `up` or height that is not finite, or a radius
   *   that is not finite and above 0 (nothing changes).
   */
  setGround(ground: HazeGround | null): void {
    if (ground === null) {
      this.uniforms.atmHazeGround.value.w = 0;
      return;
    }
    const { up, heightM, radiusM } = ground;
    const finite = [up.x, up.y, up.z, heightM, radiusM].every(Number.isFinite);
    if (!finite || radiusM <= 0) {
      throw new RangeError(
        `the haze's ground must be finite with a radius above 0, got up ${up.x}, ${up.y}, ${up.z}, height ${heightM}, radius ${radiusM}`
      );
    }
    this.uniforms.atmHazeGround.value.set(up.x, up.y, up.z, heightM);
    this.uniforms.atmHazeGroundRadius.value = radiusM;
  }

  /**
   * With the `alongView` option: the mean density and the light along the
   * line of sight (on) or the density at the camera's height and the sky's
   * colour there (off, as without the option).
   * One program serves both, so a frame can switch it without a recompile.
   *
   * @throws Error on a haze built without the option (it has no switch).
   */
  setAlongView(on: boolean): void {
    const uniform = this.uniforms.atmHazeAlongView;
    if (uniform === undefined) {
      throw new Error(
        'setAlongView needs a haze built with the alongView option'
      );
    }
    uniform.value = on ? 1 : 0;
  }

  /** Scale the physical extinction (a demo's taste knob). */
  setDensityScale(scale: number): void {
    if (!(Number.isFinite(scale) && scale >= 0)) {
      throw new RangeError(
        `haze density scale must be a finite number ≥ 0, got ${scale}`
      );
    }
    this.densityScale = scale;
    this.updateExtinction();
  }

  private updateExtinction(): void {
    const e = hazeExtinctionPerMetre(this.visibility, this.observerAltitudeKm);
    this.uniforms.atmHazeExtinction.value
      .set(e[0], e[1], e[2])
      .multiplyScalar(this.densityScale);
    const along = this.uniforms.atmHazeAlongScale;
    if (along !== undefined) along.value = this.densityScale;
  }

  /** The program key's part for what is compiled in. */
  private keySuffix(mirrors: boolean): string {
    return [
      'atmosphere-haze',
      ...(this.alongView ? ['along-view'] : []),
      ...(this.groundLayer === undefined ? [] : ['ground-layer']),
      ...(this.groundLayer?.look === undefined
        ? []
        : [this.groundLayer.look.name]),
      ...(mirrors ? ['drawn-sky'] : []),
    ].join('-');
  }

  /**
   * The fragment's declarations and its haze, with the options compiled in, and
   * the drawn sky for a material that `mirrors` it.
   */
  private fragment(mirrors: boolean): {
    readonly pars: string;
    readonly haze: string;
  } {
    const option = this.alongView
      ? { pars: FRAGMENT_PARS_ALONG_VIEW, haze: FRAGMENT_HAZE_ALONG_VIEW }
      : { pars: FRAGMENT_PARS, haze: FRAGMENT_HAZE };
    const pars = mirrors ? `${option.pars}${DRAWN_SKY}` : option.pars;
    const own = mirrors ? `${MIRROR_IN_PAINT}${option.haze}` : option.haze;
    if (this.groundLayer === undefined) return { pars, haze: own };
    const { look } = this.groundLayer;
    const before = look === undefined ? KEEP_UNDER_LAYER : LAYER_LOOK;
    return {
      pars: `${pars}${HAZE_GROUND_LAYER_GLSL}${look?.glsl ?? ''}`,
      haze: own.replace(HAZE_MIX, `${before}${HAZE_MIX}`),
    };
  }

  /**
   * Patch one material; chains an existing onBeforeCompile. Idempotent while
   * the patch is intact. SELF-HEALING: if `onBeforeCompile` was assigned
   * after the haze (which drops it), a re-apply patches again, chaining the
   * new hook, with a cache key that names it. Re-apply before rendering
   * wherever installers assign hooks late.
   */
  apply(material: THREE.Material): void {
    const patch = OWNER.get(material);
    if (patch !== undefined && patch.haze !== this) {
      throw new Error(
        `material "${material.name || material.type}" is already patched by another AtmosphereHaze; a material belongs to one haze`
      );
    }
    if (patch !== undefined && material.onBeforeCompile === patch.hook) return;
    const uniforms = this.uniforms;
    const layer = this.groundLayer;
    const mirrors = material.userData['atmosphereHazeSky'] === true;
    const { pars: fragmentPars, haze: fragmentHaze } = this.fragment(mirrors);
    const hazePatch: ShaderPatch = (shader) => {
      // A CHAINING installer that ran after the haze already called the
      // haze's earlier hook; patching again would declare its varyings and
      // uniforms twice, a compile error three only logs. The uniforms it attached are this haze's own objects.
      if (shader.fragmentShader.includes(HAZE_MARKER)) return;
      shader.vertexShader = replaceAnchor(
        shader.vertexShader,
        '#include <fog_pars_vertex>',
        VERTEX_PARS
      );
      shader.vertexShader = replaceAnchor(
        shader.vertexShader,
        '#include <fog_vertex>',
        VERTEX
      );
      shader.fragmentShader = replaceAnchor(
        shader.fragmentShader,
        '#include <fog_pars_fragment>',
        fragmentPars
      );
      shader.fragmentShader = replaceAnchor(
        shader.fragmentShader,
        '#include <tonemapping_fragment>',
        fragmentHaze
      );
      shader.fragmentShader = replaceAnchor(
        shader.fragmentShader,
        '#include <fog_fragment>',
        FRAGMENT_FOG
      );
      Object.assign(
        shader.uniforms,
        uniforms,
        layer?.uniforms,
        layer?.look?.uniforms
      );
    };
    // On a heal, the haze's own key is still installed and describes the
    // OLD hook, so it is not a prefix: it is passed as the stale key.
    const { hook, key } = chainShaderPatch(
      material,
      hazePatch,
      this.keySuffix(mirrors),
      { staleKey: patch?.key }
    );
    OWNER.set(material, { haze: this, hook, key });
  }

  /** True when `material` carries this haze's patch, unreplaced. */
  private holds(material: THREE.Material): boolean {
    const patch = OWNER.get(material);
    return patch?.haze === this && material.onBeforeCompile === patch.hook;
  }

  /**
   * Patch every fog-capable material under `root`. Materials with
   * `fog: false` are left alone, and so is a ShaderMaterial, which may fog
   * itself or lack the patched chunks, unless it asks for the haze with
   * `userData.atmosphereHaze = true`. Returns how many materials were newly
   * patched or healed.
   */
  applyToObject(root: THREE.Object3D): number {
    let patched = 0;
    root.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (material === undefined) return;
      for (const m of Array.isArray(material) ? material : [material]) {
        const fogCapable =
          (m as THREE.Material & { fog?: boolean }).fog === true;
        // toneMapped:false materials hold display-referred values; fading
        // them toward a scene-linear sky would overshoot.
        const eligible =
          fogCapable &&
          m.toneMapped &&
          (!(m instanceof THREE.ShaderMaterial) ||
            m.userData.atmosphereHaze === true);
        if (!eligible || this.holds(m)) continue;
        this.apply(m);
        patched += 1;
      }
    });
    return patched;
  }

  /** Release the neutral texture. Patched materials keep their patch. */
  dispose(): void {
    this.neutral.dispose();
  }
}
