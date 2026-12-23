import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
// used to throw a running download away after 45 s, ask the public servers
// and stay without a city for minutes. Each test plays one kind of line in
// fake time and counts the requests to both sides.

const TILE = latLngToCell(50.9384, 6.9598, 7);
/** Three tiles of one load. */
const TILES = [TILE, latLngToCell(50.95, 7.0, 7), latLngToCell(50.92, 6.9, 7)];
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
  /** The waits before each piece of the body. */
  readonly pieces?: readonly number[];
  /** After the last piece: the body ends, breaks off, or goes silent. */
  readonly then?: "end" | "break" | "silence";
}

const DEAD: Course = {};
const QUICK: Course = { headersAfterMs: 200, pieces: [100], then: "end" };

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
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
    if (course.headersAfterMs === undefined) await new Promise(() => undefined);
    await wait(course.headersAfterMs ?? 0);
    const pieces = course.pieces ?? [];
    const size = Math.ceil(PAYLOAD.length / pieces.length);
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        signal.addEventListener("abort", () => {
          controller.error(signal.reason);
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
    return new Response(body, { status: 200 });
  };
  const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
    const course = courses[asked.length] ?? DEAD;
    asked.push(Date.now());
    const signal = init?.signal as AbortSignal;
    return Promise.race([
      answer(course, signal),
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          givenUp.push(Date.now());
          reject(signal.reason as Error);
        });
      }),
    ]);
  }) as typeof fetch;
  return { fetchImpl, asked, givenUp };
}

/** The public servers: `outcome` after 30 s, and when they were asked. */
function publicServers(outcome: "serve" | Error) {
  const asked: number[] = [];
  const source: OsmDataSource = {
    attribution: "public",
    sourceId: "overpass",
    fetchTile: async (
      tile: string,
      _options?: FetchTileOptions,
    ): Promise<OsmTileResult> => {
      asked.push(Date.now());
      await wait(30 * S);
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

function page(courses: readonly Course[], outcome: "serve" | Error = "serve") {
  const host = hostOf(courses);
  const race = publicServers(outcome);
  const source = new StaticTileSource({
    baseUrl: "https://tiles.example.dev",
    fallback: race.source,
    fetchImpl: host.fetchImpl,
    monotonicNow: () => Date.now(),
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
    // 100 s with pauses of up to 15 s; the page used to cut it at 45 s and
    // send two or more requests to the public servers.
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
    // Why this test matters: the second try must not make a dead host dearer
    // than the 45 s it cost before, nor cost every tile of a load again.
    const { source, host, race } = page([]);
    const load = async () => {
      for (const tile of TILES) await source.fetchTile(tile);
    };
    await play(load());
    expect(host.asked).toEqual([0, 20 * S]);
    expect(race.asked).toEqual([40, 70, 100].map((s) => s * S));
  });

  it("tiles loaded side by side wait for a dead host at the same time", async () => {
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
      return source.fetchTile(TILES[1] ?? "");
    };
    await play(Promise.all([source.fetchTile(TILE), late()]));
    expect(host.asked).toEqual([0, 20 * S, 25 * S]);
    expect(race.asked).toEqual([40 * S, 45 * S]);
  });
});
