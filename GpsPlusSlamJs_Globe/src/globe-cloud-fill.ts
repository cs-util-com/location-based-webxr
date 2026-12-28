/**
 * The clouds' light at a low sun, beside the ground's. The land is lit by a
 * sky fill that holds a floor while the sun is low (`sky-level.ts`), about
 * thirty times what the real zenith gives there, so that it can be seen. The
 * marched clouds had the zenith alone and stood over the land as dark holes.
 * Here they get the same fill as the land, on their own white.
 *
 * @see globe-cloud-fill.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

import { lowSunShare, SUN_AIR_GLSL } from "./globe-sun-air.js";
import { GLOBE_SURFACE_TUNING } from "./globe-surface-material.js";
import { SKY_FILL, SKY_LEVEL_GLSL, skyLevel } from "./sky-level.js";

export const CLOUD_FILL = Object.freeze({
  /**
   * The clouds' white: twice what bright open land (0.3) gives back. An
   * underside at rest keeps 0.58 of it (`cloudSoftLit`), as much as that land.
   */
  albedo: 0.6,
  /** A deck 3 km up sees the sun this much longer (the sine of its dip). */
  dip: 0.03,
});

/**
 * The least luminance of the sky's light on a cloud, over the sun's radiance,
 * for a sun of sine `sunUp` and a ground that has `ambientShare` of that
 * radiance beside the sun and its fill: 0 from a 20 degree sun up. The
 * shader's `globeCloudFill`.
 *
 * @throws RangeError for a sun height that is not finite or a share under 0.
 */
export function cloudFill(sunUp: number, ambientShare: number): number {
  if (!(ambientShare >= 0 && Number.isFinite(ambientShare))) {
    throw new RangeError(
      `the ground's share must be finite and >= 0, got ${ambientShare}`,
    );
  }
  return (
    (lowSunShare(sunUp) *
      CLOUD_FILL.albedo *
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
float globeCloudFill( float sunUp, float ambientShare ) {
  return globeLowSunShare( sunUp ) * ${glslFloat(CLOUD_FILL.albedo / Math.PI)} * ( ${glslFloat(GLOBE_SURFACE_TUNING.skyShare)} * skyLevelOf( sunUp, ${glslFloat(SKY_FILL.floor)} ) + ambientShare );
}
float globeCloudDip( float sunUp ) {
  return ${glslFloat(CLOUD_FILL.dip)} * globeLowSunShare( sunUp );
}`;
