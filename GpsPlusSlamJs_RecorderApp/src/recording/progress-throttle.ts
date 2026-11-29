/**
 * One throttle for zip build progress: a build reports once per file, and
 * each report becomes a store dispatch and a re-render. This lets at most
 * one report per interval through, and always the final one (the last
 * file), so a count never stops short of the total.
 *
 * @see progress-throttle.ts.md
 */

import type { ZipExportProgress } from 'gps-plus-slam-app-framework/storage/zip-export';

/** At most one progress report per this many ms (the last file always). */
export const PROGRESS_INTERVAL_MS = 200;

export function throttleProgress(
  report: (progress: ZipExportProgress) => void,
  options: { now?: () => number; intervalMs?: number } = {}
): (progress: ZipExportProgress) => void {
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? PROGRESS_INTERVAL_MS;
  let lastReportAt = -Infinity;
  return (progress) => {
    const last = progress.filesDone >= progress.filesTotal;
    const t = now();
    if (!last && t - lastReportAt < interval) return;
    lastReportAt = t;
    report(progress);
  };
}
