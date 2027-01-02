/**
 * Why these tests matter: the sheet's code comes over the creator's mobile
 * connection, in the middle of a visit. It must be fetched once, and a
 * fetch that failed in a dead spot must not leave "Edit" broken for the
 * rest of the visit.
 */
import { describe, expect, it, vi } from "vitest";

import { createArEditLoader } from "./ar-edit-loader.js";
import type { ArEditPart } from "./ar-gesture-host.js";
import { HostOutOfReach, LOADED_WITHIN_MS } from "./code-in-time.js";

const reachHost = () => Promise.resolve();
const PART = { createArSheet: vi.fn() } as unknown as ArEditPart;

describe("the loader of the AR editing code", () => {
  it("fetches it once, however often it is asked for", async () => {
    const fetchPart = vi.fn(() => Promise.resolve(PART));
    const loader = createArEditLoader({ fetchPart, reachHost });
    expect(await Promise.all([loader.load(), loader.load()])).toEqual([
      PART,
      PART,
    ]);
    expect(await loader.load()).toBe(PART);
    expect(fetchPart).toHaveBeenCalledTimes(1);
  });

  it("does not ask for it in a dead spot, and loads it after that", async () => {
    // Why this test matters: Chrome keeps a failed `import()` for the page's
    // life, so one try without a connection would take the editing away
    // until the page is loaded again, which ends the visit.
    const fetchPart = vi.fn(() => Promise.resolve(PART));
    const reach = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(undefined);
    const loader = createArEditLoader({ fetchPart, reachHost: reach });
    await expect(loader.load()).rejects.toBeInstanceOf(HostOutOfReach);
    expect(fetchPart).not.toHaveBeenCalled();
    expect(await loader.load()).toBe(PART);
  });

  it.each(["the host's answer", "the code"])(
    "gives up when %s does not come, and takes it when it does",
    async (stalled) => {
      // Why this test matters: a weak signal lets a request hang instead of
      // failing. The card would say "Opening…" for minutes, and each new try
      // would wait for the same request.
      vi.useFakeTimers();
      try {
        const hangs = <T>(value: T, on: string) =>
          vi
            .fn<() => Promise<T>>()
            .mockImplementationOnce(() =>
              on === stalled ? new Promise(() => {}) : Promise.resolve(value),
            )
            .mockImplementation(() => Promise.resolve(value));
        const loader = createArEditLoader({
          fetchPart: hangs(PART, "the code"),
          reachHost: hangs<unknown>(undefined, "the host's answer"),
        });
        const first = loader.load().catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(LOADED_WITHIN_MS);
        expect(await first).toBeInstanceOf(HostOutOfReach);
        expect(await loader.load()).toBe(PART);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("gives each Edit its own full wait, and keeps code that came late", async () => {
    // Why this test matters: the load ahead may have hung for 18 seconds
    // when Edit is tapped. A limit counted from there would say "did not
    // load" two seconds after the tap, though the code is about to come.
    vi.useFakeTimers();
    try {
      let arrive: (part: ArEditPart) => void = () => undefined;
      const fetchPart = vi.fn(
        () =>
          new Promise<ArEditPart>((resolve) => {
            arrive = resolve;
          }),
      );
      const reach = vi.fn(() => Promise.resolve());
      const loader = createArEditLoader({
        fetchPart,
        reachHost: reach,
        idle: (run) => {
          run();
        },
      });
      loader.ahead();
      await vi.advanceTimersByTimeAsync(LOADED_WITHIN_MS - 2000);
      const tapped = loader.load().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(7000);
      arrive(PART);
      expect(await tapped).toBe(PART);
      expect(fetchPart).toHaveBeenCalledTimes(1);
      // It is there now: no request, so none a dead spot could refuse.
      reach.mockRejectedValue(new TypeError("Failed to fetch"));
      expect(await loader.load()).toBe(PART);
      expect(reach).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands on a failure of the code itself, and tries again", async () => {
    const lost = new Error("a file is gone");
    const fetchPart = vi
      .fn<() => Promise<ArEditPart>>()
      .mockRejectedValueOnce(lost)
      .mockResolvedValue(PART);
    const loader = createArEditLoader({ fetchPart, reachHost });
    await expect(loader.load()).rejects.toBe(lost);
    expect(await loader.load()).toBe(PART);
  });

  it("loads ahead only at an idle moment, and quietly when that fails", async () => {
    // Why this test matters: nobody asked for it yet, so a failure is no
    // news, and an unhandled rejection would be reported as a broken page.
    const idle: (() => void)[] = [];
    const fetchPart = vi.fn(() => Promise.resolve(PART));
    const reach = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(undefined);
    const loader = createArEditLoader({
      fetchPart,
      reachHost: reach,
      idle: (run) => idle.push(run),
    });
    loader.ahead();
    expect(reach).not.toHaveBeenCalled();
    idle.pop()?.();
    await new Promise((done) => setTimeout(done));
    expect(await loader.load()).toBe(PART);
  });
});
