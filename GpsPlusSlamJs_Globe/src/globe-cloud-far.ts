/**
 * How the marched clouds are read far away at a low sun. A pixel near the
 * horizon covers many kilometres of the deck along the view and only one
 * across it. Read for its width alone, each row of pixels met other clouds
 * than the next, and a far cloud broke into rows of dots. From high up the
 * clouds' edges were one pixel wide. Both show most when a low sun lights the
 * clouds apart from the sky and the land.
 *
 * @see globe-cloud-far.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

export const CLOUD_FAR = Object.freeze({
  /** The least slope of a view ray that counts (its sine), 1.1 degrees. */
  leastSlope: 0.02,
  /** How soon an edge widens with the pixel's share of a cloud's cell. */
  edge: 12,
  /** The slope up to which the last clouds before the horizon fade in. */
  limbSlope: 0.07,
});

function requireShare(share: number): void {
  if (!(share >= 0 && share <= 1)) {
    throw new RangeError(`the low sun's share must be in 0..1, got ${share}`);
  }
}

/**
 * A pixel's size on the deck over its width, for a view ray of `slope` (the
 * sine of its angle with the deck): the mean of its length and its width,
 * 1 / sqrt(slope), by the low sun's `share`. The shader's `globeCloudGrazing`.
 *
 * @throws RangeError for a slope or a share outside 0..1.
 */
export function cloudGrazing(slope: number, share: number): number {
  requireShare(share);
  if (!(slope >= 0 && slope <= 1)) {
    throw new RangeError(`the slope must be in 0..1, got ${slope}`);
  }
  return Math.max(slope, CLOUD_FAR.leastSlope) ** (-0.5 * share);
}

/**
 * What is left of a cloud's steepness where a pixel is `pixelShare` of the
 * field's largest cell: its edge then spreads over pixels, with half of its
 * opacity at the same place, so the cover stays. The shader's
 * `globeCloudFarEdge`.
 *
 * @throws RangeError for a pixel share under 0 or a share outside 0..1.
 */
export function cloudFarEdge(pixelShare: number, share: number): number {
  requireShare(share);
  if (!(pixelShare >= 0)) {
    throw new RangeError(`the pixel's share must be >= 0, got ${pixelShare}`);
  }
  return 1 / (1 + CLOUD_FAR.edge * share * pixelShare);
}

/**
 * The slope up to which the clouds fade towards the horizon: `day`, the pass's
 * own, widened by the low sun's `share`. From a few km over the deck no ray
 * that meets the ground is as flat as the day's 0.03, and the last thin rows
 * stood lit over the horizon. The shader's `globeCloudLimbSlope`.
 *
 * @throws RangeError for a share outside 0..1.
 */
export function cloudLimbSlope(day: number, share: number): number {
  requireShare(share);
  return day + (CLOUD_FAR.limbSlope - day) * share;
}

/** The GLSL twins. */
export const GLOBE_CLOUD_FAR_GLSL = /* glsl */ `
float globeCloudGrazing( float slope, float share ) {
  return pow( max( slope, ${glslFloat(CLOUD_FAR.leastSlope)} ), -0.5 * share );
}
float globeCloudFarEdge( float pixelShare, float share ) {
  return 1.0 / ( 1.0 + ${glslFloat(CLOUD_FAR.edge)} * share * pixelShare );
}
float globeCloudLimbSlope( float day, float share ) {
  return mix( day, ${glslFloat(CLOUD_FAR.limbSlope)}, share );
}`;
