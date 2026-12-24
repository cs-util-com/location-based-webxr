/**
 * Whether three components can be computed with: the guard in front of a
 * position, a centroid or a colour that a tracking glitch or bad recorded
 * data may have broken.
 *
 * @see finite-triple.ts.md
 */

/**
 * True when the first three components are finite numbers. A missing or a too
 * short `v` is not; this never throws.
 */
export function isFiniteTriple(
  v: ArrayLike<number> | null | undefined
): boolean {
  return (
    !!v &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  );
}
