/**
 * Why these tests matter: this is the only code in the package that deletes
 * without being asked for a certain tile, and an app may keep things in the
 * same store that nobody can download again. So most tests here are about
 * what must SURVIVE. Deleting too little costs disk space; deleting too much
 * costs somebody's data.
 *
 * @see stored-cells.ts.md
 */
import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { cellToParent, gridDisk, latLngToCell } from "h3-js";

import { FETCH_RES } from "../spatial/resolutions.js";
import type { OsmBlobStore, StoredEntry } from "./osm-blob-store.js";
import {
  STORED_CELL_MAX_AGE_MS,
  STORED_CELLS_MAX_BYTES,
  trimStoredCells,
} from "./stored-cells.js";

const CENTRE = latLngToCell(50.9413, 6.9583, FETCH_RES);
const CELLS = gridDisk(CENTRE, 2);
const cellAt = (index: number): string => {
  const cell = CELLS[index];
  if (cell === undefined) throw new Error("no such cell");
  return cell;
};
const key = (index: number, version = 3) => `osm/v${version}/${cellAt(index)}`;

/** A store that lists ALL its entries, also those outside the prefix. */
function storeOf(initial: readonly StoredEntry[]) {
  const held = new Map(initial.map((entry) => [entry.key, entry]));
  const store = {
    held,
    get: () => Promise.resolve(undefined),
    put: () => Promise.resolve(),
    keys: () => Promise.resolve([...held.keys()]),
    listEntries: vi.fn((_prefix: string) => Promise.resolve([...initial])),
    delete: vi.fn((name: string) => {
      held.delete(name);
      return Promise.resolve();
    }),
  };
  return store satisfies OsmBlobStore;
}

const entry = (
  name: string,
  bytes: number,
  modifiedAt: number,
): StoredEntry => ({ key: name, bytes, modifiedAt });

const nothingInUse = (): string[] => [];

describe("which cells go", () => {
  it("deletes the oldest first and stops at the limit", async () => {
    const store = storeOf([
      entry(key(0), 10, 300),
      entry(key(1), 10, 100),
      entry(key(2), 10, 200),
    ]);
    const report = await trimStoredCells(store, {
      maxBytes: 20,
      inUse: nothingInUse,
    });
    expect(report).toEqual({ removed: [key(1)], freedBytes: 10 });
    expect([...store.held.keys()]).toEqual([key(0), key(2)]);
  });

  it("deletes nothing at the limit exactly", async () => {
    const store = storeOf([entry(key(0), 10, 1), entry(key(1), 10, 2)]);
    await trimStoredCells(store, { maxBytes: 20, inUse: nothingInUse });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("never deletes a cell in use, even when that leaves too much", async () => {
    const store = storeOf([entry(key(0), 10, 1), entry(key(1), 10, 2)]);
    const report = await trimStoredCells(store, {
      maxBytes: 0,
      inUse: () => [cellAt(0)],
    });
    expect(report.removed).toEqual([key(1)]);
    expect([...store.held.keys()]).toEqual([key(0)]);
  });

  it("asks again before every deletion what is in use", async () => {
    // The user walks on while the deletions run: a cell drawn meanwhile stays.
    const store = storeOf([entry(key(0), 10, 1), entry(key(1), 10, 2)]);
    const report = await trimStoredCells(store, {
      maxBytes: 0,
      inUse: () => (store.held.has(key(0)) ? [] : [cellAt(1)]),
    });
    expect(report.removed).toEqual([key(0)]);
  });

  it("deletes the cells of an older layout too", async () => {
    // Nothing reads them any more, so they are the best ones to go.
    const store = storeOf([entry(key(0, 2), 10, 1), entry(key(0), 10, 2)]);
    const report = await trimStoredCells(store, {
      maxBytes: 10,
      inUse: nothingInUse,
    });
    expect(report.removed).toEqual([key(0, 2)]);
  });
});

/** Names that are not a stored map cell, each for its own reason. */
const FOREIGN: readonly (readonly [string, string])[] = [
  ["the rule table", "rules/v1/table.csv"],
  ["a height tile", "https://tiles.example/terrarium/13/4242/2788.png"],
  ["a recording", "recordings/2026-12-01.zip"],
  ["a tour", "tour/my-tour.json"],
  ["a bare cell id", cellAt(3)],
  ["a name after the cell", `osm/v3/${cellAt(3)}/notes`],
  ["a name before the prefix", `backup/osm/v3/${cellAt(3)}`],
  ["a half-written cell", `osm/v3/${cellAt(3)}.crswap`],
  ["no version", `osm/${cellAt(3)}`],
  ["a version that is no number", `osm/vX/${cellAt(3)}`],
  ["something else under the prefix", "osm/v3/index"],
  ["15 hex digits that are no cell", "osm/v3/871fa199affff00"],
  ["a cell of another size", `osm/v3/${cellToParent(cellAt(3), 6)}`],
  ["a cell in capitals", `osm/v3/${cellAt(3).toUpperCase()}`],
  ["a line break after the cell", `osm/v3/${cellAt(3)}\n`],
];

describe("what is never deleted", () => {
  it.each(FOREIGN)("%s", async (_label, name) => {
    // The oldest and biggest entry by far, and no room for anything.
    const store = storeOf([entry(name, 10 ** 12, 0), entry(key(0), 10, 1)]);
    const report = await trimStoredCells(store, {
      maxBytes: 0,
      inUse: nothingInUse,
    });
    expect(report.removed).toEqual([key(0)]);
    expect([...store.held.keys()]).toEqual([name]);
  });

  it("does not count foreign entries against the map's limit", async () => {
    const store = storeOf([
      entry("recordings/a.zip", 10 ** 12, 0),
      entry(key(0), 10, 1),
    ]);
    await trimStoredCells(store, { maxBytes: 10, inUse: nothingInUse });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it.each([
    ["size", entry(key(0), Number.NaN, 1)],
    ["negative size", entry(key(0), -1, 1)],
    ["time", entry(key(0), 10, Number.NaN)],
  ])("a cell without a usable %s", async (_label, odd) => {
    const store = storeOf([odd]);
    await trimStoredCells(store, { maxBytes: 0, inUse: nothingInUse });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("anything at all, for any mix of entries", async () => {
    const cells = fc.uniqueArray(fc.nat({ max: CELLS.length - 1 }), {
      maxLength: 8,
    });
    await fc.assert(
      fc.asyncProperty(
        cells,
        fc.array(fc.tuple(fc.nat(50), fc.nat(50)), {
          minLength: 8,
          maxLength: 8,
        }),
        fc.nat(200),
        fc.uniqueArray(fc.nat({ max: CELLS.length - 1 }), { maxLength: 4 }),
        fc.subarray(FOREIGN.map(([, name]) => name)),
        async (indexes, sizes, maxBytes, used, foreign) => {
          const own = indexes.map((index, i) =>
            entry(key(index), sizes[i]?.[0] ?? 0, sizes[i]?.[1] ?? 0),
          );
          const store = storeOf([
            ...foreign.map((name) => entry(name, 1000, 0)),
            ...own,
          ]);
          const inUse = used.map(cellAt);
          const report = await trimStoredCells(store, {
            maxBytes,
            inUse: () => inUse,
          });

          for (const name of foreign) expect(store.held.has(name)).toBe(true);
          for (const index of used) {
            expect(report.removed).not.toContain(key(index));
          }
          const left = own.filter(({ key: k }) => store.held.has(k));
          const leftBytes = left.reduce((sum, e) => sum + e.bytes, 0);
          const spare = left.filter(
            ({ key: k }) => !inUse.some((cell) => k.endsWith(cell)),
          );
          // Under the limit, or nothing left that may go.
          expect(leftBytes <= maxBytes || spare.length === 0).toBe(true);
          // Nothing kept is older than something deleted, unless in use.
          const newestGone = Math.max(
            -1,
            ...own
              .filter(({ key: k }) => !store.held.has(k))
              .map((e) => e.modifiedAt),
          );
          for (const e of spare) {
            expect(e.modifiedAt).toBeGreaterThanOrEqual(newestGone);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("in doubt, nothing", () => {
  it("deletes nothing in a store that cannot tell sizes", async () => {
    const { listEntries: _none, ...store } = storeOf([entry(key(0), 10, 1)]);
    const report = await trimStoredCells(store, {
      maxBytes: 0,
      inUse: nothingInUse,
    });
    expect(report.removed).toEqual([]);
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("deletes nothing when the listing fails", async () => {
    const store = storeOf([entry(key(0), 10, 1)]);
    store.listEntries.mockRejectedValue(new Error("refused"));
    await expect(
      trimStoredCells(store, { maxBytes: 0, inUse: nothingInUse }),
    ).resolves.toEqual({ removed: [], freedBytes: 0 });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("deletes nothing when nobody can say what is in use", async () => {
    const store = storeOf([entry(key(0), 10, 1)]);
    await trimStoredCells(store, {
      maxBytes: 0,
      inUse: () => {
        throw new Error("no view");
      },
    });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("deletes nothing for a limit that is no number", async () => {
    const store = storeOf([entry(key(0), 10, 1)]);
    await trimStoredCells(store, { maxBytes: Number.NaN, inUse: nothingInUse });
    expect(store.delete).not.toHaveBeenCalled();
  });

  it("stops at a deletion that fails and reports what went before", async () => {
    const store = storeOf([entry(key(0), 10, 1), entry(key(1), 10, 2)]);
    store.delete
      .mockImplementationOnce(() => Promise.resolve())
      .mockRejectedValueOnce(new Error("locked"));
    await expect(
      trimStoredCells(store, { maxBytes: 0, inUse: nothingInUse }),
    ).resolves.toEqual({ removed: [key(0)], freedBytes: 10 });
  });
});

// Why these tests matter: a browser store hides a deletion that failed (another
// tab has the file open), so the clean-up counts room that it did not get. That
// is accepted only as long as the room stays bounded and is made up for later.
describe("a store that hides a failed deletion", () => {
  /** Lists what it holds; a deletion of a `locked` key changes nothing. */
  function lockingStore(entries: readonly StoredEntry[], locked: Set<string>) {
    const store = storeOf(entries);
    store.listEntries.mockImplementation(() =>
      Promise.resolve([...store.held.values()]),
    );
    store.delete.mockImplementation((name) => {
      if (!locked.has(name)) store.held.delete(name);
      return Promise.resolve();
    });
    return store;
  }
  const three = [0, 1, 2].map((index) => entry(key(index), 10, index));
  const cleanUp = (store: OsmBlobStore) =>
    trimStoredCells(store, { maxBytes: 10, inUse: nothingInUse });

  it("counts too much once, and the next clean-up frees the rest", async () => {
    const locked = new Set([key(0)]);
    const store = lockingStore(three, locked);
    expect((await cleanUp(store)).freedBytes).toBe(20);
    expect([...store.held.keys()]).toEqual([key(0), key(2)]);
    locked.clear();
    await cleanUp(store);
    expect([...store.held.keys()]).toEqual([key(2)]);
  });

  it("stays above the limit by no more than the cells it cannot delete", async () => {
    const store = lockingStore(three, new Set([key(0)]));
    for (let visit = 3; visit < 10; visit++) {
      await cleanUp(store);
      const total = store.held.size * 10;
      expect(total).toBeLessThanOrEqual(10 + 10);
      store.held.set(key(visit), entry(key(visit), 10, visit));
    }
  });
});

it("the two limits are the documented ones", () => {
  expect(STORED_CELL_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000);
  expect(STORED_CELLS_MAX_BYTES).toBe(500_000_000);
});
