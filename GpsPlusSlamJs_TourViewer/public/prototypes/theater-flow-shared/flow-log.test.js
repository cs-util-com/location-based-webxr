// Tests for the record of states and transitions the theater-flow prototypes
// keep; the overlay itself is checked by eye.
import { describe, expect, it } from "vitest";

import { createFlowRecord } from "./flow-log.js";

describe("the flow record", () => {
  it("knows where each step came from and counts repeated ones once", () => {
    // Why this test matters: the list of distinct transitions becomes the
    // table of the real state machine; a wrong origin would add a transition
    // that no variant has.
    let now = 0;
    const flow = createFlowRecord({ variant: "x", start: "ready", now: () => now });
    now = 1500;
    flow.go("recording", "record", "king");
    flow.go("ready", "stop");
    flow.go("recording", "record", "jester");
    expect(flow.state).toBe("recording");
    expect(flow.entries[0]).toEqual({ at: 1.5, from: "ready", event: "record", to: "recording", detail: "king" });
    expect(flow.transitions()).toEqual([
      { from: "ready", event: "record", to: "recording", count: 2 },
      { from: "recording", event: "stop", to: "ready", count: 1 },
    ]);
    expect(flow.text()).toContain("ready --record--> recording (2x)");
  });

  it("refuses a step without a state or an event", () => {
    // Why this test matters: a misspelt constant would log "undefined" and
    // leave a hole in the table that is only noticed much later.
    const flow = createFlowRecord({ variant: "x", start: "ready", now: () => 0 });
    expect(() => flow.go(undefined, "record")).toThrow(/state/);
    expect(() => flow.go("ready")).toThrow(/event/);
  });
});
