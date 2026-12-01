/**
 * The free storage a page can still use, from `navigator.storage.estimate()`.
 *
 * @see free-storage.ts.md
 */

/**
 * `quota - usage` (never below 0), or null when the browser gives no usable
 * estimate (either number missing or not finite). This is the page's own
 * share of the disk, which is what its writes can use, not the disk's free
 * space; callers warn on it and never block on it, and treat null as
 * "nothing known", so silence is the failure.
 */
export function freeStorageBytes(
  estimate: StorageEstimate | undefined
): number | null {
  const quota = estimate?.quota;
  const usage = estimate?.usage;
  if (
    typeof quota !== 'number' ||
    typeof usage !== 'number' ||
    !Number.isFinite(quota) ||
    !Number.isFinite(usage)
  ) {
    return null;
  }
  return Math.max(0, quota - usage);
}
