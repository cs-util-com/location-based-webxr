/**
 * The own cell's waits over any order of updates, moves, answers and pauses.
 *
 * Why this test matters: the promise to the map servers holds only if no
 * order of events breaks it, and the orders that would (an answer during an
 * update, a move during a request) are not the ones a person thinks of.
 *
 * @see own-cell-retry.ts.md
 */

import fc from "fast-check";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createOwnCellRetry } from "./own-cell-retry.js";

const FIRST_WAIT_MS = 30_000;

const step = fc.oneof(
  fc.record({ do: fc.constant("begin"), cell: fc.constantFrom("a", "b") }),
  fc.record({ do: fc.constantFrom("end", "answer", "refuse") }),
  fc.record({
    do: fc.constant("pass"),
    ms: fc.integer({ max: 400_000, min: 1 }),
  }),
);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("keeps one request open at most, each 30 s or more after all else that asked for the cell", async () => {
  let asks = 0;
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 40 }), async (steps) => {
      let updates = 0;
      let current: string | undefined;
      /** Collected: a throw in the fake server would pass for a refusal. */
      const broken: string[] = [];
      const open = new Map<string, (ok: boolean) => void>();
      /** Runs for the first wait after whatever asked for the cell last. */
      const resting = new Map<string, ReturnType<typeof setTimeout>>();
      const rest = (cell: string) => {
        clearTimeout(resting.get(cell));
        resting.set(
          cell,
          setTimeout(() => resting.delete(cell), FIRST_WAIT_MS),
        );
      };
      const retry = createOwnCellRetry({
        fetchTile: (cell, signal) => {
          asks += 1;
          if (open.size > 0) broken.push("a second request");
          if (updates > 0) broken.push("a request during an update");
          if (cell !== current) broken.push("a cell the user left");
          if (resting.has(cell)) broken.push("a request too early");
          return new Promise<void>((resolve, reject) => {
            const settle = (ok: boolean) => {
              open.delete(cell);
              rest(cell);
              if (ok) resolve();
              else reject(new Error("refused"));
            };
            open.set(cell, settle);
            signal.addEventListener("abort", () => settle(false));
          });
        },
        hasTile: () => false,
        updating: () => updates > 0,
        arrived: () => undefined,
      });
      for (const s of steps) {
        if (s.do === "begin" && "cell" in s) {
          updates += 1;
          current = s.cell;
          retry.follow(s.cell);
        } else if (s.do === "end" && updates > 0) {
          updates -= 1;
          if (current !== undefined) rest(current);
          if (updates === 0) retry.updatesDone();
        } else if (s.do === "answer" || s.do === "refuse") {
          for (const settle of [...open.values()]) settle(s.do === "answer");
        }
        await vi.advanceTimersByTimeAsync("ms" in s ? s.ms : 0);
      }
      vi.clearAllTimers();
      expect(broken).toEqual([]);
    }),
    { numRuns: 200 },
  );
  expect(asks).toBeGreaterThan(0);
});
