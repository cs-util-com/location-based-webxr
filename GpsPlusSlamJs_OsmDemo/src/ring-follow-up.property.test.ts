/**
 * Properties of the neighbour ring's follow-up over any order of notices,
 * drawn passes and refreshes that start and end.
 *
 * Why these tests matter: a ring cell's notice can land at any moment of any
 * refresh. Answered too eagerly it aborts the refresh in flight, forgotten it
 * leaves the cell undrawn until the user moves, and shown too early it starts
 * the orbit over a half-drawn city.
 *
 * @see ring-follow-up.ts.md
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { createRingFollowUp } from "./ring-follow-up.js";
import type { RingStatus } from "./worker/ring-cells.js";

/**
 * `arrive`: a cell's data came; `fail`: a fetch failed; `start`: the user's
 * own refresh starts; `draw`: the running one draws a pass; `end`: it ends,
 * with whatever it had drawn (a run can be cut short).
 */
const events = fc.array(
  fc.constantFrom("arrive", "fail", "start", "draw", "end"),
  { minLength: 1, maxLength: 80 },
);

function play(sequence: readonly string[]) {
  let busy = false;
  let version = 0;
  let failed = 0;
  let drawn: number | undefined;
  /** The newest version a notice named that no refresh answers yet. */
  let unanswered: number | undefined;
  const now = (): RingStatus => ({
    wanted: 6,
    held: version,
    failed,
    settled: version + failed >= 6,
    version,
  });
  const start = (): void => {
    busy = true;
    unanswered = undefined;
    followUp.busyChanged(true);
  };
  const followUp = createRingFollowUp({
    busy: () => busy,
    refresh: () => {
      // A refresh of its own must never cut off one that runs.
      expect(busy).toBe(false);
      start();
    },
    show: (status) => {
      expect(drawn).toBeDefined();
      expect(status.version).toBeLessThanOrEqual(drawn ?? -1);
    },
  });
  for (const event of sequence) {
    if (event === "arrive" || event === "fail") {
      if (event === "arrive") version += 1;
      else failed += 1;
      if (version > (drawn ?? -1)) unanswered = version;
      // Asked before the call: an idle page answers inside it.
      const idle = !busy;
      followUp.changed(now());
      if (idle && version > (drawn ?? -1)) expect(busy).toBe(true);
    } else if (event === "start" && !busy) start();
    else if (event === "draw" && busy) {
      drawn = version;
      unanswered = undefined;
      followUp.drawn(now());
    } else if (event === "end" && busy) {
      busy = false;
      followUp.busyChanged(false);
    }
    if (!busy) expect(unanswered).toBeUndefined();
  }
}

describe("createRingFollowUp, in any order of events", () => {
  it("never cuts a refresh off, leaves no new cell unanswered once idle, and shows only what is drawn", () => {
    // Why this test matters: these three together are the whole contract of
    // the follow-up; each is checked after every event.
    fc.assert(fc.property(events, play));
    expect.hasAssertions();
  });
});
