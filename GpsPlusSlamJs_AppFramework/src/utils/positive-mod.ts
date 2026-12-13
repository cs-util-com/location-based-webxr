/**
 * The package's one positive modulo: `v` reduced into [0, m).
 *
 * WHY IT IS SHARED. JavaScript's `%` keeps the dividend's sign; every
 * periodic lattice and slot rule in the framework wraps through this one.
 * A pure one-liner may exist once per package (shared-helper rule); this is
 * the framework's.
 *
 * @see positive-mod.ts.md
 */

/** `v` reduced into [0, m); `m` must be positive and finite. */
export function positiveMod(v: number, m: number): number {
  return ((v % m) + m) % m;
}
