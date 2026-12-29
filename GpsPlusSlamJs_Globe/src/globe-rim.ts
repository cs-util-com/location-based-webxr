/**
 * The Earth's rim at a low sun. Beside the sun the air at the limb is several
 * times brighter than the tone curve can show, and the curve turns what it
 * cannot show white: a wide white band, with a hard step to the ground below.
 * Held under that brightness by one factor for all three channels, the band
 * keeps its colour and its brightest part stays the brightest.
 *
 * @see globe-rim.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";
import * as THREE from "three";

import { GLOBE_SKY } from "./globe-sky.js";

export const RIM = Object.freeze({
  /**
   * The brightest channel, times the renderer's exposure: under 0.8, where
   * three's neutral curve starts to take the colour away.
   */
  most: 0.8,
  /** Up to this share of it nothing changes. */
  linear: 0.4,
  /**
   * Around the sun nothing gives way to the air up to the first of these, in
   * radii of its disc, and everything from the second on: its glow is wider
   * than the disc.
   */
  sunFrom: 1.5,
  sunTo: 2,
});

/**
 * A radiance held under `most`: unchanged while its brightest channel is under
 * 0.4 of that, then ever closer to it, its hue as it was. The shader's
 * `globeRimColour`.
 *
 * @throws RangeError for a `most` that is not above 0.
 */
export function rimColour(
  colour: readonly [number, number, number],
  most: number,
): [number, number, number] {
  if (!(most > 0)) {
    throw new RangeError(`the brightest must be above 0, got ${most}`);
  }
  const peak = Math.max(...colour);
  const from = RIM.linear * most;
  if (!(peak > from)) return [...colour];
  const room = most - from;
  const k = (most - room * Math.exp((from - peak) / room)) / peak;
  return [colour[0] * k, colour[1] * k, colour[2] * k];
}

/** The cosine of the angle of `radii` times the sun's radius in the sky. */
function cosOfSunRadii(radii: number): number {
  return Math.cos(
    THREE.MathUtils.degToRad((radii * GLOBE_SKY.sunDiameterDeg) / 2),
  );
}

/**
 * How far what lies behind the air gives way to it, by the cosine of the angle
 * between the ray and the sun: 0 on the sun's disc and its glow, 1 elsewhere.
 * The sun is brighter than any air before it, and gave way to a pale violet
 * disc. The shader's `globeRimGivesWay`.
 */
export function rimGivesWay(cosToSun: number): number {
  return (
    1 -
    THREE.MathUtils.smoothstep(
      cosToSun,
      cosOfSunRadii(RIM.sunTo),
      cosOfSunRadii(RIM.sunFrom),
    )
  );
}

/** The GLSL twins. */
export const GLOBE_RIM_GLSL = /* glsl */ `
vec3 globeRimColour( vec3 colour, float most ) {
  float peak = max( colour.r, max( colour.g, colour.b ) );
  float from = ${glslFloat(RIM.linear)} * most;
  if ( peak <= from ) return colour;
  float room = most - from;
  return colour * ( ( most - room * exp( ( from - peak ) / room ) ) / peak );
}
float globeRimGivesWay( float cosToSun ) {
  return 1.0 - smoothstep( ${glslFloat(cosOfSunRadii(RIM.sunTo))}, ${glslFloat(cosOfSunRadii(RIM.sunFrom))}, cosToSun );
}`;
