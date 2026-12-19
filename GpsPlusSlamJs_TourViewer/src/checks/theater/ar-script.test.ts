import { describe, expect, it } from "vitest";
import { LEAD_MS, MIC_SCRIPT, segmentAt, TAKE_SCRIPT } from "./ar-script";
import { MIN_TAKES } from "./timing-measures";

const secondsOf = (script: typeof MIC_SCRIPT): number =>
  script.reduce((sum, s) => sum + s.seconds, 0);

describe("segmentAt", () => {
  // Why this test matters: a frame on a border counted to both segments, or
  // to none, would mix two moves in one measurement or end the run early.
  it("gives each moment to one segment, its end to the next one", () => {
    const first = MIC_SCRIPT[0]!.seconds * 1000;
    expect(segmentAt(MIC_SCRIPT, 0)).toMatchObject({ index: 0, leftMs: first });
    expect(segmentAt(MIC_SCRIPT, first - 1)).toMatchObject({
      index: 0,
      leftMs: 1,
    });
    expect(segmentAt(MIC_SCRIPT, first)?.index).toBe(1);
    const all = secondsOf(MIC_SCRIPT) * 1000;
    expect(segmentAt(MIC_SCRIPT, all - 1)?.index).toBe(MIC_SCRIPT.length - 1);
    expect(segmentAt(MIC_SCRIPT, all)).toBeNull();
  });
});

describe("the scripts", () => {
  // Why this test matters: sound that goes missing slowly only shows in a
  // recording longer than a minute, and the cost of a larger cast only when
  // the same fast move is asked for beside each cast.
  it("records longer than a minute, with a fast move per cast", () => {
    expect(secondsOf(MIC_SCRIPT)).toBeGreaterThan(60);
    expect(
      MIC_SCRIPT.filter((s) => s.kind === "fast").map((s) => s.characters),
    ).toEqual([0, 2, 5]);
  });

  // Why this test matters: the lead is cut from every segment; one shorter
  // than that would be measured on nothing.
  it("leaves at least two seconds to measure in each segment", () => {
    for (const { seconds } of MIC_SCRIPT) {
      expect(seconds * 1000 - LEAD_MS).toBeGreaterThanOrEqual(2000);
    }
  });

  // Why this test matters: one swing may fail and the answer must still
  // have its takes; and a swing without rest before it has no stop to find.
  it("asks for more swings than needed, each after a rest", () => {
    const kinds = TAKE_SCRIPT.map((s) => s.kind);
    expect(kinds.filter((k) => k === "swing").length).toBeGreaterThan(
      MIN_TAKES,
    );
    kinds.forEach((kind, i) =>
      expect(kind).toBe(i % 2 === 0 ? "rest" : "swing"),
    );
  });
});
