// Tests for undo: nothing asks before it changes a pin, so this is the net.
import { describe, expect, it } from "vitest";

import { createHistory } from "./history.js";

describe("undo and redo", () => {
  it("goes back and forth and names what it takes back", () => {
    // Why this test matters: "Start over" and "Remove" have no question
    // before them, so a wrong tap must cost nothing.
    const h = createHistory("empty");
    h.change("one pin", "the move");
    h.change("two pins", "the second move");
    expect(h.undoable).toBe("the second move");
    expect(h.undo()).toBe("the second move");
    expect(h.now).toBe("one pin");
    h.undo();
    expect([h.now, h.undoable, h.redoable]).toEqual(["empty", null, "the move"]);
    h.redo();
    expect(h.now).toBe("one pin");
    h.change("other", "another move");
    expect(h.redoable).toBeNull();
    expect(h.redo()).toBeNull();
  });
});
