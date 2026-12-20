/**
 * Why these tests matter: the library never asks again for a tile that
 * failed once, so one lost request on a phone left a coarse tile, its
 * ground kilometres too low, standing in for the rest of the visit. These
 * pin when the failed tiles are asked for again, that a source which stays
 * down is asked ever more rarely, and that the view does not count as
 * clean before the new requests are even made.
 */
import { describe, expect, it } from "vitest";

import { RELIEF_RETRY, createReliefRetry } from "./globe-relief-retry.js";

function fakeTiles() {
  const listeners = new Set<(event: { tile?: unknown }) => void>();
  const removed: unknown[] = [];
  const events: string[] = [];
  return {
    frameCount: 1,
    removed,
    events,
    dispatchEvent: ({ type }: { type: string }) => {
      events.push(type);
    },
    lruCache: {
      remove: (tile: unknown) => {
        removed.push(tile);
        return true;
      },
    },
    addEventListener: (_: string, l: (event: { tile?: unknown }) => void) => {
      listeners.add(l);
    },
    removeEventListener: (
      _: string,
      l: (event: { tile?: unknown }) => void,
    ) => {
      listeners.delete(l);
    },
    fail: () => {
      const tile = { internal: { loadingState: -1 } };
      for (const l of listeners) l({ tile });
      return tile;
    },
  };
}

describe("createReliefRetry", () => {
  // Why: the first wait is short enough to heal a lost request, and nothing
  // is taken out while nothing failed.
  it("asks again for failed tiles after the first wait", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    retry.step(0, true);
    expect(retry.clean()).toBe(true);
    const tile = tiles.fail();
    expect(retry.clean()).toBe(false);
    retry.step(1000, true);
    retry.step(1000 + RELIEF_RETRY.firstMs - 1, true);
    expect(tiles.removed).toEqual([]);
    retry.step(1000 + RELIEF_RETRY.firstMs, true);
    expect(tiles.removed).toEqual([tile]);
  });

  // Why: a tile set rests while the camera does (the library's
  // update-on-change plugin), so without a wake-up the tiles taken out were
  // never asked for again in a still view: the very view a person waits at.
  it("wakes a resting tile set once the tiles are taken out", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    tiles.fail();
    retry.step(0, true);
    expect(tiles.events).toEqual([]);
    retry.step(RELIEF_RETRY.firstMs, true);
    expect(tiles.events).toEqual(["needs-update"]);
  });

  // Why: the cache may have dropped a failed tile during the wait and the
  // view asked for it again; taking it out then would abort a good load.
  it("leaves a tile alone that is loading again", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    const tile = tiles.fail();
    retry.step(0, true);
    tile.internal.loadingState = 2;
    retry.step(RELIEF_RETRY.firstMs, true);
    expect(tiles.removed).toEqual([]);
  });

  // Why: between taking the tiles out and their next update nothing is queued
  // yet; counting that frame as clean would hand the relief its pixels
  // with the tiles still missing.
  it("is clean again only once an update has asked for the tiles", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    tiles.fail();
    retry.step(0, true);
    retry.step(RELIEF_RETRY.firstMs, true);
    expect(tiles.removed).toHaveLength(1);
    expect(retry.clean()).toBe(false);
    tiles.frameCount++;
    expect(retry.clean()).toBe(true);
  });

  // Why: a source that is down must not be asked every two seconds for as
  // long as the page is open; one good round starts the waits afresh.
  it("doubles the wait each failed round up to its limit, and starts again after a good one", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    const waits: number[] = [];
    let now = 0;
    const failedRound = () => {
      tiles.fail();
      const before = tiles.removed.length;
      const start = now;
      retry.step(now, false);
      while (tiles.removed.length === before) retry.step((now += 500), false);
      tiles.frameCount++;
      waits.push(now - start);
    };
    for (let i = 0; i < 7; i++) failedRound();
    expect(waits).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    retry.step(now, true);
    waits.length = 0;
    failedRound();
    expect(waits).toEqual([2000]);
  });

  // Why: a page that takes the globe away must not keep the tiles' listener.
  it("stops listening when disposed", () => {
    const tiles = fakeTiles();
    const retry = createReliefRetry(tiles);
    retry.dispose();
    tiles.fail();
    expect(retry.clean()).toBe(true);
  });
});
