import { describe, expect, it, onTestFinished, vi } from "vitest";
import fc from "fast-check";
import { latLngToCell } from "h3-js";
import { StaticTileSource } from "./static-tile-source.js";
import type {
  FetchTileOptions,
  OsmDataSource,
  OsmTileResult,
} from "./osm-data-source.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";

// Why these tests matter: the static tile host is an opt-in in front of the
// direct Overpass race, and its whole promise is that it can never make a
// tile slower to get than today. So every way the host can fail to deliver a
// tile (it is not stored yet, an error, a bad file) must hand the tile to the
// race at once, never both at the same time. The host stores a missing tile
// itself; the client asks one question per tile and no more.

const TILE = latLngToCell(50.9384, 6.9598, 7);
const BASE = "https://tiles.example.dev";
const TILE_URL = `${BASE}/osm/v${OVERPASS_SCHEMA_VERSION}/${TILE}.json.gz`;
const REPORT_URL = `${BASE}/report/v${OVERPASS_SCHEMA_VERSION}/${TILE}`;
/** A second tile: what the host learnt from one tile must hold for others. */
const TILE2 = latLngToCell(50.95, 7.0, 7);
const TILE2_URL = `${BASE}/osm/v${OVERPASS_SCHEMA_VERSION}/${TILE2}.json.gz`;

/** A response whose body's cancel() rejects, as a torn stream's can. */
function uncancellable(status: number): Response {
  const response = new Response("x", { status });
  Object.defineProperty(response, "body", {
    value: { cancel: () => Promise.reject(new Error("cancel failed")) },
  });
  return response;
}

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

/** A scripted answer: a response, a network error, or one built per call. */
type Reply = Response | Error | ((init?: RequestInit) => Promise<Response>);

interface RecordedCall {
  method: string;
  url: string;
  signal?: AbortSignal;
  cache?: RequestCache;
}

/** The parts of a request's init the tests look at. */
function initParts(
  init: RequestInit | undefined,
): Pick<RecordedCall, "signal" | "cache"> {
  return {
    ...(init?.signal == null ? {} : { signal: init.signal }),
    ...(init?.cache === undefined ? {} : { cache: init.cache }),
  };
}

/** A fetch that answers from a script and records every call. */
function scriptedFetch(script: Record<string, Reply[]>) {
  const calls: RecordedCall[] = [];
  const impl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? "GET";
    calls.push({ method, url, ...initParts(init) });
    const queue = script[`${method} ${url}`];
    const next = queue?.shift();
    if (next === undefined) {
      return Promise.reject(new Error(`unscripted ${method} ${url}`));
    }
    if (next instanceof Error) return Promise.reject(next);
    if (typeof next === "function") return next(init);
    return Promise.resolve(next);
  }) as typeof fetch;
  return { impl, calls };
}

/** The direct race, recorded: the tests only need to know it was asked. */
class FallbackSpy implements OsmDataSource {
  readonly attribution = "fallback";
  readonly sourceId = "overpass";
  readonly calls: { tile: string; options?: FetchTileOptions }[] = [];
  private readonly started: (() => void) | undefined;
  constructor(started?: () => void) {
    this.started = started;
  }
  fetchTile(tile: string, options?: FetchTileOptions): Promise<OsmTileResult> {
    this.started?.();
    this.calls.push({ tile, ...(options === undefined ? {} : { options }) });
    return Promise.resolve({
      tile,
      features: [],
      fetchedAt: 1,
      sourceId: "overpass:test",
      schemaVersion: OVERPASS_SCHEMA_VERSION,
      skipped: [],
    });
  }
}

function json(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(
  script: Record<string, Reply[]>,
  extra: {
    noAnswerMemoryMs?: number;
    quietLimitMs?: number;
  } = {},
) {
  let clock = 1_000_000;
  let elapsed = 0;
  const fetchMock = scriptedFetch(script);
  const fallback = new FallbackSpy();
  const source = new StaticTileSource({
    baseUrl: BASE,
    fallback,
    fetchImpl: fetchMock.impl,
    now: () => clock,
    monotonicNow: () => elapsed,
    noAnswerMemoryMs: extra.noAnswerMemoryMs ?? 600_000,
    ...(extra.quietLimitMs === undefined
      ? {}
      : { quietLimitMs: extra.quietLimitMs }),
  });
  return {
    source,
    fallback,
    calls: fetchMock.calls,
    advance: (ms: number) => {
      clock += ms;
      elapsed += ms;
    },
    /** Corrects the wall clock; no time passes. */
    jumpClock: (ms: number) => {
      clock += ms;
    },
  };
}

// Why this test matters: a phone corrects its clock when it finds a network,
// which is when it downloads. On the wall clock a read would then take minus an
// hour (shown as 0) or a day, and the sum of the stages would blame the wrong
// one.
describe("what a read took, when the wall clock is corrected meanwhile", () => {
  it.each([
    ["back", -3_600_000],
    ["forward", 86_400_000],
  ])("counts the time that passed, clock moved %s", async (_way, by) => {
    let clock = 1_000_000_000;
    let elapsed = 0;
    const pass = (ms: number) => {
      elapsed += ms;
      clock += ms + by;
    };
    const source = new StaticTileSource({
      baseUrl: BASE,
      fallback: new FallbackSpy(),
      now: () => clock,
      monotonicNow: () => elapsed,
      fetchImpl: () => {
        pass(40);
        return Promise.resolve({
          status: 200,
          headers: new Headers(),
          text: () => {
            pass(30);
            return Promise.resolve(PAYLOAD);
          },
        } as unknown as Response);
      },
    });
    const parse = JSON.parse;
    vi.spyOn(JSON, "parse").mockImplementation((text) => {
      // Only the tile's: the runtime parses JSON of its own at times.
      if (text === PAYLOAD) pass(20);
      return parse(text) as unknown;
    });
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const { timings } = await source.fetchTile(TILE);
    expect(timings).toMatchObject({
      transportMs: 70,
      decodeMs: 20,
      parseMs: 0,
    });
  });
});

describe("StaticTileSource", () => {
  it("asks the host first whatever the clock reads", async () => {
    // Why this test matters: a monotonic clock may start anywhere. Taking 0 for
    // "never silent" would leave a host alone that nobody has asked yet.
    const { source, fallback, advance } = setup({
      [`GET ${TILE_URL}`]: [new Response(PAYLOAD, { status: 200 })],
    });
    advance(-5_000);
    expect((await source.fetchTile(TILE)).sourceId).toBe(
      "static:tiles.example.dev",
    );
    expect(fallback.calls).toEqual([]);
  });

  it("serves a stored tile from the host, parsed exactly like an Overpass answer", async () => {
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [new Response(PAYLOAD, { status: 200 })],
    });
    const result = await source.fetchTile(TILE);
    expect(result.tile).toBe(TILE);
    // Provenance is the data's age (its osm_base), not when we read the file:
    // a month-old file must not look freshly fetched to the cache.
    expect(result.fetchedAt).toBe(Date.parse("2026-11-11T09:00:00Z"));
    expect(result.features).toHaveLength(1);
    expect(result.osmBaseTimestamp).toBe("2026-11-11T09:00:00Z");
    expect(result.schemaVersion).toBe(OVERPASS_SCHEMA_VERSION);
    expect(result.sourceId).toBe("static:tiles.example.dev");
    expect(result.timings?.servedBy).toBe("network");
    expect(fallback.calls).toEqual([]);
    expect(calls.map(({ method, url }) => ({ method, url }))).toEqual([
      { method: "GET", url: TILE_URL },
    ]);
  });

  it("dates a stored tile without an osm_base by the time it was read", async () => {
    // Why this test matters: without any date the cache could not tell when to
    // refresh the tile.
    const bare = JSON.stringify({ version: 0.6, elements: [] });
    const { source } = setup({
      [`GET ${TILE_URL}`]: [new Response(bare, { status: 200 })],
    });
    expect((await source.fetchTile(TILE)).fetchedAt).toBe(1_000_000);
  });

  it("a speculative fetch serves a stored tile from the host", async () => {
    // Why this test matters: a background fetch that went to the public servers
    // would spend their few slots on tiles nobody waits for.
    const { source, fallback } = setup({
      [`GET ${TILE_URL}`]: [new Response(PAYLOAD, { status: 200 })],
    });
    const result = await source.fetchTile(TILE, { speculative: true });
    expect(result.sourceId).toBe("static:tiles.example.dev");
    expect(fallback.calls).toEqual([]);
  });

  for (const options of [undefined, { speculative: true }]) {
    it(`hands a missing tile to the race at once, after exactly one read (${options === undefined ? "waited for" : "speculative"})`, async () => {
      // Why this test matters: the host queues the missing cell itself, so a
      // second request, or any wait, would only delay the visitor. A miss
      // also says nothing about the next tile: it is read as usual.
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [uncancellable(404)],
        [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
      });
      const result = await source.fetchTile(TILE, options);
      expect(result.sourceId).toBe("overpass:test");
      expect(fallback.calls).toEqual([
        { tile: TILE, ...(options === undefined ? {} : { options }) },
      ]);
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
        `GET ${TILE_URL}`,
        `GET ${TILE2_URL}`,
      ]);
    });
  }

  it("a host error hands over that tile only: the next read asks the host again", async () => {
    // Why this test matters: an HTTP answer costs no wait, so there is
    // nothing to gain from leaving the host alone after one.
    const { source, fallback } = setup({
      [`GET ${TILE_URL}`]: [
        new Response("x", { status: 500 }),
        new Response(PAYLOAD, { status: 200 }),
      ],
    });
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(1);
    const next = await source.fetchTile(TILE);
    expect(next.sourceId).toBe("static:tiles.example.dev");
  });

  it("falls back at once when the host cannot be reached at all", async () => {
    // Why this test matters: such a failure costs no wait, and a second try in
    // the same moment would most often fail the same way.
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [new TypeError("Failed to fetch")],
    });
    await source.fetchTile(TILE);
    expect(calls).toHaveLength(1);
    expect(fallback.calls).toHaveLength(1);
  });

  describe("a host that does not answer at all", () => {
    // Why these tests matter: an HTTP answer of any kind costs nothing to
    // wait for. A host that never answers (a black-holed address) would then hold
    // every cold tile for the full request limit before the race, one tile
    // after another. After a network error or a timeout, so no HTTP answer,
    // the host is left alone for a while.
    const stalled = (): Reply => (init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => {
          reject(signal.reason as Error);
        });
      });

    // A different tile follows the failed one: the memory is the host's,
    // not the tile's, so a per-tile memory would fail these.
    it("after one tile's reads time out, the next tile goes to the race without asking the host", async () => {
      const { source, fallback, calls } = setup(
        {
          [`GET ${TILE_URL}`]: [stalled(), stalled()],
          [`GET ${TILE2_URL}`]: [stalled()],
        },
        { quietLimitMs: 20 },
      );
      await source.fetchTile(TILE);
      expect(calls).toHaveLength(2);
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("overpass:test");
      expect(calls).toHaveLength(2);
      expect(fallback.calls).toHaveLength(2);
    });

    it("after a network error, speculative reads skip the host too", async () => {
      // Why this test matters: the memory is the host's, whoever asks next.
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [new TypeError("Failed to fetch")],
      });
      await source.fetchTile(TILE);
      await source.fetchTile(TILE2, { speculative: true });
      expect(calls).toHaveLength(1);
      expect(fallback.calls).toHaveLength(2);
      expect(fallback.calls[1]?.options?.speculative).toBe(true);
    });

    it("a background request that failed at once leaves the host open for the next tile", async () => {
      // Why this test matters: the refresh of an old stored tile runs in the
      // background, also while a phone has no network for a moment. If its
      // silence closed the host, every visible tile of the next minutes would
      // go to the slower race.
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [new TypeError("Failed to fetch")],
        [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
      });
      const background = await source.fetchTile(TILE, { speculative: true });
      expect(background.sourceId).toBe("overpass:test");
      const visible = await source.fetchTile(TILE2);
      expect(visible.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(2);
      expect(fallback.calls).toHaveLength(1);
    });

    it("a background request that ran into the time limit closes the host for the next visible tile", async () => {
      // Why this test matters: a host that stays silent for the whole limit is
      // gone, whoever asked. Without this memory the visible tile after a
      // prefetch waits the full limit again for what is already known.
      const { source, fallback, calls } = setup(
        {
          [`GET ${TILE_URL}`]: [stalled(), stalled()],
          [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
        },
        { quietLimitMs: 20 },
      );
      const background = source.fetchTile(TILE, { speculative: true });
      expect((await background).sourceId).toBe("overpass:test");
      const visible = await source.fetchTile(TILE2);
      expect(visible.sourceId).toBe("overpass:test");
      expect(calls).toHaveLength(2);
      expect(fallback.calls).toHaveLength(2);
    });

    it("a background request that its caller stopped leaves the host open", async () => {
      // Why this test matters: a refresh is stopped as soon as a visible tile
      // needs its place. That silence is ours, not the host's.
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [stalled()],
        [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
      });
      const caller = new AbortController();
      const background = source.fetchTile(TILE, {
        speculative: true,
        signal: caller.signal,
      });
      caller.abort();
      await expect(background).rejects.toThrow();
      const visible = await source.fetchTile(TILE2);
      expect(visible.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(2);
    });

    it("an answer to a speculative read opens the host again", async () => {
      // An answer is news about the host, whoever asked for it.
      let answer: ((response: Response) => void) | undefined;
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [
          () =>
            new Promise<Response>((resolve) => {
              answer = resolve;
            }),
        ],
        [`GET ${TILE2_URL}`]: [
          new TypeError("Failed to fetch"),
          new Response(PAYLOAD, { status: 200 }),
        ],
      });
      const background = source.fetchTile(TILE, { speculative: true });
      expect((await source.fetchTile(TILE2)).sourceId).toBe("overpass:test");
      answer?.(new Response(PAYLOAD, { status: 200 }));
      await background;
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
    });

    it("reads the host again once the no-answer memory has passed", async () => {
      // Why this test matters: a memory that never ended would keep a page on
      // the slower race for its whole life after one lost request.
      const { source, calls, advance } = setup(
        {
          [`GET ${TILE_URL}`]: [
            new TypeError("Failed to fetch"),
            new Response(PAYLOAD, { status: 200 }),
          ],
        },
        { noAnswerMemoryMs: 60_000 },
      );
      await source.fetchTile(TILE);
      advance(59_999);
      await source.fetchTile(TILE);
      expect(calls).toHaveLength(1);
      advance(2);
      const result = await source.fetchTile(TILE);
      expect(result.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(2);
    });

    it.each([
      ["back", -24 * 60 * 60_000],
      ["forward", 24 * 60 * 60_000],
    ])(
      "keeps the length of the no-answer memory when the clock jumps %s",
      async (_way, by) => {
        // Why this test matters: a phone corrects its clock when it finds a
        // network. Measured on the wall clock, a jump back would keep every
        // tile on the slower race for as long as the jump, and a jump forward
        // would make the next tile wait for the silent host again.
        const { source, calls, advance, jumpClock } = setup(
          {
            [`GET ${TILE_URL}`]: [
              new TypeError("Failed to fetch"),
              new Response(PAYLOAD, { status: 200 }),
            ],
          },
          { noAnswerMemoryMs: 60_000 },
        );
        await source.fetchTile(TILE);
        jumpClock(by);
        advance(59_999);
        await source.fetchTile(TILE);
        expect(calls).toHaveLength(1);
        advance(1);
        const result = await source.fetchTile(TILE);
        expect(result.sourceId).toBe("static:tiles.example.dev");
        expect(calls).toHaveLength(2);
      },
    );

    /** A 200 whose body breaks off after `prefix` (a dropped stream). */
    const brokenBody =
      (prefix: string): Reply =>
      () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            if (prefix !== "")
              controller.enqueue(new TextEncoder().encode(prefix));
            controller.error(new TypeError("network error"));
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      };

    it("a body that fails after its headers is an answer: other tiles are still read", async () => {
      // Why this test matters: on a weak link a tile's body can go silent, or
      // the stream can drop, after the host has already answered 200. That is a failure of this tile, not a host that is gone:
      // taking it for an unreachable host sent every tile of the load to the
      // race for the whole no-answer memory.
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [
          brokenBody('{"elements":['),
          brokenBody('{"elements":['),
        ],
        [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
      });
      const first = await source.fetchTile(TILE);
      expect(first.sourceId).toBe("overpass:test");
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
      expect(fallback.calls).toHaveLength(1);
    });

    it("a second try without a network after a dropped body leaves the host open", async () => {
      // Why this test matters: the second try starts the moment a body drops,
      // which is when a phone has no network for a second. Its failure at once
      // is news about the phone; closing the host for it would send every
      // tile of the load to the slower race.
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [
          brokenBody('{"elements":['),
          new TypeError("Failed to fetch"),
        ],
        [`GET ${TILE2_URL}`]: [new Response(PAYLOAD, { status: 200 })],
      });
      expect((await source.fetchTile(TILE)).sourceId).toBe("overpass:test");
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
    });

    it("an answer that arrives after another request's failure clears the no-answer memory", async () => {
      // Why this test matters: two reads run at once; one gets no answer and
      // marks the host unreachable, then the other's answer arrives. The host
      // has just answered, so the next tile must ask it again rather than
      // race for the whole no-answer memory.
      let answerLate: ((response: Response) => void) | undefined;
      const late: Reply = () =>
        new Promise<Response>((resolve) => {
          answerLate = resolve;
        });
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [
          new TypeError("Failed to fetch"),
          new Response(PAYLOAD, { status: 200 }),
        ],
        [`GET ${TILE2_URL}`]: [late],
      });
      const pending = source.fetchTile(TILE2);
      const failed = await source.fetchTile(TILE);
      expect(failed.sourceId).toBe("overpass:test");
      answerLate?.(new Response(PAYLOAD, { status: 200 }));
      expect((await pending).sourceId).toBe("static:tiles.example.dev");
      const next = await source.fetchTile(TILE);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
    });

    /** A reply held open until the test settles it, at a clock it chose. */
    const held = () => {
      let settle: ((outcome: Response | Error) => void) | undefined;
      const reply: Reply = () =>
        new Promise<Response>((resolve, reject) => {
          settle = (outcome) => {
            if (outcome instanceof Error) reject(outcome);
            else resolve(outcome);
          };
        });
      return {
        reply,
        settle: (outcome: Response | Error) => settle?.(outcome),
      };
    };

    it("a request that fails late does not override an answer that came while it ran", async () => {
      // Why this test matters: read A goes out, read B goes out and is
      // answered after 2 s, then A fails after 45 s. The host
      // answered after A started, so A's silence says nothing new about it:
      // marking the host unreachable then sent every tile to the race for
      // the whole memory although the host had just answered.
      const a = held();
      const b = held();
      const { source, calls, advance } = setup({
        [`GET ${TILE_URL}`]: [a.reply],
        [`GET ${TILE2_URL}`]: [b.reply, new Response(PAYLOAD, { status: 200 })],
      });
      const pendingA = source.fetchTile(TILE);
      const pendingB = source.fetchTile(TILE2);
      advance(2_000);
      b.settle(new Response(PAYLOAD, { status: 200 }));
      expect((await pendingB).sourceId).toBe("static:tiles.example.dev");
      advance(43_000);
      a.settle(new TypeError("Failed to fetch"));
      expect((await pendingA).sourceId).toBe("overpass:test");
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
    });

    it("a request that started after the last answer and got none still marks the host unreachable", async () => {
      // The converse: B is answered first, then A starts and gets no answer.
      // That silence is newer than any answer, so the host is left alone.
      const a = held();
      const b = held();
      const { source, fallback, calls, advance } = setup({
        [`GET ${TILE_URL}`]: [a.reply],
        [`GET ${TILE2_URL}`]: [b.reply, new Response(PAYLOAD, { status: 200 })],
      });
      const pendingB = source.fetchTile(TILE2);
      advance(2_000);
      b.settle(new Response(PAYLOAD, { status: 200 }));
      await pendingB;
      advance(1_000);
      const pendingA = source.fetchTile(TILE);
      advance(45_000);
      a.settle(new TypeError("Failed to fetch"));
      expect((await pendingA).sourceId).toBe("overpass:test");
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("overpass:test");
      expect(calls).toHaveLength(2);
      expect(fallback.calls).toHaveLength(2);
    });

    // Why this test matters: the clock cannot order a request against an
    // answer that came in the same millisecond. A read can go out just before
    // an edge cache hit is answered, in the same millisecond: the answer is
    // newer, so the read's silence is not news. Counting answers,
    // not comparing times, tells that.
    it("a read sent in the same millisecond as another request's answer does not mark the host unreachable", async () => {
      const first = held();
      const read = held();
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [first.reply],
        [`GET ${TILE2_URL}`]: [
          read.reply,
          new Response(PAYLOAD, { status: 200 }),
        ],
      });
      const pendingFirst = source.fetchTile(TILE);
      const pendingRead = source.fetchTile(TILE2);
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      read.settle(new Response(PAYLOAD, { status: 200 }));
      expect((await pendingRead).sourceId).toBe("static:tiles.example.dev");
      first.settle(new TypeError("Failed to fetch"));
      expect((await pendingFirst).sourceId).toBe("overpass:test");
      const next = await source.fetchTile(TILE2);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls).toHaveLength(3);
    });
  });

  it("falls back when a stored file is not valid JSON", async () => {
    // Why this test matters: an error page stored in a tile's place must cost
    // the visitor a race, not the tile.
    const { source, fallback } = setup({
      [`GET ${TILE_URL}`]: [new Response("<html>", { status: 200 })],
    });
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(1);
  });

  it("rejects a stored partial answer (a remark), races the tile, and reports it once", async () => {
    // Overpass marks a timeout or memory abort with a top-level `remark`
    // and a partial elements array; the host stores an operator's gzip
    // answer on its head alone, so the reader is where it is caught.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: 'runtime error: Query timed out in "query" at line 3',
    });
    const stored = (): Response =>
      new Response(partial, { status: 200, headers: { etag: '"e1"' } });
    const reportUrl = `${REPORT_URL}?etag=${encodeURIComponent('"e1"')}`;
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [stored(), stored(), stored(), stored()],
      [`POST ${reportUrl}`]: [json(202, { status: "checking" })],
    });
    const result = await source.fetchTile(TILE);
    expect(result.sourceId).toBe("overpass:test");
    expect(fallback.calls).toHaveLength(1);
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(2);
    // The first bad read is read once more past the browser cache, later
    // ones not; one report per tile per session.
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${TILE_URL}`,
      `GET ${TILE_URL}`,
      `POST ${reportUrl}`,
      `GET ${TILE_URL}`,
    ]);
  });

  it("re-reads a bad tile past the browser cache at most once per session, speculative reads included", async () => {
    // Why this test matters: a re-read past the cache is a full download
    // from the host. A bad tile that stays bad (its replace is bounded to
    // once a day) would otherwise cost two downloads on every visit and
    // every ring warm.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const stored = (): Response =>
      new Response(partial, { status: 200, headers: { etag: '"e1"' } });
    const reportUrl = `${REPORT_URL}?etag=${encodeURIComponent('"e1"')}`;
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [stored(), stored(), stored(), stored()],
      [`POST ${reportUrl}`]: [json(202, { status: "checking" })],
    });
    await source.fetchTile(TILE, { speculative: true });
    await source.fetchTile(TILE, { speculative: true });
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(3);
    expect(calls.map((c) => `${c.method} ${c.cache ?? ""}`)).toEqual([
      "GET ",
      "GET no-cache",
      "POST ",
      "GET ",
      "GET ",
    ]);
  });

  it("makes no last ask for a bad tile when the race fails too", async () => {
    // Why this test matters: the same bad file would be downloaded a third
    // time for nothing. The host replaces it in its own time.
    const bad = (): Response => new Response("<html>", { status: 200 });
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [bad(), bad(), bad()],
    });
    const failed = new Error("all public servers failed");
    vi.spyOn(fallback, "fetchTile").mockRejectedValue(failed);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => {
      warn.mockRestore();
    });
    await expect(source.fetchTile(TILE)).rejects.toBe(failed);
    expect(calls).toHaveLength(2);
  });

  it("serves a stored answer whose remark is empty or whitespace", async () => {
    // Why this test matters: an empty remark is no mark of a cut answer;
    // refusing it would race and report a good tile.
    for (const remark of ["", " \n "]) {
      const body = JSON.stringify({ ...JSON.parse(PAYLOAD), remark });
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [
          new Response(body, { status: 200, headers: { etag: '"e1"' } }),
        ],
      });
      const result = await source.fetchTile(TILE);
      expect(result.sourceId).toBe("static:tiles.example.dev");
      expect(fallback.calls).toEqual([]);
      expect(calls).toHaveLength(1);
    }
  });

  it("logs a refused stored remark on one bounded line", async () => {
    // Why this test matters: the remark is what tells a reader why a stored
    // tile was refused; the host's operator wrote it, so its length and
    // line breaks are bounded before it reaches the console.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: `runtime error: Query timed out\n${"y".repeat(2_000)}`,
    });
    const stored = (): Response => new Response(partial, { status: 200 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { source } = setup({
        [`GET ${TILE_URL}`]: [stored(), stored()],
      });
      await source.fetchTile(TILE);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0]?.[0]);
      expect(line).toMatch(/partial answer: runtime error: Query timed out y/);
      expect(line).not.toMatch(/\n/);
      expect(line.length).toBeLessThan(500);
    } finally {
      warn.mockRestore();
    }
  });

  it("re-reads a bad tile once past the browser cache and serves the fresh copy without a report", async () => {
    // Why this test matters: the host replaces a bad tile, but the browser
    // may still hold the old bad copy in its HTTP cache. Without a re-read
    // that bypasses the cache, every visit would race the tile and report
    // an object the host no longer stores.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [
        new Response(partial, { status: 200, headers: { etag: '"old"' } }),
        new Response(PAYLOAD, { status: 200, headers: { etag: '"new"' } }),
      ],
    });
    const result = await source.fetchTile(TILE);
    expect(result.sourceId).toBe("static:tiles.example.dev");
    expect(fallback.calls).toEqual([]);
    expect(calls.map((c) => [c.method, c.cache])).toEqual([
      ["GET", undefined],
      ["GET", "no-cache"],
    ]);
  });

  // Why these tests matter: a re-read is a second full download inside
  // `transportMs`. Reported as one attempt, it reads as a slow host.
  it("counts the re-read of a bad copy as an attempt of the tile", async () => {
    const { source } = setup({
      [`GET ${TILE_URL}`]: [
        new Response("<html>", { status: 200 }),
        new Response(PAYLOAD, { status: 200 }),
      ],
    });
    const result = await source.fetchTile(TILE);
    expect(result.timings?.attempts).toBe(2);
  });

  it("counts a re-read that found no tile when the last ask brings it", async () => {
    // The read, the re-read, the failed race and the last ask.
    const { source, fallback, advance } = setup({
      [`GET ${TILE_URL}`]: [
        new Response("<html>", { status: 200 }),
        new Response(null, { status: 404 }),
        new Response(PAYLOAD, { status: 200 }),
      ],
    });
    vi.spyOn(fallback, "fetchTile").mockImplementation(() => {
      // As long as a race takes: after one that failed at once there is none.
      advance(30_000);
      return Promise.reject(new Error("race failed"));
    });
    const result = await source.fetchTile(TILE);
    expect(result.timings?.attempts).toBe(4);
  });

  it("a speculative read of a bad tile reports it once, and a later foreground read sends no second report", async () => {
    // Why this test matters: a ring warm often reaches a tile first, and the
    // cache in front keeps that read's result, so no foreground read may
    // ever see the tile. A report skipped there would leave a bad tile on
    // the host for good. The report stays once per tile per session.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const stored = (): Response =>
      new Response(partial, { status: 200, headers: { etag: '"e1"' } });
    const reportUrl = `${REPORT_URL}?etag=${encodeURIComponent('"e1"')}`;
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [stored(), stored(), stored()],
      [`POST ${reportUrl}`]: [json(202, { status: "checking" })],
    });
    await source.fetchTile(TILE, { speculative: true });
    expect(fallback.calls).toHaveLength(1);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${TILE_URL}`,
      `GET ${TILE_URL}`,
      `POST ${reportUrl}`,
    ]);
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(2);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${TILE_URL}`,
      `GET ${TILE_URL}`,
      `POST ${reportUrl}`,
      `GET ${TILE_URL}`,
    ]);
  });

  it("rejects a stored body without an elements array, and a bad tile says nothing about the host", async () => {
    const other = latLngToCell(47.0468, 8.3745, 7);
    const otherUrl = `${BASE}/osm/v${OVERPASS_SCHEMA_VERSION}/${other}.json.gz`;
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [
        new Response(JSON.stringify({ version: 0.6 }), { status: 200 }),
        new Response(JSON.stringify({ version: 0.6 }), { status: 200 }),
      ],
      [`GET ${otherUrl}`]: [new Response(PAYLOAD, { status: 200 })],
    });
    await source.fetchTile(TILE);
    expect(fallback.calls).toHaveLength(1);
    // Without an ETag nothing can be reported; the next tile is still
    // read from the host.
    const next = await source.fetchTile(other);
    expect(next.sourceId).toBe("static:tiles.example.dev");
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET", "GET"]);
  });

  it("gives every host request a time limit, and a host that does not answer in it goes to the race", async () => {
    // Without one a stalled connection to the host held the tile for as
    // long as the browser let it, while the race would have delivered it.
    const fallback = new FallbackSpy();
    const signals: AbortSignal[] = [];
    const source = new StaticTileSource({
      baseUrl: BASE,
      fallback,
      quietLimitMs: 20,
      fetchImpl: (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal == null) return;
          signals.push(signal);
          signal.addEventListener("abort", () => {
            reject(signal.reason as Error);
          });
        }),
    });
    const result = await source.fetchTile(TILE);
    expect(result.sourceId).toBe("overpass:test");
    expect(signals).toHaveLength(2);
    expect(signals.map((s) => (s.reason as Error).name)).toEqual([
      "TimeoutError",
      "TimeoutError",
    ]);
  });

  it("the time limit also covers a body that stalls after the headers", async () => {
    // Why this test matters: a host can send its headers at once and then
    // stall the body. If the limit only covered the wait for the headers,
    // the tile would hang on the body read for as long as the browser let
    // it. A real fetch ties the body to the request's signal; this fake does
    // the same.
    const fallback = new FallbackSpy();
    const source = new StaticTileSource({
      baseUrl: BASE,
      fallback,
      quietLimitMs: 20,
      fetchImpl: (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"elements":['));
            init?.signal?.addEventListener("abort", () => {
              controller.error(init.signal?.reason);
            });
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      },
    });
    const result = await source.fetchTile(TILE);
    expect(result.sourceId).toBe("overpass:test");
    expect(fallback.calls).toHaveLength(1);
  });

  it("keeps the caller's abort a hard abort under the time limit", async () => {
    // Why this test matters: a request that followed only its limit would run
    // on for up to 20 s after the page moved away.
    const controller = new AbortController();
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [new Response(PAYLOAD, { status: 200 })],
    });
    await source.fetchTile(TILE, { signal: controller.signal });
    // The signal handed to fetch follows the caller's as well as the limit.
    const signal = calls[0]?.signal;
    expect(signal).toBeDefined();
    expect(signal).not.toBe(controller.signal);
    controller.abort();
    expect(signal?.aborted).toBe(true);
    expect(fallback.calls).toEqual([]);
  });

  it("a caller abort during the re-read of a bad tile stays an abort: no report, no race", async () => {
    // Why this test matters: a re-read that fails leaves the first, bad
    // copy to decide, which reports the tile and races it. A caller who
    // gave up must get the abort instead, with nothing sent on its behalf.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const controller = new AbortController();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { source, fallback, calls } = setup({
        [`GET ${TILE_URL}`]: [
          new Response(partial, { status: 200, headers: { etag: '"first"' } }),
          (init) =>
            new Promise<Response>((_resolve, reject) => {
              const signal = init?.signal;
              signal?.addEventListener("abort", () => {
                reject(signal.reason as Error);
              });
              queueMicrotask(() => {
                controller.abort();
              });
            }),
        ],
      });
      const outcome = source.fetchTile(TILE, { signal: controller.signal });
      await expect(outcome).rejects.toMatchObject({ name: "AbortError" });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls.map((c) => `${c.method} ${c.cache ?? ""}`)).toEqual([
        "GET ",
        "GET no-cache",
      ]);
      expect(fallback.calls).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  describe("a re-read past the browser cache that failed", () => {
    for (const [failure, reread] of [
      ["a host error (500)", (): Reply => new Response("x", { status: 500 })],
      ["a network error", (): Reply => new TypeError("Failed to fetch")],
      [
        "no headers within the request limit",
        (): Reply => (init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal;
            signal?.addEventListener("abort", () => {
              reject(signal.reason as Error);
            });
          }),
      ],
    ] as const) {
      it(`a re-read that failed with ${failure} spends the allowance: the next read of the tile makes no re-read`, async () => {
        // Why this test matters: the re-read past the browser cache is a full
        // download, allowed once per tile per session. A re-read that reached
        // the host and failed produced a verdict on it, so a tile that stays
        // bad must not cost a second download on every later read.
        const partial = JSON.stringify({
          ...JSON.parse(PAYLOAD),
          remark: "runtime error: Query timed out",
        });
        const bad = (): Response => new Response(partial, { status: 200 });
        const warn = vi
          .spyOn(console, "warn")
          .mockImplementation(() => undefined);
        try {
          const { source, fallback, calls } = setup(
            { [`GET ${TILE_URL}`]: [bad(), reread(), bad()] },
            { quietLimitMs: 30 },
          );
          await source.fetchTile(TILE);
          expect(calls.map((c) => c.cache ?? "")).toEqual(["", "no-cache"]);
          await source.fetchTile(TILE);
          expect(fallback.calls).toHaveLength(2);
          expect(calls.map((c) => c.cache ?? "")).toEqual(["", "no-cache", ""]);
        } finally {
          warn.mockRestore();
        }
      });
    }
  });

  it("a re-read the caller aborted leaves the allowance for the next read of the tile", async () => {
    // Why this test matters: an abort says nothing about the host's copy
    // either; the next read of the tile may still look past the cache.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const bad = (): Response =>
      new Response(partial, { status: 200, headers: { etag: '"first"' } });
    const controller = new AbortController();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { source, calls } = setup({
        [`GET ${TILE_URL}`]: [
          bad(),
          (init) => {
            controller.abort();
            return Promise.reject(init?.signal?.reason as Error);
          },
          bad(),
          new Response(PAYLOAD, { status: 200, headers: { etag: '"new"' } }),
        ],
      });
      await expect(
        source.fetchTile(TILE, { signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
      const next = await source.fetchTile(TILE);
      expect(next.sourceId).toBe("static:tiles.example.dev");
      expect(calls.map((c) => c.cache ?? "")).toEqual([
        "",
        "no-cache",
        "",
        "no-cache",
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it("warns about a bad tile once per tile per session, speculative reads included", async () => {
    // Why this test matters: a tile that stays bad is read again on every
    // visit; a warning per read would flood the console. A ring warm often
    // reaches a tile first, and the cache in front keeps that read's result,
    // so a warning skipped there would leave the tile unnamed all session.
    const partial = JSON.stringify({
      ...JSON.parse(PAYLOAD),
      remark: "runtime error: Query timed out",
    });
    const stored = (): Response => new Response(partial, { status: 200 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { source, fallback } = setup({
        [`GET ${TILE_URL}`]: Array.from({ length: 5 }, stored),
      });
      await source.fetchTile(TILE, { speculative: true });
      expect(warn).toHaveBeenCalledTimes(1);
      await source.fetchTile(TILE, { speculative: true });
      await source.fetchTile(TILE);
      await source.fetchTile(TILE);
      expect(fallback.calls).toHaveLength(4);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("rethrows an abort instead of falling back", async () => {
    // Why this test matters: the race would fetch a tile nobody wants.
    const controller = new AbortController();
    controller.abort();
    const { source, fallback } = setup({});
    await expect(
      source.fetchTile(TILE, { signal: controller.signal }),
    ).rejects.toThrow(/abort/i);
    expect(fallback.calls).toEqual([]);
  });

  it("a caller abort during the body read stays an abort: no race, and the host is asked again", async () => {
    // Why this test matters: a body that fails after its headers is a
    // failure of the tile, but the caller giving up is not the host's
    // fault: the race would fetch a tile nobody wants.
    let reading: (() => void) | undefined;
    const bodyStarted = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const abortedMidBody: Reply = (init?: RequestInit) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal?.addEventListener("abort", () => {
            controller.error(signal.reason);
          });
        },
        pull() {
          reading?.();
          return new Promise<void>(() => {});
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    };
    const { source, fallback, calls } = setup({
      [`GET ${TILE_URL}`]: [
        abortedMidBody,
        new Response(PAYLOAD, { status: 200 }),
      ],
    });
    const caller = new AbortController();
    const pending = source.fetchTile(TILE, { signal: caller.signal });
    await bodyStarted;
    caller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fallback.calls).toEqual([]);
    const next = await source.fetchTile(TILE);
    expect(next.sourceId).toBe("static:tiles.example.dev");
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET"]);
  });

  it("a caller abort while a missing tile's body is discarded starts no race", async () => {
    // Why this test matters: the host has answered by then, so the read itself
    // does not fail. The stop must still end the tile before the public servers
    // are handed one that nobody wants.
    const caller = new AbortController();
    const missing = new Response(
      new ReadableStream<Uint8Array>({
        cancel: () => {
          caller.abort();
        },
      }),
      { status: 404 },
    );
    const { source, fallback } = setup({ [`GET ${TILE_URL}`]: [missing] });
    await expect(
      source.fetchTile(TILE, { signal: caller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fallback.calls).toEqual([]);
  });

  // Why this test matters: a limit of 0 or NaN gives every request up at once
  // and Infinity never does. Refused when built, not as a city without tiles.
  it.each([
    ["quietLimitMs", 0],
    ["quietLimitMs", -1],
    ["quietLimitMs", Number.NaN],
    ["quietLimitMs", Number.POSITIVE_INFINITY],
    ["noAnswerMemoryMs", -1],
    ["noAnswerMemoryMs", Number.NaN],
    ["noAnswerMemoryMs", Number.POSITIVE_INFINITY],
  ])("refuses the option %s = %s", (name, value) => {
    const options = { baseUrl: BASE, fallback: new FallbackSpy() };
    const build = () => new StaticTileSource({ ...options, [name]: value });
    expect(build).toThrow(RangeError);
    expect(build).toThrow(name);
  });

  it("refuses a base URL that is not http(s)", () => {
    // Why this test matters: a typo would else show only as a slow city, since
    // every tile silently goes to the race.
    expect(
      () =>
        new StaticTileSource({
          baseUrl: "ftp://x",
          fallback: new FallbackSpy(),
        }),
    ).toThrow(RangeError);
  });

  it("property: whatever the host answers, the tile is served exactly once and the race runs at most once", async () => {
    // Why this test matters: two sources for one tile is the load on the public
    // servers this class exists to avoid.
    const reply = fc.oneof(
      fc.constantFrom(200, 202, 404, 429, 500, 503).map((s) => ({ s })),
      fc.constant({ s: -1 }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(reply, { maxLength: 12 }), async (replies) => {
        const make = (r: { s: number }): Reply =>
          r.s === -1
            ? new TypeError("offline")
            : r.s === 200
              ? new Response(PAYLOAD, { status: 200 })
              : json(r.s, { status: "x" });
        const { source, fallback } = setup({
          [`GET ${TILE_URL}`]: replies.map(make),
        });
        const result = await source.fetchTile(TILE);
        expect(result.tile).toBe(TILE);
        expect(fallback.calls.length).toBeLessThanOrEqual(1);
        // Served by the host unless the race ran.
        const expectedSource =
          fallback.calls.length === 0
            ? "static:tiles.example.dev"
            : "overpass:test";
        expect(result.sourceId).toBe(expectedSource);
      }),
    );
  });
});
