/**
 * How much of the sky a place between houses sees, and what its light loses
 * by that: the arithmetic of the contact shade, in TypeScript and as the same
 * text for the shaders.
 *
 * @see contact-light.ts.md
 */

/**
 * The numbers both twins are built from.
 */
export const CONTACT_LIGHT = Object.freeze({
  /** Directions looked in, and the distances along each, metres. */
  directions: 12,
  firstM: 1.2,
  growth: 1.8,
  steps: 6,
  /** A wall looks at the ground this far before it, metres. */
  outM: 2,
  /**
   * A wall hides half of the sky from the ground before it. That half is no
   * loss for the wall itself, so its share is raised by this.
   */
  wallGain: 1.5,
  /** The sky light left where no sky is seen at all. */
  floor: 0.24,
  /** The part of the loss that the sun's own light takes too. */
  direct: 0.4,
  /** The line where a wall meets the ground: how deep, how high, metres. */
  line: 0.34,
  lineM: 0.8,
});

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/** The distances along one direction, metres. */
export function contactReachesM(): number[] {
  const { firstM, growth, steps } = CONTACT_LIGHT;
  return Array.from({ length: steps }, (_, k) => firstM * growth ** k);
}

/**
 * The share of the sky level ground sees, 0 to 1, by the steepest slope
 * (rise over distance) toward what stands in each direction.
 */
export function skyShare(slopes: readonly number[]): number {
  if (slopes.length === 0) return 1;
  const seen = slopes.map((slope) => 1 / (1 + Math.max(0, slope) ** 2));
  return seen.reduce((sum, share) => sum + share, 0) / slopes.length;
}

/**
 * The share of the sky left at `highM` over the ground, where the ground sees
 * `open` of it and the houses around are `tallM` high: all of it above them.
 */
export function shareAtHeight(
  open: number,
  tallM: number,
  highM: number,
): number {
  const rise = smooth(highM / (1.15 * tallM + 1));
  return open + (1 - open) * rise;
}

/** What is left of the sky's light where `share` of the sky is seen. */
export function contactDark(share: number): number {
  const { floor } = CONTACT_LIGHT;
  return floor + (1 - floor) * clamp01(share);
}

/** How dark the line at the foot of a wall is, 1 for not at all. */
export function footLine(highM: number): number {
  const { line, lineM } = CONTACT_LIGHT;
  return 1 - line * Math.exp(-Math.max(0, highM) / lineM);
}

/** A number as GLSL writes a float. */
const f = (x: number): string =>
  Number.isInteger(x) ? x.toFixed(1) : String(x);

/** The functions above for a shader, under the same names. */
export const CONTACT_LIGHT_GLSL = `
float shareAtHeight( float open, float tallM, float highM ) {
  return mix( open, 1.0, smoothstep( 0.0, 1.0, highM / ( 1.15 * tallM + 1.0 ) ) );
}
float contactDark( float share ) {
  return mix( ${f(CONTACT_LIGHT.floor)}, 1.0, clamp( share, 0.0, 1.0 ) );
}
float footLine( float highM ) {
  return 1.0 - ${f(CONTACT_LIGHT.line)} * exp( -max( 0.0, highM ) / ${f(CONTACT_LIGHT.lineM)} );
}`;
