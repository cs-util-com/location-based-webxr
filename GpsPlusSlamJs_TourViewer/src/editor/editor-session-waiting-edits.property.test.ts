/**
 * Random runs of the desktop editor's edits that wait for the draft
 * question together (`draft-edit-gate.ts`), against the same edits made
 * with no question asked. The pairs that share an item, a place or an order
 * are all taken in `editor-session-waiting-edits.test.ts`.
 */
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { inspectorFile } from "../test-support/inspector-edits.js";
import { edits, waitingPage } from "../test-support/waiting-edits.js";
import { manifestToWrite } from "../tour-document.js";
import type { TourSession } from "../tour-session.js";

let file: TourSession;
beforeAll(async () => {
  // Dozens of runs, each of many dispatches: the store's checks of a
  // development build, on every one, would take minutes.
  vi.stubEnv("NODE_ENV", "production");
  file = await inspectorFile();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("edits of the desktop that wait for the draft question together", () => {
  it("of any run of edits each lands or was refused when it was made", () => {
    // Why this test matters: the pairs leave out two edits that share
    // no part, and three or more that wait together. What lands has to be
    // the tour that the edits not refused make with no question asked.
    const all = edits();
    const p = waitingPage(file);
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...all), {
          minLength: 2,
          maxLength: 10,
          selector: (e) => e.name,
        }),
        (made) => {
          p.ask("offered");
          const taken = made.filter((e) => e.run(p.session).kind !== "refused");
          p.deleteIt();
          const after = manifestToWrite(p.document());
          p.undoAll();
          for (const e of taken) e.run(p.session);
          const live = manifestToWrite(p.document());
          p.undoAll();
          expect(after).toEqual(live);
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);
});
