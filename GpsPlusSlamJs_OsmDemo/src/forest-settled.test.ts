/**
 * `forest-settled.ts`: work that waits for the forests to be drawn (tiles
 * held or none pending) or off.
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

import {
  createForestSettledQueue,
  type ForestProgress,
} from "./forest-settled.js";

/** A progress with some tiles drawn and nothing pending, but `state`. */
const at = (
  state: ForestProgress["state"],
  tiles = 4,
  pending = 0,
): ForestProgress => ({ state, tiles, pending });

describe("createForestSettledQueue", () => {
  it("runs at once when the forests are not loading", () => {
    for (const state of ["ready", "off"] as const) {
      const queue = createForestSettledQueue();
      const run = vi.fn();
      queue.whenSettled(at(state), run);
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  it("waits through loading, then runs once on ready", () => {
    const queue = createForestSettledQueue();
    const run = vi.fn();
    queue.whenSettled(at("loading"), run);
    queue.notify(at("loading"));
    expect(run).not.toHaveBeenCalled();
    queue.notify(at("ready"));
    queue.notify(at("loading"));
    queue.notify(at("ready"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs when loading ends in off, never waiting for a ready that will not come", () => {
    const queue = createForestSettledQueue();
    const run = vi.fn();
    queue.whenSettled(at("loading"), run);
    queue.notify(at("off"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  // WHY: the layer says `ready` while every wanted tile still waits for a
  // cell to load, with nothing drawn. An orbit started then would time the
  // tiles arriving (built and uploaded mid-orbit), not the drawing. It
  // must wait for a ready with tiles drawn.
  it("waits through a ready with nothing drawn and tiles pending", () => {
    const queue = createForestSettledQueue();
    const run = vi.fn();
    queue.whenSettled(at("ready", 0, 9), run);
    queue.notify(at("ready", 0, 9));
    queue.notify(at("loading", 0, 0));
    expect(run).not.toHaveBeenCalled();
    queue.notify(at("ready", 16, 9));
    expect(run).toHaveBeenCalledTimes(1);
  });

  // WHY: tiles stay pending for good over a cell the user never reached,
  // so pending is not required to reach zero once tiles are drawn (the
  // orbit would never start), and a place with no forest at all draws no
  // tile but has nothing pending either: both must run.
  it("runs on a ready with tiles drawn even if some stay pending, or with nothing pending", () => {
    for (const progress of [at("ready", 16, 9), at("ready", 0, 0)]) {
      const run = vi.fn();
      createForestSettledQueue().whenSettled(progress, run);
      expect(run).toHaveBeenCalledTimes(1);
    }
  });
});
