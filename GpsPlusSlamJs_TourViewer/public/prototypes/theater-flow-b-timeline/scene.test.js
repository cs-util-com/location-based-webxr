// Tests for the strip's data: what a take replaces, undo, and the play head.
import { describe, expect, it } from "vitest";

import { createHistory, freeFrom, replacedBy, scaleFor, snap } from "./scene.js";

const take = (id, character, startS, lengthS) => ({
  id,
  character,
  startS,
  lengthS,
});
const king = take("k1", "king", 0, 9);
const jester = take("j1", "jester", 2, 5);

describe("the takes and their undo", () => {
  it("brings a deleted take back, and takes the undo back too", () => {
    // Why this test matters: delete has no question before it, so undo is
    // the only thing between a wrong tap and a lost take.
    const scene = createHistory([king, jester]);
    scene.remove("k1", "delete King");
    expect(scene.takes).toEqual([jester]);
    expect(scene.undoable).toBe("delete King");
    scene.undo();
    expect(scene.takes).toEqual([king, jester]);
    expect(scene.undoable).toBeNull();
    scene.redo();
    expect(scene.takes).toEqual([jester]);
  });

  it("has nothing to redo once a new take is kept", () => {
    // Why this test matters: a redo of the old delete would put the strip back
    // to a state from before the new take, and so throw that take away.
    const scene = createHistory([king]);
    scene.remove("k1", "delete King");
    scene.undo();
    scene.keep(jester, null, "keep Jester");
    expect(scene.redoable).toBeNull();
    expect(scene.takes).toEqual([king, jester]);
  });

  it("puts a retake in the place of the take it was made for, undoably", () => {
    // Why this test matters: a retake moved to another time does not overlap
    // the old take, and without the id both would stay in the lane.
    const scene = createHistory([king, jester]);
    const again = take("k2", "king", 12, 3);
    scene.keep(again, "k1", "keep King");
    expect(scene.takes).toEqual([jester, again]);
    scene.undo();
    expect(scene.takes).toEqual([king, jester]);
  });
});

describe("one character, one place at a time", () => {
  it("replaces only the same character's takes that the new one overlaps", () => {
    // Why this test matters: a king in two places at once cannot be played
    // back, and a jester must never vanish because the king was recorded.
    const later = take("k2", "king", 20, 4);
    expect(replacedBy([king, jester, later], take("n", "king", 5, 10))).toEqual([king]);
    // Touching ends do not overlap.
    expect(replacedBy([king, later], take("n", "king", 9, 11))).toEqual([]);
  });

  it("finds the first free moment of a lane, past takes that touch", () => {
    // Why this test matters: choosing a character that was already played
    // here must not aim the next recording at the existing take.
    const next = take("k2", "king", 9, 3);
    expect(freeFrom([king, next, jester], "king", 0)).toBe(12);
    expect(freeFrom([king], "jester", 4)).toBe(4);
  });
});

describe("the strip's scale", () => {
  it("snaps the play head to a take's ends and to the start only when near", () => {
    // Why this test matters: an answer is to start where the other take
    // ends, which a thumb cannot hit on a strip 200 px wide.
    expect(snap([king, jester], 8.7, 0.5)).toBe(9);
    expect(snap([king, jester], 0.3, 0.5)).toBe(0);
    expect(snap([king, jester], 4.6, 0.5)).toBe(4.6);
  });

  it("always leaves room after the last take and after the play head", () => {
    // Why this test matters: a take that grows past the strip's end would
    // look as if the recording had stopped.
    expect(scaleFor(0)).toBe(20);
    expect(scaleFor(17)).toBe(30);
    for (let t = 0; t < 200; t += 0.7) expect(scaleFor(t)).toBeGreaterThan(t + 2);
  });
});
