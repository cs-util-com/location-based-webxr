/**
 * Starts the download of the user's own map cell before anyone can use it.
 *
 * WHY. Every start waits for the rule sheet, a second or two, because nothing
 * can be scored without it. The cell the scoring needs next takes longer and
 * depends on the place alone, so both are asked for at once.
 *
 * @see early-cell.ts.md
 */

import type { OsmDataSource, OsmTileResult } from "osm-h3";

/**
 * Asks `source` for `cell` now. The returned source hands that request to the
 * first caller who wants the cell and passes everything else on.
 *
 * `taken` is told when that happens, and whether the request still runs.
 */
export function startEarlyCell(
  source: OsmDataSource,
  cell: string,
  taken: (running: boolean) => void,
): OsmDataSource {
  const stop = new AbortController();
  let running = true;
  let early: Promise<OsmTileResult> | undefined = source.fetchTile(cell, {
    signal: stop.signal,
  });
  const ended = (): void => {
    running = false;
  };
  // Also keeps a refusal that comes before the caller from being unhandled.
  early.then(ended, ended);

  return {
    attribution: source.attribution,
    sourceId: source.sourceId,
    fetchTile(tile, options) {
      if (early === undefined || tile !== cell) {
        return source.fetchTile(tile, options);
      }
      const held = early;
      early = undefined;
      taken(running);
      if (!running) return held.then(withoutWait);
      const signal = options?.signal;
      const giveUp = (): void => stop.abort(signal?.reason);
      if (signal?.aborted === true) giveUp();
      else signal?.addEventListener("abort", giveUp, { once: true });
      return held;
    },
  };
}

/** The caller sums these times as its own wait, and it waited for none. */
function withoutWait(result: OsmTileResult): OsmTileResult {
  if (result.timings === undefined) return result;
  const { servedBy, attempts } = result.timings;
  return {
    ...result,
    timings: {
      servedBy,
      attempts,
      slotWaitMs: 0,
      transportMs: 0,
      decodeMs: 0,
      parseMs: 0,
    },
  };
}
