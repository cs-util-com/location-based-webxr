/**
 * The far clouds' look: a shading toward the sun in the cloud map's own
 * space, the map's grey haze taken out and a bluer sea, and its formulas in
 * TypeScript and in GLSL. The surface's paint and the cloud shell both read
 * them through the shared cloud block (`GLOBE_CLOUD_GLSL`), so the two agree
 * where they hand over.
 *
 * @see globe-cloud-look.ts.md
 */
import * as THREE from "three";

import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";
import {
  CLOUD_SOFT_LIGHT,
  cloudSoftSunShare,
} from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-soft-light";

import { smoothstep } from "./globe-ease.js";

/** The look's settings, under the lab's hash names. */
export interface GlobeCloudLook {
  /** The shading toward the sun, 0 off: the gain on the map's difference. */
  readonly cloudSunShade: number;
  /** Where the map is read again toward the sun, km along the ground. */
  readonly cloudSunNearKm: number;
  readonly cloudSunFarKm: number;
  /** The coverage under which the map is haze and fades out, 0 off. */
  readonly cloudHaze: number;
  /** How far open water turns bluer, 0 off to 1. */
  readonly seaBlue: number;
}

/**
 * The one look every page starts at: strength 8 gives the clouds a sunny
 * and a shaded side that read from orbit (at 4 and under they look flat);
 * 16 and 45 km along the ground span a cloud field's edge at the scales the
 * far clouds are drawn at; the haze cut at 0.12 takes the map's grey floor
 * off the sea and keeps thin cloud fields; the bluer sea shows against the
 * map's near-black water (see the sidecar).
 */
export const GLOBE_CLOUD_LOOK: GlobeCloudLook = Object.freeze({
  cloudSunShade: 8,
  cloudSunNearKm: 16,
  cloudSunFarKm: 45,
  cloudHaze: 0.12,
  seaBlue: 1,
});

/** The uniforms of the look (the surface's, shared with the shell). */
export interface GlobeCloudLookUniforms {
  readonly uCloudSunShade: { value: number };
  /** The two distances toward the sun, km (near, far). */
  readonly uCloudSunKm: { value: THREE.Vector2 };
  readonly uCloudHaze: { value: number };
  readonly uSeaBlue: { value: number };
  /** The low sun's lift (`cloudLowSunLift`), 0 none to 1. */
  readonly uCloudLowSun: { value: number };
}

/** The look's uniforms at `GLOBE_CLOUD_LOOK`, new objects each call. */
export function createCloudLookUniforms(): GlobeCloudLookUniforms {
  const look = GLOBE_CLOUD_LOOK;
  return {
    uCloudSunShade: { value: look.cloudSunShade },
    uCloudSunKm: {
      value: new THREE.Vector2(look.cloudSunNearKm, look.cloudSunFarKm),
    },
    uCloudHaze: { value: look.cloudHaze },
    uSeaBlue: { value: look.seaBlue },
    uCloudLowSun: { value: 0 },
  };
}

/** The constants of the shading, in both copies. */
export const CLOUD_SUN_SHADE = Object.freeze({
  /** The white's tint on a side fully turned away from the sun. */
  dark: [0.4, 0.5, 0.66] as const,
  /** How much brighter a side fully turned to the sun is. */
  lift: 0.2,
  /** The sphere the two distances are measured on (km). */
  earthKm: 6371,
});

/**
 * Which way a cloud faces: negative away from the sun (more cloud stands
 * toward it), positive toward it, 0 on an even map, within -1 and 1. An odd
 * function of the difference, eased, so no edge shows where it saturates.
 * `here`, `near` and `far` are the map's coverage at the point and at the
 * two distances toward the sun. The shader's `globeCloudSunSide`.
 */
export function cloudSunSide(
  cover: { here: number; near: number; far: number },
  strength: number,
): number {
  const s = strength * (cover.here - 0.5 * (cover.near + cover.far));
  return s / Math.sqrt(1 + s * s);
}

/** The tint on the cloud's white for `cloudSunSide`'s answer. */
export function cloudSunTint(side: number): [number, number, number] {
  const { dark, lift } = CLOUD_SUN_SHADE;
  if (side > 0) return [1 + lift * side, 1 + lift * side, 1 + lift * side];
  const at = (x: number) => 1 + (x - 1) * -side;
  return [at(dark[0]), at(dark[1]), at(dark[2])];
}

/**
 * The low sun's lift of the far clouds' white. The map's clouds are lit as a
 * flat surface, so their light falls with the sun's height; the volume that
 * takes them over is lit softly and does not (`cloud-soft-light.ts`), and at
 * a low sun the clouds would light up on the way down. The lift is that
 * light over the flat one: none for a high sun, where the two agree.
 */
export const CLOUD_LOW_SUN = Object.freeze({
  /** The soft light's mean over a cloud field, of a white surface facing the sun. */
  meanLight: 0.6,
  /** The clear air's depth over the clouds, at a sun straight above [r, g, b]. */
  airDepth: [0.053, 0.12, 0.217] as const,
  /** Added to the sun's sine: the Earth's curve, near the horizon. */
  airCurve: 0.03,
  /**
   * How far a lifted thin cloud's alpha rises on the cloud shell. The shell is
   * blended after the tone mapping, where a bright thin cloud counts for less
   * than painted into the ground before it; 0 would leave it dull there.
   */
  shellAlpha: 1.2,
  /** The least sine of the sun the flat light is taken at. */
  flatFloor: 0.01,
  /**
   * The camera's height (km) the lift comes in from: above it the picture is
   * the map's own, and from here to the volume's first share (1,050 km) the
   * change is spread over a third of the height.
   */
  fromKm: 3000,
});

/**
 * How much brighter the far clouds' white is at a sun of sine `sunUp`,
 * [r, g, b], each at least 1. The shader's `globeCloudLowSun` at its uniform 1.
 */
export function cloudLowSunLift(sunUp: number): [number, number, number] {
  const { meanLight, airDepth, airCurve, flatFloor } = CLOUD_LOW_SUN;
  const sun = Math.max(sunUp, flatFloor);
  const flat = (meanLight * cloudSoftSunShare(sunUp)) / sun;
  const lift = (depth: number) =>
    Math.max(1, flat * Math.exp(-depth / (sun + airCurve)));
  return [lift(airDepth[0]), lift(airDepth[1]), lift(airDepth[2])];
}

/**
 * The cloud shell's alpha for a cloud of `alpha` whose white is lifted by
 * `lift` (red, `cloudLowSunLift`'s largest): unchanged without a lift, and 0
 * and 1 always stay. The shader's `globeCloudLowSunAlpha`.
 */
export function cloudLowSunAlpha(alpha: number, lift: number): number {
  return alpha ** (1 / (1 + CLOUD_LOW_SUN.shellAlpha * (1 - 1 / lift)));
}

/**
 * The lift's share at a camera height (km) for a volume that starts to draw at
 * `volumeFromKm`: 0 from `CLOUD_LOW_SUN.fromKm` up, whole where the volume
 * starts, eased in the height's logarithm.
 *
 * @throws RangeError for a height that is not finite, or a start that is not
 *   positive.
 */
export function cloudLowSunShare(
  altitudeKm: number,
  volumeFromKm: number,
): number {
  if (!Number.isFinite(altitudeKm) || !(volumeFromKm > 0)) {
    throw new RangeError(
      `the lift needs a finite height and a volume above 0, got ${altitudeKm}, ${volumeFromKm}`,
    );
  }
  const { fromKm } = CLOUD_LOW_SUN;
  if (altitudeKm <= volumeFromKm) return 1;
  if (altitudeKm >= fromKm) return 0;
  return smoothstep(
    Math.log(fromKm / altitudeKm) / Math.log(fromKm / volumeFromKm),
  );
}

/**
 * The point `km` along the ground toward the sun, both unit vectors in the
 * Earth's frame. Where the sun stands straight above or below there is no
 * side; the shader fades the shading out before that.
 */
export function sunwardPoint(
  here: THREE.Vector3,
  sun: THREE.Vector3,
  km: number,
): THREE.Vector3 {
  const side = sun.clone().addScaledVector(here, -here.dot(sun));
  return here
    .clone()
    .addScaledVector(
      side,
      km / CLOUD_SUN_SHADE.earthKm / Math.max(side.length(), 1e-6),
    )
    .normalize();
}

/**
 * The coverage without the map's grey haze: from `haze` up it is unchanged,
 * so no cloud turns more see-through; under it, it eases to nothing.
 */
export function cloudHazeCut(cover: number, haze: number): number {
  return haze > 0 ? cover * smoothstep(cover / haze) : cover;
}

/**
 * The GLSL twins, at a program's global scope (after
 * `GLOBE_CLOUD_FILTER_GLSL`, whose filter they read the map through).
 * `globeCloudSunTint` fades out where the sun stands within about 25° of
 * straight above (no side is the sunny one) and on the night side.
 */
export const GLOBE_CLOUD_LOOK_GLSL = /* glsl */ `
uniform float uCloudSunShade;
uniform vec2 uCloudSunKm;
uniform float uCloudHaze;
uniform float uSeaBlue;
uniform float uCloudLowSun;
// Twin of cloudLowSunLift, by its share.
vec3 globeCloudLowSun( float sunUp ) {
  if ( uCloudLowSun <= 0.0 ) return vec3( 1.0 );
  float sun = max( sunUp, ${glslFloat(CLOUD_LOW_SUN.flatFloor)} );
  float level = ${glslFloat(CLOUD_LOW_SUN.meanLight)} * smoothstep( ${glslFloat(CLOUD_SOFT_LIGHT.sunFrom)}, ${glslFloat(CLOUD_SOFT_LIGHT.sunTo)}, sunUp ) / sun;
  vec3 air = exp( -vec3( ${CLOUD_LOW_SUN.airDepth.map(glslFloat).join(", ")} ) / ( sun + ${glslFloat(CLOUD_LOW_SUN.airCurve)} ) );
  return mix( vec3( 1.0 ), max( vec3( 1.0 ), level * air ), uCloudLowSun );
}
// Twin of cloudLowSunAlpha.
float globeCloudLowSunAlpha( float alpha, float sunUp ) {
  if ( uCloudLowSun <= 0.0 || alpha <= 0.0 ) return alpha;
  return pow( alpha, 1.0 / ( 1.0 + ${glslFloat(CLOUD_LOW_SUN.shellAlpha)} * ( 1.0 - 1.0 / globeCloudLowSun( sunUp ).r ) ) );
}
// One bilinear fetch, not the B-spline's four: only a difference is drawn
// from it, and the cost is a third.
float globeCloudSunward( vec3 point, float drift, vec2 dx, vec2 dy ) {
  vec3 n = normalize( point );
  vec2 uv = vec2( atan( n.y, n.x ) * 0.15915494309189535 + 0.5 - drift, asin( clamp( n.z, -1.0, 1.0 ) ) * 0.3183098861837907 + 0.5 );
  return textureGrad( uClouds, uv, dx, dy ).r;
}
vec3 globeCloudSunTint( float cloud, vec3 n, vec3 sun, float drift, vec2 dx, vec2 dy ) {
  if ( uCloudSunShade <= 0.0 || cloud <= 0.0 ) return vec3( 1.0 );
  float up = dot( n, sun );
  vec3 toSun = sun - n * up;
  float across = length( toSun );
  float weight = uCloudSunShade * smoothstep( 0.0, 0.42, across ) * smoothstep( -0.2, -0.05, up );
  if ( weight <= 0.0 ) return vec3( 1.0 );
  vec2 reach = uCloudSunKm / 6371.0 / across;
  float there = globeCloudSunward( n + toSun * reach.x, drift, dx, dy ) + globeCloudSunward( n + toSun * reach.y, drift, dx, dy );
  float side = weight * ( cloud - 0.5 * there );
  side /= sqrt( 1.0 + side * side );
  return side > 0.0 ? vec3( 1.0 + 0.2 * side ) : mix( vec3( 1.0 ), vec3( 0.4, 0.5, 0.66 ), -side );
}
float globeCloudHazeCut( float cloud ) {
  return uCloudHaze > 0.0 ? cloud * smoothstep( 0.0, uCloudHaze, cloud ) : cloud;
}`;
