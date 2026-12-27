/**
 * Edits made around "Delete it", in any order (the ones somebody thought of
 * are in `creator-draft-claims.test.ts`, with why they matter).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { TOUR, anySteps, newRun } from "./test-support/creator-draft-run.js";

describe("any order of opening, answering, editing, moving and failing", () => {
  // Why this matters: the orders written out one by one (in
  // `creator-draft-claims.test.ts`) are the ones somebody thought of. What
  // the creator was told is saved must be offered, what was told deleted must
  // not be, what was told failed must have changed nothing else, no record
  // nobody was offered may be replaced, and no order may leave a write
  // waiting for ever.
  //
  // The seeds are not any four: with each of these defects put back, they
  // fail - codes that did not read at first taken for offered (27, 29), the
  // saved file's version removed before the moved one is read (all four), its
  // codes replaced by the moved ones (all four),
  // its settings and codes not marked as unread before the copy (5, 8).
  const SEEDS = [5, 8, 27, 29];

  it("leaves what the creator was told", async () => {
    const seen = new Map<string, number>();
    for (const seed of SEEDS) {
      await fc.assert(
        fc.asyncProperty(
          fc.boolean(),
          fc.boolean(),
          anySteps,
          fc.boolean(),
          async (deletes, torn, tail, two) => {
            const run = await newRun(two);
            await run.take({ do: "open", url: TOUR });
            if (deletes) await run.take({ do: "answer", with: "delete" });
            for (const step of tail) await run.take(step);
            expect(await run.end(torn)).toEqual([]);
            for (const what of run.seen()) {
              seen.set(what, (seen.get(what) ?? 0) + 1);
            }
          },
        ),
        // A failure is told as found: shrinking takes minutes. After a change
        // of the draft's queue, run other seeds too, a few hundred runs each.
        { seed, numRuns: 40, endOnFailure: true },
      );
    }
    // Not a property that holds because nothing happened.
    for (const what of [
      "edit true",
      "edit false",
      "deleted true",
      "deleted false",
      "moved true",
      "moved false",
    ]) {
      expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    }
  }, 120_000);
});
