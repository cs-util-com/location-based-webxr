/**
 * What the page has downloaded, as far as the browser tells it: for the perf
 * log's `world` section.
 *
 * @see world-cost.ts.md
 */

export interface Downloads {
  /** Over the line, headers included; 0 for a file from the cache. */
  readonly bytes: number;
  /** The files whose size can be read. */
  readonly files: number;
  /** The files of other servers that do not let their size be read. */
  readonly unread: number;
}

/**
 * Sums resource entries. A server that sends no `Timing-Allow-Origin` hides
 * all three sizes as 0; a file from the cache hides only the transfer.
 */
export function readDownloads(entries: readonly PerformanceEntry[]): Downloads {
  let bytes = 0;
  let files = 0;
  let unread = 0;
  for (const entry of entries) {
    const { transferSize = 0, decodedBodySize = 0 } =
      entry as Partial<PerformanceResourceTiming>;
    if (transferSize === 0 && decodedBodySize === 0) {
      unread += 1;
      continue;
    }
    bytes += transferSize;
    files += 1;
  }
  return { bytes, files, unread };
}
