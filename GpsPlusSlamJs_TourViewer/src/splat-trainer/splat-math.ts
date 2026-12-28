/**
 * The rounding of the numbers a saved splat file carries.
 *
 * @see splat-math.ts.md
 */

/** `value` to two decimals: a centimetre of a length in metres, a hundredth
 *  of a direction. Never -0, which JSON writes as 0. */
export const toHundredth = (value: number): number =>
  Math.round(value * 100) / 100 + 0;
