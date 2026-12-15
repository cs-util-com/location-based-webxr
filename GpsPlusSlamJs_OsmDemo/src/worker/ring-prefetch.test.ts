/**
 * The neighbour ring's background fetches, and the second chance of a cell
 * whose fetch failed.
 *
 * Why these tests matter: a public map server refuses requests under load,
 * and a refused neighbour cell used to stay empty ground until the user moved
 * to another cell. Asking again must not break what the queue promises: one
 * background request at a time, never while the user's own update runs, and
 * an end to the asking, because the servers are donated. Nor may it reopen
 * the ring's "ready", or an orbit would wait minutes for a server that is
 * down.
 *
 * @see ring-prefetch.ts.md
 */

import { describe, expect, it } from "vitest";
import { latLngToCell } from "h3-js";
import {
  SCORE_CHUNK_RES,
  toFetchTile,
  type LatLng,
  type OsmTileResult,
} from "osm-h3";

import { createRingCells } from "./ring-cells.js";
import { createRingPrefetch, RING_RETRY_PAUSES_MS } from "./ring-prefetch.js";

const HERE: LatLng = { lat: 50.0003, lng: 8.0004 };
const FAR: LatLng = { lat: HERE.lat + 0.5, lng: HERE.lng };

const tileOf = (position: LatLng): string =>
  toFetchTile(latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A ring whose fetches the test answers, on a clock the test moves. */
function harness() {
  const ring = createRingCells();
  const requested: string[] = [];
  const settle = new Map<
    string,
    { resolve: (result: OsmTileResult) => void; reject: (e: unknown) => void }
  >();
  const timers: { at: number; run: () => void }[] = [];
  let now = 0;
  let updating = false;
  let changed = 0;
  const indexed = (tile: string) =>
    tile === tileOf(HERE) || tile === tileOf(FAR);
  const prefetch = createRingPrefetch({
    fetchTile: (tile) =>
      new Promise<OsmTileResult>((resolve, reject) => {
        requested.push(tile);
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
  const inFlight = () => prefetch.queue.inFlight!;
  const answer = async (ok: boolean) => {
    const tile = inFlight();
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
    follow,
    inFlight,
    answer,
    changed: () => changed,
    waiting: () => timers.length,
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
    /** Fails the nearest cell and answers the other five. */
    async settleWithOneFailure() {
      follow(HERE);
      const failed = await answer(false);
      for (let cell = 0; cell < 5; cell++) await answer(true);
      return failed;
    },
  };
}

const [FIRST, SECOND, THIRD] = RING_RETRY_PAUSES_MS as [number, number, number];

describe("a neighbour cell dropped by a move and wanted again before it settled", () => {
  it("is fetched again without a word to the page", async () => {
    // Why this test matters: the queue neither aborts nor queues a cell that
    // is still in flight, so once its aborted fetch rejects nothing would
    // ask for it again and the ring would stay `loading` for good. Nothing
    // drawn changed, so the page must not be made to refresh for it.
    const h = harness();
    h.follow(HERE);
    const cell = h.inFlight();
    h.follow(FAR);
    h.follow(HERE);
    expect(h.inFlight()).toBe(cell);
    await h.answer(false);
    await h.pass(0);
    expect(h.changed()).toBe(0);
    for (let other = 0; other < 6; other++) await h.answer(true);
    expect(h.requested.filter((tile) => tile === cell)).toHaveLength(2);
    expect(h.ring.status()).toMatchObject({ held: 6, settled: true });
  });
});

describe("a neighbour cell whose fetch failed", () => {
  it("is asked for again without a move, and drawn when the second fetch brings it", async () => {
    const h = harness();
    const failed = await h.settleWithOneFailure();
    expect(h.requested).toHaveLength(6);
    const changedBefore = h.changed();

    await h.pass(FIRST - 1);
    expect(h.requested).toHaveLength(6);
    await h.pass(1);
    expect(h.requested.slice(6)).toEqual([failed]);

    await h.answer(true);
    expect(h.ring.holds(failed)).toBe(true);
    expect(h.ring.status()).toMatchObject({ held: 6, failed: 0 });
    expect(h.changed()).toBe(changedBefore + 1);
  });

  it("is given up after three more tries, each after a longer pause", async () => {
    const h = harness();
    const failed = await h.settleWithOneFailure();
    const changedBefore = h.changed();
    for (const pause of [FIRST, SECOND, THIRD]) {
      const before = h.requested.length;
      await h.pass(pause - 1);
      expect(h.requested).toHaveLength(before);
      await h.pass(1);
      expect(h.requested.slice(before)).toEqual([failed]);
      await h.answer(false);
    }
    expect(FIRST).toBeLessThan(SECOND);
    expect(SECOND).toBeLessThan(THIRD);
    expect(RING_RETRY_PAUSES_MS).toHaveLength(3);
    expect(h.waiting()).toBe(0);
    await h.pass(10 * THIRD);
    expect(h.requested.filter((tile) => tile === failed)).toHaveLength(4);
    // A failure the page already knows of is no news to it.
    expect(h.changed()).toBe(changedBefore);
  });

  it("leaves the ring settled while it waits and while it is fetched again", async () => {
    // Why this test matters: `data-ring` and the orbit wait on `settled`.
    const h = harness();
    await h.settleWithOneFailure();
    expect(h.ring.status().settled).toBe(true);
    await h.pass(FIRST);
    expect(h.prefetch.queue.inFlight).toBeDefined();
    expect(h.ring.status()).toMatchObject({
      settled: true,
      held: 5,
      failed: 1,
    });
  });

  it("waits behind the cells never asked for, one request at a time", async () => {
    const h = harness();
    h.follow(HERE);
    const failed = await h.answer(false);
    const second = h.inFlight();
    await h.pass(FIRST);
    expect(h.inFlight()).toBe(second);
    expect(h.requested).toHaveLength(2);
    for (let cell = 0; cell < 5; cell++) await h.answer(true);
    expect(h.requested).toHaveLength(7);
    expect(h.inFlight()).toBe(failed);
  });

  it("is not fetched while the user's own update runs, but after it", async () => {
    const h = harness();
    const failed = await h.settleWithOneFailure();
    h.setUpdating(true);
    await h.pass(FIRST);
    expect(h.requested).toHaveLength(6);
    h.setUpdating(false);
    h.prefetch.updatesDone();
    expect(h.requested.slice(6)).toEqual([failed]);
  });

  it("stays left behind after a move, and starts afresh when the user comes back", async () => {
    const h = harness();
    const failed = await h.settleWithOneFailure();
    h.follow(FAR);
    for (let cell = 0; cell < 6; cell++) await h.answer(true);
    await h.pass(FIRST / 2);
    expect(h.requested).toHaveLength(12);

    h.follow(HERE);
    expect(h.inFlight()).toBe(failed);
    await h.answer(false);
    for (let cell = 0; cell < 5; cell++) await h.answer(true);
    const before = h.requested.length;
    // The first visit's timer fires now and must do nothing: this failure is
    // only half its pause old.
    await h.pass(FIRST / 2);
    expect(h.requested).toHaveLength(before);
    await h.pass(FIRST / 2);
    expect(h.requested.slice(before)).toEqual([failed]);
  });
});
