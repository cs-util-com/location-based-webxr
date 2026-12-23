/**
 * Overpass network-discipline tests.
 *
 * Why these tests matter:
 * Each network-discipline rule in `overpass-source.ts.md` gets a test here, and
 * the reason is not tidiness. The public Overpass servers are donated
 * infrastructure with roughly 1,000,000 requests/day of capacity shared by
 * every OSM application worldwide; the informal safe budget is <10,000
 * queries/day per consumer. A missing dedup or a retry storm in a library that
 * ships to phones is not a performance bug, it is an abuse of a shared resource
 * that gets everyone blocked.
 *
 * Every dependency is injected (fetch, clock, sleeper, RNG) so this file runs
 * offline, deterministically, in milliseconds, and never hits a real server.
 *
 * @see overpass-source.ts.md
 */

import { describe, it, expect, vi } from "vitest";
import { latLngToCell } from "h3-js";
import {
  OverpassSource,
  RateLimitedError,
  DEFAULT_OVERPASS_ENDPOINTS,
  DEFAULT_OPERATOR_WEIGHTS,
} from "./overpass-source.js";
import { OverpassSlotBudget } from "./slot-budget.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";
import { FETCH_RES } from "../spatial/resolutions.js";
import { operatorForUrl } from "./overpass-operators.js";

const TILE = latLngToCell(50.9413, 6.9583, FETCH_RES);
const TILE_B = latLngToCell(52.52, 13.405, FETCH_RES);

const OK_BODY = {
  version: 0.6,
  osm3s: { timestamp_osm_base: "2026-05-06T03:25:00Z" },
  elements: [
    { type: "node", id: 1, lat: 50.94, lon: 6.95, tags: { amenity: "bench" } },
  ],
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function errorResponse(status: number, headers: Record<string, string> = {}) {
  return new Response("upstream error", { status, headers });
}

/** A source wired entirely to fakes: no timers, no randomness, no network. */
function makeSource(
  fetchImpl: ReturnType<typeof vi.fn>,
  overrides: Partial<ConstructorParameters<typeof OverpassSource>[0]> = {},
) {
  const sleeps: number[] = [];
  const source = new OverpassSource({
    userAgent: "osm-h3-tests/1.0 (+https://example.invalid)",
    fetchImpl: fetchImpl as unknown as typeof fetch,
    // `random` drives TWO things since M6: the backoff jitter and the per-tile
    // endpoint draw. Zero pins both deterministically — zero jitter, and a draw
    // that always takes the heaviest operator first, so the default order is
    // lz4 → maps.mail.ru → private.coffee → z. → overpass-api.de. Tests that
    // care about the distribution rather than one sequence override it.
    random: () => 0,
    now: () => 1_000_000,
    // ONE IN-FLIGHT REQUEST, so these tests see ONE request per tile.
    //
    // Since 2026-09-22 a cold tile is RACED at two operators when the client
    // has spare concurrency, which would double the request count in every
    // assertion below - and none of these tests is about racing. They are
    // about headers, de-duplication, the retry ladder, the transport deadline
    // and the slot budget, and each would become a test about racing wearing
    // its old name.
    //
    // The race is covered in `overpass-race.test.ts`, including the invariant
    // that made it necessary: in-flight requests never exceed `maxConcurrent`,
    // racing included. A test here that wants the shipped two-wide behaviour
    // overrides this, as the bounded-concurrency pair below does.
    maxConcurrent: 1,
    sleepImpl: (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...overrides,
  });
  return { source, sleeps };
}

describe("construction guards", () => {
  it("refuses to be built without a User-Agent", () => {
    // Deliberately no default: a shared default would make every consumer of
    // this library indistinguishable to the servers, so one bad actor would
    // get all of them blocked.
    expect(() => new OverpassSource({ userAgent: "  " })).toThrow(/userAgent/);
  });

  it("refuses an empty endpoint pool", () => {
    expect(() => new OverpassSource({ userAgent: "x", endpoints: [] })).toThrow(
      /at least one endpoint/,
    );
  });
});

describe("the request itself", () => {
  it("POSTs the Overpass QL query with the identifying headers", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(DEFAULT_OVERPASS_ENDPOINTS[0]);
    expect(init.method).toBe("POST");
    expect(init.headers["User-Agent"]).toMatch(/osm-h3-tests/);
    expect(init.headers["Referer"]).toMatch(/osm-h3-tests/);

    const body = new URLSearchParams(init.body as string).get("data")!;
    expect(body).toContain("[out:json]");
    // A UNION of exact-key statements, not a key regex — the regex form was
    // measured to 504 on every tile size tried (see overpass-query.ts).
    expect(body).toContain(String.raw`nw["highway"];`);
    expect(body).not.toContain('[~"^(');
    expect(body).toContain("out geom;");
    expect(body).toMatch(/\[bbox:[-\d.]+,[-\d.]+,[-\d.]+,[-\d.]+\]/);
  });

  it("records provenance: tile, timestamp, source host and schema version", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    const result = await source.fetchTile(TILE);

    expect(result.tile).toBe(TILE);
    expect(result.fetchedAt).toBe(1_000_000);
    // Derived from the pool rather than hardcoded: the order is a measured
    // preference that is expected to change when the hosts are re-timed, and a
    // literal here turns a deliberate reorder into a spurious test failure.
    expect(result.sourceId).toBe(
      `overpass:${new URL(DEFAULT_OVERPASS_ENDPOINTS[0]!).host}`,
    );
    expect(result.schemaVersion).toBe(OVERPASS_SCHEMA_VERSION);
    expect(result.osmBaseTimestamp).toBe("2026-05-06T03:25:00Z");
    expect(result.features).toHaveLength(1);
  });
});

describe("single in-flight request per tile — the quota-burning bug", () => {
  it("two concurrent requests for the same tile make ONE network call", async () => {
    let release!: (r: Response) => void;
    const fetchImpl = vi
      .fn()
      .mockReturnValue(new Promise<Response>((r) => (release = r)));
    const { source } = makeSource(fetchImpl);

    const a = source.fetchTile(TILE);
    const b = source.fetchTile(TILE);
    release(jsonResponse(OK_BODY));

    const [ra, rb] = await Promise.all([a, b]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(source.stats.deduplicated).toBe(1);

    // THE GUARANTEE IS ONE NETWORK CALL AND ONE FEATURE SET — asserted above
    // and on the next line. This used to read `expect(ra).toBe(rb)`, i.e.
    // object identity, which was a PROXY for dedup rather than the thing
    // itself, and it stopped holding when timings arrived: a joiner now gets a
    // copy carrying its own cost, because it did not pay the originator's.
    // Identity was never the contract — nothing downstream depends on the two
    // callers sharing an object, and the features are still one array.
    expect(rb.features).toBe(ra.features);
    const kinds = [ra.timings?.servedBy, rb.timings?.servedBy].sort();
    expect(kinds).toEqual(["joined", "network"]);
  });

  it("different tiles are NOT deduplicated", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    await Promise.all([source.fetchTile(TILE), source.fetchTile(TILE_B)]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("releases the in-flight slot after completion, so a later refetch works", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);
    await source.fetchTile(TILE);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("releases the in-flight slot after FAILURE too — a failed tile is retryable", async () => {
    // Without the `.finally`, one failure would poison the tile forever: every
    // later request would await the same rejected promise.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(400)));
    const { source } = makeSource(fetchImpl, { maxRetries: 0 });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("bounded concurrency", () => {
  it("never runs more than `maxConcurrent` requests at once", async () => {
    let concurrent = 0;
    let peak = 0;
    const resolvers: (() => void)[] = [];
    const fetchImpl = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          concurrent++;
          peak = Math.max(peak, concurrent);
          resolvers.push(() => {
            concurrent--;
            resolve(jsonResponse(OK_BODY));
          });
        }),
    );
    // A SINGLE-OPERATOR POOL, so this stays a test of the semaphore rather
    // than of racing. With two operators a cold tile is raced and makes two
    // requests, and the resolver bookkeeping below - one resolver per expected
    // request - would starve. That the race itself never breaches this cap is
    // asserted directly in `overpass-race.test.ts`.
    const { source } = makeSource(fetchImpl, {
      maxConcurrent: 2,
      endpoints: ["https://lz4.overpass-api.de/api/interpreter"],
    });

    const tiles = [
      TILE,
      TILE_B,
      latLngToCell(48.137, 11.575, FETCH_RES),
      latLngToCell(53.55, 9.99, FETCH_RES),
      latLngToCell(50.11, 8.68, FETCH_RES),
    ];
    const all = Promise.all(tiles.map((t) => source.fetchTile(t)));

    // Drain one request at a time, yielding enough for the semaphore's
    // release -> next-task-starts chain to run between releases. `setTimeout`
    // rather than a microtask because that chain crosses several awaits.
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    for (let released = 0; released < tiles.length; released++) {
      await tick();
      const next = resolvers.shift();
      expect(next).toBeDefined();
      next?.();
    }
    await all;

    expect(peak).toBeLessThanOrEqual(2);
    expect(fetchImpl).toHaveBeenCalledTimes(tiles.length);
  });

  it("stays bounded whatever microtask a fresh caller arrives in", async () => {
    // Why this test matters: a queued waiter cannot increment `active` at the
    // moment its slot is released — it only learns about it one microtask
    // later, in its continuation. If the slot is merely *released* rather than
    // *handed over*, a caller arriving inside that window reads a free slot,
    // takes it, and then the waiter takes it too. The cap is exceeded, which is
    // precisely what earns a 429 from donated infrastructure.
    //
    // Which microtask the third caller lands in depends entirely on the
    // caller's own promise chain, so guessing one offset would be a coin flip
    // (the test above starts every request in a single synchronous burst and
    // therefore never opens the window at all). This sweeps the whole window.
    const tiles = [TILE, TILE_B, latLngToCell(48.137, 11.575, FETCH_RES)];

    for (let arrivalTicks = 0; arrivalTicks < 10; arrivalTicks++) {
      let concurrent = 0;
      let peak = 0;
      const resolvers: (() => void)[] = [];
      const fetchImpl = vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            concurrent++;
            peak = Math.max(peak, concurrent);
            resolvers.push(() => {
              concurrent--;
              resolve(jsonResponse(OK_BODY));
            });
          }),
      );
      const { source } = makeSource(fetchImpl, { maxConcurrent: 1 });

      const pending: Promise<unknown>[] = [
        source.fetchTile(tiles[0]!), // takes the only slot
        source.fetchTile(tiles[1]!), // queues behind it
      ];

      // Queued BEFORE the release, so it advances alongside the release chain
      // and `arrivalTicks` slides it across the whole hand-over window.
      let arrival = Promise.resolve();
      for (let i = 0; i < arrivalTicks; i++) arrival = arrival.then(() => {});
      pending.push(
        arrival.then(() => source.fetchTile(tiles[2]!)).catch(() => undefined),
      );

      resolvers.shift()?.();

      // Drain until every request has started and been answered: a count of
      // turns would be a guess at how long the chain is on a loaded machine.
      await vi.waitFor(
        () => {
          while (resolvers.length > 0) resolvers.shift()?.();
          expect(fetchImpl.mock.calls.length).toBe(tiles.length);
        },
        { timeout: 5_000, interval: 1 },
      );
      while (resolvers.length > 0) resolvers.shift()?.();
      await Promise.allSettled(pending);

      expect(peak, `third caller arriving ${arrivalTicks} microtasks in`).toBe(
        1,
      );
      expect(fetchImpl).toHaveBeenCalledTimes(tiles.length);
    }
  });
});

describe("retry, rotation and backoff", () => {
  it.each([429, 502, 503, 504])(
    "retries a %i on the NEXT endpoint",
    async (status) => {
      const fetchImpl = vi
        .fn()
        .mockImplementationOnce(() => Promise.resolve(errorResponse(status)))
        .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
      const { source } = makeSource(fetchImpl);

      const result = await source.fetchTile(TILE);

      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(fetchImpl.mock.calls[0]![0]).toBe(DEFAULT_OVERPASS_ENDPOINTS[0]);
      expect(fetchImpl.mock.calls[1]![0]).toBe(DEFAULT_OVERPASS_ENDPOINTS[1]);
      expect(result.sourceId).toContain(
        new URL(DEFAULT_OVERPASS_ENDPOINTS[1]!).host,
      );
      expect(source.stats.retries).toBe(1);
    },
  );

  it("prefers the heaviest operator without ALWAYS starting there", async () => {
    /**
     * THIS TEST REPLACES ONE THAT ASSERTED THE OPPOSITE, and the replacement is
     * deliberate rather than incidental — deleting a guard written to stop a
     * specific silent regression needs saying out loud.
     *
     * It used to read "always starts at the FIRST endpoint, whatever `random`
     * returns", and it existed for a good reason: `pickEndpoint` had started at
     * a RANDOM offset, which spread load but made the pool order decorative —
     * every client drew uniformly, so the slowest instance served its full
     * share. Measured 2026-07-28, that share was 4.2x slower than the fastest
     * host. Ordering the list without removing the random start "would have
     * looked like a fix and done nothing", so the test pinned the property.
     *
     * What the strict order then cost is what the twelfth testing session
     * reported: EVERY client tries entry 0 first, so entry 0 hands out 429s.
     * The property worth pinning is therefore no longer "always first" but
     * "usually first" — the preference survives, the herd does not.
     *
     * Both halves are asserted, because a draw that always returned the
     * heaviest would satisfy the first and reinstate the bug.
     */
    const firstHosts = new Set<string>();
    let heaviestFirst = 0;
    const draws = 200;

    for (let i = 0; i < draws; i++) {
      const fetchImpl = vi
        .fn()
        .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
      // A deterministic sweep across [0, 1) rather than Math.random, so this
      // samples the distribution exactly and cannot flake.
      const { source } = makeSource(fetchImpl, {
        random: () => (i + 0.5) / draws,
      });
      await source.fetchTile(TILE);

      const host = String(fetchImpl.mock.calls[0]![0]);
      firstHosts.add(host);
      if (operatorForUrl(host) === "fossgis") heaviestFirst++;
    }

    // THE EXPECTED SHARE IS DERIVED FROM THE WEIGHTS, not hardcoded. The
    // weights are expected to move whenever the pool is re-measured, and a
    // literal band here would turn every honest re-weighting into a spurious
    // failure — which is how a test stops being maintained. What must hold
    // across any weighting is that the draw REALISES the weights.
    const total = Object.values(DEFAULT_OPERATOR_WEIGHTS).reduce(
      (sum, w) => sum + w,
      0,
    );
    const expected = (DEFAULT_OPERATOR_WEIGHTS["fossgis"] ?? 1) / total;
    expect(heaviestFirst / draws).toBeGreaterThan(expected - 0.05);
    expect(heaviestFirst / draws).toBeLessThan(expected + 0.05);

    // …and more than one host must be able to open, or the preference has
    // quietly become the strict order again. This is the half that the test
    // this replaced would have failed.
    expect(firstHosts.size).toBeGreaterThan(1);
  });

  it("spends its first attempts on DISTINCT operators", async () => {
    // The property that makes a retry mean something, and the reason the draw
    // is over operators rather than entries. Five entries are three operators,
    // so an entry-level draw gives FOSSGIS three tickets and a 429 on one
    // predicts a 429 on the next.
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(errorResponse(429))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, { random: () => 0.42 });

    await source.fetchTile(TILE);

    const operators = fetchImpl.mock.calls.map((call) =>
      operatorForUrl(String(call[0])),
    );
    expect(new Set(operators).size).toBe(operators.length);
  });

  it("does NOT retry a non-retryable status", async () => {
    // A 400 means our query is wrong. Retrying it just burns quota to get the
    // same answer four times.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(400)));
    const { source } = makeSource(fetchImpl);

    await expect(source.fetchTile(TILE)).rejects.toThrow(/400/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  /**
   * A pool of ONE, so every retry returns to the same operator.
   *
   * The three backoff tests below are about **how long** a wait is, and since
   * 2026-08-19 that is a separate question from **whether** there is one: the
   * client no longer sleeps when the next attempt goes to a different operator
   * (see `shouldWaitBeforeRetry`). Against the default pool a single failure is
   * now followed immediately by a different host and no sleep at all, which
   * would make these assertions vacuous rather than wrong. Pinning the pool to
   * one entry isolates the duration arithmetic from the rotation policy, and
   * the rotation policy has its own tests further down.
   */
  const ONE_OPERATOR = ["https://lz4.overpass-api.de/api/interpreter"];

  it("honours `Retry-After` in seconds over its own backoff", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429, { "Retry-After": "7" }))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source, sleeps } = makeSource(fetchImpl, {
      endpoints: ONE_OPERATOR,
    });

    await source.fetchTile(TILE);
    expect(sleeps).toEqual([7000]);
  });

  it("honours an HTTP-date `Retry-After`", async () => {
    const now = Date.parse("2026-05-06T03:25:00Z");
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(503, { "Retry-After": "Wed, 06 May 2026 03:25:05 GMT" }),
      )
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source, sleeps } = makeSource(fetchImpl, {
      now: () => now,
      endpoints: ONE_OPERATOR,
    });

    await source.fetchTile(TILE);
    expect(sleeps).toEqual([5000]);
  });

  it("ends an operator's penalty on time when the wall clock is set back", async () => {
    // Why this test matters: the client hands its own clock to the budget it
    // makes. With the wall clock, a phone that corrects its time by an hour
    // would refuse every download for that hour.
    let now = 1_000_000_000;
    let elapsed = 0;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429, { "Retry-After": "7" }))
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, {
      now: () => now,
      monotonicNow: () => elapsed,
      endpoints: ONE_OPERATOR,
      maxRetries: 0,
    });
    await expect(source.fetchTile(TILE)).rejects.toThrow();
    now -= 3_600_000;
    elapsed += 6_999;
    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    elapsed += 1;
    expect((await source.fetchTile(TILE)).tile).toBe(TILE);
  });

  it("falls back to jittered exponential backoff when there is no header", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(errorResponse(504)))
      .mockImplementationOnce(() => Promise.resolve(errorResponse(504)))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    // random() = 1 - epsilon puts us at the top of each jitter window, which
    // makes the exponential growth visible instead of averaged away.
    const { source, sleeps } = makeSource(fetchImpl, {
      random: () => 0.999999,
      backoff: { baseDelayMs: 100, maxDelayMs: 10_000 },
      endpoints: ONE_OPERATOR,
    });

    await source.fetchTile(TILE);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1]!).toBeGreaterThan(sleeps[0]!);
  });

  it("does NOT sleep when the next attempt goes to a different operator", async () => {
    // THE REPORTED DEFECT (F2c). The owner saw a 429 from `lz4.overpass-api.de`
    // followed by "another 30 seconds" before anything appeared. The loop
    // rotated endpoints on every attempt AND slept the full backoff between
    // them — so the client waited for FOSSGIS's quota to recover, honouring
    // `Retry-After` up to a 30 s clamp, and then asked `maps.mail.ru`, whose
    // quota was never the problem. The sleep bought nothing for the host that
    // was about to be asked.
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429, { "Retry-After": "30" }))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source, sleeps } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    expect(sleeps).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // Entry 1 is `maps.mail.ru` — a different operator from entry 0's FOSSGIS.
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("maps.mail.ru");
  });

  it("DOES sleep once the next attempt would return to a refused operator", async () => {
    // The other half, and the reason this is not simply "never sleep". Backoff
    // is pressure relief on a QUOTA, so it belongs exactly where a quota that
    // has already refused is about to be asked again — which, with three
    // operators in the pool, is the FOURTH attempt.
    //
    // UPDATED BY M6, and the update is the improvement rather than a
    // regression in the test. Before the weighted draw the fixed order was
    // lz4 → mail.ru → z., and z. is FOSSGIS again, so the first repeat came on
    // attempt 2. The draw visits all three distinct operators before repeating
    // any, so the first repeat — and therefore the first wait — moved one
    // attempt later.
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(errorResponse(429))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source, sleeps } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    // Three fresh operators, then a repeat: exactly one wait, before the repeat.
    expect(sleeps).toHaveLength(1);
    const operators = fetchImpl.mock.calls.map((call) =>
      operatorForUrl(String(call[0])),
    );
    expect(new Set(operators.slice(0, 3)).size).toBe(3);
    expect(operators.slice(0, 3)).toContain(operators[3]);
  });

  it("never sleeps after the LAST attempt, which nothing can use", async () => {
    // A pure-waste sleep nobody reported, found while fixing F2c: the
    // retryable-status path had no `attempt >= maxRetries` guard, so the final
    // attempt slept up to 30 s and then fell out of the loop and threw. With a
    // one-entry pool every retry sleeps, which isolates the question to whether
    // the LAST one does.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(errorResponse(429, { "Retry-After": "30" })),
      );
    const { source, sleeps } = makeSource(fetchImpl, {
      endpoints: ONE_OPERATOR,
      maxRetries: 2,
    });

    await expect(source.fetchTile(TILE)).rejects.toThrow(/429/);

    // Three attempts (0, 1, 2) but only two gaps between them.
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toHaveLength(2);
  });

  it("can reach EVERY endpoint in the default pool before giving up", async () => {
    // WHY maxRetries WENT FROM 3 TO 4. The loop is `attempt <= maxRetries`, so
    // 3 gave four attempts against a five-entry pool — and under the old
    // `attempt % length` selection that made bare `overpass-api.de`
    // unreachable by any request, in the shipped configuration, with nothing
    // naming it. A host in the pool that nothing can ever ask is not a fallback,
    // it is decoration.
    //
    // Asserted on the DEFAULTS deliberately: the bug was a relationship between
    // two constants, so a test that set either of them locally would pin an
    // arrangement no user has.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(504)));
    const { source } = makeSource(fetchImpl);

    await expect(source.fetchTile(TILE)).rejects.toThrow(/attempt\(s\)/);

    const asked = new Set(fetchImpl.mock.calls.map((call) => String(call[0])));
    expect(asked.size).toBe(DEFAULT_OVERPASS_ENDPOINTS.length);
    expect([...asked].sort()).toEqual([...DEFAULT_OVERPASS_ENDPOINTS].sort());
  });

  it("gives up after maxRetries and reports how many attempts it made", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(504)));
    const { source } = makeSource(fetchImpl, { maxRetries: 2 });

    await expect(source.fetchTile(TILE)).rejects.toThrow(/3 attempt\(s\)/);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("retries a transport-level throw (DNS failure, connection reset)", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    await expect(source.fetchTile(TILE)).resolves.toMatchObject({ tile: TILE });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries an HTML error page served with status 200", async () => {
    // Real behaviour of loaded public instances: a 200 whose body is an HTML
    // "OSM3S Response" page. `.json()` throws, and that must be retryable
    // rather than a hard failure.
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>504 Gateway Timeout</html>", { status: 200 }),
      )
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    await expect(source.fetchTile(TILE)).resolves.toMatchObject({ tile: TILE });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries a 200 whose answer carries a top-level remark (a partial answer)", async () => {
    // Why this test matters: Overpass reports a timeout or a memory abort
    // inside a 200, as a top-level "remark" after a PARTIAL elements array.
    // It parses as valid JSON, so without this check the partial tile would
    // be returned and cached as if it were the whole tile, and a race would
    // let the faster, partial answer win. It must count as a failed attempt.
    const partial = {
      ...OK_BODY,
      elements: [],
      remark:
        'runtime error: Query timed out in "query" at line 1 after 26 seconds.',
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(partial))
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);

    const result = await source.fetchTile(TILE);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.features.length).toBeGreaterThan(0);
  });

  it("rejects when every answer carries a top-level remark", async () => {
    // Why this test matters: a partial answer is never the result, even when
    // no operator gives a complete one; the caller then keeps what it had.
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        jsonResponse({ ...OK_BODY, remark: "runtime error: out of memory" }),
      ),
    );
    const { source } = makeSource(fetchImpl);

    await expect(source.fetchTile(TILE)).rejects.toThrow();
  });

  it("names the refused remark in its failure, on one bounded line", async () => {
    // Why this test matters: a refused answer is diagnosed from the log
    // line alone, so it must say what the operator wrote; and an operator
    // controls that text, so one remark cannot flood the log.
    const remark = `runtime error: out of memory\n${"x".repeat(1_000)}`;
    const fetchImpl = vi.fn(() =>
      Promise.resolve(jsonResponse({ ...OK_BODY, remark })),
    );
    const { source } = makeSource(fetchImpl);

    const error = (await source
      .fetchTile(TILE)
      .catch((e: unknown) => e)) as Error;
    expect(error.message).toMatch(
      /partial answer: runtime error: out of memory x/,
    );
    expect(error.message).not.toMatch(/\n/);
    expect(error.message.length).toBeLessThan(500);
  });

  it("takes an answer whose remark is empty or whitespace as complete", async () => {
    // Why this test matters: an empty remark carries no message of a cut
    // answer; refusing it would race away a whole tile for nothing.
    for (const remark of ["", "  \n\t "]) {
      const fetchImpl = vi.fn(() =>
        Promise.resolve(jsonResponse({ ...OK_BODY, remark })),
      );
      const { source } = makeSource(fetchImpl);
      const result = await source.fetchTile(TILE);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(result.features.length).toBeGreaterThan(0);
    }
  });
});

describe("AbortSignal support, end to end", () => {
  it("rejects immediately when the signal is already aborted", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl);
    const controller = new AbortController();
    controller.abort();

    await expect(
      source.fetchTile(TILE, { signal: controller.signal }),
    ).rejects.toThrow(/aborted/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("cancels the underlying fetch when the caller aborts", async () => {
    // Asserts the BEHAVIOUR, not signal identity. The signal handed to `fetch`
    // is deliberately an internal one — see `in-flight-requests.ts` — because
    // de-duplicated callers must not inherit each other's lifetimes. What has
    // to remain true is that a lone caller's abort still reaches the wire.
    let seen: AbortSignal | undefined;
    const fetchImpl = vi
      .fn()
      .mockImplementation((_url: string, init: RequestInit) => {
        seen = init.signal ?? undefined;
        return new Promise<Response>(() => {
          /* never settles: the abort is the only way out */
        });
      });
    const { source } = makeSource(fetchImpl);
    const controller = new AbortController();

    const pending = source.fetchTile(TILE, { signal: controller.signal });
    pending.catch(() => undefined); // observed below; keep Node quiet meanwhile
    await Promise.resolve();

    expect(seen).toBeDefined();
    expect(seen?.aborted).toBe(false);
    controller.abort();
    expect(seen?.aborted).toBe(true);
    await expect(pending).rejects.toThrow();
  });

  it("an abort during a retry wait is NOT swallowed as a retryable failure", async () => {
    // Leaving an area must stop work promptly. If the abort were treated as
    // "another failed attempt" the client would keep retrying an area the user
    // has already walked away from — exactly the quota waste this class exists
    // to prevent.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(504)));
    const { source } = makeSource(fetchImpl, {
      // ONE ENTRY, so a retry wait actually happens. Since 2026-08-19 the
      // client skips the wait when the next attempt goes to a different
      // operator, and against the default pool that means the first failure is
      // followed straight by another host — this test would then abort on the
      // SECOND gap rather than the first, quietly testing something else.
      // Pinning the pool keeps it about the abort.
      endpoints: ["https://lz4.overpass-api.de/api/interpreter"],
      sleepImpl: () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        return Promise.reject(error);
      },
    });

    await expect(source.fetchTile(TILE)).rejects.toThrow(/aborted/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("the slot budget gates dispatch", () => {
  // Why these tests matter:
  // This is where "do not trip the rate limit on a phone" is actually enforced.
  // Everything else in this file is about recovering WELL from a failure; these
  // are about not making the request at all.

  it("does NOT dispatch when the budget is spent, and says how long to wait", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const budget = new OverpassSlotBudget({ slots: 1, now: () => 1_000_000 });
    budget.penalise(30_000);

    const { source } = makeSource(fetchImpl, { budget });

    await expect(source.fetchTile(TILE)).rejects.toThrow(RateLimitedError);
    // The assertion that matters: ZERO requests, not "a request that failed".
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(source.stats.requests).toBe(0);
    expect(source.stats.rateLimited).toBe(1);
  });

  it("carries the wait on the error, so a caller can schedule a retry", async () => {
    const budget = new OverpassSlotBudget({ slots: 1, now: () => 1_000_000 });
    budget.penalise(30_000);
    const { source } = makeSource(vi.fn(), { budget });

    await expect(source.fetchTile(TILE)).rejects.toMatchObject({
      name: "RateLimitedError",
      retryAfterMs: 30_000,
    });
  });

  it("releases the slot after success, so the next tile can be fetched", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const budget = new OverpassSlotBudget({ slots: 1 });
    const { source } = makeSource(fetchImpl, { budget });

    await source.fetchTile(TILE);
    expect(budget.available).toBe(1);
    await source.fetchTile(TILE_B);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("releases the slot after FAILURE too — otherwise one bad tile costs the allocation", async () => {
    // The leak this guards: a slot taken and never returned looks exactly like
    // a permanent rate limit, and it would compound with every failed tile
    // until the client stopped fetching entirely.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(400)));
    const budget = new OverpassSlotBudget({ slots: 1 });
    const { source } = makeSource(fetchImpl, { budget });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(budget.available).toBe(1);
  });

  it("penalises the SHARED budget on a 429, attributed to the refusing operator", async () => {
    // A second tile requested in the same tick must not walk into the same wall
    // and earn a second strike. The penalty belongs to the client, not to the
    // request that discovered it.
    //
    // CHANGED 2026-08-19 (F2c, DEC-U2). This test used to assert an
    // UNQUALIFIED `msUntilAvailable()` of 42 s and that the very next tile was
    // refused — i.e. it pinned the defect: one operator's 429 stopping the
    // client reaching the other two. The sharing it was written to protect is
    // still asserted, now per operator.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(errorResponse(429, { "Retry-After": "42" })),
      );
    const budget = new OverpassSlotBudget({ slots: 2, now: () => 1_000_000 });
    const { source } = makeSource(fetchImpl, { budget, maxRetries: 0 });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    // The draw with `random: () => 0` opens on lz4.overpass-api.de, a FOSSGIS
    // mirror, so that is the quota the 429 spent.
    expect(budget.msUntilAvailable(["fossgis"])).toBe(42_000);
    expect(budget.availableFor("fossgis")).toBe(0);
    expect(budget.availableFor("vk-maps")).toBeGreaterThan(0);
  });

  it("falls back to a measured default penalty when 429 carries no Retry-After", async () => {
    // Measured recovery on the public instances is ~30 s. Erring slightly long
    // costs latency; erring short costs another strike.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(429)));
    const budget = new OverpassSlotBudget({ slots: 2, now: () => 1_000_000 });
    const { source } = makeSource(fetchImpl, { budget, maxRetries: 0 });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(budget.msUntilAvailable(["fossgis"])).toBeGreaterThanOrEqual(30_000);
  });
});

describe("one operator's 429 does not block the others (F2c, DEC-U2)", () => {
  /**
   * WHY THESE TESTS MATTER. The owner reported "a 429, then another thirty
   * seconds before anything appeared". Round one fixed one mechanism that
   * produces that number — the retry sleeping before it rotated — and left a
   * second untouched: a single 429 penalised ONE GLOBAL slot budget, so the
   * client stopped dispatching to every operator for ~35 s. On a cold start
   * with an empty cache that is 35 s of blank screen.
   *
   * DEC-U2 chose to fix the second without first reproducing which one the
   * owner actually hit, so these tests are the evidence that the second is
   * gone; nothing here proves which mechanism caused the original report, and
   * the docs say so rather than claiming otherwise.
   */

  it("sends the NEXT tile to a live operator instead of refusing it", async () => {
    // The whole point: FOSSGIS said no, VK never did, and VK is reachable in
    // the same tick.
    const fetchImpl = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(
          url.includes("overpass-api.de")
            ? errorResponse(429, { "Retry-After": "35" })
            : jsonResponse(OK_BODY),
        ),
      );
    const budget = new OverpassSlotBudget({ slots: 2, now: () => 1_000_000 });
    const { source } = makeSource(fetchImpl, { budget, maxRetries: 0 });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    fetchImpl.mockClear();

    await expect(source.fetchTile(TILE_B)).resolves.toBeDefined();
    const asked = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(asked.every((url) => !url.includes("overpass-api.de"))).toBe(true);
  });

  it("refuses the tile once EVERY operator is blocked, so the cache can step in", async () => {
    // The other half of the contract, and the one a careless fix deletes.
    // `CachingSource` serves a stale copy and `area-loader` backs its prefetch
    // off ONLY on `RateLimitedError`; if the budget stops throwing it when
    // there is genuinely nowhere to go, both silently stop working.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(errorResponse(429, { "Retry-After": "35" })),
      );
    const budget = new OverpassSlotBudget({ slots: 2, now: () => 1_000_000 });
    const { source } = makeSource(fetchImpl, { budget });

    // maxRetries defaults to 4 over a pool of three operators, so one tile is
    // enough to collect a refusal from all of them.
    await expect(source.fetchTile(TILE)).rejects.toThrow();

    await expect(source.fetchTile(TILE_B)).rejects.toThrow(RateLimitedError);
  });

  it("reports the SOONEST recovery, not the longest, when everything is blocked", async () => {
    // This number becomes `RateLimitedError.retryAfterMs`, which the prefetch
    // sleeps on. Reporting the longest would idle past the moment the
    // faster-recovering operator could legitimately have been asked again.
    const budget = new OverpassSlotBudget({ slots: 2, now: () => 1_000_000 });
    budget.penalise(35_000, "fossgis");
    budget.penalise(12_000, "vk-maps");
    budget.penalise(20_000, "private.coffee");
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, { budget });

    await expect(source.fetchTile(TILE)).rejects.toMatchObject({
      name: "RateLimitedError",
      retryAfterMs: 12_000,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("the select-key list is overridable", () => {
  it("uses a narrowed list when one is supplied", async () => {
    // For a self-hosted or otherwise unusual instance. Widening is the safe
    // direction; the option exists so a consumer is not stuck with our list.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, {
      selectKeys: ["building", "highway"],
    });

    await source.fetchTile(TILE);
    const init = fetchImpl.mock.calls[0]![1];
    const body = new URLSearchParams(init.body as string).get("data")!;
    expect(body).toContain(String.raw`nw["building"];`);
    expect(body).not.toContain(String.raw`nw["landuse"];`);
  });
});

describe("attempt-level diagnostics", () => {
  // Why these tests matter:
  // The first real end-to-end fetch took FOUR requests to land one tile, with
  // stats.rateLimited === 0 — so three attempts failed on something else and
  // retry-with-rotation is what produced the data. `stats` counted the retries
  // but not what they were, so the cause was unknowable without re-running
  // against the live API and burning quota to find out.
  //
  // The on-device walk needs this answered, and the walk is expensive to repeat.
  // Recording the outcome of each attempt is the cheap way to make one walk
  // conclusive instead of suggestive.

  it("records the status of every attempt, in order", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(504))
      .mockResolvedValueOnce(errorResponse(504))
      .mockResolvedValueOnce(jsonResponse(OK_BODY));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    expect(source.stats.attempts.map((a) => a.status)).toEqual([504, 504, 200]);
  });

  it("names the endpoint each attempt used, so rotation can be judged", async () => {
    // Rotation buys failover across one operator's backends. Whether it is
    // actually helping — or whether every attempt hit the same backend — is not
    // answerable from a retry count.
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(504))
      .mockResolvedValueOnce(jsonResponse(OK_BODY));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    for (const attempt of source.stats.attempts) {
      expect(attempt.endpoint).toMatch(/^https:\/\//);
    }
    expect(source.stats.attempts).toHaveLength(2);
  });

  it("records a transport failure with no status rather than dropping it", async () => {
    // A DNS failure or a dropped connection has no HTTP status. Omitting those
    // attempts would make the log claim fewer requests than were really made —
    // the one direction of error that under-reports quota use.
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(jsonResponse(OK_BODY));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);

    expect(source.stats.attempts).toHaveLength(2);
    expect(source.stats.attempts[0]!.status).toBeUndefined();
    expect(source.stats.attempts[0]!.error).toMatch(/ECONNRESET/);
  });

  it("keeps the attempt log bounded, so a long session cannot grow it forever", async () => {
    // A walking user fetches for hours. An unbounded diagnostic array is a slow
    // memory leak in the one component that must survive a long field session.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, { maxAttemptLog: 3 });

    for (let i = 0; i < 10; i++) {
      await source.fetchTile(`${TILE.slice(0, -1)}${i}`);
    }

    expect(source.stats.attempts.length).toBeLessThanOrEqual(3);
    // The RECENT attempts are the ones worth keeping — a failure being
    // diagnosed is nearly always the latest one.
    expect(source.stats.requests).toBe(10);
  });

  it("counts requests and attempts consistently", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(504))
      .mockResolvedValueOnce(jsonResponse(OK_BODY));
    const { source } = makeSource(fetchImpl);

    await source.fetchTile(TILE);
    expect(source.stats.attempts).toHaveLength(source.stats.requests);
  });
});

describe("the attempt log stays consistent with the request count", () => {
  /**
   * WHY THIS MATTERS. `stats.attempts` is the diagnostic the on-device walk
   * depends on to answer "how much quota did a tile actually cost?", and the
   * suite already asserts `attempts.length === requests`. That invariant had a
   * hole: a 200 whose body is not JSON is recorded once with its status, then
   * `toResult`'s `.json()` throws and the catch recorded it a SECOND time.
   *
   * An instance answering 200 with an HTML error page is precisely the case the
   * log exists to diagnose — it is what "four requests, rateLimited === 0"
   * looked like — so over-reporting exactly there is the worst place for it.
   */
  it("records ONE attempt for a 200 whose body is not JSON", async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        new Response("<html>Gateway problem</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      ),
    ) as unknown as typeof fetch;

    const source = new OverpassSource({
      userAgent: "test",
      fetchImpl,
      maxRetries: 1,
      sleepImpl: () => Promise.resolve(),
    });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(source.stats.attempts).toHaveLength(source.stats.requests);
  });

  it("still records an attempt when the dispatch itself fails", async () => {
    // The other direction: a transport failure produced no status and no
    // record above, so the catch must add one. Dropping it would make the log
    // claim fewer requests than were made — under-reporting quota use.
    const fetchImpl = vi.fn(() =>
      Promise.reject(new TypeError("network down")),
    ) as unknown as typeof fetch;

    const source = new OverpassSource({
      userAgent: "test",
      fetchImpl,
      maxRetries: 1,
      sleepImpl: () => Promise.resolve(),
    });

    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(source.stats.attempts).toHaveLength(source.stats.requests);
    expect(source.stats.attempts.every((a) => a.error !== undefined)).toBe(
      true,
    );
  });
});

describe("per-attempt transport deadline", () => {
  // WHY THIS EXISTS AT ALL. Until 2026-09-20 `dispatch` passed only the
  // caller's signal, so there was NO transport bound: `[timeout:180]` bounds
  // Overpass's server-side EXECUTION, not a socket that accepts a connection
  // and then goes quiet. A field test measured `overpass.private.coffee`
  // holding a request for 199 s before answering, and the true worst case was
  // whatever TCP/OS timeout happened to apply - i.e. outside this codebase.
  //
  // 45 s comes from a swept simulation over the measured per-host latency
  // distribution (deadline in {15,20,30,35,45,60,90,120,180,210,none}): mean
  // time-to-first-geometry 114.2 s unbounded against 59.7 s at 45 s, p90
  // 336.3 s against 115.1 s. The knee sits between 30 s and 35 s - below it the
  // deadline starts killing `maps.mail.ru`'s genuine ~31-35 s successes and
  // costs more than it saves. 45 s rather than the point optimum of 35 s
  // because 35 s is tuned to the maximum of a three-sample distribution, which
  // is guaranteed to be too tight in the field.

  it("bounds a request that would otherwise hang forever", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject((init.signal as AbortSignal).reason as Error),
          );
        }),
    );
    const { source } = makeSource(fetchImpl, {
      requestTimeoutMs: 40,
      maxRetries: 0,
    });
    await expect(source.fetchTile(TILE)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("makes the deadline RETRYABLE, not a hard abort - the whole point", async () => {
    // THE LOAD-BEARING ASSERTION. `isAbortError` matches `name ===
    // "AbortError"` and the attempt loop RETHROWS those instead of retrying, so
    // spelling the deadline as `controller.abort()` would convert every slow
    // request into a dead tile rather than a move to the next endpoint. In
    // simulation that mistake costs single-cycle success 97.0% -> 54.9%.
    // `AbortSignal.timeout` yields a `TimeoutError`, which the loop treats as a
    // retryable transport failure - the same distinction `terrarium.ts` already
    // relies on in this package.
    let call = 0;
    const fetchImpl = vi.fn((_url: string, init: { signal?: AbortSignal }) => {
      call += 1;
      if (call === 1) {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject((init.signal as AbortSignal).reason as Error),
          );
        });
      }
      return Promise.resolve(jsonResponse({ elements: [] }));
    });
    const { source } = makeSource(fetchImpl, { requestTimeoutMs: 40 });

    const result = await source.fetchTile(TILE);

    // It recovered on the NEXT endpoint rather than failing the tile.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.tile).toBe(TILE);
    // And the two attempts went to different endpoints, which is what makes the
    // deadline useful rather than merely shorter.
    expect(fetchImpl.mock.calls[0]?.[0]).not.toBe(fetchImpl.mock.calls[1]?.[0]);
  });

  it("still honours the caller's abort as a HARD abort", async () => {
    // The deadline must not blunt cancellation: a caller who navigates away
    // wants the tile abandoned, not retried onto another endpoint.
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_url: string, init: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject((init.signal as AbortSignal).reason as Error),
          );
        }),
    );
    const { source } = makeSource(fetchImpl, { requestTimeoutMs: 60_000 });

    const pending = source.fetchTile(TILE, { signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    // One attempt only: an abort is not retried.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("can be switched off for a self-hosted instance, and the OFF is observable", async () => {
    // A private instance with no competition may legitimately want to wait, and
    // the pool's own `[timeout:180]` is the only other bound.
    //
    // ASSERTS THAT THE SIGNAL NEVER FIRES, and getting to that took two
    // attempts. The first version of this test checked only that one request
    // went out - which a `fetchImpl` resolving immediately does under a 45 s
    // deadline too, so it passed whether the opt-out worked or not (raised in
    // review of PR #475). The second checked that NO signal reached `fetch`,
    // which is also wrong: the in-flight de-duplication supplies one on every
    // request, deadline or no deadline. What the opt-out actually controls is
    // whether that signal ever ABORTS on its own.
    let captured: AbortSignal | undefined;
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      captured = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        setTimeout(() => resolve(jsonResponse({ elements: [] })), 60);
      });
    });
    const { source } = makeSource(fetchImpl, {
      requestTimeoutMs: undefined,
      sleepImpl: () => Promise.resolve(),
    });

    await source.fetchTile(TILE);

    expect(captured).toBeInstanceOf(AbortSignal);
    expect(captured?.aborted).toBe(false);
  });

  it("DOES fire when a deadline is configured, so the test above means something", async () => {
    // The counterweight. Without it, a change that removed the deadline
    // entirely would satisfy the opt-out test and nothing would notice.
    let captured: AbortSignal | undefined;
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      captured = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        setTimeout(() => resolve(jsonResponse({ elements: [] })), 60);
      });
    });
    const { source } = makeSource(fetchImpl, {
      requestTimeoutMs: 10,
      sleepImpl: () => Promise.resolve(),
    });

    await source.fetchTile(TILE).catch(() => undefined);

    expect(captured?.aborted).toBe(true);
    expect((captured?.reason as Error | undefined)?.name).toBe("TimeoutError");
  });
});

describe("the draw learns which operators are actually serving", () => {
  /**
   * WHY THESE TESTS MATTER. `operator-health.ts` is unit-tested on its own, and
   * a tracker that nothing feeds is a tracker that does nothing. These are the
   * WIRING: that the source classifies each attempt correctly, and that the
   * classification reaches the draw.
   *
   * The classification is the part worth pinning, because three outcomes look
   * alike from here and mean opposite things - a 504 is the host refusing us, a
   * 400 is our own malformed query, and an abort is the caller leaving. Getting
   * the middle one wrong would walk the whole pool one endpoint at a time while
   * the query stayed broken.
   */
  const FOSSGIS = "https://lz4.overpass-api.de/api/interpreter";
  const VK = "https://maps.mail.ru/osm/tools/overpass/api/interpreter";

  /** Which endpoint each call went to, in order. */
  function endpointsHit(fetchImpl: ReturnType<typeof vi.fn>): string[] {
    return fetchImpl.mock.calls.map((call) => String(call[0]));
  }

  it("moves the draw away from an operator that keeps refusing", async () => {
    // THE ITEM, end to end. `private.coffee` served 2 of 5 production tiles on
    // 2026-09-21, both of them past the shipped 45 s deadline; a static weight
    // keeps sending traffic there all session. With a real random draw over
    // many tiles, an operator that always 504s must end up receiving a smaller
    // share than it started with.
    let seed = 1;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const fetchImpl = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(
          String(url).includes("lz4")
            ? errorResponse(504)
            : jsonResponse(OK_BODY),
        ),
      );
    const { source } = makeSource(fetchImpl, {
      endpoints: [FOSSGIS, VK],
      random,
      maxRetries: 3,
    });

    // THE FIRST ENDPOINT OF EACH TILE, which is what the DRAW chose. An earlier
    // version of this test took the LAST call instead, and was therefore
    // vacuous: the failing host can never be the last call, so the share read
    // as zero whether or not the draw had learned anything. Caught by reverting
    // the wiring and watching the test stay green.
    const firstChoices: string[] = [];
    for (let i = 0; i < 40; i++) {
      await source.fetchTile(TILE);
      const first = endpointsHit(fetchImpl)[0];
      if (first !== undefined) firstChoices.push(first);
      fetchImpl.mockClear();
    }

    const share =
      firstChoices.filter((url) => url.includes("lz4")).length /
      firstChoices.length;
    // FOSSGIS starts at 4 of 7 by base weight. After a session of refusals it
    // must be well below that - the exact figure depends on the draw, so this
    // pins the DIRECTION, which is the claim.
    expect(share).toBeLessThan(0.3);
  });

  it("does NOT demote an operator for a 400 - that is our query, not their host", async () => {
    // A malformed query is reported honestly by whichever host happens to get
    // it. Counting that against the host would walk the pool while the bug
    // stayed, and the next session would start from a poisoned prior.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(errorResponse(400)));
    const { source } = makeSource(fetchImpl, { endpoints: [FOSSGIS, VK] });

    await expect(source.fetchTile(TILE)).rejects.toThrow(/400/);

    // The next tile must still start where the base weights say - with
    // `random: () => 0` that is the heaviest operator, FOSSGIS.
    fetchImpl.mockClear();
    fetchImpl.mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    await source.fetchTile(TILE_B);

    expect(endpointsHit(fetchImpl)[0]).toBe(FOSSGIS);
  });

  it("does NOT demote an operator because the caller aborted", async () => {
    // An abort says the user left, not that the host was failing - it may have
    // been about to answer perfectly.
    const controller = new AbortController();
    const fetchImpl = vi.fn().mockImplementation(() => {
      controller.abort();
      return Promise.reject(
        new DOMException("The operation was aborted.", "AbortError"),
      );
    });
    const { source } = makeSource(fetchImpl, { endpoints: [FOSSGIS, VK] });

    await expect(
      source.fetchTile(TILE, { signal: controller.signal }),
    ).rejects.toThrow();

    fetchImpl.mockClear();
    fetchImpl.mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    await source.fetchTile(TILE_B);

    expect(endpointsHit(fetchImpl)[0]).toBe(FOSSGIS);
  });

  it("draws exactly as the constants say on the very first fetch", async () => {
    // A fresh session must not be a different experiment from the one the
    // weights describe. Nothing has been observed, so nothing is scaled.
    const fetchImpl = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(OK_BODY)));
    const { source } = makeSource(fetchImpl, { endpoints: [FOSSGIS, VK] });

    await source.fetchTile(TILE);

    expect(endpointsHit(fetchImpl)[0]).toBe(FOSSGIS);
  });
});
