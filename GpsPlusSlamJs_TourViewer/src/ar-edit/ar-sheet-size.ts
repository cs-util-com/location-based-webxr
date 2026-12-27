/**
 * How high the AR editing sheet stands: the share of the screen it opens
 * at, how far its grip drags it, and when it goes.
 *
 * @see ar-sheet-size.ts.md
 */

/** The share of the visible height the sheet opens at. */
export const SHEET_SHARE = 0.66;

/** What a drag leaves: at least 30 % of the height always shows the
 *  scene, and a sheet let go under `dismiss` goes. */
export const SHEET_LIMITS = { min: 0.3, max: 0.7, dismiss: 0.2 } as const;

/** Where a sheet released at `share` rests; null: it goes. */
export function sheetRelease(share: number): number | null {
  if (!(share >= SHEET_LIMITS.dismiss)) return null;
  return Math.min(SHEET_LIMITS.max, Math.max(SHEET_LIMITS.min, share));
}
