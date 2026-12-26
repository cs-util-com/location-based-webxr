/**
 * How loud a take is over its time, as one shape to be drawn in its block of
 * the strip.
 *
 * Sidecar: `sound-shape.ts.md`.
 */

import { HALF_OPEN, STEP_S as MEASURED_S } from "./voice-loudness";

/** An outline for the `d` of an SVG path, in a box `width` wide and `HIGH`
 *  high, to be stretched over the block. */
interface SoundShape {
  readonly path: string;
  readonly width: number;
}

export const HIGH = 100;
/** The finest step that is drawn, seconds. */
const STEP_S = 0.1;
/** A phone draws its strip on about as many pixels. */
export const MOST_STEPS = 240;
/** Of a pause: a line that is seen. */
const FLAT = 8;

/** `loudnessAt` gives 0 to 1 for each second of the take, of which
 *  `lengthS` seconds are drawn. */
export function soundShape(
  loudnessAt: (t: number) => number,
  lengthS: number,
): SoundShape {
  const width = Math.max(1, Math.min(MOST_STEPS, Math.ceil(lengthS / STEP_S)));
  const stepS = lengthS / width;
  // Each value that was measured is asked for, or a short pause is missed.
  const looks = Math.max(1, Math.round(stepS / MEASURED_S));
  let path = `M0 ${HIGH}`;
  for (let i = 0; i < width; i++) {
    let sum = 0;
    for (let j = 0; j < looks; j++) {
      const loudness = loudnessAt((i + (j + 0.5) / looks) * stepS);
      // The mouth is shut: that is a pause.
      if (loudness >= HALF_OPEN) sum += loudness;
    }
    const high = Math.max(FLAT, Math.round((HIGH * sum) / looks));
    path += `V${HIGH - high}H${i + 1}`;
  }
  return { path: `${path}V${HIGH}Z`, width };
}
