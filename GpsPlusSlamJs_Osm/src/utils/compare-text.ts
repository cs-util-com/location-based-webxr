/**
 * One order for texts, the same on every device.
 *
 * @see compare-text.ts.md
 */

/** For `sort`: by code unit, and 0 for equal texts. Never by language. */
export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
