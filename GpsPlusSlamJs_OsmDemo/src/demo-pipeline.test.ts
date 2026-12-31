/**
 * Why these tests matter:
 * The demo's stated job is to make the chunk grid legible, so the chunk label
 * it shows the user has to name the chunk that was actually scored. There are
 * two plausible ways to compute "the res-11 chunk this position is in" and they
 * are NOT the same function — `cellToParent` walks the H3 index hierarchy,
 * whose children are not geometrically contained by their parents
 * (`resolutions.ts` calls this out by name). Using one for scoring and the
 * other for the label produces a label that is simply wrong near a boundary,
 * which is the opposite of legible.
 *
 * @see demo-pipeline.ts.md
 */

import { describe, it, expect, vi } from "vitest";
import {
  cellToBoundary,
  cellToLatLng,
  cellToParent,
  cellsToMultiPolygon,
  gridDisk,
  gridDistance,
  latLngToCell,
} from "h3-js";
import {
  AFFORDANCE_RES,
  CANDIDATES_PER_BATCH,
  EVENT_TILE_RES,
  MIN_PICK_SEPARATION_STEPS,
  SCORE_CHUNK_RES,
  SCORE_DISK_MAX_RADIUS,
  SCORE_DISK_RADIUS,
  eventCandidates,
  fetchTilesForScoreWorkingSet,
  nextEventTime,
  parseRuleTable,
  toFetchTile,
  type OsmDataSource,
  type OsmTileResult,
} from "osm-h3";

/** `GEO_EVENT_SEED` and `CLIMB_STEPS`, mirrored from `demo-pipeline.ts`. */
const GEO_EVENT_SEED = 20260804;
const CLIMB_STEPS = 5;

/** A cell's bounding box, as `demo-pipeline.ts` computes it. */
function boundsOf(cell: string): [number, number, number, number] {
  const ring = cellToBoundary(cell);
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const [lat, lng] of ring) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
    west = Math.min(west, lng);
    east = Math.max(east, lng);
  }
  return [south, west, north, east];
}
import { DemoPipeline } from "./demo-pipeline.js";

describe("chunkFor names the chunk that was actually scored", () => {
  /**
   * Positions where the index parent of the res-13 cell is NOT the res-11 cell
   * containing the point. Found by sweeping a 60-point grid over Cologne — four
   * of the first sixty disagreed, so this is the common case near a boundary
   * rather than an exotic one.
   */
  const DIVERGENT = [
    { lat: 50.9, lng: 6.905 },
    { lat: 50.9, lng: 6.9056 },
    { lat: 50.9, lng: 6.9112 },
    { lat: 50.9, lng: 6.9118 },
  ];

  it.each(DIVERGENT)(
    "returns the containing res-11 cell at ($lat, $lng)",
    (position) => {
      const containing = latLngToCell(
        position.lat,
        position.lng,
        SCORE_CHUNK_RES,
      );
      const indexParent = cellToParent(
        latLngToCell(position.lat, position.lng, AFFORDANCE_RES),
        SCORE_CHUNK_RES,
      );

      // Guards the fixture: if H3 ever made these agree here, the test below
      // would still pass while proving nothing.
      expect(containing).not.toBe(indexParent);

      expect(DemoPipeline.chunkFor(position)).toBe(containing);
    },
  );

  it("agrees with the containing cell everywhere on a sweep", () => {
    for (let i = 0; i < 40; i++) {
      for (let j = 0; j < 40; j++) {
        const position = { lat: 50.9 + i * 0.0002, lng: 6.9 + j * 0.0002 };
        expect(DemoPipeline.chunkFor(position)).toBe(
          latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES),
        );
      }
    }
  });
});

describe("the snapshot stays serialisable", () => {
  /**
   * Why this test matters:
   * The store excludes `osmView.snapshot` from RTK's runtime serialisability
   * scan on both the action and the state side, for measured performance
   * reasons (`osm-store.ts`). That exclusion closed the only channel that
   * would have shouted about a `Map` or a `Date` reaching the store — so this
   * is the replacement guard, and it is deliberately here rather than in
   * `osm-store.test.ts`: a round-trip of a fixture written next to the
   * assertion proves only that the fixture is serialisable. This drives the
   * REAL producer and round-trips what it actually emits.
   */
  const COLOGNE = { lat: 50.9413, lng: 6.9583 };

  /**
   * A source that answers every tile with one tagged park, as a WAY.
   *
   * A single node was the original fixture and it scored too few adjacent cells
   * to form a connected component, so `snapshot.regions` came back `[]` and the
   * round-trip below never touched it. That is the one part of `DemoSnapshot`
   * with real structure to lose — `outline` is three levels of nested array —
   * and the one carrying `minScore`/`maxScore`, which `region-builder` notes can
   * be `±Infinity` on a degenerate component. `JSON.stringify(Infinity)` is
   * `"null"`, silently: the most JSON-hostile value in the snapshot lived behind
   * the only collection the guard did not require to exist.
   *
   * A way is also what the region outlines and the 3D view actually consume, so
   * it is the more representative fixture regardless.
   */
  const PARK: readonly { lat: number; lng: number }[] = [
    { lat: COLOGNE.lat, lng: COLOGNE.lng },
    { lat: COLOGNE.lat, lng: COLOGNE.lng + 0.0009 },
    { lat: COLOGNE.lat + 0.0006, lng: COLOGNE.lng + 0.0009 },
    { lat: COLOGNE.lat + 0.0006, lng: COLOGNE.lng },
    { lat: COLOGNE.lat, lng: COLOGNE.lng },
  ];

  const source: OsmDataSource = {
    attribution: "© OpenStreetMap contributors",
    sourceId: "fixture:serialisability",
    fetchTile: (tile) =>
      Promise.resolve({
        tile,
        features: [
          {
            type: "way" as const,
            id: 1,
            geometry: PARK,
            tags: { leisure: "park", surface: "grass" },
          },
        ],
        fetchedAt: 0,
        sourceId: "fixture:serialisability",
        schemaVersion: 1,
        skipped: [],
      }),
  };

  const TABLE = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  it("round-trips through JSON with nothing lost", async () => {
    const pipeline = new DemoPipeline({ source, table: TABLE });
    const snapshot = await pipeline.update(COLOGNE, "walkable");

    // Not a smoke test: an empty snapshot would round-trip trivially. `regions`
    // is required too — see the fixture comment for why it is the collection
    // that matters most and was the one this guard did not reach.
    expect(snapshot.cells.length).toBeGreaterThan(0);
    expect(snapshot.loadedTiles.length).toBeGreaterThan(0);
    expect(snapshot.regions.length).toBeGreaterThan(0);

    // `toStrictEqual`, not `toEqual`. Both catch a `Map`, a `Set` or a `Date`
    // surviving the stringify as `{}` or a string — but `toEqual` also ignores
    // object TYPE mismatch, so a class instance with plain data fields
    // round-trips to an equal plain object and slips through. That is not a
    // hypothetical gap: RTK's `serializableCheck` uses `isPlainObject`, so a
    // class instance is exactly what the scan this test replaced would have
    // flagged, and inheriting a hole in precisely that dimension would make
    // the replacement weaker than what it replaced.
    //
    // The price is that `toStrictEqual` stops tolerating `undefined`-valued
    // keys, which JSON drops. The producer emits none today, so the stricter
    // comparison is free — and if it ever does, the failure is worth reading
    // rather than tolerating: an optional field the store cannot persist.
    expect(JSON.parse(JSON.stringify(snapshot))).toStrictEqual(snapshot);
  });

  it("and the round-trip would actually catch a Map, which is the point", () => {
    // Testing the test. This assertion replaced a runtime middleware check, so
    // "it passes" is only reassuring if it can fail — and the failure mode it
    // guards against is subtle: `JSON.stringify(new Map())` is `"{}"`, silently,
    // with no throw anywhere. If a future vitest changed `toEqual` to treat a
    // Map and a plain object as equivalent, the guard above would go quiet
    // while still passing, and this line is what would notice.
    const withMap = { cells: new Map([["a", 1]]) };
    expect(JSON.parse(JSON.stringify(withMap))).not.toEqual(withMap);
  });

  it("and would catch a CLASS INSTANCE, which `toEqual` alone would not", () => {
    // The dimension the guard above was strengthened for. RTK's
    // `serializableCheck` uses `isPlainObject`, so a class instance is exactly
    // what the runtime scan would have flagged — and `toEqual` ignores object
    // type mismatch by design, so `expect({score: 1}).toEqual(new Cell(1))`
    // PASSES. Both halves are asserted here: the weaker comparison lets it
    // through, the stricter one does not, so a future loosening of the guard
    // back to `toEqual` fails this line rather than going quiet.
    class Cell {
      constructor(readonly score: number) {}
    }
    const withClass = { cell: new Cell(1) };
    const roundTripped = JSON.parse(JSON.stringify(withClass)) as unknown;

    expect(roundTripped).toEqual(withClass);
    expect(roundTripped).not.toStrictEqual(withClass);
  });
});

describe("DemoPipeline.update — abort", () => {
  const COLOGNE = { lat: 50.9413, lng: 6.9583 };
  /** Minimal table: these tests are about the fetch loop, not about scoring. */
  const TABLE = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  /**
   * WHY THESE TESTS MATTER, AND WHY THEY ARE HERE RATHER THAN IN AN E2E. The abort
   * signal is the mechanism that stops a superseded position from continuing to
   * pull tiles, and a tile is ~21 MB. What makes it real is that `update()`
   * checks the signal BETWEEN tiles, so the saving is "the remaining tiles are
   * never requested".
   *
   * That is precisely measurable here — count the source's calls — and it is not
   * measurable in the e2e suite, where the Overpass stub answers instantly so no
   * supersession can land mid-fetch. A timing-based e2e ("the second request
   * started before the first finished") would be exactly the kind of threshold
   * that passes locally and flakes in CI.
   *
   * The complementary halves live elsewhere: `latest-only.test.ts` proves the
   * signal is aborted the moment a newer input arrives and that each run gets a
   * fresh one, and `rpc-client.test.ts` proves the cancellation is posted to the
   * worker rather than merely dropped on the main thread.
   */

  /** Counts calls, and never resolves faster than the test allows. */
  function countingSource(): { source: OsmDataSource; tiles: string[] } {
    const tiles: string[] = [];
    return {
      tiles,
      source: {
        attribution: "test",
        sourceId: "fixture:abort",
        fetchTile: (tile) => {
          tiles.push(tile);
          return Promise.resolve({
            tile,
            features: [],
            fetchedAt: 0,
            sourceId: "fixture:abort",
            schemaVersion: 1,
            skipped: [],
          });
        },
      },
    };
  }

  it("throws AbortError and fetches NOTHING when already aborted", async () => {
    const { source, tiles } = countingSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    await expect(
      pipeline.update(COLOGNE, "walkable", AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });

    // The check is before the first fetch, so an already-superseded run costs
    // nothing at all — not even one tile.
    expect(tiles).toEqual([]);
  });

  it("stops after the tile in flight, and does NOT go on to score", async () => {
    // WHAT THIS TEST TAUGHT, and why the production code gained a second check.
    // The original guard was only at the top of the tile loop, so it fired only
    // when there WAS a next tile — and at an interior position the working set
    // needs exactly one. A run superseded during its single fetch therefore went
    // on to score 19 chunks and 931 cells for a position the user had left.
    // Scoring is the other expensive half of , so there is now a check
    // after the loop as well, and this test is what forced it.
    const { source, tiles } = countingSource();
    const controller = new AbortController();
    const counting: OsmDataSource = {
      ...source,
      fetchTile: async (tile) => {
        const result = await source.fetchTile(tile);
        // Supersede the run as soon as the first tile has landed.
        controller.abort();
        return result;
      },
    };
    const pipeline = new DemoPipeline({ source: counting, table: TABLE });

    await expect(
      pipeline.update(COLOGNE, "walkable", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });

    // Exactly one: the tile that was already in flight completed, and the loop
    // refused to start another.
    expect(tiles).toHaveLength(1);
  });

  it("completes normally when the signal is never aborted", async () => {
    // The control case: the guard must not make the ordinary path abortive.
    const { source, tiles } = countingSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    const snapshot = await pipeline.update(
      COLOGNE,
      "walkable",
      new AbortController().signal,
    );

    expect(snapshot.position).toEqual(COLOGNE);
    expect(tiles.length).toBeGreaterThan(0);
  });

  it("works with no signal at all, so callers that do not cancel are unaffected", async () => {
    const { source } = countingSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });
    await expect(pipeline.update(COLOGNE, "walkable")).resolves.toHaveProperty(
      "position",
    );
  });
});

describe("the fetch set follows the ring being scored (W4, finding N1)", () => {
  /**
   * Why these tests matter:
   * Scoring outgrew fetching silently. W16 made scoring progressive out to
   * `SCORE_DISK_MAX_RADIUS` while the fetch set was still derived from
   * `SCORE_DISK_RADIUS`, so within ~250 m of a res-7 boundary the outer rings
   * were scored against tiles nobody had downloaded — and an unfetched cell
   * scores as the identity, which on screen is "nothing is mapped here". The
   * obvious fix (always derive from the maximum) trades that for a different
   * defect: the fetch loop runs before any scoring, so the FIRST ring would
   * block on a tile only the outer rings need. Both directions are pinned here.
   */

  /** A position whose ring-4 disk crosses into a second res-7 tile. */
  const NEAR_A_BOUNDARY = (() => {
    for (let i = 0; i < 4000; i++) {
      const position = { lat: 50.9 + i * 0.0005, lng: 6.9 + i * 0.0003 };
      const chunk = latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES);
      const narrow = fetchTilesForScoreWorkingSet(chunk, SCORE_DISK_RADIUS);
      const wide = fetchTilesForScoreWorkingSet(chunk, SCORE_DISK_MAX_RADIUS);
      if (wide.length > narrow.length) return { position, narrow, wide };
    }
    throw new Error("no boundary-crossing position found in the sweep");
  })();

  /** Records which tiles were asked for, and answers each with nothing. */
  function recordingSource() {
    const asked: string[] = [];
    const source: OsmDataSource = {
      attribution: "test",
      sourceId: "fixture:asked",
      fetchTile: (tile) => {
        asked.push(tile);
        return Promise.resolve({
          tile,
          features: [],
          fetchedAt: 0,
          sourceId: "fixture:asked",
          schemaVersion: 1,
          skipped: [],
        });
      },
    };
    return { asked, source };
  }

  const TABLE = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  it("guards its own fixture: the wide disk really does need another tile", () => {
    // Without this the two tests below would both pass on a position where the
    // rings never leave one tile, proving nothing at all.
    expect(NEAR_A_BOUNDARY.wide.length).toBeGreaterThan(
      NEAR_A_BOUNDARY.narrow.length,
    );
  });

  it("fetches the outer ring's tile when the outer ring is scored", () => {
    // The defect: those chunks used to be scored with no data behind them.
    const { asked, source } = recordingSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    return pipeline
      .update(
        NEAR_A_BOUNDARY.position,
        "walkable",
        undefined,
        SCORE_DISK_MAX_RADIUS,
      )
      .then(() => {
        for (const tile of NEAR_A_BOUNDARY.wide) {
          expect(asked).toContain(tile);
        }
      });
  });

  it("does NOT fetch it for the first pass, which is what the user waits on", () => {
    // The other direction, and the reason the radius is a parameter rather than
    // a constant: a res-7 tile is ~21 MB and ~15–90 s. Paying that before the
    // ring-2 answer would undo W16 entirely.
    const { asked, source } = recordingSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    return pipeline
      .update(
        NEAR_A_BOUNDARY.position,
        "walkable",
        undefined,
        SCORE_DISK_RADIUS,
      )
      .then(() => {
        expect([...asked].sort()).toEqual([...NEAR_A_BOUNDARY.narrow].sort());
      });
  });

  it("keeps the first pass's features when the ring widens, so a rebuild plans on all of them", async () => {
    // Why this matters: invented roofs read their neighbours, and the worker
    // rebuilds the city from `features()` after each pass. Because the held
    // tiles only grow, a roof that changes when the outer tiles arrive changes
    // once, while loading, and ends as the plan over everything loaded. A
    // pass that dropped the earlier tiles would leave roofs that differ across
    // tile borders for good.
    let nextId = 1;
    const house = (tile: string) => {
      const [lat, lng] = cellToLatLng(tile);
      const d = 0.00005;
      return {
        type: "way" as const,
        id: nextId++,
        tags: { building: "house" },
        geometry: [
          { lat, lng },
          { lat, lng: lng + d },
          { lat: lat + d, lng: lng + d },
          { lat, lng },
        ],
      };
    };
    const source: OsmDataSource = {
      attribution: "test",
      sourceId: "fixture:one-house-per-tile",
      fetchTile: (tile) =>
        Promise.resolve({
          tile,
          features: [house(tile)],
          fetchedAt: 0,
          sourceId: "fixture:one-house-per-tile",
          schemaVersion: 1,
          skipped: [],
        }),
    };
    const pipeline = new DemoPipeline({ source, table: TABLE });
    const at = NEAR_A_BOUNDARY.position;
    await pipeline.update(at, "walkable", undefined, SCORE_DISK_RADIUS);
    expect(pipeline.features().size).toBe(NEAR_A_BOUNDARY.narrow.length);
    await pipeline.update(at, "walkable", undefined, SCORE_DISK_MAX_RADIUS);
    expect(pipeline.features().size).toBe(NEAR_A_BOUNDARY.wide.length);
  });

  /**
   * The snapshot has to say which ring it describes (F42).
   *
   * WHY THIS MATTERS ENOUGH TO BE A TEST. `refresh-cycle.ts` scores three rings
   * and publishes after each one, and `snapshotReady` sets `loading: idle` every
   * time — so the app announced a final-looking answer three times and nothing
   * downstream could tell an intermediate ring from the last one. That was two
   * separate defects wearing one costume: the status line claimed a finished
   * scoring while it was still growing, and the e2e helper had to GUESS the end of
   * widening from 500 ms of status quiescence, which worker contention defeated —
   * one run read 845 cells where another read 1692, from the same fixture.
   *
   * The radius was already a parameter of `update`; it simply never came back out.
   */
  describe("the snapshot's radius", () => {
    it("is the radius that was asked for", async () => {
      const { source } = recordingSource();
      const pipeline = new DemoPipeline({ source, table: TABLE });

      const snapshot = await pipeline.update(
        NEAR_A_BOUNDARY.position,
        "walkable",
        undefined,
        SCORE_DISK_MAX_RADIUS,
      );

      expect(snapshot.radius).toBe(SCORE_DISK_MAX_RADIUS);
    });

    it("falls back to the first pass's radius when none was asked for", async () => {
      // `undefined` means the first pass everywhere else in this file, and the
      // snapshot must agree rather than reporting a radius of `undefined` that a
      // `< SCORE_DISK_MAX_RADIUS` comparison would silently read as false.
      const { source } = recordingSource();
      const pipeline = new DemoPipeline({ source, table: TABLE });

      const snapshot = await pipeline.update(
        NEAR_A_BOUNDARY.position,
        "walkable",
      );

      expect(snapshot.radius).toBe(SCORE_DISK_RADIUS);
    });
  });
});

/**
 * WHY THIS TEST MATTERS. The geo-event is the first algorithm that reads the
 * heat field somewhere the user is NOT, and its ordering is a central
 * constraint: derive the reachable cells, ensure and pin them, and only then
 * climb — with no I/O once the climb starts, because `acceptTile` deletes
 * chunks regardless of pins.
 *
 * The pipeline is where that ordering lives; `geo-event.ts` is pure and cannot
 * enforce it.
 */
describe("DemoPipeline.geoEvent", () => {
  const AT = { lat: 50.9413, lng: 6.9583 };

  /** A park covering a wide area, so candidates land on scoreable ground. */
  const wideSource = (): OsmDataSource => ({
    attribution: "© OpenStreetMap contributors",
    sourceId: "fixture:geo-event",
    fetchTile: (tile) =>
      Promise.resolve({
        tile,
        features: [
          {
            type: "way" as const,
            id: 1,
            geometry: [
              { lat: AT.lat - 0.05, lng: AT.lng - 0.05 },
              { lat: AT.lat - 0.05, lng: AT.lng + 0.05 },
              { lat: AT.lat + 0.05, lng: AT.lng + 0.05 },
              { lat: AT.lat + 0.05, lng: AT.lng - 0.05 },
              { lat: AT.lat - 0.05, lng: AT.lng - 0.05 },
            ],
            tags: { leisure: "park" },
          },
        ],
        fetchedAt: 0,
        sourceId: "fixture:geo-event",
        schemaVersion: 1,
        skipped: [],
      }),
  });

  const TABLE = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  it("reports what the search cost, and the numbers are real (W7)", async () => {
    // WHY THIS TEST MATTERS (DEC-G7). The benchmark decides what W8 does, so a
    // counter that is plausible but wrong would send the next round at the
    // wrong lever. Each assertion below is a RELATIONSHIP rather than a
    // magnitude, because magnitudes are fixture-dependent and relationships are
    // not:
    //
    // - lookups per climb, which is the whole cost model. A climb that starts
    //   on unscored ground returns after ONE lookup; a climb with somewhere to
    //   go does five steps of seven neighbours. If these two numbers were ever
    //   equal, the instrumentation would be counting the same thing twice.
    // - climbs vs the batch size: at least CANDIDATES_PER_BATCH for each tile
    //   searched. A tile left out for missing ground adds the climbs before that.
    // - the ground that was read, more cells than a batch has places.
    const pipeline = new DemoPipeline({ source: wideSource(), table: TABLE });
    // At the WIDEST radius, so the finding below cannot be explained away as
    // "the disk was only radius 2".
    await pipeline.update(AT, "walkable", undefined, SCORE_DISK_MAX_RADIUS);

    const { event, stats } = await pipeline.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );

    expect(event.picks.length).toBeGreaterThan(0);
    expect(stats.climbsStarted).toBeGreaterThanOrEqual(
      CANDIDATES_PER_BATCH * event.tilesSearched,
    );
    expect(stats.heatLookups).toBeGreaterThan(stats.climbsStarted);
    expect(stats.reachCells).toBeGreaterThan(CANDIDATES_PER_BATCH);
    // The pinned peak is the number the live counter cannot give: it is back to
    // zero by the time anyone can read it, which is why the index keeps a peak.
    expect(stats.chunksPinnedPeak).toBeGreaterThan(0);
    // Phases are non-negative and the wall clock is the sum of the two plus
    // whatever falls outside them; asserting an ORDER between them would be a
    // machine-speed test.
    for (const ms of [stats.ensureMs, stats.climbMs]) {
      expect(ms).toBeGreaterThanOrEqual(0);
    }
    // ZERO, AND IT WAS SIX BEFORE THE NEIGHBOUR GATE WAS FIXED. This assertion
    // is the reason the fix is worth having: after a refresh at the widest
    // radius, a search now costs no network at all here, where it used to
    // download six tiles on behalf of neighbours whose data it had not checked.
    //
    // It is not guaranteed to be zero everywhere — the centre tile is searched
    // whatever it costs, and its own reach can overhang what a refresh loaded
    // (measured as one tile at the demo's Manhattan default). What IS guaranteed
    // is the rule below: nothing is downloaded for a neighbour.
    expect(stats.tilesFetched).toBe(0);
  });

  /** The demo's opening position (`PICKER_PLACES[0]`), where the centre tile's
   * own reach overhangs into fetch tiles the refresh did not load — so the
   * first search downloads, which is the case Cologne never exercises. */
  const MANHATTAN = { lat: 40.7677, lng: -73.9807 };

  it.each([
    ["Cologne, where the refresh already loaded everything", AT],
    ["Manhattan, where the first search itself downloads", MANHATTAN],
  ])(
    "does not creep outward when the button is pressed repeatedly — %s",
    async (_name, at) => {
      // The hypothesis this test was written to check, and it is worth keeping
      // even though it turned out NOT to be the shape of the defect. Under the
      // old centre-only gate, each search downloaded the ground that would admit
      // the next ring of neighbours, which would in turn reach past themselves —
      // so "press Find twice and it downloads twice, further each time" was a
      // plausible reading of the reported slowness. It converged after one round
      // instead, so the cost recurred per LOCATION rather than per press.
      //
      // Kept as a guard because the reach gate is what makes it true by
      // construction now: a neighbour is admitted only when its whole reach is
      // already held, so admitting one can never require a download, and a second
      // search from the same place in the same quarter-hour has nothing to learn.
      //
      // THE SECOND POSITION IS WHAT MAKES THE GUARD ABLE TO FAIL (plan review,
      // 2026-09-04). At Cologne the refresh loads the one fetch tile everything
      // sits in, so no search ever downloads and both presses search one tile.
      // At Manhattan the centre's reach overhangs into an unloaded fetch tile:
      // the first press downloads it, and — until DEC-T13 — the neighbour gate
      // had already been evaluated BEFORE that download, so the second press
      // found the neighbours' reach complete and searched 4 tiles where the
      // first searched 2. That is the "second press shows more quests" the
      // owner reported as non-determinism; the fix admits neighbours after the
      // centre's download, so both presses see the same tiles.
      const pipeline = new DemoPipeline({ source: wideSource(), table: TABLE });
      await pipeline.update(at, "walkable", undefined, SCORE_DISK_MAX_RADIUS);

      const first = await pipeline.geoEvent(at, "walkable", 1_700_000_000_000);
      const second = await pipeline.geoEvent(at, "walkable", 1_700_000_000_000);

      expect(second.stats.tilesFetched).toBe(0);
      // And the second search is not quietly poorer for it: the same tiles are
      // searched both times, which is what "converged" has to mean.
      expect(second.event.tilesSearched).toBe(first.event.tilesSearched);
    },
  );

  it("reports one pick for a plateau two tiles climb onto from two sides (owner report 2026-09-04)", async () => {
    // THE FIELD REPORT, REBUILT. "Show Quests" showed one marker; a second
    // press showed a second marker a few metres from it, both at heat 116.
    // Markers are replaced wholesale on every press, so that is one result
    // with two picks: candidates are seeded in each tile's BOUNDING BOX
    // (which overlaps the neighbours), two tiles' climbs entered one warm
    // plateau from two sides, and `climbToLocalMaximum` stops on flat ground
    // wherever it entered — adjacent cells, same neighbourhood heat, and
    // `newGeoEventFor` appended both.
    //
    // The fixture is DESIGNED from the seed, not hoped for: the seeded
    // candidates are a pure function of (tile bbox, seed, quarter-hour), so
    // the closest cross-tile pair among the seven tiles' batch-0 candidates
    // is computed here (55 m apart at Cologne, 9 res-13 steps — a warm patch
    // of radius ~3 cells at their midpoint is within both climbs' reach), a
    // hotter polygon is laid over that midpoint, and the neighbours' fetch
    // tiles are loaded beforehand so both tiles are searched. The
    // precondition is asserted, so a changed seed or time fails loudly
    // instead of passing vacuously.
    const centre = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
    const tiles = gridDisk(centre, 1);
    const eventTime = nextEventTime(1_700_000_000_000);
    const candidatesOf = (tile: string) => {
      const [south, west, north, east] = boundsOf(tile);
      return [
        ...eventCandidates({
          bbox: { south, west, north, east },
          globalSeed: GEO_EVENT_SEED,
          eventTime,
          count: CANDIDATES_PER_BATCH,
        }),
      ].map((c) => ({ ...c, tile }));
    };
    const all = tiles.flatMap(candidatesOf);
    let closest:
      | { a: (typeof all)[number]; b: (typeof all)[number]; steps: number }
      | undefined;
    for (const a of all) {
      for (const b of all) {
        if (a.tile >= b.tile) continue;
        const steps = gridDistance(
          latLngToCell(a.lat, a.lng, AFFORDANCE_RES),
          latLngToCell(b.lat, b.lng, AFFORDANCE_RES),
        );
        if (closest === undefined || steps < closest.steps) {
          closest = { a, b, steps };
        }
      }
    }
    if (closest === undefined) throw new Error("no candidate pair");
    // Both climbs must reach the patch: 5 steps each, so at most 10 apart.
    expect(
      closest.steps,
      "precondition: a cross-tile pair within reach",
    ).toBeLessThanOrEqual(2 * CLIMB_STEPS);
    const midCell = latLngToCell(
      (closest.a.lat + closest.b.lat) / 2,
      (closest.a.lng + closest.b.lng) / 2,
      AFFORDANCE_RES,
    );
    // Both climbs must be able to REACH the patch: a cell within `CLIMB_STEPS`
    // of its rim has a rising neighbourhood sum to follow (the patch below
    // is rings 0..3, so ring 4 already sees hot neighbours). Asserted, so a
    // changed seed cannot turn this into a test of two far-apart picks.
    for (const candidate of [closest.a, closest.b]) {
      const start = latLngToCell(candidate.lat, candidate.lng, AFFORDANCE_RES);
      expect(
        gridDistance(midCell, start),
        "precondition: within the climb's reach",
      ).toBeLessThanOrEqual(CLIMB_STEPS);
    }
    // The hot patch is the union polygon of rings 0..2 of the midpoint cell
    // (19 hexagons). The scorer also counts the ring-3 cells the polygon
    // touches, so the hot ground is rings 0..3 and the plateau every climb
    // settles on — the cells whose whole neighbourhood is hot — is rings
    // 0..2: two picks on it are at most 4 steps apart. (A square drawn in
    // metres, and the union of rings 0..3, both covered more than intended
    // and put the picks 6 apart.)
    const [outer] = cellsToMultiPolygon(gridDisk(midCell, 2), false)[0]!;
    const patchSource = (): OsmDataSource => ({
      ...wideSource(),
      fetchTile: async (tile, signal) => {
        const result = await wideSource().fetchTile(tile, signal);
        return {
          ...result,
          features: [
            ...result.features,
            {
              type: "way" as const,
              id: 2,
              geometry: [...outer!, outer![0]!].map(([lat, lng]) => ({
                lat,
                lng,
              })),
              tags: { leisure: "playground" },
            },
          ],
        };
      },
    });
    const table = parseRuleTable(
      [
        "id,Key,Value,walkable",
        "leisure_park,leisure,park,3",
        "leisure_playground,leisure,playground,6",
      ].join("\n"),
      { source: "test", fetchedAt: 0 },
    );
    const pipeline = new DemoPipeline({ source: patchSource(), table });
    // Load the FETCH tiles around (a res-7 ring, ~2.8 km each), so every
    // neighbour's whole reach is held and the reach gate admits it rather
    // than skipping it as unloaded. One cheap update per fetch tile: the
    // working-set radius only decides how much gets SCORED here.
    for (const fetchTile of gridDisk(toFetchTile(centre), 1)) {
      const [lat, lng] = cellToLatLng(fetchTile);
      await pipeline.update(
        { lat, lng },
        "walkable",
        undefined,
        SCORE_DISK_RADIUS,
      );
    }
    await pipeline.update(AT, "walkable", undefined, SCORE_DISK_MAX_RADIUS);

    const { event } = await pipeline.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );

    // The plateau was found, and found ONCE. Its neighbourhood heat beats
    // the park's 3 × 7 = 21 everywhere else; before the fix this held TWO
    // picks on the patch — the owner's second marker — and the pair below
    // named them.
    // Every tile around was searched — the two candidates' tiles among them.
    // Without this the test could pass with one tile searched, the dedup
    // dead in production, and nothing red (milestone review, 2026-09-05:
    // the lesson about guards whose fixture cannot fire, applied to the new
    // guard).
    expect(event.tilesSearched).toBe(tiles.length);
    const onPatch = event.picks.filter((pick) => pick.heat > 21);
    const spread = onPatch.map((pick) => [
      pick.cell,
      pick.heat,
      gridDistance(midCell, pick.cell),
    ]);
    expect(
      onPatch,
      `on the patch (cell, heat, ring from the centre): ${JSON.stringify(spread)}`,
    ).toHaveLength(1);
    // And the survivor sits on the plateau proper (rings 0..2), i.e. a climb
    // that entered the patch settled there rather than a candidate that was
    // seeded on it by chance.
    expect(gridDistance(midCell, onPatch[0]!.cell)).toBeLessThanOrEqual(2);
    // No two picks within the separation the demo calls one spot.
    const same: string[] = [];
    for (const a of event.picks) {
      for (const b of event.picks) {
        if (
          a.cell < b.cell &&
          gridDistance(a.cell, b.cell) <= MIN_PICK_SEPARATION_STEPS
        ) {
          same.push(
            `${a.cell} ~ ${b.cell} (${gridDistance(a.cell, b.cell)} steps)`,
          );
        }
      }
    }
    expect(same).toEqual([]);
  }, 60_000);

  it("downloads ONLY for the tile the user is standing in", async () => {
    // WHY THIS TEST MATTERS, and it is the rule the code already claims.
    // `geoEvent`'s docstring justifies searching a neighbour only when its data
    // is present: "a neighbour whose data is missing costs a ~15–90 s
    // download… Those are free; the rest are skipped." The centre tile is
    // exempt by design — the user is standing in it, so it must be searched
    // whatever it costs.
    //
    // So every download a search makes must be attributable to the CENTRE. The
    // gate as written checks `toFetchTile(neighbour)` — the neighbour's centre
    // — while the ensure set built for it reaches ~550 m further, into fetch
    // tiles nobody asked about. Those downloads are exactly the ones the
    // docstring promises will not happen.
    //
    // The expectation is derived from GEOMETRY, not from the gate: it is the
    // set of fetch tiles the centre tile's own seeded candidates can reach.
    // That is the specification the docstring states, computed independently of
    // the loaded-set test the implementation uses.
    const requested: string[] = [];
    const recording: OsmDataSource = {
      ...wideSource(),
      fetchTile: (tile, signal) => {
        requested.push(tile);
        return wideSource().fetchTile(tile, signal);
      },
    };
    const pipeline = new DemoPipeline({ source: recording, table: TABLE });
    await pipeline.update(AT, "walkable", undefined, SCORE_DISK_MAX_RADIUS);
    requested.length = 0;

    await pipeline.geoEvent(AT, "walkable", 1_700_000_000_000);

    const centre = latLngToCell(AT.lat, AT.lng, EVENT_TILE_RES);
    const [south, west, north, east] = boundsOf(centre);
    const centreReach = new Set<string>();
    for (const candidate of eventCandidates({
      bbox: { south, west, north, east },
      globalSeed: GEO_EVENT_SEED,
      eventTime: nextEventTime(1_700_000_000_000),
      count: CANDIDATES_PER_BATCH,
    })) {
      const start = latLngToCell(candidate.lat, candidate.lng, AFFORDANCE_RES);
      for (const cell of gridDisk(start, CLIMB_STEPS + 1)) {
        centreReach.add(toFetchTile(cell));
      }
    }

    const notTheCentres = requested.filter((tile) => !centreReach.has(tile));
    expect(notTheCentres).toEqual([]);
  });

  // 20 s, RAISED FROM THE 5 s DEFAULT BY DEC-K1 — and the reason is the cost of
  // the change rather than a slow machine. This test runs five full
  // `update()` passes at `SCORE_DISK_MAX_RADIUS`, which the radius 4 -> 6 rise
  // took from 61 to 127 chunks each. Measured 8.1 s afterwards against ~4 s
  // before, so it crossed the default while the suite's workers were busy and
  // passed when run alone — the shape that reads as flakiness and is not.
  //
  // The fixture is NOT trimmed to fit: "five tiles, ~290 chunks" against "one
  // tile, ~127" is what makes the comparison falsifiable, and shrinking it to
  // save seconds would weaken the assertion to protect a timeout.
  it("reports THIS search's pinned set, not the session's high-water mark", async () => {
    // WHY THIS TEST MATTERS. `stats.chunksPinnedPeak` on the index is a
    // session-lifetime maximum that is deliberately never reset — its own test
    // says so, "keeps the peak across searches, so the worst case survives" —
    // and `GeoEventStats` documents its field as this search's cost. Reading
    // the index's value made every search after the first report the largest
    // one so far, which is precisely wrong for a benchmark whose job is to
    // compare searches.
    //
    // A BIG search then a SMALL one, which is what makes this falsifiable: a
    // leaked session maximum only ever grows, so it would report the big
    // search's number for the small one.
    //
    // Big: enough ground loaded that several neighbours qualify — five tiles,
    // ~290 chunks. Small: a position 150 km away whose tiles the source
    // REFUSES, so nothing loads there, no neighbour qualifies and only the
    // centre's reach is pinned — one tile, ~127 chunks. Still far enough
    // apart that this cannot pass by accident.
    //
    // The refusal is what keeps "small" small since DEC-T13 (2026-09-05):
    // neighbours are admitted AFTER the centre's own download, and with a
    // source that serves every tile the centre's fetch alone completes the
    // neighbours' reach — the far search then admits four neighbours on its
    // first press, exactly as designed, and the fixture's "nothing loaded
    // around it" stops being true the moment the search runs.
    const nearOnly: OsmDataSource = {
      ...wideSource(),
      fetchTile: (tile, signal) => {
        const [lat, lng] = cellToLatLng(tile);
        if (Math.abs(lat - AT.lat) > 0.5 || Math.abs(lng - AT.lng) > 0.5) {
          return Promise.reject(new Error(`fixture: no data for ${tile}`));
        }
        return wideSource().fetchTile(tile, signal);
      },
    };
    const pipeline = new DemoPipeline({ source: nearOnly, table: TABLE });
    for (const offset of [0, 0.01, -0.01, 0.02, -0.02]) {
      await pipeline.update(
        { lat: AT.lat + offset, lng: AT.lng + offset },
        "walkable",
        undefined,
        SCORE_DISK_MAX_RADIUS,
      );
    }

    const big = await pipeline.geoEvent(AT, "walkable", 1_700_000_000_000);
    const far = { lat: AT.lat + 1.5, lng: AT.lng + 1.5 };
    const small = await pipeline.geoEvent(far, "walkable", 1_700_000_000_000);

    // Guards the fixture: if the big search stopped admitting neighbours, the
    // two would be the same size and the comparison below would prove nothing.
    expect(big.event.tilesSearched).toBeGreaterThan(small.event.tilesSearched);
    expect(small.stats.chunksPinnedPeak).toBeGreaterThan(0);
    expect(small.stats.chunksPinnedPeak).toBeLessThan(
      big.stats.chunksPinnedPeak,
    );
    // And the session maximum really did stay at the bigger value, so the
    // assertion above is about a leak that was available to happen.
    expect(pipeline.stats().chunksPinnedPeak).toBe(big.stats.chunksPinnedPeak);
  }, 20_000);

  it("measures over-cap against THIS search's pins, not a stale eviction", async () => {
    // WHY THE INDEX'S OWN COUNTER CANNOT ANSWER THIS. `evictBeyond` runs from
    // `update()` and nowhere else, so the cap is never tested while a search's
    // pins are held — by the next eviction they are released. `pinnedOverCap`
    // is also sticky, so a search inherited a number produced by the refresh
    // that followed the PREVIOUS one. W7's whole prediction is about this
    // value, so a figure the search could not have caused is worse than none.
    //
    // Comparing this search's own pinned count against the cap in force is the
    // measurement the prediction always described. Here the fixture stays well
    // inside the cap, so the honest answer is zero — and a leaked reading from
    // elsewhere would show up as a non-zero.
    const pipeline = new DemoPipeline({ source: wideSource(), table: TABLE });
    await pipeline.update(AT, "walkable", undefined, SCORE_DISK_MAX_RADIUS);

    const { stats } = await pipeline.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );

    expect(stats.pinnedOverCap).toBe(0);
    // The guard that makes the zero meaningful: it is zero because the pins
    // fit, not because nothing was pinned.
    expect(stats.chunksPinnedPeak).toBeGreaterThan(0);
  });

  it("counts only tiles that arrived, not every one it asked for", async () => {
    // `tilesFetched` is incremented on SUCCESS, never taken from
    // `missingTiles.length`, and the difference inverts the reading: a tile
    // that fails to load leaves its candidates unscored, which makes the climbs
    // afterwards CHEAPER. A benchmark counting the request would report the
    // cheapest case as the most expensive one.
    const offline: OsmDataSource = {
      attribution: "© OpenStreetMap contributors",
      sourceId: "fixture:geo-event-offline",
      fetchTile: () => Promise.reject(new Error("offline")),
    };
    const pipeline = new DemoPipeline({ source: offline, table: TABLE });

    const { stats, missingTile } = await pipeline.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );

    expect(stats.tilesFetched).toBe(0);
    // The caller must be able to tell "no quest here" from "not all map came".
    expect(missingTile).toBeDefined();
    // It still climbed: one unreachable tile must not fail the whole event.
    expect(stats.climbsStarted).toBeGreaterThan(0);
  });

  it("returns an event whose picks sit on scored ground", async () => {
    const pipeline = new DemoPipeline({ source: wideSource(), table: TABLE });
    await pipeline.update(AT, "walkable");

    const { event, missingTile } = await pipeline.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );

    expect(missingTile).toBeUndefined();
    expect(event.picks.length).toBeGreaterThan(0);
    // Not `unknown`: the ensure step must have covered wherever the climb
    // settled, or the answer depended on what happened to be loaded.
    for (const pick of event.picks) {
      expect(pipeline.cellState(pick.cell).state).not.toBe("unknown");
    }
  });

  it("refuses ground the MAP would not draw, at the table's own threshold", async () => {
    // THE CALLER, not the parameter. `bestPickForTile` accepting a `threshold`
    // is unit-tested in the package; what was NOT tested is that this pipeline
    // passes `thresholdFor(table, category)` into it — and deleting that line
    // passed the entire suite, because the shipped table declares no
    // `__threshold__` and `DEFAULT_THRESHOLD` is 1, so the wiring was
    // indistinguishable from the old hardcoded identity.
    //
    // A declared threshold of 4 puts the bar at 7 cells x 4 = 28 while the park
    // scores 3, so 7 x 3 = 21 is below it: an event that the default table finds
    // must disappear when the map's own bar is raised. That is the whole claim —
    // the geo-event must not place an event on ground the map calls unusable.
    const HIGH_THRESHOLD = parseRuleTable(
      [
        "id,Key,Value,walkable",
        "leisure_park,leisure,park,3",
        "__threshold__,,,4",
      ].join("\n"),
      { source: "test", fetchedAt: 0 },
    );

    // The control first: with the default threshold this fixture DOES yield an
    // event, so the absence below is the threshold and not the fixture.
    const permissive = new DemoPipeline({ source: wideSource(), table: TABLE });
    await permissive.update(AT, "walkable");
    const { event: found } = await permissive.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );
    expect(found.picks.length).toBeGreaterThan(0);

    const strict = new DemoPipeline({
      source: wideSource(),
      table: HIGH_THRESHOLD,
    });
    await strict.update(AT, "walkable");
    const { event: none } = await strict.geoEvent(
      AT,
      "walkable",
      1_700_000_000_000,
    );
    expect(none.picks).toEqual([]);
  });

  it("survives a fetch failure without placing a pick on unscored ground", () => {
    // GRACEFUL DEGRADATION, which is what this can honestly pin. A tile that
    // will not load must not fail the whole event.
    //
    // WHAT IT DOES NOT PIN, recorded rather than implied: mapping `unknown` to
    // `undefined` rather than to the identity. Returning 1 there passes every
    // test in this file, because the ensure step covers everything the climb can
    // reach, so `unknown` never occurs -- and even if it did, a neighbourhood of
    // pure identity cannot clear the gate. Two mechanisms independently prevent
    // the rim bug and the gate is the stronger one. The mapping is kept as
    // defence in depth and is covered directly at the unit level by
    // `climbToLocalMaximum`'s own left-the-field tests. Found by mutation.
    return (async () => {
      let calls = 0;
      const flaky: OsmDataSource = {
        ...wideSource(),
        fetchTile: (tile) => {
          calls += 1;
          if (calls > 1) return Promise.reject(new Error("offline"));
          return wideSource().fetchTile(tile);
        },
      };
      const pipeline = new DemoPipeline({ source: flaky, table: TABLE });
      await pipeline.update(AT, "walkable");

      const { event } = await pipeline.geoEvent(
        AT,
        "walkable",
        1_700_000_000_000,
      );

      for (const pick of event.picks) {
        expect(pipeline.cellState(pick.cell).state).not.toBe("unknown");
      }
    })();
  });

  it("holds no pins once it has returned", async () => {
    // The leak assertion. A pin left behind makes the cache cap permanently
    // unenforceable, and nothing else would report it.
    const pipeline = new DemoPipeline({ source: wideSource(), table: TABLE });
    await pipeline.update(AT, "walkable");
    await pipeline.geoEvent(AT, "walkable", 1_700_000_000_000);

    expect(pipeline.stats().chunksPinned).toBe(0);
  });

  it("gives a device with less data a SUBSET, never a different answer", async () => {
    // DEC-R9-4 AS DEC-R9-15 REFINES IT, and the refinement is the whole point.
    // Each tile's event is a pure function of (tile, time), identical on every
    // device forever. What varies with how much you have downloaded is only
    // WHICH tiles you can see: a device holding neighbour data considers those
    // tiles too, one holding none considers just its own.
    //
    // So the invariant is CONVERGENCE, not equality: a device with less data
    // sees a subset of the same events, never a contradicting one. Asserting
    // equality here is what the first version did, and it failed the moment
    // neighbours were added -- correctly, because equality was the wrong claim.
    const warm = new DemoPipeline({ source: wideSource(), table: TABLE });
    await warm.update(AT, "walkable");
    await warm.update({ lat: AT.lat + 0.002, lng: AT.lng }, "walkable");

    const cold = new DemoPipeline({ source: wideSource(), table: TABLE });

    const { event: a } = await warm.geoEvent(AT, "walkable", 1_700_000_000_000);
    const { event: b } = await cold.geoEvent(AT, "walkable", 1_700_000_000_000);

    expect(b.picks.length).toBeGreaterThan(0);
    const warmCells = new Set(a.picks.map((p) => p.cell));
    for (const pick of b.picks) expect(warmCells.has(pick.cell)).toBe(true);
    expect(a.eventTime).toBe(b.eventTime);
  });
});

/**
 * WHY THESE TESTS MATTER (round 10, stage B).
 *
 * Measured: the snapshot's cell array structured-clones across the worker
 * boundary in 27-35 ms at the 488-chunk cap, three times per move
 * (`refresh-payload.test.ts`). And in the DEFAULT configuration the page draws
 * none of it: the `cells` layer is off (DEC-R7b-5/R7b-6, because the map would
 * draw one Leaflet polygon per cell), the regions are already computed here in
 * the worker, and the only thing the page derives from the cells is
 * `heatScale`'s `max` -- a single number.
 *
 * So the array is sent to compute one number. These tests pin the two halves of
 * fixing that: the number must be computed here and be EXACTLY what the page
 * would have computed, and the array must be omittable without changing it.
 */
describe("the snapshot carries the heat max, so the cells need not travel", () => {
  const AT = { lat: 50.9375, lng: 6.9603 };

  const source: OsmDataSource = {
    attribution: "© OpenStreetMap contributors",
    sourceId: "fixture:heat-max",
    fetchTile: (tile) =>
      Promise.resolve({
        tile,
        features: [
          {
            type: "way" as const,
            id: 1,
            geometry: [
              { lat: AT.lat - 0.002, lng: AT.lng - 0.002 },
              { lat: AT.lat - 0.002, lng: AT.lng + 0.002 },
              { lat: AT.lat + 0.002, lng: AT.lng + 0.002 },
              { lat: AT.lat + 0.002, lng: AT.lng - 0.002 },
              { lat: AT.lat - 0.002, lng: AT.lng - 0.002 },
            ],
            tags: { leisure: "park", surface: "grass" },
          },
        ],
        fetchedAt: 0,
        sourceId: "fixture:heat-max",
        schemaVersion: 1,
        skipped: [],
      }),
  };

  const table = parseRuleTable(
    [
      "id,Key,Value,walkable",
      "leisure_park,leisure,park,3",
      "surface_grass,surface,grass,2",
    ].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  it("reports the max the page would have computed from the full array", () => {
    // THE INVARIANT. The page's colour ramp must not change because the raw
    // material stopped travelling -- if this number differs by any amount the
    // regions are drawn on a different ramp, which is a visible regression that
    // no cell-count assertion would catch.
    return new DemoPipeline({ source, table })
      .update(AT, "walkable")
      .then((snapshot) => {
        expect(snapshot.cells.length).toBeGreaterThan(0);
        // RECOMPUTED THE WAY THE PAGE WOULD HAVE, including the `?? 1` identity
        // for a cell with no entry for this category.
        let onThePage = 0;
        for (const cell of snapshot.cells) {
          const score = cell.scores["walkable"] ?? 1;
          if (score > onThePage) onThePage = score;
        }
        expect(snapshot.observedMax).toBe(onThePage);
      });
  });

  it("reports the same max when the cells are withheld", async () => {
    // The whole point: omitting the array must be invisible to the ramp. The
    // fixture has to produce a max ABOVE the threshold, or both branches return
    // the threshold and this cannot fail -- the smell this round keeps meeting.
    const withCells = await new DemoPipeline({ source, table }).update(
      AT,
      "walkable",
    );
    expect(withCells.observedMax).toBeGreaterThan(withCells.threshold);

    const without = await new DemoPipeline({ source, table }).update(
      AT,
      "walkable",
      undefined,
      undefined,
      { includeCells: false },
    );

    expect(without.cells).toEqual([]);
    expect(without.observedMax).toBe(withCells.observedMax);
    expect(without.aboveThresholdCount).toBe(withCells.aboveThresholdCount);
    // And the count survives, because the status line reports it.
    expect(without.cellCount).toBe(withCells.cells.length);
  });

  it("still carries the regions when the cells are withheld", async () => {
    // The page draws regions BY DEFAULT and derives them from nothing -- they
    // are computed here. Withholding cells must not withhold them too.
    const without = await new DemoPipeline({ source, table }).update(
      AT,
      "walkable",
      undefined,
      undefined,
      { includeCells: false },
    );
    expect(without.regions.length).toBeGreaterThan(0);
  });
});

/**
 * WHY THESE TESTS MATTER — the exclusion is invisible by construction.
 *
 * `isBelowSurface` drops 13.3 % of corpus features from scoring and from the
 * mesh and says nothing. The count exists so an absurd number is noticeable
 * without switching a layer on; the outlines exist so a human can judge WHICH
 * features, which is the only way to catch the mirror bug — a predicate so eager
 * it deletes real walkable ground, where nothing looks broken and there is
 * simply less map.
 */
describe("the snapshot reports what was excluded as below-surface", () => {
  const AT_UG = { lat: 50.9375, lng: 6.9603 };
  const ring = (dLat: number) => [
    { lat: AT_UG.lat + dLat, lng: AT_UG.lng },
    { lat: AT_UG.lat + dLat, lng: AT_UG.lng + 0.001 },
    { lat: AT_UG.lat + dLat + 0.001, lng: AT_UG.lng + 0.001 },
    { lat: AT_UG.lat + dLat, lng: AT_UG.lng },
  ];

  const source: OsmDataSource = {
    attribution: "© OpenStreetMap contributors",
    sourceId: "fixture:underground",
    fetchTile: (tile) =>
      Promise.resolve({
        tile,
        // BOTH KINDS, or "reports the excluded ones" and "reports them all" are
        // the same picture and neither assertion below can tell them apart.
        features: [
          {
            type: "way" as const,
            id: 1,
            geometry: ring(0),
            tags: { leisure: "park" },
          },
          {
            type: "way" as const,
            id: 2,
            geometry: ring(0.002),
            tags: { leisure: "park", layer: "-1" },
          },
        ],
        fetchedAt: 0,
        sourceId: "fixture:underground",
        schemaVersion: 1,
        skipped: [],
      }),
  };

  const table = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  it("always counts them, even with the layer off", () => {
    return new DemoPipeline({ source, table })
      .update(AT_UG, "walkable")
      .then((snapshot) => {
        expect(snapshot.undergroundCount).toBe(1);
        // The outlines are the payload and stay behind unless asked for — the
        // same rule as `cells`.
        expect(snapshot.undergroundOutlines).toEqual([]);
      });
  });

  it("sends the outlines when the layer asks for them", async () => {
    const snapshot = await new DemoPipeline({ source, table }).update(
      AT_UG,
      "walkable",
      undefined,
      undefined,
      { includeUnderground: true },
    );

    // ONE outline, for the ONE excluded way — not two, which is what a missing
    // filter would give.
    expect(snapshot.undergroundOutlines).toHaveLength(1);
    expect(snapshot.undergroundOutlines[0]).toEqual(ring(0.002));
    expect(snapshot.undergroundCount).toBe(1);
  });
});

describe("concurrent ring fetching", () => {
  // WHY THIS EXISTS. The ring's missing tiles were fetched strictly one after
  // another, so a position needing two tiles waited `t1 + t2` where it could
  // have waited `max(t1, t2)`. A single res-7 Overpass fetch measured 8-35 s on
  // a healthy endpoint, so the saving is seconds, not milliseconds.
  //
  // It is worth exactly nothing for the common case, and that is fine: over
  // 14 641 positions each in Cologne, Manhattan and Tokyo, 80.2% of positions
  // need ONE new tile at the first ring, 18.8% need two, 1.0% three. This is
  // for that 19.8%, and its whole appeal is that it costs the other 80.2%
  // nothing - no extra publish, no extra CPU, no UI state.
  //
  // TWO IS THE CAP, AND IT IS NOT ARBITRARY. Overpass advertises `Rate limit: 2`
  // per client per operator and it is a CONCURRENCY limit. Two is the widest
  // pool that structurally cannot breach it; at three, a seven-tile load exceeds
  // it in 72% of runs. Two also matches `DEFAULT_MAX_CONCURRENT` and the slot
  // budget's default, so nothing downstream needs raising - which matters,
  // because `OverpassSlotBudget.tryAcquire` REFUSES rather than queues, and a
  // pool wider than the budget would quietly turn tiles into missing geometry.

  const COLOGNE = { lat: 50.9413, lng: 6.9583 };
  /** Minimal table: these tests are about the fetch loop, not about scoring. */
  const TABLE = parseRuleTable(
    ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join("\n"),
    { source: "test", fetchedAt: 0 },
  );

  /** The first position whose first-ring working set needs `count` tiles. */
  function positionNeeding(count: number): { lat: number; lng: number } {
    for (let dLat = 0; dLat < 400; dLat++) {
      for (let dLng = 0; dLng < 400; dLng++) {
        const position = {
          lat: COLOGNE.lat + dLat * 0.0012,
          lng: COLOGNE.lng + dLng * 0.0012,
        };
        const chunk = latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES);
        if (
          fetchTilesForScoreWorkingSet(chunk, SCORE_DISK_RADIUS).length ===
          count
        ) {
          return position;
        }
      }
    }
    throw new Error(`no position found needing ${count} tiles`);
  }

  /** A source whose tiles resolve only when the test releases them. */
  function gatedSource(): {
    source: OsmDataSource;
    started: string[];
    release: (tile: string) => void;
    peakInFlight: () => number;
  } {
    const started: string[] = [];
    const pending = new Map<string, () => void>();
    let live = 0;
    let peak = 0;
    return {
      started,
      peakInFlight: () => peak,
      release: (tile) => {
        pending.get(tile)?.();
        pending.delete(tile);
      },
      source: {
        attribution: "test",
        sourceId: "fixture:gated",
        fetchTile: (tile) => {
          started.push(tile);
          live += 1;
          peak = Math.max(peak, live);
          return new Promise((resolve) => {
            pending.set(tile, () => {
              live -= 1;
              resolve({
                tile,
                features: [],
                fetchedAt: 0,
                sourceId: "fixture:gated",
                schemaVersion: 1,
                skipped: [],
              });
            });
          });
        },
      },
    };
  }

  it("fetches a ring's tiles ONE AT A TIME, because racing spends the pair", async () => {
    // THIS TEST WAS INVERTED ON 2026-09-22, and the inversion is the record of
    // an owner decision rather than a regression. It used to assert that the
    // second tile started before the first resolved.
    //
    // The client's in-flight budget is two requests, sized against what the
    // Overpass hosts advertise. Those two used to buy two tiles fetched at
    // once; they now buy ONE tile asked of two operators simultaneously, with
    // the first answer winning. Measured 2026-09-21: one attempt at a time
    // served 4 of 9 tiles inside the 45 s deadline, racing served 7 of 9.
    // Ring parallelism helped the 18.8% of positions whose first ring needs two
    // tiles; racing helps every cold tile, and helps on the axis that hurt.
    const position = positionNeeding(2);
    const { source, started, release } = gatedSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    const pending = pipeline.update(position, "walkable");
    await vi.waitFor(() => {
      expect(started).toHaveLength(1);
    });

    // Nothing else starts while the first is outstanding. A microtask turn is
    // enough: the pool would have dispatched its second worker immediately.
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toHaveLength(1);

    // `!` rather than a guard: the assertions above have already established
    // the length, and a conditional here would let the test pass by skipping
    // its own release if that ever stopped being true.
    release(started[0]!);
    await vi.waitFor(() => {
      expect(started).toHaveLength(2);
    });
    release(started[1]!);
    await pending;
  });

  it("never runs more than one fetch at once, however many tiles are due", async () => {
    // The politeness cap, asserted rather than commented. The number is one
    // rather than two because a cold tile now issues two requests of its own;
    // `overpass-race.test.ts` holds the other half of that budget, asserting
    // that the race itself never exceeds the source's `maxConcurrent`.
    const position = positionNeeding(3);
    const { source, started, release, peakInFlight } = gatedSource();
    const pipeline = new DemoPipeline({ source, table: TABLE });

    const pending = pipeline.update(position, "walkable");
    await vi.waitFor(() => {
      expect(started.length).toBeGreaterThanOrEqual(1);
    });
    for (let i = 0; i < 10 && started.length > 0; i++) {
      const tile = started.shift();
      if (tile !== undefined) release(tile);
      await Promise.resolve();
    }
    await pending;

    expect(peakInFlight()).toBe(1);
  });

  // "gives an identical answer whichever order the servers reply in" was
  // DELETED here on 2026-09-22, deliberately rather than by neglect. It varied
  // arrival order by releasing two concurrently-started tiles in opposite
  // orders, and with a serial ring no two tiles are ever outstanding together -
  // arrival order IS working-set order by construction, so the test could no
  // longer construct the disagreement it existed to check.
  //
  // The property itself is not lost and is better held where it lives:
  // `merge-tiles.property.test.ts` proves order-independence over ALL
  // permutations with fast-check, rather than over the one pair of orders this
  // could reach.

  it("lets one tile fail without taking its siblings down", async () => {
    // The sequential per-tile `try/catch` gave this for free. A pool awaited
    // with `Promise.all` would reject on the first failure and abandon its
    // siblings mid-flight, so this pins what must not regress.
    const position = positionNeeding(2);
    let failed: string | undefined;
    const source: OsmDataSource = {
      attribution: "test",
      sourceId: "fixture:flaky",
      fetchTile: (tile) => {
        if (failed === undefined) {
          failed = tile;
          return Promise.reject(new Error("upstream said no"));
        }
        return Promise.resolve({
          tile,
          features: [],
          fetchedAt: 0,
          sourceId: "fixture:flaky",
          schemaVersion: 1,
          skipped: [],
        });
      },
    };
    const pipeline = new DemoPipeline({ source, table: TABLE });

    const snapshot = await pipeline.update(position, "walkable");

    expect(snapshot.missingTiles).toEqual([failed]);
  });
});

describe("the downloads behind the index", () => {
  it("hands out each tile as it was fetched", async () => {
    // WHY: the index merges overlapping files into one map. The city is built
    // file by file, so the files themselves must stay reachable.
    const files = new Map<string, OsmTileResult>();
    const source: OsmDataSource = {
      attribution: "",
      sourceId: "test",
      fetchTile: (tile) => {
        const file: OsmTileResult = {
          tile,
          features: [],
          fetchedAt: files.size,
          sourceId: "test",
          schemaVersion: 1,
          skipped: [],
        };
        files.set(tile, file);
        return Promise.resolve(file);
      },
    };
    const pipeline = new DemoPipeline({
      source,
      table: parseRuleTable("id,Key,Value,walkable\npark,leisure,park,3", {
        source: "test",
        fetchedAt: 0,
      }),
    });
    expect(pipeline.loadedTiles()).toEqual([]);
    await pipeline.update({ lat: 50.9, lng: 6.905 }, "walkable");
    expect(pipeline.loadedTiles()).toEqual([...files.keys()]);
    expect(files.size).toBeGreaterThan(0);
    for (const [tile, file] of files) {
      expect(pipeline.tileResult(tile)).toBe(file);
    }
    expect(pipeline.tileResult("elsewhere")).toBeUndefined();
  });
});
