import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuietLimit } from "./quiet-limit.js";

// Why these tests matter: the limit decides between "this download is slow"
// and "this connection is dead". Taking the first for the second throws away
// megabytes on exactly the lines where they were hardest to get; missing the
// second leaves a page without its city.

/** A body the test feeds by hand. */
function handBody() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
  });
  return {
    response: new Response(body),
    send: (bytes: Uint8Array) => {
      controller.enqueue(bytes);
    },
    end: () => {
      controller.close();
    },
  };
}

const bytes = (text: string) => new TextEncoder().encode(text);

describe("QuietLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends a request that stayed quiet for the whole limit, as a TimeoutError", async () => {
    // Why this test matters: a caller's stop is an AbortError and ends the
    // tile; a limit must be told apart from it, or a slow host ends the tile.
    const limit = new QuietLimit(20_000);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(limit.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(limit.signal.aborted).toBe(true);
    expect((limit.signal.reason as Error).name).toBe("TimeoutError");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts anew with every piece of the body, however long the whole takes", async () => {
    const limit = new QuietLimit(20_000);
    const { response, send, end } = handBody();
    const text = limit.readText(response);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(19_999);
      send(bytes("x"));
    }
    await vi.advanceTimersByTimeAsync(19_999);
    end();
    expect(await text).toBe("x".repeat(10));
    expect(limit.signal.aborted).toBe(false);
    limit.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads the text exactly as the response's own text() does", async () => {
    // Why this test matters: a piece can end in the middle of a letter, and
    // half of the world's street names have letters of two and more bytes.
    const limit = new QuietLimit(20_000);
    const { response, send, end } = handBody();
    const name = bytes("\uFEFFStraße 東京");
    const text = limit.readText(response);
    for (const byte of name) send(Uint8Array.of(byte));
    end();
    expect(await text).toBe("Straße 東京");
    expect(await limit.readText(new Response(null))).toBe("");
    limit.stop();
  });
});

it("a thread that was busy for longer than the limit does not take the wait for a silence", async () => {
  // Why this test matters: the demo builds its city in the worker that also
  // downloads. While it builds, bytes that arrived wait in the queue. A single
  // timer over the whole limit would be the first thing to run afterwards and
  // would end a download that never paused.
  const limit = new QuietLimit(400);
  const { response, send, end } = handBody();
  const text = limit.readText(response);
  setTimeout(() => {
    send(bytes("came"));
    end();
  }, 450);
  const until = performance.now() + 600;
  while (performance.now() < until);
  await expect(text).resolves.toBe("came");
  expect(limit.signal.aborted).toBe(false);
  limit.stop();
});
