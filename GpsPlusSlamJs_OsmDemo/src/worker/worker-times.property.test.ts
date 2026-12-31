import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { TerrainLoadTimes, WorkerStepTimes } from "./protocol.js";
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

type Step =
  | {
      readonly kind: "cell" | "paint";
      readonly ms: number;
      readonly fails: boolean;
    }
  | { readonly kind: "terrain"; readonly load: TerrainLoadTimes };

const ms = fc.integer({ min: 0, max: 5000 });

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constantFrom("cell", "paint"),
      ms,
      fails: fc.boolean(),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("terrain"),
      load: fc.record({
        waitMs: ms,
        sampleMs: ms,
        extentM: ms,
        spacingM: ms,
      }),
    }),
  },
);

/** What the log should say after `steps`, read from the whole history. */
function expected(steps: readonly Step[]): WorkerStepTimes {
  const done = (kind: "cell" | "paint"): number[] =>
    steps.flatMap((s) => (s.kind === kind && !s.fails ? [s.ms] : []));
  const cells = done("cell");
  const paintMs = done("paint").at(-1);
  const terrain = steps
    .flatMap((s) => (s.kind === "terrain" ? [s.load] : []))
    .at(-1);
  return {
    cells: { built: cells.length, ms: cells.slice(-CELL_TIMES_KEPT) },
    ...(terrain === undefined ? {} : { terrain }),
    ...(paintMs === undefined ? {} : { paintMs }),
    cellWrites: { stored: 0, failed: 0, ms: 0 },
  };
}

// WHY THIS TEST MATTERS. The steps come in any order all session, some of
// them fail, and a reply keeps the snapshot it was sent with. A failed step
// that left a time, or a snapshot that still changed, would show a load that
// never happened.
describe("WorkerTimesLog properties", () => {
  it("says what the steps so far took, and never changes an earlier answer", () => {
    fc.assert(
      fc.property(
        // Long enough to run past the bound on the cell times.
        fc.array(step, { maxLength: 4 * CELL_TIMES_KEPT, size: "max" }),
        (steps) => {
          let at = 0;
          const log = new WorkerTimesLog(() => at);
          const answers = [log.latest()];
          for (const s of steps) {
            if (s.kind === "terrain") {
              log.terrainLoaded(s.load);
            } else {
              const run = (): void => {
                at += s.ms;
                if (s.fails) throw new Error("failed step");
              };
              try {
                timeStep(log, s.kind, run);
              } catch {
                // A failed step is the caller's; the log must not keep it.
              }
            }
            answers.push(log.latest());
          }
          expect(answers).toEqual(
            answers.map((_, i) => expected(steps.slice(0, i))),
          );
        },
      ),
      { numRuns: 30 },
    );
  });
});
