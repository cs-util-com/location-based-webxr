import { afterEach, expect, it, vi } from "vitest";

import { spzOf } from "./spz-spawn.js";
import type { SpzAnswer } from "./spz.worker.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A worker that does `answer` when it gets the PLY. */
function stub(answer: (worker: Worker) => void) {
  const made: [string, WorkerOptions | undefined][] = [];
  const terminate = vi.fn();
  class Fake {
    onmessage: Worker["onmessage"] = null;
    onerror: Worker["onerror"] = null;
    terminate = terminate;
    constructor(url: URL, options?: WorkerOptions) {
      made.push([String(url), options]);
    }
    postMessage(): void {
      answer(this as unknown as Worker);
    }
  }
  vi.stubGlobal("Worker", Fake);
  return { made, terminate };
}
const says =
  (data: SpzAnswer) =>
  (worker: Worker): void =>
    void worker.onmessage?.({ data } as MessageEvent<SpzAnswer>);

// Why this test matters: a worker from a blob: takes the page's policy along,
// under which the library cannot start. Every save would then hold the PLY,
// and only the log would tell.
it("asks a module worker from an address of its own, and lets it go", async () => {
  const s = stub(says({ spz: Uint8Array.of(1, 2, 3) }));
  expect((await spzOf(new Blob(["ply"]))).size).toBe(3);
  expect(s.made).toHaveLength(1);
  expect(s.made[0]?.[0]).toMatch(/spz\.worker/);
  expect(s.made[0]?.[0]).not.toMatch(/^blob:/);
  expect(s.made[0]?.[1]).toEqual({ type: "module" });
  expect(s.terminate).toHaveBeenCalledOnce();
});

// Why this test matters: the caller saves the PLY then. A worker that says
// nothing would leave the page at "Saving" for good.
it("rejects with the reason when it fails, does not start, or never answers", async () => {
  const ply = new Blob(["ply"]);
  stub(says({ error: "too far away" }));
  await expect(spzOf(ply)).rejects.toThrow("too far away");
  stub((w) => void w.onerror?.({ message: "" } as ErrorEvent));
  await expect(spzOf(ply)).rejects.toThrow("did not start");
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.useFakeTimers();
  const s = stub(() => {});
  await Promise.all([
    expect(spzOf(ply)).rejects.toThrow("too long"),
    vi.advanceTimersByTimeAsync(61_000),
  ]);
  expect(s.terminate).toHaveBeenCalledOnce();
});
