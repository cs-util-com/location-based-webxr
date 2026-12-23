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
  /** After the last piece: the body ends, or nothing comes any more. */
  readonly then?: "end" | "silence";
}

const DEAD: Course = {};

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
          if (course.then !== "silence") controller.close();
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
});
