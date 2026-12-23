/**
 * Asking again for the map cell the user stands in.
 *
 * Why these tests matter: a cell the map servers refused used to stay missing
 * until the user moved, so a page opened during an overload showed no city for
 * good. The servers it falls back to are run by volunteers and a cell is tens
 * of megabytes, so asking again must keep its distance: growing waits, one
 * request at a time, and an end as soon as nobody needs the cell.
 *
 * @see own-cell-retry.ts.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOwnCellRetry } from "./own-cell-retry.js";

const S = 1000;

/** The retry with a server, an index and updates the test plays. */
function harness() {
  const asked: { cell: string; at: number; signal: AbortSignal }[] = [];
  const open: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  const index = new Set<string>();
  const start = Date.now();
  let updates = 0;
  const arrived = vi.fn();
  const retry = createOwnCellRetry({
    fetchTile: (cell, signal) => {
      asked.push({ cell, at: Date.now() - start, signal });
      return new Promise<void>((resolve, reject) => {
        open.push({ resolve, reject });
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    },
    hasTile: (cell) => index.has(cell),
    updating: () => updates > 0,
    arrived,
  });
  const begin = (cell: string) => {
    updates += 1;
    retry.follow(cell);
  };
  const end = () => {
    updates -= 1;
    if (updates === 0) retry.updatesDone();
  };
  return {
    asked,
    index,
    arrived,
    begin,
    end,
    /** An update that could not load the cell. */
    missed: (cell: string) => {
      begin(cell);
      end();
    },
    pass: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    refuse: async () => {
      open.at(-1)!.reject(new Error("refused"));
      await vi.advanceTimersByTimeAsync(0);
    },
    answer: async () => {
      open.at(-1)!.resolve();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a missing own cell", () => {
  // Why this test matters: this is the feature and its limit in one. The gaps
  // are counted from each refusal, so a slow refusal never shortens one.
  it("is asked for again after 30 s, then with doubling waits up to 5 minutes", async () => {
    const h = harness();
    h.missed("a");
    for (const wait of [30, 60, 120, 240, 300, 300]) {
      const before = h.asked.length;
      await h.pass(wait * S - 1);
      expect(h.asked).toHaveLength(before);
      await h.pass(1);
      expect(h.asked).toHaveLength(before + 1);
      await h.pass(7 * S);
      await h.refuse();
    }
    expect(h.arrived).not.toHaveBeenCalled();
  });

  // Why this test matters: a refusal under load can take minutes to come. A
  // timer that ran on meanwhile would stack requests on a struggling server.
  it("starts no second request while one is in flight, also over an update", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    expect(h.asked).toHaveLength(1);
    await h.pass(20 * 60 * S);
    h.missed("a");
    await h.pass(20 * 60 * S);
    expect(h.asked).toHaveLength(1);
    expect(h.asked[0]?.signal.aborted).toBe(false);
  });

  // Why this test matters: the page draws the cell only when it is told, and
  // once told nothing may ask for tens of megabytes again.
  it("tells the page once when it comes, and stops", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    await h.answer();
    expect(h.arrived).toHaveBeenCalledTimes(1);
    h.begin("a");
    h.index.add("a");
    h.end();
    await h.pass(60 * 60 * S);
    expect(h.asked).toHaveLength(1);
    expect(h.arrived).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: told in vain (the cache could not keep the cell),
  // the page and the worker must not send each other round without a wait.
  it("goes on waiting when the update after the arrival still lacks it", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    await h.answer();
    h.missed("a");
    expect(h.arrived).toHaveBeenCalledTimes(1);
    await h.pass(60 * S - 1);
    expect(h.asked).toHaveLength(1);
    await h.pass(1);
    expect(h.asked).toHaveLength(2);
  });

  // Why this test matters: a quest search loads cells into the index too. The
  // page's picture still lacks it then, and a download would be for nothing.
  it("is only reported, not fetched, when it came by another way meanwhile", async () => {
    const h = harness();
    h.missed("a");
    h.index.add("a");
    await h.pass(30 * S);
    expect(h.asked).toEqual([]);
    expect(h.arrived).toHaveBeenCalledTimes(1);
  });
});

describe("an update of the user's", () => {
  // Why this test matters: the update asks for the cell itself, so a wait that
  // ran on through it would ask again right after.
  it("starts the present wait anew and keeps its length", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    await h.refuse();
    await h.pass(50 * S);
    h.begin("a");
    await h.pass(100 * S);
    expect(h.asked).toHaveLength(1);
    h.end();
    await h.pass(60 * S - 1);
    expect(h.asked).toHaveLength(1);
    await h.pass(1);
    expect(h.asked).toHaveLength(2);
  });

  // Why this test matters: it joins the request in flight and brings the cell
  // itself; a word to the page would then cost a second, useless refresh.
  it("that took the cell in needs no word to the page", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    h.begin("a");
    await h.answer();
    expect(h.arrived).not.toHaveBeenCalled();
    h.index.add("a");
    h.end();
    expect(h.arrived).not.toHaveBeenCalled();
  });
});

describe("a request that outlives its purpose", () => {
  // Why this test matters: the quest search can bring the cell while the
  // request still runs. Its late answer would refresh a page that shows it.
  it("is ended when an update ends with the cell in the index", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    h.begin("a");
    h.index.add("a");
    h.end();
    expect(h.asked[0]?.signal.aborted).toBe(true);
    await h.answer();
    expect(h.arrived).not.toHaveBeenCalled();
  });

  // Why this test matters: an arrival for the place just left would be taken
  // for the new cell's, and the page would refresh for nothing.
  it("is forgotten when its cell came just before a move", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    h.begin("a");
    await h.answer();
    h.begin("b");
    h.end();
    h.end();
    expect(h.arrived).not.toHaveBeenCalled();
    await h.pass(30 * S);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a", "b"]);
  });
});

describe("a move to another cell", () => {
  // Why this test matters: the old place's download must not hold one of the
  // two slots the user's own fetch needs, nor may its waits go on.
  it("ends the old cell's wait and its request, and starts at 30 s again", async () => {
    const h = harness();
    h.missed("a");
    await h.pass(30 * S);
    await h.refuse();
    h.missed("b");
    await h.pass(30 * S);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a", "b"]);
    h.begin("c");
    expect(h.asked[1]?.signal.aborted).toBe(true);
    h.index.add("c");
    h.end();
    await h.pass(60 * 60 * S);
    expect(h.asked).toHaveLength(2);
    expect(h.arrived).not.toHaveBeenCalled();
  });
});
