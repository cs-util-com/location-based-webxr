/**
 * The neighbour ring: the six res-7 fetch cells around the loaded one, held
 * for drawing beside the pipeline's index. `ring=off` builds none.
 *
 * OUTSIDE THE INDEX, on purpose. The index only ever grows (it has no way to
 * drop a tile), and the ring must let go of the cells a move leaves behind,
 * or a walk would hold every cell it ever passed. Scoring and regions stay
 * the index's; the ring adds geometry only: buildings, roads, ground and
 * paint, and the woods' features.
 *
 * NEVER A SECOND FETCH. The ring is filled by the background prefetch queue,
 * which already pulls these six cells through the caching source after the
 * centre's visible work; the worker hands each prefetched tile here instead
 * of dropping it.
 *
 * @see ring-cells.ts.md
 */

import {
  mergeTiles,
  type LatLng,
  type OsmFeature,
  type OsmTileResult,
  type featureKey,
} from "osm-h3";

import { cellUnder, nearestFirst, ringFlower } from "./cell-order.js";

/** A feature's key, as the index and `mergeTiles` file it. */
type FeatureKey = ReturnType<typeof featureKey>;

/** Where the ring stands, for the page: its pane, its redraws, the perf log. */
export interface RingStatus {
  /** Ring cells it wants: the six minus those the index already holds. */
  readonly wanted: number;
  /** Wanted cells whose data it holds. */
  readonly held: number;
  /** Wanted cells whose fetch failed at this centre. */
  readonly failed: number;
  /** Every wanted cell is held or failed. */
  readonly settled: boolean;
  /** The held data's {@link RingCells.version}: moves only with what is drawn. */
  readonly version: number;
}

export interface RingCells {
  /**
   * Re-centres on the cell `position` lies in. Returns the ring cells still
   * to fetch, nearest first: wanted, neither held nor failed; a failed cell
   * due for another try comes after them. Never the centre, which is the
   * user's own update's to fetch. Releases held cells that left the ring or
   * that the index now holds.
   */
  follow(position: LatLng, indexed: (tile: string) => boolean): string[];
  /** Holds a fetched tile if its cell is still wanted. True when held. */
  accept(result: OsmTileResult): boolean;
  /** Notes a failed fetch of a wanted cell. True when noted. */
  fail(tile: string): boolean;
  /**
   * Makes a failed cell due again, so `follow` lists it. It stays failed
   * until its data is there. True when it is still wanted and not held.
   */
  retry(tile: string): boolean;
  holds(tile: string): boolean;
  /** A ring cell it wants and does not hold. */
  wants(tile: string): boolean;
  /** The held cells, nearest first. */
  tiles(): string[];
  /** A held cell's data as it was fetched. */
  resultOf(tile: string): OsmTileResult | undefined;
  /** A held cell's generation (2 and up, never reused), else undefined. */
  generationOf(tile: string): number | undefined;
  /** The held cells' features, merged across cells. */
  features(): ReadonlyMap<FeatureKey, OsmFeature>;
  /** Moves whenever the held data changes. */
  readonly version: number;
  /** The position last followed. */
  readonly position: LatLng | undefined;
  /** Moves whenever the ring centres on another cell. */
  readonly visit: number;
  status(): RingStatus;
}

export function createRingCells(): RingCells {
  let centre: string | undefined;
  let wanted: string[] = [];
  const held = new Map<
    string,
    { readonly result: OsmTileResult; readonly generation: number }
  >();
  const failed = new Set<string>();
  /** Failed cells to ask for again. */
  const due = new Set<string>();
  let version = 0;
  let followed: LatLng | undefined;
  let visit = 0;
  // 1 is the index's generation for every tile it holds.
  let nextGeneration = 2;
  let merged:
    | {
        readonly version: number;
        readonly features: ReadonlyMap<FeatureKey, OsmFeature>;
      }
    | undefined;

  const heldInOrder = (): string[] => wanted.filter((tile) => held.has(tile));

  return {
    follow(position, indexed) {
      followed = position;
      const here = cellUnder(position);
      if (here !== centre) {
        centre = here;
        visit += 1;
        failed.clear();
        due.clear();
      }
      wanted = nearestFirst(
        ringFlower(position).filter((tile) => tile !== here && !indexed(tile)),
        position,
      );
      const keep = new Set(wanted);
      for (const tile of [...held.keys()]) {
        if (!keep.has(tile)) {
          held.delete(tile);
          version += 1;
        }
      }
      return [
        ...wanted.filter((tile) => !held.has(tile) && !failed.has(tile)),
        ...wanted.filter((tile) => due.has(tile)),
      ];
    },

    accept(result) {
      if (!wanted.includes(result.tile) || held.has(result.tile)) return false;
      held.set(result.tile, { result, generation: nextGeneration });
      nextGeneration += 1;
      failed.delete(result.tile);
      due.delete(result.tile);
      version += 1;
      return true;
    },

    fail(tile) {
      due.delete(tile);
      if (!wanted.includes(tile) || held.has(tile) || failed.has(tile)) {
        return false;
      }
      failed.add(tile);
      return true;
    },

    retry(tile) {
      if (!wanted.includes(tile) || !failed.has(tile)) return false;
      due.add(tile);
      return true;
    },

    holds: (tile) => held.has(tile),
    wants: (tile) => wanted.includes(tile) && !held.has(tile),
    tiles: heldInOrder,
    resultOf: (tile) => held.get(tile)?.result,
    generationOf: (tile) => held.get(tile)?.generation,

    features() {
      if (merged?.version !== version) {
        const results = heldInOrder().map((tile) => held.get(tile)!.result);
        merged = { version, features: mergeTiles(results).features };
      }
      return merged.features;
    },

    get version() {
      return version;
    },

    get position() {
      return followed;
    },

    get visit() {
      return visit;
    },

    status() {
      const failedWanted = wanted.filter((tile) => failed.has(tile)).length;
      return {
        wanted: wanted.length,
        held: held.size,
        failed: failedWanted,
        settled: held.size + failedWanted === wanted.length,
        version,
      };
    },
  };
}

/**
 * Whether no neighbour of the user's place is due any more: each is held, or
 * its fetch failed. What is built once for all cells waits for this
 * (`city-builder.ts`), so a server that never answers must end in a failure,
 * which the tile source's own time limits see to.
 *
 * True without a ring, and with the data saver, where most neighbours are
 * never asked for.
 */
export function noNeighbourDue(
  ring: RingCells | undefined,
  skipNeighbours: boolean,
): boolean {
  return skipNeighbours || ring?.status().settled !== false;
}

/**
 * The prefetch queue's fetch with the ring on: the warmed tile is also
 * KEPT, so the ring is drawn from the one fetch the prefetch makes anyway.
 * `changed` runs when the ring took a cell in or noted it failed.
 *
 * AN ABORT IS NOT THE END OF A WANTED CELL. A cache read may ignore the
 * abort, and a tap back can want the cell again while it is still in
 * flight; the queue then neither aborts nor re-queues it. So data that
 * arrives after an abort is still taken (`accept` refuses a cell the ring
 * no longer wants), and an aborted rejection of a cell still wanted is
 * `dropped`: nothing else would ask for it again. Only a failure that was
 * not an abort marks the cell failed, and `refused` runs for each such
 * failure of a wanted cell. `ring-prefetch.ts` answers both.
 */
export function ringPrefetchFetch(
  fetchTile: (tile: string, signal: AbortSignal) => Promise<OsmTileResult>,
  ring: RingCells,
  told: {
    readonly changed: () => void;
    readonly refused: (tile: string) => void;
    readonly dropped: (tile: string) => void;
  },
): (tile: string, signal: AbortSignal) => Promise<void> {
  return (tile, signal) =>
    fetchTile(tile, signal).then(
      (result) => {
        if (ring.accept(result)) told.changed();
      },
      (error: unknown) => {
        if (signal.aborted) {
          if (ring.wants(tile)) told.dropped(tile);
        } else {
          if (ring.fail(tile)) told.changed();
          if (ring.wants(tile)) told.refused(tile);
        }
        throw error;
      },
    );
}

/**
 * Drops the background requests a move leaves behind, before the user's own
 * fetch starts; `prefetch.retain` starts nothing.
 *
 * THE RING MOVES FIRST. An aborted request settles while the user's fetch
 * runs. Asked then, a ring still on the old centre would want the cell and
 * the page would refresh once more for a scene that did not change.
 */
export function leaveBehind(
  position: LatLng,
  prefetch: { retain(tiles: readonly string[]): void },
  ring: RingCells | undefined,
  index: {
    hasTile(tile: string): boolean;
    neighbourTilesFor(position: LatLng): readonly string[];
  },
): void {
  ring?.follow(position, (tile) => index.hasTile(tile));
  prefetch.retain(index.neighbourTilesFor(position));
}

/**
 * What the background prefetch fetches once the visible work is done.
 *
 * WITH THE RING: the same six cells, nearest first, minus those the ring
 * holds or saw fail; following the new centre releases the cells a move left
 * behind. With `skipNeighbours` (the data saver) nothing: without a ring the
 * neighbours would only warm the cache, which is still their whole download.
 * The update itself fetches one the scoring near the border needs.
 *
 * NEVER THE USER'S OWN CELL. The update has just asked for it, so one still
 * missing was refused; asking again is `own-cell-retry.ts`'s, after a wait.
 */
export function prefetchList(
  position: LatLng,
  ring: RingCells | undefined,
  index: {
    hasTile(tile: string): boolean;
    neighbourTilesFor(position: LatLng): readonly string[];
  },
  skipNeighbours: boolean,
): readonly string[] {
  if (skipNeighbours) return [];
  if (ring !== undefined) {
    return ring.follow(position, (tile) => index.hasTile(tile));
  }
  const own = cellUnder(position);
  return index.neighbourTilesFor(position).filter((cell) => cell !== own);
}

/**
 * The fetch tiles the drawing covers: the index's and the ring's. The mesh
 * build and the forest window both take their extent from it.
 */
export function drawnTiles(
  loadedTiles: readonly string[],
  ring: RingCells | undefined,
): readonly string[] {
  return ring === undefined ? loadedTiles : [...loadedTiles, ...ring.tiles()];
}

/** What the worker's index offers the drawing side. */
interface IndexView {
  loadedTileCount(): number;
  hasTile(tile: string): boolean;
  features(): ReadonlyMap<FeatureKey, OsmFeature>;
}

/**
 * What the mesh build and the forest tiles read: the index, plus the ring
 * when there is one. Without a ring (`ring=off`) it is the index alone. A
 * feature both hold is the index's.
 */
export function ringAwareWorld(
  index: IndexView,
  ring: RingCells | undefined,
): {
  /** Moves whenever either side's data does; both only ever count up. */
  featuresVersion(): number;
  features(): Iterable<OsmFeature>;
  /** 1 for an index tile, the ring's generation for a ring tile. */
  generationOf(tile: string): number | undefined;
} {
  return {
    featuresVersion: () =>
      index.loadedTileCount() + (ring === undefined ? 0 : ring.version),
    features() {
      const own = index.features();
      if (ring === undefined || ring.tiles().length === 0) return own.values();
      const extra = [...ring.features()]
        .filter(([key]) => !own.has(key))
        .map(([, feature]) => feature);
      return [...own.values(), ...extra];
    },
    generationOf: (tile) =>
      index.hasTile(tile) ? 1 : ring?.generationOf(tile),
  };
}
