/**
 * `forest-settled.ts`: work that waits for the forests to stop loading.
 *
 * Why these tests matter: the hands-off orbit (`orbit=<seconds>`) waits for
 * the forests so its frames time the drawing, not the loading. If the wait
 * only ended on `ready`, a layer that went from `loading` to `off` (the user
 * switched the forests off mid-load, or a tile failure reverted the switch)
 * would hold the orbit forever, and a phone sample by link alone would log
 * no frame times with nothing on the page saying why.
 *
 * @see forest-settled.ts.md
 */

import { describe, expect, it, vi } from "vitest";

import { createForestSettledQueue } from "./forest-settled.js";

describe("createForestSettledQueue", () => {
  it("runs at once when the forests are not loading", () => {
    for (const state of ["ready", "off"] as const) {
      const queue = createForestSettledQueue();
      const run = vi.fn();
      queue.whenSettled(state, run);
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  it("waits through loading, then runs once on ready", () => {
    const queue = createForestSettledQueue();
    const run = vi.fn();
    queue.whenSettled("loading", run);
    queue.notify("loading");
    expect(run).not.toHaveBeenCalled();
    queue.notify("ready");
    queue.notify("loading");
    queue.notify("ready");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs when loading ends in off, never waiting for a ready that will not come", () => {
    const queue = createForestSettledQueue();
    const run = vi.fn();
    queue.whenSettled("loading", run);
    queue.notify("off");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
