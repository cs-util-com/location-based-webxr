/**
 * The position precision judgement moved to `utils/position-precision.ts`: pure
 * functions with no store or slice, so they belong with the other pure
 * helpers. This re-export keeps the published
 * `gps-plus-slam-app-framework/state/position-precision` path working.
 *
 * @see position-precision.ts.md
 */
export * from '../utils/position-precision.js';
