/**
 * Why this test matters: the open's readiness mark is what the e2e reads,
 * and the open's session is mocked away in the behavioural tests, so the
 * guard on it is pinned in the source. (The open's other order, the
 * manifest pending before the first placement trigger, is behavioural in
 * `tour-events.wiring.test.ts`.)
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  fileURLToPath(new URL("./archive-open.ts", import.meta.url)),
  "utf8",
);

describe("only the open in place marks the tour settled (follow-up F14)", () => {
  // Why: the e2e read "settled" as "this tour is open". An older open whose
  // continuations end after a newer open began must not mark the newer
  // one settled before its own work has run; the open's session is mocked
  // away in the behavioural tests, so the guard is pinned in the source.
  it("guards the settled mark with the open's own session", () => {
    const mark = source.indexOf('markReadiness("settled")');
    expect(mark).toBeGreaterThan(-1);
    const before = source.slice(Math.max(0, mark - 120), mark);
    expect(before).toContain("if (ctx.session === opened)");
    // And it waits for both continuations, never only one of them.
    const wait = source.lastIndexOf("Promise.allSettled([", mark);
    expect(source.slice(wait, mark)).toContain("manifestDone, levelsDone");
  });
});
