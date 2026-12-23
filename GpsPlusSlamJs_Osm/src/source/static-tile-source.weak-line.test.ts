import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { latLngToCell } from "h3-js";
import { StaticTileSource } from "./static-tile-source.js";
import type {
  FetchTileOptions,
  OsmDataSource,
  OsmTileResult,
} from "./osm-data-source.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";

// Why these tests matter: on a weak line the tile host is the fast way to a
// city and the public servers are the slow one, shared by everybody. The page
// that throws a running download away, or takes one lost connection for a
// dead host, stays without a city for minutes. Each test plays one kind of
// line in fake time and counts the requests to both sides.

const TILE = latLngToCell(50.9384, 6.9598, 7);
const TILE2 = latLngToCell(50.95, 7.0, 7);
/** Three tiles of one load. */
const TILES = [TILE, TILE2, latLngToCell(50.92, 6.9, 7)];
const HOST = "static:tiles.example.dev";
const PUBLIC = "overpass:test";
const S = 1_000;

const PAYLOAD = JSON.stringify({
  version: 0.6,
  osm3s: { timestamp_osm_base: "2026-11-11T09:00:00Z" },
  elements: [
    {
      type: "node",
      id: 1,
      lat: 50.9384,
      lon: 6.9598,
      tags: { amenity: "bench" },
    },
  ],
});

/** How the host behaves for one request. */
interface Course {
  /** When the headers come; never when absent. */
  readonly headersAfterMs?: number;
  /** The request fails at once, as it does without a network. */
  readonly failsAtOnce?: boolean;
  /** The connection is refused after this wait, before any headers. */
  readonly refusedAfterMs?: number;
  /** 200 when absent. */
  readonly status?: number;
  /** The waits before each piece of the body. */
  readonly pieces?: readonly number[];
  /** After the last piece: the body ends, breaks off, or goes silent. */
  readonly then?: "end" | "break" | "silence";
}

const DEAD: Course = {};
const NO_NETWORK: Course = { failsAtOnce: true };
const QUICK: Course = { headersAfterMs: 200, pieces: [100], then: "end" };

/** Calls `stop` when `signal` aborts, at once when it already has. */
function onAbort(signal: AbortSignal, stop: () => void): void {
  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop, { once: true });
}

/**
 * Resolves after `ms`, or rejects with the signal's reason the moment it
 * aborts, as a real request does.
 */
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal === undefined) return;
    onAbort(signal, () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    });
  });

/** A host that plays `courses`, one per request, and notes when it was asked. */
function hostOf(courses: readonly Course[]) {
  const asked: number[] = [];
  /** When each request was given up by the page. */
  const givenUp: number[] = [];
  const answer = async (
    course: Course,
    signal: AbortSignal,
  ): Promise<Response> => {
    if (course.failsAtOnce === true) throw new TypeError("Failed to fetch");
    if (course.refusedAfterMs !== undefined) {
      await wait(course.refusedAfterMs, signal);
      throw new TypeError("Failed to fetch");
    }
    if (course.headersAfterMs === undefined) await new Promise(() => undefined);
    await wait(course.headersAfterMs ?? 0, signal);
    const pieces = course.pieces ?? [];
    const size = Math.ceil(PAYLOAD.length / pieces.length);
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        onAbort(signal, () => {
          // As Chromium does it: once the headers are in, the body fails with
          // an AbortError, also when it was the time limit that ran out.
          controller.error(new DOMException("aborted", "AbortError"));
        });
        const play = async () => {
          for (const [i, ms] of pieces.entries()) {
            await wait(ms);
            if (signal.aborted) return;
            controller.enqueue(
              new TextEncoder().encode(PAYLOAD.slice(i * size, (i + 1) * size)),
            );
          }
          if (course.then === "end") controller.close();
          if (course.then === "break") {
            controller.error(new TypeError("network error"));
          }
        };
        void play();
      },
    });
    return new Response(body, { status: course.status ?? 200 });
  };
  const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
    const course = courses[asked.length] ?? DEAD;
    asked.push(Date.now());
    const signal = init?.signal as AbortSignal;
    return Promise.race([
      answer(course, signal),
      new Promise<never>((_resolve, reject) => {
        onAbort(signal, () => {
          givenUp.push(Date.now());
          reject(signal.reason as Error);
        });
      }),
    ]);
  }) as typeof fetch;
  return { fetchImpl, asked, givenUp };
}

/**
 * The public servers: `outcome` after `tookMs`, and when they were asked.
 * Without `hearStop` a stop does not end their wait.
 */
function publicServers(
  outcome: "serve" | Error,
  tookMs: number,
  hearStop = true,
) {
  const asked: number[] = [];
  const source: OsmDataSource = {
    attribution: "public",
    sourceId: "overpass",
    fetchTile: async (
      tile: string,
      options?: FetchTileOptions,
    ): Promise<OsmTileResult> => {
      asked.push(Date.now());
      await wait(tookMs, hearStop ? options?.signal : undefined);
      if (outcome !== "serve") throw outcome;
      return {
        tile,
        features: [],
        fetchedAt: 1,
        sourceId: PUBLIC,
        schemaVersion: OVERPASS_SCHEMA_VERSION,
        skipped: [],
      };
    },
  };
  return { source, asked };
}

function page(
  courses: readonly Course[],
  outcome: "serve" | Error = "serve",
  extra: { readonly noAnswerMemoryMs?: number } = {},
  raceMs = 30 * S,
  raceHearsStop = true,
) {
  const host = hostOf(courses);
  const race = publicServers(outcome, raceMs, raceHearsStop);
  const source = new StaticTileSource({
    baseUrl: "https://tiles.example.dev",
    fallback: race.source,
    fetchImpl: host.fetchImpl,
    monotonicNow: () => Date.now(),
    ...extra,
  });
  return { source, host, race };
}

/** Runs the clock until `load` settled; the result and when it came. */
async function play<T>(load: Promise<T>): Promise<{ value: T; atMs: number }> {
  let atMs = Number.NaN;
  const settled = load.finally(() => {
    atMs = Date.now();
  });
  settled.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(30 * 60 * S);
  // A timer left behind would keep a worker busy for nothing.
  expect(vi.getTimerCount()).toBe(0);
  return { value: await settled, atMs };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a tile over a weak line", () => {
  it("keeps a download that still brings bytes, however long it takes", async () => {
    // 100 s with pauses of up to 15 s: a limit on the whole download would cut
    // it and send two or more requests to the public servers.
    const slow: Course = {
      headersAfterMs: 5 * S,
      pieces: Array.from({ length: 12 }, (_, i) => (i % 3 === 2 ? 15 : 6) * S),
      then: "end",
    };
    const { source, host, race } = page([slow]);
    const { value, atMs } = await play(source.fetchTile(TILE));
    expect(value.sourceId).toBe(HOST);
    expect(atMs).toBeGreaterThan(100 * S);
    expect(host.asked).toHaveLength(1);
    expect(race.asked).toHaveLength(0);
  });

  it("counts the wait for the body from the headers on", async () => {
    // Why this test matters: headers after 15 s and the first bytes 10 s later
    // are a slow line with a sign of life in each limit. Counted from the
    // request on, that download would be cut at 20 s.
    const late: Course = {
      headersAfterMs: 15 * S,
      pieces: [10 * S],
      then: "end",
    };
    const { source, host } = page([late]);
    const { value, atMs } = await play(source.fetchTile(TILE));
    expect(value.sourceId).toBe(HOST);
    expect(atMs).toBe(25 * S);
    expect(host.asked).toHaveLength(1);
  });

  // Why this test matters: too early cuts a line that only paused, too late
  // leaves the visitor in front of an empty city.
  it.each<[string, Course, number]>([
    ["no headers come", DEAD, 20 * S],
    [
      "the body stops after its first bytes",
      { headersAfterMs: S, pieces: [S], then: "silence" },
      22 * S,
    ],
  ])(
    "notices a dead connection 20 s after its last sign: %s",
    async (_name, course, at) => {
      const { source, host } = page([course]);
      await play(source.fetchTile(TILE));
      expect(host.givenUp[0]).toBe(at);
    },
  );

  // Why this test matters: on a lossy line a dead connection is most often
  // that one connection. A new one brings the tile in seconds, while the
  // public servers need minutes for a dense city.
  it.each<[string, Course, number]>([
    ["no headers came", DEAD, 20 * S],
    [
      "the body went silent",
      { headersAfterMs: S, pieces: [S], then: "silence" },
      22 * S,
    ],
    [
      "the body broke off",
      { headersAfterMs: S, pieces: [S], then: "break" },
      2 * S,
    ],
  ])(
    "asks the host once more on a new connection: %s",
    async (_name, course, at) => {
      const { source, host, race } = page([course, QUICK]);
      const { value, atMs } = await play(source.fetchTile(TILE));
      expect(value.sourceId).toBe(HOST);
      expect(host.asked).toEqual([0, at]);
      expect(atMs).toBe(at + 300);
      expect(race.asked).toEqual([]);
      // The lost try is part of what the tile cost.
      expect(value.timings).toMatchObject({
        attempts: 2,
        transportMs: at + 300,
      });
    },
  );

  it("a host that stays dead costs one wait of 40 s, not one per tile", async () => {
    // Why this test matters: the second try must not make every tile of a
    // load wait for a dead host again.
    const { source, host, race } = page([]);
    const load = async () => {
      for (const tile of TILES) await source.fetchTile(tile);
    };
    await play(load());
    expect(host.asked).toEqual([0, 20 * S]);
    expect(race.asked).toEqual([40, 70, 100].map((s) => s * S));
  });

  it("tiles loaded side by side wait for a dead host at the same time", async () => {
    // Why this test matters: one after another they would add 40 s per tile.
    const { source, host, race } = page([]);
    await play(Promise.all(TILES.map((tile) => source.fetchTile(tile))));
    expect(host.asked).toHaveLength(2 * TILES.length);
    expect(race.asked).toEqual(TILES.map(() => 40 * S));
  });

  it("does not try again when another tile found the host dead meanwhile", async () => {
    // Why this test matters: a tile asked for late in the first tile's wait
    // would else wait its own two limits for what is already known.
    const { source, host, race } = page([]);
    const late = async () => {
      await wait(25 * S);
      return source.fetchTile(TILE2);
    };
    await play(Promise.all([source.fetchTile(TILE), late()]));
    expect(host.asked).toEqual([0, 20 * S, 25 * S]);
    expect(race.asked).toEqual([40 * S, 45 * S]);
  });

  // Why these tests matter: a second try that fails at once is the phone's
  // missing network and says nothing about the host, so the silence of the
  // first try decides. If the host answered another tile during that silence,
  // closing it would send every tile of the next 10 min to the slower public
  // servers; if it answered nobody, the next tile would wait for it in vain.
  it("stays open when an answer overtook the silence and the second try failed at once", async () => {
    const missing: Course = { headersAfterMs: 100, status: 404 };
    const { source, host, race } = page([DEAD, missing, NO_NETWORK, QUICK]);
    const first = source.fetchTile(TILES[0]!);
    const second = wait(5 * S).then(() => source.fetchTile(TILES[1]!));
    const third = wait(21 * S).then(() => source.fetchTile(TILES[2]!));
    const { value } = await play(Promise.all([third, first, second]));
    expect(host.asked).toEqual([0, 5 * S, 20 * S, 21 * S]);
    expect(value[0].sourceId).toBe(HOST);
    expect(race.asked).toEqual([5 * S + 100, 20 * S]);
  });

  it("is left alone when nothing overtook the silence and the second try failed at once", async () => {
    const { source, host, race } = page([DEAD, NO_NETWORK, QUICK]);
    const first = source.fetchTile(TILES[0]!);
    const next = wait(21 * S).then(() => source.fetchTile(TILES[1]!));
    await play(Promise.all([first, next]));
    expect(host.asked).toEqual([0, 20 * S]);
    expect(race.asked).toEqual([20 * S, 21 * S]);
  });

  it("is left alone when the second try was silent too, after an answer in between", async () => {
    // Why this test matters: that answer is older than the second silence. Kept
    // open for it, a host that died in the middle of a load would cost the next
    // tile another 40 s.
    const missing: Course = { headersAfterMs: 100, status: 404 };
    const { source, host } = page([DEAD, missing, DEAD, QUICK]);
    const first = source.fetchTile(TILES[0]!);
    const second = wait(5 * S).then(() => source.fetchTile(TILES[1]!));
    const third = wait(41 * S).then(() => source.fetchTile(TILES[2]!));
    await play(Promise.all([first, second, third]));
    expect(host.asked).toEqual([0, 5 * S, 20 * S]);
  });

  // Why this test matters: a host that sent headers a moment ago is there; the
  // line is what fails. Left alone after that, it would lose every tile of the
  // next 10 min to the slower public servers.
  it.each<["break" | "silence"]>([["break"], ["silence"]])(
    "stays open when the second try is silent after a body that ended in a %s",
    async (then) => {
      const cut: Course = { headersAfterMs: S, pieces: [S], then };
      const { source, host, race } = page([cut, DEAD, QUICK]);
      const load = async () => {
        await source.fetchTile(TILE);
        return source.fetchTile(TILE2);
      };
      expect((await play(load())).value.sourceId).toBe(HOST);
      expect(host.asked).toHaveLength(3);
      expect(race.asked).toHaveLength(1);
    },
  );
});

// Why these tests matter: the public servers fail most often under load, and
// by then the line or the host may long be back. Without a last ask the page
// ends without a city although the host would answer at once.
describe("when the public servers fail too", () => {
  const failed = new Error("all public servers failed");

  it("asks the host a last time, although it was silent before", async () => {
    // Why this test matters: a last ask that obeyed the no-answer memory would
    // never happen in the case it is made for.
    const { source, host, race } = page([DEAD, DEAD, QUICK], failed);
    const { value, atMs } = await play(source.fetchTile(TILE));
    expect(value.sourceId).toBe(HOST);
    expect(host.asked).toEqual([0, 20 * S, 70 * S]);
    expect(race.asked).toEqual([40 * S]);
    expect(atMs).toBe(70 * S + 300);
    // Two silent tries, the failed race and this ask. One attempt with a
    // transport of over a minute would read as a slow host.
    expect(value.timings).toMatchObject({
      attempts: 4,
      transportMs: 70 * S + 300,
    });
  });

  it("counts the failed race for a tile that found the host left alone", async () => {
    // Why this test matters: the last ask is that tile's first request to the
    // host, so counting requests to the host alone would say nothing failed.
    const { source, host } = page([DEAD, DEAD, DEAD, QUICK], failed);
    const load = async () => {
      await source.fetchTile(TILE).catch(() => undefined);
      await wait(60 * S);
      return source.fetchTile(TILE2);
    };
    const { value } = await play(load());
    expect(host.asked).toHaveLength(4);
    expect(value.timings).toMatchObject({
      attempts: 2,
      transportMs: 30 * S + 300,
    });
  });

  it("ends with the public servers' own error when the host is still silent", async () => {
    // Why this test matters: callers tell a rate limit from other failures by
    // the error's class and wait accordingly.
    const { source, host, race } = page([], failed);
    const { value } = await play(
      source.fetchTile(TILE).catch((error: unknown) => error),
    );
    expect(value).toBe(failed);
    expect(host.asked).toEqual([0, 20 * S, 70 * S]);
    expect(race.asked).toHaveLength(1);
  });

  it("a dead host costs one last ask a minute, not one per tile", async () => {
    // Why this test matters: without the pause every tile of a load would add
    // 20 s of waiting for a host that is gone.
    const { source, host, race } = page([], failed);
    const load = async () => {
      for (const tile of TILES) {
        await source.fetchTile(tile).catch(() => undefined);
      }
    };
    await play(load());
    // The first last ask ends at 90 s; the tile that fails at 120 s makes
    // none, the one at 150 s does.
    expect(race.asked).toEqual([40, 90, 120].map((s) => s * S));
    expect(host.asked).toEqual([0, 20, 70, 150].map((s) => s * S));
  });

  // Why this test matters: a host that answered one tile is back for all, also
  // when that answer came while another tile's last ask was still silent.
  // The memory of 34 s has ended at 75 s, so the second tile asks the host, and
  // a pause from 90 s to 124 s would still refuse its last ask.
  it.each<[string, number, number]>([
    ["ends that pause", 17 * S, 122 * S],
    ["during a silent last ask lets none begin", 100, 105 * S + 100],
  ])("an answer of the host %s", async (_name, headersAfterMs, lastAskAt) => {
    const missing: Course = { headersAfterMs, status: 404 };
    const { source, host } = page([DEAD, DEAD, DEAD, missing, QUICK], failed, {
      noAnswerMemoryMs: 34 * S,
    });
    const next = wait(75 * S).then(() => source.fetchTile(TILE2));
    const first = source.fetchTile(TILE).catch(() => undefined);
    const { value } = await play(Promise.all([next, first]));
    expect(value[0].sourceId).toBe(HOST);
    expect(host.asked).toHaveLength(5);
    expect(host.asked.at(-1)).toBe(lastAskAt);
  });

  it("asks a last time when a public server's body ran into its time limit", async () => {
    // Why this test matters: that failure is an AbortError although nobody
    // stopped the load. Taken for a stop, it would end the load without a tile.
    const { source, host } = page(
      [DEAD, DEAD, QUICK],
      new DOMException("aborted", "AbortError"),
    );
    const { value } = await play(source.fetchTile(TILE));
    expect(value.sourceId).toBe(HOST);
    expect(host.asked).toHaveLength(3);
  });

  it.each<[string, number, number]>([
    ["while the public servers are asked", 50 * S, 2],
    ["during the last ask", 75 * S, 3],
  ])(
    "stays an abort when the caller stops it %s",
    async (_name, stopAtMs, asked) => {
      // Why this test matters: a last ask for a tile nobody wants any more would
      // take the line from the tile that replaced it.
      const { source, host } = page([], failed);
      const caller = new AbortController();
      const load = source.fetchTile(TILE, { signal: caller.signal });
      const stop = wait(stopAtMs).then(() => {
        caller.abort();
      });
      const { value, atMs } = await play(
        Promise.all([load.catch((error: unknown) => error), stop]),
      );
      expect(value[0]).toMatchObject({ name: "AbortError" });
      // At once: a load that ends only with the wait it was in holds its
      // caller for up to half a minute.
      expect(atMs).toBe(stopAtMs);
      expect(host.asked).toHaveLength(asked);
    },
  );

  // Why these tests matter: a page loads several tiles side by side, so they
  // also run out of servers side by side. One request is enough to learn that
  // the host is still dead, and one answer is enough to ask for the others.
  describe("for several tiles at once", () => {
    const SIX_DEAD = TILES.flatMap(() => [DEAD, DEAD]);
    const hostTile = expect.objectContaining({ sourceId: HOST }) as unknown;
    const settledAt = async (load: Promise<OsmTileResult>) => {
      const outcome = await load.catch((error: unknown) => error);
      return { outcome, atMs: Date.now() };
    };

    it("asks a dead host once, and ends all of them with that one silence", async () => {
      const { source, host } = page([], failed);
      const { value } = await play(
        Promise.all(TILES.map((tile) => settledAt(source.fetchTile(tile)))),
      );
      expect(host.asked.slice(6)).toEqual([70 * S]);
      expect(value).toEqual(
        TILES.map(() => ({ outcome: failed, atMs: 90 * S })),
      );
    });

    it("asks once when that connection is refused", async () => {
      // No answer either: the others would be refused as well, one after another.
      const { source, host } = page(
        [...SIX_DEAD, { refusedAfterMs: 3 * S }, QUICK, QUICK],
        failed,
      );
      const { value } = await play(
        Promise.all(TILES.map((tile) => settledAt(source.fetchTile(tile)))),
      );
      expect(host.asked).toHaveLength(7);
      expect(value.map((v) => v.outcome)).toEqual(TILES.map(() => failed));
    });

    it("brings every tile when the host is back, without waiting for a whole tile", async () => {
      // A tile that gave up because another one was asking would be missing
      // although the host has it.
      const slow: Course = { headersAfterMs: S, pieces: [15 * S], then: "end" };
      const { source, host } = page([...SIX_DEAD, slow, slow, slow], failed);
      const { value } = await play(
        Promise.all(TILES.map((tile) => source.fetchTile(tile))),
      );
      expect(value.map((v) => v.sourceId)).toEqual(TILES.map(() => HOST));
      expect(host.asked.slice(6)).toEqual([70 * S, 71 * S, 71 * S]);
    });

    const FOUR = [...TILES, latLngToCell(50.9, 7.1, 7)];
    const EIGHT_DEAD = FOUR.flatMap(() => [DEAD, DEAD]);
    const LATE: Course = {
      headersAfterMs: 15 * S,
      pieces: [100],
      then: "end",
    };

    it("asks for all the waiting tiles at the first answer, not for one after another", async () => {
      // Why this test matters: the first answer says all there is to learn about
      // the host. In a queue behind it each tile would wait for the headers of
      // every tile before it, on exactly the lines where headers come late.
      const { source, host } = page(
        [...EIGHT_DEAD, LATE, LATE, LATE, LATE],
        failed,
      );
      const { value } = await play(
        Promise.all(FOUR.map((tile) => settledAt(source.fetchTile(tile)))),
      );
      expect(host.asked.slice(8)).toEqual([70, 85, 85, 85].map((s) => s * S));
      expect(value.map((v) => v.atMs)).toEqual(
        [85, 100, 100, 100].map((s) => s * S + 100),
      );
      expect(value).toEqual(
        FOUR.map(() => expect.objectContaining({ outcome: hostTile })),
      );
    });

    it("a silence after that answer costs its own tile only", async () => {
      // Why this test matters: the host answered a moment ago, so one request
      // that then gets lost is no reason to end the others without asking.
      const { source } = page(
        [...EIGHT_DEAD, LATE, DEAD, QUICK, QUICK],
        failed,
      );
      const { value } = await play(
        Promise.all(FOUR.map((tile) => settledAt(source.fetchTile(tile)))),
      );
      expect(value.map((v) => v.outcome)).toEqual([
        hostTile,
        failed,
        hostTile,
        hostTile,
      ]);
    });

    it("hands the ask on when its caller stops, and lets a waiting caller stop at once", async () => {
      // A stopped request says nothing about the host, so the tile that waited
      // for it must not end with it.
      const { source, host } = page([...SIX_DEAD, DEAD, QUICK], failed);
      const callers = [new AbortController(), new AbortController()];
      const stops = [75 * S, 72 * S].map(async (ms, i) => {
        await wait(ms);
        callers[i]!.abort();
      });
      const loads = TILES.map((tile, i) =>
        settledAt(source.fetchTile(tile, { signal: callers[i]?.signal })),
      );
      const { value } = await play(Promise.all([...loads, ...stops]));
      expect(value[0]).toMatchObject({
        outcome: { name: "AbortError" },
        atMs: 75 * S,
      });
      expect(value[1]).toMatchObject({
        outcome: { name: "AbortError" },
        atMs: 72 * S,
      });
      expect(value[2]).toMatchObject({
        outcome: { sourceId: HOST },
        atMs: 75 * S + 300,
      });
      expect(host.asked.slice(6)).toEqual([70 * S, 75 * S]);
    });
  });

  // Why these tests matter: with its slots spent, the client of the public
  // servers refuses in 0 ms. The host was asked a moment ago, so asking again
  // costs a third wait of 20 s, or a second 404, and learns nothing new.
  it.each<[string, readonly Course[], number, number]>([
    ["was silent", [DEAD, DEAD, QUICK], 0, 2],
    ["was silent, just below the gap", [DEAD, DEAD, QUICK], 10 * S - 1, 2],
    ["has no such tile", [{ headersAfterMs: 0, status: 404 }, QUICK], 0, 1],
    ["failed", [{ headersAfterMs: 0, status: 503 }, QUICK], 0, 1],
  ])(
    "makes no last ask when they refuse right after the host %s",
    async (_name, courses, raceMs, asked) => {
      const { source, host } = page(courses, failed, {}, raceMs);
      const load = source.fetchTile(TILE).catch((error: unknown) => error);
      expect((await play(load)).value).toBe(failed);
      expect(host.asked).toHaveLength(asked);
    },
  );

  it("makes the last ask once 10 s have passed since the host was asked", async () => {
    // The other side of that gap: a line has had time to come back.
    const { source } = page([DEAD, DEAD, QUICK], failed, {}, 10 * S);
    const { value } = await play(source.fetchTile(TILE));
    expect(value.sourceId).toBe(HOST);
  });

  it("makes the last ask after a refusal in 0 ms for a tile that never asked the host", async () => {
    // Why this test matters: that tile found the host left alone, so nothing
    // was asked a moment ago, and this ask is the only way back to the host.
    const { source, host } = page([NO_NETWORK, QUICK], failed, {}, 0);
    const load = async () => {
      await source.fetchTile(TILE).catch(() => undefined);
      return source.fetchTile(TILE2);
    };
    expect((await play(load())).value.sourceId).toBe(HOST);
    expect(host.asked).toHaveLength(2);
  });

  it("the pause of the last asks ends with a shorter memory of the silence", async () => {
    // Why this test matters: a caller that sets a short memory wants the host
    // asked again soon. A longer pause would refuse the last ask to a tile that
    // the memory already lets ask twice.
    const { source, host } = page(
      [DEAD, DEAD, DEAD, NO_NETWORK, QUICK],
      failed,
      { noAnswerMemoryMs: 5 * S },
    );
    const load = async () => {
      await source.fetchTile(TILE).catch(() => undefined);
      await wait(6 * S);
      return source.fetchTile(TILE2);
    };
    expect((await play(load())).value.sourceId).toBe(HOST);
    expect(host.asked).toEqual([0, 20, 70, 96, 126].map((s) => s * S));
  });

  // Why this test matters: callers tell "stopped" from "failed" by the name
  // AbortError. A stop with a reason of its own, or a server whose failure
  // comes in the same moment, would else be shown as an error and retried.
  it.each<[string, number, boolean]>([
    ["the host is asked", 10 * S, true],
    ["the public servers are asked", 50 * S, true],
    // They fail at 70 s with their own error, not with the reason of the stop.
    ["the public servers fail", 70 * S, false],
    ["the last ask runs", 75 * S, true],
  ])(
    "a stop while %s is an AbortError whatever failed with it",
    async (_name, stopAtMs, raceHearsStop) => {
      const { source } = page([], failed, {}, 30 * S, raceHearsStop);
      const caller = new AbortController();
      const load = source.fetchTile(TILE, { signal: caller.signal });
      const stop = wait(stopAtMs).then(() => {
        caller.abort(new Error("the page went away"));
      });
      const { value } = await play(
        Promise.all([load.catch((error: unknown) => error), stop]),
      );
      expect(value[0]).toMatchObject({ name: "AbortError" });
    },
  );
});

// Why these tests matter: the two tries can fail in three ways each, and what
// is remembered of the host depends on both. One wrong pair sends every tile of
// the next 10 min to the slower public servers, or lets each wait for a dead
// host.
describe("what two failed tries say about the host", () => {
  const CUT: Course = { headersAfterMs: S, pieces: [S], then: "break" };
  it.each<[string, Course, Course, number, "open" | "left alone"]>([
    ["a cut body, a cut body", CUT, CUT, 2, "open"],
    ["a cut body, silence", CUT, DEAD, 2, "open"],
    ["a cut body, a network error", CUT, NO_NETWORK, 2, "open"],
    ["silence, a cut body", DEAD, CUT, 2, "open"],
    ["silence, silence", DEAD, DEAD, 2, "left alone"],
    ["silence, a network error", DEAD, NO_NETWORK, 2, "left alone"],
    // No second try after an error at once, whatever it would have met.
    ["a network error, (a cut body)", NO_NETWORK, CUT, 1, "left alone"],
    ["a network error, (silence)", NO_NETWORK, DEAD, 1, "left alone"],
    ["a network error, (the same)", NO_NETWORK, NO_NETWORK, 1, "left alone"],
  ])("%s", async (_name, first, second, tries, host_) => {
    const { source, host, race } = page([first, second]);
    const load = async () => {
      await source.fetchTile(TILE);
      const asked = host.asked.length;
      await source.fetchTile(TILE2);
      return asked;
    };
    expect((await play(load())).value).toBe(tries);
    expect(race.asked).toHaveLength(2);
    expect(host.asked.length > tries).toBe(host_ === "open");
  });
});

it.each<[string, readonly Course[], "serve" | Error]>([
  ["the host's tile", [QUICK], "serve"],
  ["a tile after a dead connection", [DEAD, QUICK], "serve"],
  ["a missing tile", [{ headersAfterMs: 0, status: 404 }], "serve"],
  ["a tile that nobody had", [], new Error("all public servers failed")],
])(
  "leaves no timer behind the moment it settles: %s",
  async (_name, courses, outcome) => {
    // Why this test matters: a quiet limit that nobody stopped ends itself
    // after 20 s, so a look at the end of a course cannot see it. Until then it
    // wakes the worker every 2 s, once per request.
    const { source } = page(courses, outcome);
    const timers = source
      .fetchTile(TILE)
      .catch(() => undefined)
      .then(() => vi.getTimerCount());
    expect((await play(timers)).value).toBe(0);
  },
);

it("property: any courses of the host and the public servers keep the bounds", async () => {
  // Why this test matters: the rules for tries, memory and last ask meet in
  // orders no single course above plays. Whatever the order, a tile ends once,
  // the public servers are asked once per tile at most and only for a tile the
  // host did not bring, and the host three times at most.
  const failed = new Error("all public servers failed");
  const course = fc.constantFrom<Course>(
    QUICK,
    DEAD,
    NO_NETWORK,
    { refusedAfterMs: 3 * S },
    { headersAfterMs: 100, status: 404 },
    { headersAfterMs: 100, status: 503 },
    { headersAfterMs: S, pieces: [S], then: "break" },
    { headersAfterMs: S, pieces: [S], then: "silence" },
    { headersAfterMs: 19 * S, pieces: [19 * S, 19 * S], then: "end" },
  );
  await fc.assert(
    fc.asyncProperty(
      fc.array(course, { maxLength: 9 }),
      fc.constantFrom<"serve" | Error>("serve", failed),
      fc.constantFrom(0, 5 * S, 10 * S, 30 * S),
      fc.constantFrom(0, 5 * S, 60 * S, 600 * S),
      fc.array(fc.nat(60 * S), { minLength: 1, maxLength: TILES.length }),
      async (courses, outcome, raceMs, noAnswerMemoryMs, startsMs) => {
        const { source, host, race } = page(
          courses,
          outcome,
          { noAnswerMemoryMs },
          raceMs,
        );
        const loads = startsMs.map(async (ms, i) => {
          await wait(ms);
          return source.fetchTile(TILES[i]!).catch((error: unknown) => error);
        });
        const { value } = await play(Promise.all(loads));
        const tiles = value.length;
        const isStored = (v: unknown): v is OsmTileResult =>
          (v as OsmTileResult).sourceId === HOST;
        const byHost = value.filter(isStored);
        const notByHost = value.filter((v) => !isStored(v));
        const endOf = (v: unknown) =>
          v === failed ? "failed" : (v as OsmTileResult).sourceId;
        const other = outcome === "serve" ? PUBLIC : "failed";
        expect(notByHost.map(endOf)).toEqual(notByHost.map(() => other));
        expect(race.asked.length).toBeLessThanOrEqual(tiles);
        expect(race.asked.length).toBeGreaterThanOrEqual(tiles - byHost.length);
        expect(host.asked.length).toBeLessThanOrEqual(
          (outcome === "serve" ? 2 : 3) * tiles,
        );
        // One tile alone: its attempts are its requests and the failed race.
        const alone = tiles === 1 ? byHost : [];
        expect(alone.map((v) => v.timings?.attempts)).toEqual(
          alone.map(() => host.asked.length + race.asked.length),
        );
      },
    ),
  );
});
