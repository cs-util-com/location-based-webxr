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

export const RIM = Object.freeze({
  /**
   * The brightest channel, times the renderer's exposure: under 0.8, where
   * three's neutral curve starts to take the colour away.
   */
  most: 0.8,
  /** Up to this share of it nothing changes. */
  linear: 0.4,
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

/** The GLSL twin. */
export const GLOBE_RIM_GLSL = /* glsl */ `
vec3 globeRimColour( vec3 colour, float most ) {
  float peak = max( colour.r, max( colour.g, colour.b ) );
  float from = ${glslFloat(RIM.linear)} * most;
  if ( peak <= from ) return colour;
  float room = most - from;
  return colour * ( ( most - room * exp( ( from - peak ) / room ) ) / peak );
}`;
