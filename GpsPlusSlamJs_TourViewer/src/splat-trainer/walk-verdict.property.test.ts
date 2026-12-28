/**
 * Why this test matters: the walk's one number stands for all its pieces. A
 * mean outside what they measured would be a sharpness no place of it has.
 */
import fc from "fast-check";
import { expect, it } from "vitest";

import type { Verdict } from "./trainer-adapter.js";
import { walkResult, type WalkPiece } from "./walk-verdict.js";

const RANK: Record<Verdict, number> = { poor: 0, weak: 1, good: 2 };

it("puts the walk between its worst and its best piece", () => {
  const measured = fc.record({
    db: fc.double({ min: 5, max: 40, noNaN: true }),
    holdouts: fc.integer({ min: 0, max: 60 }),
    late: fc.boolean(),
  });
  fc.assert(
    fc.property(fc.array(measured, { minLength: 1, maxLength: 8 }), (all) => {
      const pieces = all.map(({ db, holdouts, late }, n): WalkPiece => {
        // One cut off by its time limit is weak at best.
        const verdict = db >= 20 && !late ? "good" : db >= 16 ? "weak" : "poor";
        return {
          status: "done",
          outcome: late ? "deadline" : "finished",
          fromM: n,
          toM: n + 1,
          holdouts,
          metrics: { atCameraDb: 25, heldOutDb: db, photosUsed: 10 },
          judgement: { verdict, reasons: [], say: "" },
          trainingS: 1,
          timing: null,
          stepGain: 2,
          sharper: null,
        };
      });
      const r = walkResult(pieces);
      const dbs = all.map((p) => p.db);
      const walk = r?.metrics?.heldOutDb ?? NaN;
      expect(walk).toBeGreaterThanOrEqual(Math.min(...dbs) - 1e-9);
      expect(walk).toBeLessThanOrEqual(Math.max(...dbs) + 1e-9);
      const ranks = pieces.map((p) => RANK[p.judgement?.verdict ?? "poor"]);
      const rank = RANK[r?.judgement?.verdict ?? "poor"];
      expect(rank).toBeGreaterThanOrEqual(Math.min(...ranks));
      expect(rank).toBeLessThanOrEqual(Math.max(...ranks));
    }),
  );
});
