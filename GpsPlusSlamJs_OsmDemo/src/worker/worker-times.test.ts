import { describe, expect, it } from "vitest";

import { CELL_TIMES_KEPT, WorkerTimesLog } from "./worker-times.js";

/** Runs `run` between the start and the stop of a step's clock. */
function timeStep<T>(
  log: WorkerTimesLog,
  step: Parameters<WorkerTimesLog["start"]>[0],
  run: () => T,
): T {
  const stop = log.start(step);
  const result = run();
  stop();
  return result;
}

/** A clock that only moves when a test lets time pass. */
function clocked() {
  let at = 1000;
  return {
    log: new WorkerTimesLog(() => at),
    /** Work of `ms` that answers `result`. */
    work:
      <T>(ms: number, result: T) =>
      (): T => {
        at += ms;
        return result;
      },
  };
}

// WHY THESE TESTS MATTER. How far the ground may reach is decided by what a
// phone's worker needs for the heights, the cells and the paint. A time that
// is missing, doubled or taken from the wrong step decides it wrongly.
describe("WorkerTimesLog", () => {
  it("keeps every cell build in order and the last paint", () => {
    const { log, work } = clocked();
    expect(timeStep(log, "cell", work(300, "a"))).toBe("a");
    timeStep(log, "paint", work(40, undefined));
    timeStep(log, "cell", work(120, "b"));
    timeStep(log, "paint", work(55, undefined));
    timeStep(log, "water", work(70, undefined));
    timeStep(log, "near", work(90, undefined));
    expect(log.latest()).toEqual({
      cells: { built: 2, ms: [300, 120] },
      paintMs: 55,
      waterMs: 70,
      nearMs: 90,
      cellWrites: { stored: 0, failed: 0, ms: 0 },
    });
  });

  // WHY: a build that threw drew nothing. Its time would read as a cell that
  // is on the screen, and swallowing the error would hide the failure.
  it("passes an error on and keeps no time for it", () => {
    const { log, work } = clocked();
    timeStep(log, "paint", work(40, undefined));
    const broken = (): never => {
      work(7, undefined)();
      throw new Error("no roof");
    };
    expect(() => timeStep(log, "cell", broken)).toThrow("no roof");
    expect(() => timeStep(log, "paint", broken)).toThrow("no roof");
    expect(log.latest()).toEqual({
      cells: { built: 0, ms: [] },
      paintMs: 40,
      cellWrites: { stored: 0, failed: 0, ms: 0 },
    });
  });

  it("keeps the last terrain load only", () => {
    const { log } = clocked();
    const load = { waitMs: 900, sampleMs: 60, extentM: 2400, spacingM: 20 };
    log.terrainLoaded(load);
    log.terrainLoaded({ ...load, waitMs: 5, sampleMs: 61 });
    expect(log.latest().terrain).toEqual({ ...load, waitMs: 5, sampleMs: 61 });
  });

  // WHY: the log runs all session and crosses with every reply; without a
  // bound a long walk would make each reply larger than the last.
  it("keeps the newest cell times, and counts them all", () => {
    const { log, work } = clocked();
    const times = Array.from({ length: CELL_TIMES_KEPT + 3 }, (_, i) => i + 1);
    for (const ms of times) timeStep(log, "cell", work(ms, undefined));
    expect(log.latest().cells).toEqual({
      built: CELL_TIMES_KEPT + 3,
      ms: times.slice(3),
    });
  });

  // WHY: no reply waits for the cache writes, so this is the only place
  // their cost shows; the tile source counts them, the log carries them.
  it("carries the cell writes it is given", () => {
    const { log } = clocked();
    const cellWrites = { stored: 3, failed: 1, ms: 812 };
    expect(log.latest(cellWrites).cellWrites).toEqual(cellWrites);
  });

  // WHY: the reply is built in the worker and read later; a list that still
  // grew would let one reply change after it was taken.
  it("hands out a copy", () => {
    const { log, work } = clocked();
    const before = log.latest();
    timeStep(log, "cell", work(10, undefined));
    expect(before.cells).toEqual({ built: 0, ms: [] });
  });
});
