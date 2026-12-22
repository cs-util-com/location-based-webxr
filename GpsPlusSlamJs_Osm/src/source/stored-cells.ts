/**
 * How long a stored map cell counts as current, how much room the cells may
 * take, and the clean-up that keeps to it.
 *
 * @see stored-cells.ts.md
 */
import { getResolution, isValidCell } from "h3-js";

import { FETCH_RES } from "../spatial/resolutions.js";
import type { OsmBlobStore, StoredEntry } from "./osm-blob-store.js";

/**
 * A stored cell older than this is refreshed after it was served: 30 days, the
 * age at which the project's tile host refreshes a cell itself. Asking earlier would get
 * the same data back.
 */
export const STORED_CELL_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The room for stored cells: 500 MB, about 25 dense city cells of 20 MB or
 * several hundred in the country. A first value; browsers allow an origin
 * more, but the cells share that room with what the user made.
 */
export const STORED_CELLS_MAX_BYTES = 500_000_000;

/** Where every map cell's key starts; see `CachingSource.cacheKey`. */
const CELL_KEY_PREFIX = "osm/v";
/** A key as `CachingSource.cacheKey` writes it, whatever the version. */
const CELL_KEY = /^osm\/v\d+\/([0-9a-f]{15})$/;

export interface TrimStoredCellsOptions {
  /** The room for all map cells together. */
  readonly maxBytes: number;
  /** The cells that must stay. Asked again before every deletion. */
  readonly inUse: () => Iterable<string>;
}

/** What a clean-up deleted. */
export interface TrimReport {
  readonly removed: readonly string[];
  readonly freedBytes: number;
}

/** The map cell stored under `key`; undefined for anything else. */
function cellOfKey(key: string): string | undefined {
  const cell = CELL_KEY.exec(key)?.[1];
  if (cell === undefined || !isValidCell(cell)) return undefined;
  return getResolution(cell) === FETCH_RES ? cell : undefined;
}

/** The entries that are map cells for certain, oldest first. */
function mapCells(
  entries: readonly StoredEntry[],
): (StoredEntry & { readonly cell: string })[] {
  return entries
    .flatMap((entry) => {
      const cell = cellOfKey(entry.key);
      const usable =
        Number.isFinite(entry.modifiedAt) &&
        Number.isFinite(entry.bytes) &&
        entry.bytes >= 0;
      return cell === undefined || !usable ? [] : [{ ...entry, cell }];
    })
    .sort((a, b) => a.modifiedAt - b.modifiedAt);
}

/**
 * Deletes the oldest stored map cells until the rest fit into `maxBytes`.
 *
 * Only an entry whose key is a map cell's, letter by letter, is counted or
 * deleted. In doubt nothing is: a store that cannot tell sizes, a listing
 * that fails and an `inUse` that throws all end the clean-up. Never rejects.
 */
export async function trimStoredCells(
  store: OsmBlobStore,
  options: TrimStoredCellsOptions,
): Promise<TrimReport> {
  const removed: string[] = [];
  let freedBytes = 0;
  try {
    const cells = mapCells((await store.listEntries?.(CELL_KEY_PREFIX)) ?? []);
    let total = cells.reduce((sum, { bytes }) => sum + bytes, 0);
    for (const { key, cell, bytes } of cells) {
      // Written this way round, a limit that is no number deletes nothing.
      if (!(total > options.maxBytes)) break;
      if (new Set(options.inUse()).has(cell)) continue;
      await store.delete(key);
      removed.push(key);
      freedBytes += bytes;
      total -= bytes;
    }
  } catch {
    // The next visit tries again; until then the cells only take room.
  }
  return { removed, freedBytes };
}
