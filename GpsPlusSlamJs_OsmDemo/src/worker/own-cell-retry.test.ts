/**
 * Asking again for the map cells the user's place needs.
 *
 * Why these tests matter: without this a cell the map servers refused stays
 * missing for as long as the user stays in place, so a page opened during an
 * overload shows no city. The servers it falls back to are run by volunteers
 * and a cell is tens of megabytes, so asking again must keep its distance:
 * growing waits, one request at a time, and an end as soon as nobody needs
 * the cell.
 *
 * @see own-cell-retry.ts.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOwnCellRetry } from "./own-cell-retry.js";

const S = 1000;

/**
 * The retry with a server, an index and updates the test plays. Its waits are
 * the shortest ones unless `random` says otherwise.
 */
function harness(random: () => number = () => 0) {
  const asked: { cell: string; signal: AbortSignal }[] = [];
  const open: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  const index = new Set<string>();
  let updates = 0;
  const arrived = vi.fn();
  const retry = createOwnCellRetry({
    fetchTile: (cell, signal) => {
      asked.push({ cell, signal });
      return new Promise<void>((resolve, reject) => {
        open.push({ resolve, reject });
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    },
    hasTile: (cell) => index.has(cell),
    updating: () => updates > 0,
    arrived,
    random,
  });
  /** An update starts at a place that needs these cells, its own first. */
  const begin = (...cells: string[]) => {
    updates += 1;
    retry.follow(cells);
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
    /** The running update says which cells it could not load. */
    report: (...cells: string[]) => retry.missed(cells),
    /** An update that brought nothing and reported nothing. */
    missed: (...cells: string[]) => {
      begin(...cells);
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

describe("a missing neighbour cell the scoring needs", () => {
  /** An update near the border: it has its own cell "a" and lacks "n". */
  function nearTheBorder() {
    const h = harness();
    h.index.add("a");
    h.begin("a", "n");
    h.report("n");
    h.end();
    return h;
  }

  // Why this test matters: near a cell border a part of the city and of its
  // scores comes from the next cell. With the data saver on nothing else asks
  // for that one, so once refused it would stay missing.
  it("is asked for again with the same growing waits, and told when it comes", async () => {
    const h = nearTheBorder();
    for (const wait of [30, 60, 120, 240, 300, 300]) {
      const before = h.asked.length;
      await h.pass(wait * S - 1);
      expect(h.asked).toHaveLength(before);
      await h.pass(1);
      expect(h.asked.slice(before).map(({ cell }) => cell)).toEqual(["n"]);
      if (h.asked.length < 6) await h.refuse();
    }
    await h.answer();
    expect(h.arrived).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: the data saver is on to keep downloads small. A
  // neighbour no update asked for, or one the place no longer needs, must
  // cost nothing.
  it("is asked for only when an update reported it, and only while the place needs it", async () => {
    const h = harness();
    h.index.add("a");
    h.missed("a", "n");
    await h.pass(60 * 60 * S);
    expect(h.asked).toEqual([]);

    h.begin("a", "n");
    h.report("n");
    h.end();
    h.missed("a");
    await h.pass(60 * 60 * S);
    expect(h.asked).toEqual([]);
  });

  // Why this test matters: a refresh scores a small circle first and wider
  // ones after it, and only the wide ones reach over the border. A small one
  // that forgot the neighbour would throw a running download away.
  it("is not forgotten by an update that did not reach it", async () => {
    const h = nearTheBorder();
    await h.pass(30 * S);
    h.begin("a", "n");
    h.report();
    h.end();
    expect(h.asked[0]?.signal.aborted).toBe(false);
    await h.refuse();
    // Nothing came, so the waits go on growing.
    await h.pass(60 * S - 1);
    expect(h.asked).toHaveLength(1);
    await h.pass(1);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["n", "n"]);
  });

  // Why this test matters: a report of the place just left can still come in
  // after the move, and its cells are no longer anybody's.
  it("is not taken from a report about cells the place does not need", async () => {
    const h = harness();
    h.index.add("a");
    h.begin("a");
    h.report("far");
    h.end();
    await h.pass(60 * 60 * S);
    expect(h.asked).toEqual([]);
  });

  // Why this test matters: two missing cells must neither double the requests
  // open at once nor lengthen the wait for the user's own.
  it("follows the user's own cell in the same turn, one request at a time", async () => {
    const h = harness();
    h.begin("a", "n");
    h.report("a", "n");
    h.end();
    await h.pass(30 * S);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a"]);
    await h.refuse();
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a", "n"]);
    await h.refuse();
    await h.pass(60 * S);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a", "n", "a"]);
    // The own cell came: drawn at once, not after the neighbour's download.
    await h.answer();
    expect(h.arrived).toHaveBeenCalledTimes(1);
    expect(h.asked).toHaveLength(3);
  });

  // Why this test matters: an update that ran meanwhile has just asked for
  // the neighbour itself, so its turn must wait like any other.
  it("loses its turn when an update ran during the own cell's request", async () => {
    const h = harness();
    h.begin("a", "n");
    h.report("a", "n");
    h.end();
    await h.pass(30 * S);
    h.begin("a", "n");
    h.report("a", "n");
    h.end();
    await h.refuse();
    expect(h.asked).toHaveLength(1);
    await h.pass(60 * S - 1);
    expect(h.asked).toHaveLength(1);
    await h.pass(1);
    expect(h.asked).toHaveLength(2);
  });

  // Why this test matters: servers that just sent one cell answer again, and
  // the next cell's first wait is 30 s, not the minutes the last one reached.
  it("starts at the first wait once the own cell came", async () => {
    const h = harness();
    h.missed("a", "n");
    await h.pass(30 * S);
    await h.refuse();
    await h.pass(60 * S);
    await h.answer();
    h.begin("a", "n");
    h.index.add("a");
    h.report("n");
    h.end();
    await h.pass(30 * S - 1);
    expect(h.asked).toHaveLength(2);
    await h.pass(1);
    expect(h.asked.map(({ cell }) => cell)).toEqual(["a", "a", "n"]);
  });

  // Why this test matters: a user who crosses the border stands in the cell
  // that is on its way. Ending its request would start the download anew.
  it("keeps its running request when the user walks into it", async () => {
    const h = nearTheBorder();
    await h.pass(30 * S);
    h.missed("n", "a");
    expect(h.asked[0]?.signal.aborted).toBe(false);
    await h.answer();
    expect(h.arrived).toHaveBeenCalledTimes(1);
  });
});

describe("the random part of a wait", () => {
  // Why this test matters: a server that refuses many phones at one moment
  // would get all of them back at one moment. The random part only ever adds,
  // since 30 s is the least the servers are given.
  it("adds up to a fifth on top of each wait, drawn anew each time", async () => {
    const draws = [0.5, 1, 0, 0.25];
    const h = harness(() => draws.shift()!);
    h.missed("a");
    for (const wait of [33, 72, 120, 252]) {
      const before = h.asked.length;
      await h.pass(wait * S - 1);
      expect(h.asked).toHaveLength(before);
      await h.pass(1);
      expect(h.asked).toHaveLength(before + 1);
      if (draws.length > 0) await h.refuse();
    }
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
