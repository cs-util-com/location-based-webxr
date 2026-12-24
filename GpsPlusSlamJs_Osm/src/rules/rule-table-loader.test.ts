/**
 * Rule-table loader tests.
 *
 * Why these tests matter:
 * The design chose a runtime fetch from a publicly-editable Google Sheet as
 * the shipped default, accepting the risk because the live-tuning loop is the
 * point. That decision makes the drift guard load-bearing rather than
 * nice-to-have: the three-tier fallback bounds only the BROKEN failure (a sheet
 * that will not parse degrades to the snapshot), and says nothing about a
 * plausible-but-wrong edit — which is the likelier accident and has no diff, no
 * review and no rollback behind it.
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
  checkDrift,
  RULE_TABLE_CSV_URL,
  DEFAULT_TTL_MS,
  DEFAULT_MAX_RULE_DRIFT,
  DEFAULT_FETCH_TIMEOUT_MS,
} from "./rule-table-loader.js";
import { parseRuleTable, ruleValue } from "./rule-table.js";
import { MemoryBlobStore } from "../source/memory-blob-store.js";

const META = { source: "test", fetchedAt: 0 };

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

  it("reproduces every value the C# reference pins", () => {
    // The whole reason the multiplicative model was kept over a bounded
    // redesign: the reference's tests are a ready-made oracle with exact
    // expected products, which makes the port verifiable.
    expect(ruleValue(table, "landuse_grass", "battleArea")).toBe(10);
    expect(ruleValue(table, "building_house", "battleArea")).toBe(0);
    expect(ruleValue(table, "surface_sand", "walkable")).toBe(5);
    expect(ruleValue(table, "natural_beach", "walkable")).toBe(7);
    expect(ruleValue(table, "landuse_farmland", "battleArea")).toBe(0.8);
    expect(ruleValue(table, "wheelchair_yes", "battleArea")).toBe(4);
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

describe("tier 2 — the cache short-circuits the network", () => {
  it("does NOT fetch when a cached table is still fresh", async () => {
    // The TTL matches the C# reference's 100 minutes. Without this the sheet
    // would be fetched on every start-up of every app — a third-party service
    // load we have no right to generate.
    const store = new MemoryBlobStore();
    const fetchImpl = vi.fn().mockImplementation(() => ok(sheet()));
    const opts = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      store,
      onWarn: () => {},
    };

    await loadRuleTable({ ...opts, now: () => 1_000_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const second = await loadRuleTable({ ...opts, now: () => 1_000_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1); // still one
    expect(second.tier).toBe("cache");
  });

  it("DOES refetch once the cache is older than the TTL", async () => {
    const store = new MemoryBlobStore();
    const fetchImpl = vi.fn().mockImplementation(() => ok(sheet()));
    const opts = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      store,
      onWarn: () => {},
    };

    await loadRuleTable({ ...opts, now: () => 0 });
    await loadRuleTable({ ...opts, now: () => DEFAULT_TTL_MS + 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("falls back to a STALE cache when the fetch fails", async () => {
    // A table someone chose beats the shipped default, and OSM tuning moves on
    // a scale of months, so stale is genuinely fine here.
    const store = new MemoryBlobStore();
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      now: () => 0,
      onWarn: () => {},
    });

    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")) as never,
      store,
      now: () => DEFAULT_TTL_MS * 10,
      onWarn: () => {},
    });

    expect(loaded.tier).toBe("cache");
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

describe("the drift guard — the only thing between a bad sheet edit and every app", () => {
  const previous = parseRuleTable(sheet(), META);

  const withoutWalkable = [
    "id,Key,Value,battleArea",
    "surface_sand,surface,sand,5",
    "natural_beach,natural,beach,8",
    "building_house,building,house,0",
    "landuse_grass,landuse,grass,10",
  ].join("\n");

  it("REJECTS a table that lost a category, when there is a cache to fall back to", async () => {
    // Unambiguously wrong: some app is scoring on that category and would
    // silently start getting the identity for everything, which reads as "this
    // whole area is unmapped" rather than as a broken config.
    const store = new MemoryBlobStore();
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      now: () => 0,
      onWarn: () => {},
    });

    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(withoutWalkable)) as never,
      store,
      now: () => DEFAULT_TTL_MS + 1,
      onWarn: () => {},
    });

    expect(loaded.tier).toBe("cache");
    expect(loaded.degradedBecause).toMatch(/categories disappeared/);
  });

  it("ACCEPTS it on a FIRST run, but says so — the snapshot is not a baseline", async () => {
    // The pinning failure this avoids, and it is worse than the bad edit the
    // guard is for. Drift is comparative: it needs a baseline of comparable age.
    // Against the shipped snapshot it measures elapsed time, so months after a
    // release a first run (which by definition has no cache) would reject the
    // live table, never write a cache, and reject it again forever — pinned to a
    // snapshot nobody maintains, silently.
    //
    // What protects a first run is the STRUCTURAL validation in parseRuleTable,
    // which needs no baseline (see the "degrades to the snapshot on ..." cases:
    // a login page, an empty body and a truncated field are all still refused).
    const warn = vi.fn();
    const loaded = await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(withoutWalkable)) as never,
      onWarn: warn,
    });

    expect(loaded.tier).toBe("live");
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("no longer declares"),
    );
  });

  it("REJECTS a table where too large a share of rules changed at once", () => {
    // A proportion rather than a count, and deliberately loose: real tuning
    // sessions change many rows, and a guard that fires on legitimate work gets
    // switched off.
    const rewritten = parseRuleTable(
      sheet({
        surface_sand: [99, 99],
        natural_beach: [98, 98],
        building_house: [97, 97],
      }),
      META,
    );
    const reason = checkDrift(
      { table: rewritten },
      previous,
      DEFAULT_MAX_RULE_DRIFT,
    );
    expect(reason).toMatch(/rules changed/);
  });

  it("ACCEPTS an ordinary tuning edit", () => {
    // One value out of four is 25%, under the one-third limit.
    const tuned = parseRuleTable(sheet({ surface_sand: [5, 6] }), META);
    expect(
      checkDrift({ table: tuned }, previous, DEFAULT_MAX_RULE_DRIFT),
    ).toBeUndefined();
  });

  it("ACCEPTS a table that only ADDS rules", () => {
    // Growth is the normal direction and must never be treated as drift.
    const grown = parseRuleTable(
      sheet({ leisure_park: [7, 8], amenity_bench: [1, 2] }),
      META,
    );
    expect(
      checkDrift({ table: grown }, previous, DEFAULT_MAX_RULE_DRIFT),
    ).toBeUndefined();
  });

  it("counts a REMOVED rule as changed", () => {
    // Deleting rules is exactly the kind of accident the guard is for.
    const gutted = parseRuleTable(
      [
        "id,Key,Value,battleArea,walkable",
        "surface_sand,surface,sand,5,5",
      ].join("\n"),
      META,
    );
    expect(
      checkDrift({ table: gutted }, previous, DEFAULT_MAX_RULE_DRIFT),
    ).toMatch(/rules changed/);
  });

  it("compares against the CACHE when one exists, not only the snapshot", async () => {
    // Otherwise a slow legitimate drift away from the shipped snapshot would
    // eventually trip the guard permanently, and the app would be pinned to a
    // table nobody is maintaining.
    const store = new MemoryBlobStore();
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      now: () => 0,
      onWarn: () => {},
    });

    const loaded = await loadRuleTable({
      fetchImpl: vi
        .fn()
        .mockImplementation(() => ok(sheet({ surface_sand: [5, 6] }))) as never,
      store,
      now: () => DEFAULT_TTL_MS + 1,
      onWarn: () => {},
    });
    expect(loaded.tier).toBe("live");
  });

  it("keeps the cached table rather than the snapshot when it rejects a fetch", async () => {
    const store = new MemoryBlobStore();
    await loadRuleTable({
      fetchImpl: vi.fn().mockImplementation(() => ok(sheet())) as never,
      store,
      now: () => 0,
      onWarn: () => {},
    });

    const loaded = await loadRuleTable({
      fetchImpl: vi
        .fn()
        .mockImplementation(() =>
          ok("id,Key,Value,battleArea\nsurface_sand,surface,sand,5"),
        ) as never,
      store,
      now: () => DEFAULT_TTL_MS + 1,
      onWarn: () => {},
    });

    expect(loaded.tier).toBe("cache");
    expect(loaded.degradedBecause).toMatch(/categories disappeared/);
  });
});

describe("the live fetch is BOUNDED — it sits on the app's cold-start path", () => {
  /**
   * Why these tests matter, and why the bound is not a nicety.
   *
   * This fetch is awaited inside the demo worker's `init`, which the main
   * thread awaits before it constructs anything - so until it settles, NO
   * Overpass request has been dispatched and the user sees an empty map. Until
   * 2026-09-21 it was spelled `await fetchImpl(url)` with no signal and no
   * deadline, so a `docs.google.com` that accepted the connection and then went
   * quiet stalled the whole application for however long the OS happened to
   * wait. That is the same defect class the Overpass transport deadline fixed
   * on 2026-09-20, in a place nobody had looked.
   *
   * Degrading is close to free here and blocking is not, which is what makes
   * the trade one-sided: the three tiers below this one are a cache and a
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
    const options = { store, fetchImpl: () => ok(withTypos), now: () => 1 };
    await loadRuleTable({ ...options, onWarn: vi.fn() });
    const onWarn = vi.fn();
    const { tier } = await loadRuleTable({ ...options, onWarn });
    expect(tier).toBe("cache");
    expect(onWarn).toHaveBeenCalledWith(
      expect.stringContaining('surface_sand/walkable "50%"'),
    );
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
