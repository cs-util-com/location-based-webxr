/**
 * The alignment maturity floor and the first-mature-alignment pick moved to `utils/alignment-maturity.ts`: pure
 * functions with no store or slice, so they belong with the other pure
 * helpers. This re-export keeps the published
 * `gps-plus-slam-app-framework/state/alignment-maturity` path working.
 *
 * @see alignment-maturity.ts.md
 */
export * from '../utils/alignment-maturity.js';
