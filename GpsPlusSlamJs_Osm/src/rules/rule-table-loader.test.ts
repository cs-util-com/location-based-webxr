/**
 * Rule-table loader tests.
 *
 * Why these tests matter:
 * The published sheet is the truth, and whoever edits a cell and reloads must
 * see the effect. So every load asks the sheet, a valid table is used however
 * much it changed, and what the parser had to leave out is named in a warning.
 *
 * The other thing pinned here is that loading NEVER throws. An app with a stale
 * table still works; an app with no table has no affordance data at all, and the
 * snapshot is always present.
 *
 * @see rule-table-loader.ts.md
 */

import { describe, it, expect, vi } from "vitest";
import {
  loadRuleTable,
  snapshotRuleTable,
  RULE_TABLE_CSV_URL,
  DEFAULT_FETCH_TIMEOUT_MS,
} from "./rule-table-loader.js";
import { ruleValue } from "./rule-table.js";
import { MemoryBlobStore } from "../source/memory-blob-store.js";

/** A small but structurally real sheet. */
function sheet(overrides: Record<string, [number, number]> = {}) {
  const base: Record<string, [number, number]> = {
    surface_sand: [5, 5],
    natural_beach: [8, 7],
    building_house: [0, 0],
    landuse_grass: [10, 9],
    ...overrides,
  };
  return [
    "id,Key,Value,battleArea,walkable",
    ...Object.entries(base).map(
      ([id, [battle, walk]]) =>
        `${id},${id.split("_")[0]},${id.split("_").slice(1).join("_")},${battle},${walk}`,
    ),
  ].join("\n");
}

const ok = (body: string) => Promise.resolve(new Response(body));

/** One load that gets this answer, with everything it warned of. */
async function load(
  body: string | Error,
  options: { store?: MemoryBlobStore; now?: number } = {},
) {
  const warnings: string[] = [];
  const loaded = await loadRuleTable({
    fetchImpl: () => (body instanceof Error ? Promise.reject(body) : ok(body)),
    now: () => options.now ?? 0,
    onWarn: (message) => warnings.push(message),
    ...(options.store === undefined ? {} : { store: options.store }),
  });
  return { ...loaded, warnings };
}

describe("the checked-in snapshot is always usable", () => {
  const table = snapshotRuleTable();

  it("parses, and carries the real sheet's shape", () => {
    // 468 SCORING rules, not the 721 quoted throughout this project's docs.
    // The sheet has 721 rows with ids, of which 253 carry a Key, a Value and a
    // Description (not shipped in the snapshot) but NO scores — documentation,
    // not rules. Pinned because the
    // discrepancy otherwise looks like a parser bug.
    expect(Object.keys(table.rules).length).toBe(468);
    expect(
      table.skipped.filter((s2) => s2.reason.includes("documented")).length,
    ).toBe(253);
    expect(table.categories).toEqual(
      expect.arrayContaining([
        "battleArea",
        "spawnPoint",
        "treasureReward",
        "restingArea",
        "questGiver",
        "walkable",
      ]),
    );
  });

  it("reproduces the values the C# reference pins", () => {
    // Why this test matters: the reference's tests are a ready-made oracle with
    // exact expected products, which makes the port verifiable. Only rows count
    // that the sheet still has as the reference has them: a row that was tuned
    // since says nothing about the port.
    expect(ruleValue(table, "landuse_grass", "battleArea")).toBe(10);
    expect(ruleValue(table, "building_house", "battleArea")).toBe(0);
    expect(ruleValue(table, "surface_sand", "walkable")).toBe(5);
    expect(ruleValue(table, "natural_beach", "walkable")).toBe(7);
    expect(ruleValue(table, "landuse_farmland", "battleArea")).toBe(0.8);
  });

  // Why this test matters: the live sheet has 8 id-less rows (spacers and a
  // pasted block of usage statistics); the snapshot generator drops them so
  // they never ship. The parser still counts any it meets: rule-table.test.ts.
  it("ships none of the live sheet's id-less rows", () => {
    expect(table.skipped.filter((s) => s.id === "(empty)")).toHaveLength(0);
  });

  it("is stored as raw CSV, so every test using it exercises the parser", () => {
    // A pre-parsed snapshot would let a parser regression hide behind
    // pre-digested data.
    expect(table.source).toBe("snapshot");
  });
});

describe("tier 1 — the live fetch", () => {
  it("uses the published sheet URL and returns the live table", async () => {
    const fetchImpl = vi.fn().mockImplementation(() => ok(sheet()));
    const loaded = await loadRuleTable({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onWarn: () => {},
    });

    expect(fetchImpl.mock.calls[0]![0]).toBe(RULE_TABLE_CSV_URL);
    expect(loaded.tier).toBe("live");
    expect(ruleValue(loaded.table, "surface_sand", "walkable")).toBe(5);
  });

  it("writes what it fetched to the cache", async () => {
    const store = new MemoryBlobStore();
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      onWarn: () => {},
    });
    expect((await store.keys()).length).toBe(1);
  });
});

describe("every load asks the sheet", () => {
  // Changed on purpose: a stored table younger than 100 minutes used to be
  // served without asking. An edit followed by a reload then showed the old
  // map with nothing to say why. The stored table is now only the fallback.
  it("shows an edit on the very next load", async () => {
    const store = new MemoryBlobStore();
    await load(sheet(), { store, now: 1_000_000 });
    const second = await load(sheet({ surface_sand: [5, 6] }), {
      store,
      now: 1_000_000,
    });
    expect(second.tier).toBe("live");
    expect(ruleValue(second.table, "surface_sand", "walkable")).toBe(6);
  });

  it("does not let the browser answer from its own cache", async () => {
    // The sheet is served with `max-age=300`, so a plain fetch would hide an
    // edit for five minutes.
    const fetchImpl = vi.fn().mockImplementation(() => ok(sheet()));
    await loadRuleTable({ fetchImpl: fetchImpl as never, onWarn: () => {} });
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ cache: "no-cache" });
  });

  it("falls back to the last stored table, however old, when the fetch fails", async () => {
    // A table someone chose beats the shipped default, and OSM tuning moves on
    // a scale of months, so stale is genuinely fine here.
    const store = new MemoryBlobStore();
    await load(sheet({ surface_sand: [5, 6] }), { store, now: 0 });
    const loaded = await load(new Error("offline"), { store, now: 1e12 });

    expect(loaded.tier).toBe("cache");
    expect(ruleValue(loaded.table, "surface_sand", "walkable")).toBe(6);
    expect(loaded.degradedBecause).toMatch(/live fetch failed/);
  });
});

describe("tier 3 — the snapshot, and loading NEVER throws", () => {
  it.each([
    ["a network error", () => Promise.reject(new Error("offline"))],
    [
      "an HTTP error",
      () => Promise.resolve(new Response("nope", { status: 500 })),
    ],
    ["an HTML login page", () => ok("<html><body>Sign in</body></html>")],
    ["an empty body", () => ok("")],
    ["a truncated quoted field", () => ok('id,Key,walkable\nx,"unterminated')],
  ])("degrades to the snapshot on %s", async (_label, impl) => {
    const warn = vi.fn();
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(impl) as never,
      onWarn: warn,
    });

    expect(loaded.tier).toBe("snapshot");
    // Still a WORKING table — the oracle values are present.
    expect(ruleValue(loaded.table, "surface_sand", "walkable")).toBe(5);
    expect(warn).toHaveBeenCalled();
  });

  it("works with no fetch implementation at all", async () => {
    // Node without a global fetch, or a consumer deliberately running offline.
    const loaded = await loadRuleTable({
      fetchImpl: undefined,
      url: "about:invalid",
      onWarn: () => {},
      fetchOverrideForTest: undefined,
    } as never);
    expect(loaded.table.categories.length).toBeGreaterThan(0);
  });

  it("survives a corrupt cache entry by going to the network", async () => {
    const store = new MemoryBlobStore();
    await store.put("rules/v1/table.csv", "{not json");
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      onWarn: () => {},
    });
    expect(loaded.tier).toBe("live");
  });

  it("survives a store that refuses writes", async () => {
    const readOnly = {
      get: () => Promise.resolve(undefined),
      put: () => Promise.reject(new Error("read-only")),
      delete: () => Promise.resolve(),
      keys: () => Promise.resolve([]),
    };
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store: readOnly,
      onWarn: () => {},
    });
    expect(loaded.tier).toBe("live");
  });
});

describe("a valid table is used, however much it changed", () => {
  // Changed on purpose: a table that lost a category, or in which more than a
  // third of the rules changed, used to be refused. It was then never stored,
  // so every later load compared with the same old table and refused it again:
  // a large edit could never arrive. It is now used and the change is named.
  const rewritten = sheet({
    surface_sand: [99, 99],
    natural_beach: [98, 98],
    building_house: [97, 97],
  });
  const withoutWalkable = [
    "id,Key,Value,battleArea",
    "surface_sand,surface,sand,5",
    "natural_beach,natural,beach,8",
    "building_house,building,house,0",
    "landuse_grass,landuse,grass,10",
  ].join("\n");
  const stored = async () => {
    const store = new MemoryBlobStore();
    await load(sheet(), { store });
    return store;
  };

  it("uses a table in which most rules changed, and warns once", async () => {
    const store = await stored();
    const loaded = await load(rewritten, { store });
    expect(loaded.tier).toBe("live");
    expect(loaded.degradedBecause).toBeUndefined();
    expect(ruleValue(loaded.table, "surface_sand", "walkable")).toBe(99);
    expect(loaded.warnings).toEqual([
      expect.stringContaining("3 of 4 rules changed"),
    ]);
    // Stored as well, so it is the fallback and the comparison from now on.
    expect((await load(rewritten, { store })).warnings).toEqual([]);
    const offline = await load(new Error("offline"), { store });
    expect(ruleValue(offline.table, "surface_sand", "walkable")).toBe(99);
  });

  it("counts removed rules as changed", async () => {
    const gutted = sheet().split("\n").slice(0, 2).join("\n");
    const loaded = await load(gutted, { store: await stored() });
    expect(Object.keys(loaded.table.rules)).toEqual(["surface_sand"]);
    expect(loaded.warnings).toEqual([
      expect.stringContaining("3 of 4 rules changed"),
    ]);
  });

  it("uses a table that lost a category, and names the category", async () => {
    const loaded = await load(withoutWalkable, { store: await stored() });
    expect(loaded.tier).toBe("live");
    expect(loaded.table.categories).toEqual(["battleArea"]);
    expect(loaded.warnings.join()).toMatch(/no longer has.*walkable/);
  });

  it("names a lost category on a first load too, against the shipped copy", async () => {
    // An app that scores on it gets the identity from now on, which looks like
    // unmapped ground.
    const loaded = await load(withoutWalkable);
    expect(loaded.tier).toBe("live");
    expect(loaded.warnings.join()).toMatch(/no longer has.*walkable/);
  });

  it("says nothing about how far the sheet moved on from the shipped copy", async () => {
    // Months after a release that is ordinary, and it would be said each time.
    const loaded = await load(rewritten);
    expect(loaded.warnings.join()).not.toMatch(/rules changed/);
  });

  it("says nothing about an ordinary edit or new rules", async () => {
    const store = await stored();
    const tuned = { surface_sand: [5, 6] as [number, number] };
    expect((await load(sheet(tuned), { store })).warnings).toEqual([]);
    const grown = sheet({ ...tuned, leisure_park: [7, 8] });
    expect((await load(grown, { store })).warnings).toEqual([]);
  });
});

describe("the live fetch is BOUNDED — it sits on the app's cold-start path", () => {
  /**
   * Why these tests matter, and why the bound is not a nicety.
   *
   * This fetch is awaited inside the demo worker's `init`, which the main
   * thread awaits before it constructs anything - so until it settles the user
   * sees an empty map. Until
   * 2026-09-21 it was spelled `await fetchImpl(url)` with no signal and no
   * deadline, so a `docs.google.com` that accepted the connection and then went
   * quiet stalled the whole application for however long the OS happened to
   * wait. That is the same defect class the Overpass transport deadline fixed
   * on 2026-09-20, in a place nobody had looked.
   *
   * Degrading is close to free here and blocking is not, which is what makes
   * the trade one-sided: the tiers below this one are a stored table and a
   * checked-in snapshot, the sheet is tuning data that moves on a scale of
   * months, and `degradedBecause` says so out loud.
   */
  it("gives up on a fetch that never settles, and degrades instead of hanging", async () => {
    // The whole point: a promise that never resolves must not become an app
    // that never starts.
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              // Faithful to real fetch: the reason IS the DOMException the
              // timeout raised, and the loader must treat it like any other
              // failed fetch.
              const reason = init.signal?.reason;
              reject(
                reason instanceof Error ? reason : new Error(String(reason)),
              );
            });
          }),
      ) as never,
      timeoutMs: 20,
      onWarn: () => {},
    });

    expect(loaded.tier).toBe("snapshot");
    expect(loaded.degradedBecause).toMatch(/live fetch failed/);
  });

  it("passes a signal the caller can see, so the request is actually cancelled", async () => {
    // A deadline that only stops WAITING leaves the socket open; this pins that
    // the abort reaches `fetch` itself.
    const seen: (AbortSignal | null | undefined)[] = [];
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            seen.push(init?.signal);
            init?.signal?.addEventListener("abort", () => {
              // Faithful to real fetch: the reason IS the DOMException the
              // timeout raised, and the loader must treat it like any other
              // failed fetch.
              const reason = init.signal?.reason;
              reject(
                reason instanceof Error ? reason : new Error(String(reason)),
              );
            });
          }),
      ) as never,
      timeoutMs: 20,
      onWarn: () => {},
    });

    expect(seen).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(true);
  });

  it("applies the default deadline when the caller names none", async () => {
    // The default is what actually protects the app, since no caller in this
    // workspace passes `timeoutMs` - so it is the branch worth pinning, not the
    // explicit one. A signal at all is the observable proof: its expiry is
    // 8 s away and a unit test must not wait for it.
    const seen: (AbortSignal | null | undefined)[] = [];
    await loadRuleTable({
      fetchImpl: vi
        .fn()
        .mockImplementation((_url: string, init?: RequestInit) => {
          seen.push(init?.signal);
          return ok(sheet());
        }) as never,
      onWarn: () => {},
    });

    expect(seen[0]).toBeInstanceOf(AbortSignal);
    expect(DEFAULT_FETCH_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it("lets a caller opt out with an explicit undefined, and then sends no signal", async () => {
    // The escape hatch, pinned so it cannot silently become "0 ms".
    const seen: (AbortSignal | null | undefined)[] = [];
    await loadRuleTable({
      fetchImpl: vi
        .fn()
        .mockImplementation((_url: string, init?: RequestInit) => {
          seen.push(init?.signal);
          return ok(sheet());
        }) as never,
      timeoutMs: undefined,
      onWarn: () => {},
    });

    expect(seen[0]).toBeUndefined();
  });

  it("does not disturb a fetch that answers in time", async () => {
    // The bound must be invisible on the happy path, or it is a regression of
    // its own.
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      timeoutMs: 10_000,
      onWarn: () => {},
    });

    expect(loaded.tier).toBe("live");
  });
});

describe("cells the parser could not read reach the app", () => {
  // Why these tests matter: whoever edits the sheet sees the app, not the parse
  // result. A dropped value has to show up where every other problem of the
  // table does, whichever tier the table came from.
  const withTypos = sheet()
    .replace("surface,sand,5,5", "surface,sand,5,50%")
    .replace("natural,beach,8,7", 'natural,beach,"1.000,5",7');

  it("warns once with row, column and text, and still uses the table", async () => {
    const onWarn = vi.fn();
    const { table, tier } = await loadRuleTable({
      fetchImpl: () => ok(withTypos),
      onWarn,
    });
    expect(tier).toBe("live");
    expect(table.refusedCells).toHaveLength(2);
    const said = onWarn.mock.calls.map(([message]) => String(message));
    const about = said.filter((message) => message.includes("could not read"));
    expect(about).toHaveLength(1);
    expect(about[0]).toContain('surface_sand/walkable "50%"');
    expect(about[0]).toContain('natural_beach/battleArea "1.000,5"');
  });

  it("warns for a table from the cache as well", async () => {
    const store = new MemoryBlobStore();
    await load(withTypos, { store });
    const { tier, warnings } = await load(new Error("offline"), { store });
    expect(tier).toBe("cache");
    expect(warnings.join()).toContain('surface_sand/walkable "50%"');
  });

  it("names the first five of many, and how many there are", async () => {
    const rows = Array.from({ length: 9 }, (_, i) => `k_${i},k,${i},1,x${i}`);
    const onWarn = vi.fn();
    await loadRuleTable({
      fetchImpl: () => ok([sheet(), ...rows].join("\n")),
      onWarn,
    });
    const message = onWarn.mock.calls.map(([one]) => String(one)).join("\n");
    expect(message).toContain("could not read 9 cell(s)");
    expect(message).toContain('k_4/walkable "x4"');
    expect(message).not.toContain("k_5/walkable");
  });

  it("finds no such cell in the checked-in table", () => {
    expect(snapshotRuleTable().refusedCells).toEqual([]);
  });
});

describe("rows and columns the parser left out reach the console", () => {
  // Why these tests matter: a dropped row looks like "no rule here". Only what
  // someone may have meant as a rule is named, not the hundreds of rows that
  // merely document a tag.
  it("names a duplicate id and a row of the wrong width", async () => {
    const { warnings } = await load(
      [sheet(), "surface_sand,surface,sand,1,2", "k_short,k"].join("\n"),
    );
    const about = warnings.filter((one) => one.includes("left out"));
    expect(about).toHaveLength(1);
    expect(about[0]).toMatch(/surface_sand.*rows 2 and 6/);
    expect(about[0]).toContain("line 7");
  });

  it("says nothing about rows that document a tag or separate blocks", async () => {
    const { warnings, table } = await load(
      [sheet(), "k_doc,k,doc,,", ",,,,"].join("\n"),
    );
    expect(table.skipped).toHaveLength(2);
    expect(warnings.join()).not.toContain("left out");
  });
});
