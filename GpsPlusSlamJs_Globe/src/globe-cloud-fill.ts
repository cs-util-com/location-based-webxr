/**
 * The clouds' light at a low sun, beside the ground's. The land is lit by a
 * sky fill that holds a floor while the sun is low (`sky-level.ts`), about
 * thirty times what the real zenith gives there, so that it can be seen. The
 * marched clouds had the zenith alone and stood over the land as dark holes.
 * Here they get the same fill as the land, on their own white.
 *
 * Only for a camera in the air. From the street the clouds stand before the
 * bright evening sky, and there a dark cloud is right: with the fill it was a
 * pale one, and the sunset was gone.
 *
 * @see globe-cloud-fill.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

import { smoothstep } from "./globe-ease.js";
import { lowSunShare, SUN_AIR_GLSL } from "./globe-sun-air.js";
import { GLOBE_SURFACE_TUNING } from "./globe-surface-material.js";
import { SKY_FILL, SKY_LEVEL_GLSL, skyLevel } from "./sky-level.js";

const CLOUD_FILL = Object.freeze({
  /**
   * The clouds' white: twice what bright open land (0.3) gives back. An
   * underside at rest keeps 0.58 of it (`cloudSoftLit`), as much as that land.
   */
  albedo: 0.6,
  /**
   * What the fill's white falls to once the sun is this far down (degrees).
   * After sunset most land is near black, and a cloud lit as open land was by
   * far the brightest thing in the view.
   */
  duskAlbedo: 0.15,
  duskDeg: -4,
  /** A deck 3 km up sees the sun this much longer (the sine of its dip). */
  dip: 0.03,
});

const DUSK_SINE = Math.sin((CLOUD_FILL.duskDeg * Math.PI) / 180);

/** The clouds' white in the fill at a sun of sine `sunUp`. */
function fillWhite(sunUp: number): number {
  const { albedo, duskAlbedo } = CLOUD_FILL;
  const day = smoothstep((sunUp - DUSK_SINE) / -DUSK_SINE);
  return duskAlbedo + (albedo - duskAlbedo) * day;
}

/**
 * The least luminance of the sky's light on a cloud, over the sun's radiance,
 * for a sun of sine `sunUp` and a ground that has `ambientShare` of that
 * radiance beside the sun and its fill, seen from `aloft` (`aloftShare` of the
 * camera's height): 0 from a 20 degree sun up, and from the street. The
 * shader's `globeCloudFill`.
 *
 * @throws RangeError for a sun height that is not finite, a ground's share
 * under 0, or an `aloft` outside 0..1.
 */
export function cloudFill(
  sunUp: number,
  ambientShare: number,
  aloft: number,
): number {
  if (!(ambientShare >= 0 && Number.isFinite(ambientShare))) {
    throw new RangeError(
      `the ground's share must be finite and >= 0, got ${ambientShare}`,
    );
  }
  if (!(aloft >= 0 && aloft <= 1)) {
    throw new RangeError(`the camera's share must be in 0..1, got ${aloft}`);
  }
  return (
    (aloft *
      lowSunShare(sunUp) *
      fillWhite(sunUp) *
      (GLOBE_SURFACE_TUNING.skyShare * skyLevel(sunUp) + ambientShare)) /
    Math.PI
  );
}

/**
 * How much longer the clouds have the sun at a sun of sine `sunUp`, as a sine
 * added to its height: none from a 20 degree sun up. The shader's
 * `globeCloudDip`.
 */
export function cloudDip(sunUp: number): number {
  return CLOUD_FILL.dip * lowSunShare(sunUp);
}

/** The GLSL twins, at a program's global scope. */
export const GLOBE_CLOUD_FILL_GLSL = /* glsl */ `
${SKY_LEVEL_GLSL}
${SUN_AIR_GLSL}
float globeCloudFill( float sunUp, float ambientShare, float aloft ) {
  return aloft * globeLowSunShare( sunUp ) * mix( ${glslFloat(CLOUD_FILL.duskAlbedo / Math.PI)}, ${glslFloat(CLOUD_FILL.albedo / Math.PI)}, smoothstep( ${glslFloat(DUSK_SINE)}, 0.0, sunUp ) ) * ( ${glslFloat(GLOBE_SURFACE_TUNING.skyShare)} * skyLevelOf( sunUp, ${glslFloat(SKY_FILL.floor)} ) + ambientShare );
}
float globeCloudDip( float sunUp ) {
  return ${glslFloat(CLOUD_FILL.dip)} * globeLowSunShare( sunUp );
}`;
