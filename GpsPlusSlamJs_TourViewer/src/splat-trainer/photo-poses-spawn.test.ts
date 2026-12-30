import { afterEach, describe, expect, it, vi } from "vitest";

import { lineUpPhotos } from "./photo-poses-spawn.js";
import type { WindowJob } from "./splat-inputs.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lineUpPhotos", () => {
  // Why: the cap that keeps a phone's memory whole must reach the calculation.
  it("refuses more pixels on a phone than it can hold, and starts nothing", async () => {
    const made = vi.fn();
    vi.stubGlobal("Worker", made);
    vi.stubGlobal("createImageBitmap", () =>
      Promise.resolve({ width: 5000, height: 60_000, close: () => {} }),
    );
    const r = await lineUpPhotos(true)(
      {
        job: { photos: [{}] } as unknown as WindowJob,
        photos: [new Blob()],
        projection: [],
      },
      { signal: new AbortController().signal, onFraction: () => {} },
    );
    expect(made).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      kind: "recorded",
      why: expect.stringMatching(/too many/) as string,
    });
  });

  // Why: a worker started from a blob: takes the page's policy along, which
  // switches WebAssembly off in it. Nothing reports that; it is only several
  // times slower.
  it("starts the pose worker as a module from an address of its own", async () => {
    const made: [string, WorkerOptions | undefined][] = [];
    vi.stubGlobal(
      "Worker",
      class {
        constructor(url: URL, options?: WorkerOptions) {
          made.push([String(url), options]);
          throw new Error("no workers here");
        }
      },
    );
    const r = await lineUpPhotos(false)(
      {
        job: { photos: [] } as unknown as WindowJob,
        photos: [],
        projection: [],
      },
      { signal: new AbortController().signal, onFraction: () => {} },
    );
    expect(made).toHaveLength(1);
    expect(made[0]?.[0]).toMatch(/photo-poses\.worker/);
    expect(made[0]?.[0]).not.toMatch(/^blob:/);
    expect(made[0]?.[1]).toEqual({ type: "module" });
    expect(r).toMatchObject({
      kind: "recorded",
      why: expect.stringMatching(/no workers here/) as string,
    });
  });
});
