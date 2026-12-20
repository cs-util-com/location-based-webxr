import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { latLngToCell } from "h3-js";
import worker, { type QueueBatch } from "./osm-tiles-worker";
import { FakeBucket, FakeQueue } from "./testing/fake-bindings";
import type { FillMessage } from "./bindings";
import {
  BUSY_HOLD_MS,
  listPending,
  markPending,
  markVerifying,
  readDaily,
  readFailure,
  writeBusyUntil,
} from "./fill-state";
import { tileObjectKey } from "./tile-cell";

// Why these tests matter: the entry wires the bindings into the routes and
// the consumer. The consumer must acknowledge every message, also one whose
// fill threw: a retried message would send the operators the same request
// again at once; a tile that met busy operators comes back as a delayed one.

const CELL = latLngToCell(50.9384, 6.9598, 7);

function batch(messages: FillMessage[]): {
  batch: QueueBatch;
  acked: number[];
} {
  const acked: number[] = [];
  return {
    acked,
    batch: {
      messages: messages.map((body, i) => ({
        body,
        ack: () => {
          acked.push(i);
        },
      })),
    },
  };
}

describe("the worker entry", () => {
  describe("the background deadline", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    function request() {
      return new Request("https://tiles.example/" + tileObjectKey(CELL), {
        headers: { Origin: "https://gps.csutil.com" },
      });
    }

    it("settles a stalled queue send after 25 seconds", async () => {
      // Why: runtime cancellation can log the visitor's request.
      const queue = new FakeQueue();
      queue.send = vi.fn(() => new Promise<void>(() => undefined));
      const settled = vi.fn();
      await worker.fetch(
        request(),
        { TILES: new FakeBucket(), FILL_QUEUE: queue },
        { waitUntil: (work) => void work.then(settled) },
      );
      await vi.advanceTimersByTimeAsync(24999);
      expect(queue.send).toHaveBeenCalledOnce();
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledOnce();
    });

    it("records an unexpected background rejection and clears its deadline", async () => {
      // Why: a failure before enqueue reaches the outer handler alone.
      const bucket = new FakeBucket();
      const req = request();
      const clear = vi.spyOn(globalThis, "clearTimeout");
      vi.spyOn(Date, "now").mockImplementationOnce(() => {
        throw new Error("clock failed");
      });
      const work: Promise<unknown>[] = [];
      expect(
        (
          await worker.fetch(
            req,
            { TILES: bucket, FILL_QUEUE: new FakeQueue() },
            { waitUntil: (p) => void work.push(p) },
          )
        ).status,
      ).toBe(404);
      await Promise.all(work);
      expect(
        JSON.parse(bucket.textOf("state/last-request-error") ?? "null"),
      ).toMatchObject({ kind: "background", error: "clock failed" });
      expect(clear).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("returns 500 while the diagnostic write is still pending", async () => {
      // Why: a storage outage can also stall the write about it.
      const bucket = new FakeBucket();
      bucket.get = async () => {
        throw new Error("read failed");
      };
      bucket.put = () => new Promise(() => undefined);
      const work: Promise<unknown>[] = [];
      const answer = vi.fn();
      void worker
        .fetch(
          request(),
          { TILES: bucket, FILL_QUEUE: new FakeQueue() },
          { waitUntil: (p) => void work.push(p) },
        )
        .then(answer);
      await vi.advanceTimersByTimeAsync(0);
      expect(answer).toHaveBeenCalledWith(
        expect.objectContaining({ status: 500 }),
      );
      expect(work).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(25000);
      await Promise.all(work);
    });
  });
  it("answers a failed read with a private diagnosis and a readable 500", async () => {
    // Why: an escaping exception exposes the request event to the runtime log.
    const bucket = new FakeBucket();
    bucket.get = () => Promise.reject(new Error("read failed"));
    const url = "https://tiles.example/" + tileObjectKey(CELL);
    const request = new Request(url, {
      headers: { "CF-Connecting-IP": "203.0.113.7" },
    });
    const response = await worker.fetch(
      request,
      { TILES: bucket, FILL_QUEUE: new FakeQueue() },
      { waitUntil: () => undefined },
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("read failed");
    const record = bucket.textOf("state/last-request-error");
    expect(JSON.parse(record ?? "null")).toEqual({
      at: expect.any(Number),
      kind: "fetch",
      error: "read failed",
    });
  });

  it("settles background work even when a rejection cannot be described", async () => {
    // Why: the runtime can log a rejected waitUntil after the 404 was sent.
    const queue = new FakeQueue();
    queue.send = () => Promise.reject(Object.create(null));
    const work: Promise<unknown>[] = [];
    const response = await worker.fetch(
      new Request("https://tiles.example/" + tileObjectKey(CELL), {
        headers: { Origin: "https://gps.csutil.com" },
      }),
      { TILES: new FakeBucket(), FILL_QUEUE: queue },
      { waitUntil: (promise) => void work.push(promise) },
    );
    expect(response.status).toBe(404);
    expect(work).toHaveLength(1);
    await expect(Promise.all(work)).resolves.toEqual([undefined]);
  });

  it("serves requests through the routes", async () => {
    const env = { TILES: new FakeBucket(), FILL_QUEUE: new FakeQueue() };
    const response = await worker.fetch(
      new Request("https://osm-tiles.example.workers.dev/"),
      env,
      { waitUntil: () => undefined },
    );
    expect(response.status).toBe(200);
  });

  it("hands the fill of a missing tile to the runtime's waitUntil", async () => {
    const queue = new FakeQueue();
    const work: Promise<unknown>[] = [];
    const response = await worker.fetch(
      new Request(
        `https://osm-tiles.example.workers.dev/${tileObjectKey(CELL)}`,
        { headers: { Origin: "https://gps.csutil.com" } },
      ),
      { TILES: new FakeBucket(), FILL_QUEUE: queue },
      { waitUntil: (promise) => void work.push(promise) },
    );
    expect(response.status).toBe(404);
    await Promise.all(work);
    expect(queue.sent.map((m) => m.cell)).toEqual([CELL]);
  });

  it("sends a cell that met busy operators again after 10, 20 and 40 minutes, then no more", async () => {
    // Why: a busy public server is often free minutes later, and nobody may
    // ask for the cell again for hours. The sends are bounded, so a day of
    // overload costs a cell four rounds, not an endless loop.
    vi.useFakeTimers();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(new Response("busy", { status: 504 })),
      );
    try {
      const bucket = new FakeBucket();
      const queue = new FakeQueue();
      const env = { TILES: bucket, FILL_QUEUE: queue };
      let message: FillMessage | undefined = {
        cell: CELL,
        kind: "fill",
        at: 1,
      };
      let rounds = 0;
      while (message !== undefined) {
        rounds++;
        fetchSpy.mockClear();
        await worker.queue(batch([message]).batch, env);
        // Each delayed message arrives past the backoff, or it does nothing.
        expect(fetchSpy).toHaveBeenCalled();
        expect(await listPending(bucket, Date.now())).toEqual([]);
        message = queue.sent.shift();
        vi.advanceTimersByTime((queue.delays.at(-1) ?? 0) * 1000);
      }
      expect(rounds).toBe(4);
      expect(queue.delays).toEqual([630, 1230, 2430]);
    } finally {
      vi.useRealTimers();
      fetchSpy.mockRestore();
      log.mockRestore();
    }
  });

  describe("while every server is busy", () => {
    // Why these tests matter: the map servers are donated. Once all of them
    // said "busy", trying each waiting cell in turn would keep loading them
    // exactly while they are overloaded, so one shared hold stops all fills.
    const NOW = Date.parse("2026-11-11T10:00:00Z");
    const cells = [
      CELL,
      latLngToCell(47.0468, 8.3745, 7),
      latLngToCell(48, 8, 7),
    ];
    let fetchSpy: MockInstance<typeof fetch>;
    beforeEach(() => {
      vi.useFakeTimers({ now: NOW });
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(() =>
          Promise.resolve(new Response("busy", { status: 504 })),
        );
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("asks upstream for the first cell only; the others wait without losing a round", async () => {
      const bucket = new FakeBucket();
      const queue = new FakeQueue();
      const env = { TILES: bucket, FILL_QUEUE: queue };
      const messages = cells.map((cell): FillMessage => {
        return { cell, kind: "fill", at: NOW };
      });
      // Why: a delayed retry can arrive without a marker and must count while held.
      for (const { cell } of messages.slice(0, -1))
        await markPending(bucket, cell, NOW);
      for (const m of messages) await worker.queue(batch([m]).batch, env);
      // One request per operator, all of them for the first cell.
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect((await readDaily(bucket, NOW)).upstreamRequests).toBe(3);
      expect(queue.sent).toEqual(messages);
      expect(queue.delays).toEqual([630, 630, 630]);
      for (const cell of cells.slice(1)) {
        expect(await readFailure(bucket, cell)).toBeUndefined();
      }
      // Still marked as queued, so a GET does not queue them twice.
      expect(
        (await listPending(bucket, NOW)).map((p) => p.cell).sort(),
      ).toEqual(cells.slice(1).sort());
    });

    it("fills the waiting cells once the hold has passed", async () => {
      const bucket = new FakeBucket();
      const queue = new FakeQueue();
      const env = { TILES: bucket, FILL_QUEUE: queue };
      await writeBusyUntil(bucket, NOW + BUSY_HOLD_MS);
      const message: FillMessage = { cell: CELL, kind: "fill", at: NOW };
      await worker.queue(batch([message]).batch, env);
      expect(fetchSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime((queue.delays[0] ?? 0) * 1000);
      await worker.queue(batch([queue.sent[0]!]).batch, env);
      expect(fetchSpy).toHaveBeenCalled();
      expect(await listPending(bucket, Date.now())).toEqual([]);
    });

    it("every waiting cell ends, even when the servers stay busy for days", async () => {
      // Why: a held message uses up no round, so something else must end it.
      const bucket = new FakeBucket();
      const queue = new FakeQueue();
      const env = { TILES: bucket, FILL_QUEUE: queue };
      const due = cells.map((cell) => ({
        at: NOW,
        body: { cell, kind: "fill", at: NOW } as FillMessage,
      }));
      let steps = 0;
      let clock = NOW;
      while (due.length > 0) {
        if (++steps > 200) throw new Error("the messages never end");
        due.sort((a, b) => a.at - b.at);
        const next = due.shift()!;
        clock = Math.max(clock, next.at);
        vi.setSystemTime(clock);
        const before = queue.sent.length;
        await worker.queue(batch([next.body]).batch, env);
        for (let i = before; i < queue.sent.length; i++) {
          due.push({
            at: clock + (queue.delays[i] ?? 0) * 1000,
            body: queue.sent[i]!,
          });
        }
      }
      // Four rounds a cell, one request per operator each.
      expect(fetchSpy).toHaveBeenCalledTimes(cells.length * 4 * 3);
      expect(await listPending(bucket, Date.now())).toEqual([]);
    });

    it.each([
      ["older than a day", NOW - 86_400_001, undefined],
      ["without a time", undefined, undefined],
      ["beyond the backlog", NOW, "1"],
    ])("drops a held message %s", async (_name, at, max) => {
      const bucket = new FakeBucket();
      const queue = new FakeQueue();
      await writeBusyUntil(bucket, NOW + BUSY_HOLD_MS);
      await markPending(bucket, cells[1]!, NOW);
      await worker.queue(
        batch([{ cell: CELL, kind: "fill", at } as FillMessage]).batch,
        {
          TILES: bucket,
          FILL_QUEUE: queue,
          ...(max === undefined ? {} : { MAX_PENDING_FILLS: max }),
        },
      );
      expect(queue.sent).toEqual([]);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect((await listPending(bucket, NOW)).map((p) => p.cell)).toEqual([
        cells[1],
      ]);
    });

    it("still runs a verify, which asks no server", async () => {
      const bucket = new FakeBucket();
      const key = tileObjectKey(CELL);
      await bucket.put(key, "{ cut", { customMetadata: { storedAs: "raw" } });
      const etag = (await bucket.head(key))!.httpEtag;
      await writeBusyUntil(bucket, NOW + BUSY_HOLD_MS);
      await worker.queue(
        batch([{ cell: CELL, kind: "verify", at: NOW, etag }]).batch,
        { TILES: bucket, FILL_QUEUE: new FakeQueue() },
      );
      expect(bucket.objects.has(key)).toBe(false);
    });
  });

  it("does not send a busy replace again (a replace has its gap of a day)", async () => {
    const bucket = new FakeBucket();
    await bucket.put(tileObjectKey(CELL), "old");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("busy", { status: 504 }));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const queue = new FakeQueue();
    await worker.queue(batch([{ cell: CELL, kind: "replace", at: 1 }]).batch, {
      TILES: bucket,
      FILL_QUEUE: queue,
    });
    log.mockRestore();
    expect(fetchSpy).toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(queue.sent).toEqual([]);
  });

  it("acknowledges a message whose fill threw, and logs the error", async () => {
    const bucket = new FakeBucket();
    bucket.head = () => Promise.reject(new Error("R2 down"));
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b, acked } = batch([{ cell: CELL, kind: "fill", at: 1 }]);
    await worker.queue(b, env);
    expect(acked).toEqual([0]);
    expect(String(log.mock.calls[0]?.[0])).toContain("R2 down");
    log.mockRestore();
  });

  it("drops a message with an invalid cell without any request", async () => {
    const env = { TILES: new FakeBucket(), FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b, acked } = batch([
      { cell: "../x", kind: "fill", at: 1 } as FillMessage,
    ]);
    await worker.queue(b, env);
    expect(acked).toEqual([0]);
    expect(String(log.mock.calls[0]?.[0])).toContain("invalid");
    log.mockRestore();
  });

  it("runs a verify message without touching the cell's pending fill marker", async () => {
    // A verify is no fill: the cell's marker may belong to a fill queued
    // behind it, and clearing it would hide that fill from the backlog.
    const bucket = new FakeBucket();
    const key = tileObjectKey(CELL);
    await bucket.put(key, "{ cut", {
      customMetadata: { osmBase: "2026-11-11T09:00:00Z", storedAs: "raw" },
    });
    const etag = (await bucket.head(key))!.httpEtag;
    await markPending(bucket, CELL, Date.now());
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b, acked } = batch([
      { cell: CELL, kind: "verify", at: 1, etag },
    ]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(acked).toEqual([0]);
    expect(bucket.objects.has(key)).toBe(false);
    expect(bucket.objects.has(`state/pending/${CELL}`)).toBe(true);
  });

  it("clears the verify's marker when it ends, and sweeps markers a killed or lost run left", async () => {
    // The report endpoint sends no second verify while a cell's marker is
    // open; a marker left behind would hold later reports back for its
    // whole stale age, and stale ones would pile up in the listing.
    const bucket = new FakeBucket();
    const key = tileObjectKey(CELL);
    await bucket.put(key, "{ cut", {
      customMetadata: { osmBase: "2026-11-11T09:00:00Z", storedAs: "raw" },
    });
    const etag = (await bucket.head(key))!.httpEtag;
    const other = latLngToCell(47.0468, 8.3745, 7);
    await markVerifying(bucket, CELL, etag, Date.now());
    await markVerifying(bucket, other, '"x"', Date.now() - 16 * 60_000);
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b } = batch([{ cell: CELL, kind: "verify", at: 1, etag }]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(
      [...bucket.objects.keys()].filter((k) =>
        k.startsWith("state/verifying/"),
      ),
    ).toEqual([]);
  });

  it("leaves a verifying marker that names another object (a newer report)", async () => {
    // Why: a verify of an object already replaced ends after a report of
    // the new object wrote the cell's marker; clearing that marker would let
    // every further report of the new object queue another verify.
    const bucket = new FakeBucket();
    const key = tileObjectKey(CELL);
    await bucket.put(key, "{}", { customMetadata: { storedAs: "raw" } });
    const current = (await bucket.head(key))!.httpEtag;
    await markVerifying(bucket, CELL, current, Date.now());
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b } = batch([
      { cell: CELL, kind: "verify", at: 1, etag: '"replaced-object"' },
    ]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(bucket.objects.has(`state/verifying/${CELL}`)).toBe(true);
  });

  it("runs a replace under the DAILY_REPLACE_CAP var", async () => {
    const bucket = new FakeBucket();
    await bucket.put(tileObjectKey(CELL), "old", {
      customMetadata: { osmBase: "2026-11-11T09:00:00Z" },
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("busy", { status: 504 }));
    const env = {
      TILES: bucket,
      FILL_QUEUE: new FakeQueue(),
      DAILY_REPLACE_CAP: "0",
    };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b } = batch([{ cell: CELL, kind: "replace", at: 1 }]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("runs a replace message as a fill of its cell: refetched, marker cleared", async () => {
    // Why: a replace is how a reported tile the verify cannot judge bad is
    // put right; dropped as an unknown kind, every such report would be
    // answered "replacing" and nothing would ever change.
    const bucket = new FakeBucket();
    await bucket.put(tileObjectKey(CELL), "old", {
      customMetadata: { osmBase: "2026-11-11T09:00:00Z" },
    });
    await markPending(bucket, CELL, Date.now());
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("busy", { status: 504 }));
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b, acked } = batch([{ cell: CELL, kind: "replace", at: 1 }]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(fetchSpy).toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(acked).toEqual([0]);
    expect(bucket.textOf(tileObjectKey(CELL))).toBe("old");
    expect(bucket.objects.has(`state/pending/${CELL}`)).toBe(false);
  });

  it("clears its pending marker when the fill ends, also when it threw", async () => {
    // The marker is the backlog the tile route counts; one left behind by a
    // finished fill would keep other cells from being queued.
    const bucket = new FakeBucket();
    bucket.head = () => Promise.reject(new Error("R2 down"));
    await markPending(bucket, CELL, Date.now());
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b } = batch([{ cell: CELL, kind: "fill", at: 1 }]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(bucket.objects.has(`state/pending/${CELL}`)).toBe(false);
  });

  it("marks itself running while it fills, and sweeps the running marker a killed run left", async () => {
    // Serial consumer: when a message starts, any marker still flagged
    // running belongs to a run the runtime killed (CPU or wall limit).
    const bucket = new FakeBucket();
    const now = Date.now();
    const killed = latLngToCell(47.0468, 8.3745, 7);
    const waiting = latLngToCell(48.0, 8.0, 7);
    await markPending(bucket, killed, now - 60_000, true);
    await markPending(bucket, waiting, now - 1_000);
    await markPending(bucket, CELL, now - 2_000);
    // A stored tile makes the fill a no-op; the head call is where the
    // running state is observed.
    await bucket.put(tileObjectKey(CELL), "x");
    let seen: Awaited<ReturnType<typeof listPending>> = [];
    const head = bucket.head.bind(bucket);
    bucket.head = async (key) => {
      seen = await listPending(bucket, Date.now());
      return head(key);
    };
    const env = { TILES: bucket, FILL_QUEUE: new FakeQueue() };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { batch: b } = batch([{ cell: CELL, kind: "fill", at: 1 }]);
    await worker.queue(b, env);
    log.mockRestore();
    expect(seen.find((p) => p.cell === CELL)?.running).toBe(true);
    expect(seen.map((p) => p.cell)).not.toContain(killed);
    expect((await listPending(bucket, Date.now())).map((p) => p.cell)).toEqual([
      waiting,
    ]);
  });
});
