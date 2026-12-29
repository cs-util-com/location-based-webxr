/**
 * How long the worker's long steps took, for the perf log.
 *
 * @see worker-times.ts.md
 */

import type {
  CellWriteTimes,
  TerrainLoadTimes,
  WorkerStepTimes,
} from "./protocol.js";

/** The cell builds whose times are kept, the newest ones. */
export const CELL_TIMES_KEPT = 64;

const NO_WRITES: CellWriteTimes = { stored: 0, failed: 0, ms: 0 };

/** Keeps the last terrain load, each cell build, the last ground paint and the
 * last open water, the last details near the camera. */
export class WorkerTimesLog {
  private terrain: TerrainLoadTimes | undefined;
  private paintMs: number | undefined;
  private waterMs: number | undefined;
  private nearMs: number | undefined;
  private cellMs: number[] = [];
  private cellsBuilt = 0;

  constructor(private readonly now: () => number) {}

  /** Runs `run` and keeps its time; a step that throws leaves none. */
  time<T>(step: "cell" | "paint" | "water" | "near", run: () => T): T {
    const start = this.now();
    const result = run();
    const ms = Math.max(0, this.now() - start);
    if (step === "paint") {
      this.paintMs = ms;
    } else if (step === "water") {
      this.waterMs = ms;
    } else if (step === "near") {
      this.nearMs = ms;
    } else {
      this.cellsBuilt += 1;
      this.cellMs = [...this.cellMs, ms].slice(-CELL_TIMES_KEPT);
    }
    return result;
  }

  /** A terrain load whose grid the worker now holds. */
  terrainLoaded(load: TerrainLoadTimes): void {
    this.terrain = load;
  }

  /** Everything so far, beside the cell writes the tile source counted. */
  latest(cellWrites: CellWriteTimes = NO_WRITES): WorkerStepTimes {
    return {
      ...(this.terrain === undefined ? {} : { terrain: this.terrain }),
      cells: { built: this.cellsBuilt, ms: [...this.cellMs] },
      ...(this.paintMs === undefined ? {} : { paintMs: this.paintMs }),
      ...(this.waterMs === undefined ? {} : { waterMs: this.waterMs }),
      ...(this.nearMs === undefined ? {} : { nearMs: this.nearMs }),
      cellWrites,
    };
  }
}
