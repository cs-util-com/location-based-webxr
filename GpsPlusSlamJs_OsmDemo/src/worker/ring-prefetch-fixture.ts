/**
 * The real ring and the real queue on a clock and a server the test plays:
 * shared by `ring-prefetch.test.ts` and `ring-prefetch.property.test.ts`.
 *
 * @see ring-prefetch-fixture.ts.md
 */

import { latLngToCell } from "h3-js";
import {
  fetchWorkingSet,
  SCORE_CHUNK_RES,
  toFetchTile,
  type LatLng,
  type OsmTileResult,
} from "osm-h3";

import { createRingCells, leaveBehind, type RingCells } from "./ring-cells.js";
import { createRingPrefetch, type RingPrefetch } from "./ring-prefetch.js";

export const HERE: LatLng = { lat: 50.0003, lng: 8.0004 };
export const FAR: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };

const tileOf = (position: LatLng): string =>
  toFetchTile(latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES));

/** Lets every promise already settled run its callbacks. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

export interface RingPrefetchHarness {
  readonly ring: RingCells;
  readonly prefetch: RingPrefetch;
  /** Every cell asked for, in order, repeats included. */
  readonly requested: readonly string[];
  /** Every cell whose fetch the queue aborted, in order. */
  readonly aborted: readonly string[];
  /** Centres the ring on a position and states its cells to the queue. */
  follow(position: LatLng): void;
  /** The first half of an update for a new place, before its own fetch. */
  leaveFor(position: LatLng): void;
  /** The cell being fetched; only call it while there is one. */
  inFlight(): string;
  /** Answers the request in flight, well or with an error; its cell. */
  answer(ok: boolean): Promise<string>;
  /** How often the page was told that the ring changed. */
  changed(): number;
  /** Timers not yet due. */
  waiting(): number;
  /** Requests not yet answered. */
  open(): number;
  setUpdating(value: boolean): void;
  /** Moves the clock and runs what came due. */
  pass(ms: number): Promise<void>;
  /** Follows HERE, fails the nearest cell and answers the other five. */
  settleWithOneFailure(): Promise<string>;
}

/**
 * A ring whose fetches the test answers, on a clock the test moves. With
 * `centreIndexed: false` the index never holds a centre cell, as while the
 * server refuses the user's own cell too.
 */
export function ringPrefetchHarness({
  centreIndexed = true,
}: { readonly centreIndexed?: boolean } = {}): RingPrefetchHarness {
  const ring = createRingCells();
  const requested: string[] = [];
  const aborted: string[] = [];
  const settle = new Map<
    string,
    { resolve: (result: OsmTileResult) => void; reject: (e: unknown) => void }
  >();
  const timers: { at: number; run: () => void }[] = [];
  let now = 0;
  let updating = false;
  let changed = 0;
  let open = 0;
  const indexed = (tile: string) =>
    centreIndexed && (tile === tileOf(HERE) || tile === tileOf(FAR));
  const prefetch = createRingPrefetch({
    fetchTile: (tile, signal) =>
      new Promise<OsmTileResult>((resolve, reject) => {
        requested.push(tile);
        signal.addEventListener("abort", () => aborted.push(tile));
        open += 1;
        settle.set(tile, { resolve, reject });
      }),
    ring,
    hasTile: indexed,
    changed: () => {
      changed += 1;
    },
    updating: () => updating,
    schedule: (run, ms) => {
      timers.push({ at: now + ms, run });
    },
  });
  const follow = (position: LatLng) => {
    prefetch.queue.replace(ring.follow(position, indexed));
  };
  const leaveFor = (position: LatLng) => {
    leaveBehind(position, prefetch.queue, ring, {
      hasTile: indexed,
      neighbourTilesFor: (at) => fetchWorkingSet(tileOf(at)),
    });
  };
  const inFlight = () => prefetch.queue.inFlight!;
  const answer = async (ok: boolean) => {
    const tile = inFlight();
    open -= 1;
    if (ok) {
      settle.get(tile)!.resolve({
        tile,
        features: [],
        fetchedAt: 0,
        sourceId: "fixture:test",
        schemaVersion: 1,
        skipped: [],
      });
    } else settle.get(tile)!.reject(new Error("HTTP 504"));
    await flush();
    return tile;
  };
  return {
    ring,
    prefetch,
    requested,
    aborted,
    follow,
    leaveFor,
    inFlight,
    answer,
    changed: () => changed,
    waiting: () => timers.length,
    open: () => open,
    setUpdating: (value: boolean) => {
      updating = value;
    },
    async pass(ms: number) {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      for (const timer of due) timers.splice(timers.indexOf(timer), 1);
      for (const timer of due) timer.run();
      await flush();
    },
    async settleWithOneFailure() {
      follow(HERE);
      const failed = await answer(false);
      for (let cell = 0; cell < 5; cell++) await answer(true);
      return failed;
    },
  };
}
