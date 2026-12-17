import { describe, expect, it } from "vitest";
import { judgeLatency, summarizeShifts } from "./timing-measures";

describe("summarizeShifts", () => {
  // Why this test matters: one fixed correction is only right when the takes
  // agree; the answer is given at three bounds, so the reader sees where it
  // turns.
  it("says at which bounds one value serves every take", () => {
    const s = summarizeShifts([100, 130, 160, 120, 140])!;
    expect(s.meanMs).toBe(130);
    expect(s.spreadMs).toBe(60);
    expect(s.oneValueServes).toEqual([
      { boundMs: 40, holds: false },
      { boundMs: 80, holds: true },
      { boundMs: 120, holds: true },
    ]);
  });

  it("holds nothing with fewer than five takes", () => {
    // Why this test matters: two takes agree by luck.
    const s = summarizeShifts([100, 101])!;
    expect(s.enoughTakes).toBe(false);
    expect(s.oneValueServes.every((b) => !b.holds)).toBe(true);
    expect(summarizeShifts([])).toBeNull();
  });
});

describe("judgeLatency", () => {
  // Why this test matters: a take is moved by this value, so a wrong report
  // from the browser must lose against what the microphone heard.
  it("uses what was heard when the report is off by more than a buffer", () => {
    expect(
      judgeLatency({ baseMs: 10, outputMs: 40, heardMs: [210, 220, 215] }),
    ).toEqual({
      reportedMs: 50,
      measuredMs: 215,
      measuredSpreadMs: 10,
      usedMs: 215,
      source: "measured",
      verified: true,
    });
  });

  it("uses the report when the microphone agrees", () => {
    // Why this test matters: the report is there on every device, also where
    // no loopback is possible; agreement is what makes it usable.
    const r = judgeLatency({ baseMs: 10, outputMs: 40, heardMs: [55] });
    expect(r).toMatchObject({ usedMs: 50, source: "reported", verified: true });
  });

  it("marks a report nothing confirmed, and the case of neither", () => {
    // Why this test matters: earbuds held too far away leave only the
    // report; the file must say that nobody checked it.
    expect(
      judgeLatency({ baseMs: 10, outputMs: 190, heardMs: [] }),
    ).toMatchObject({ usedMs: 200, source: "reported", verified: false });
    expect(
      judgeLatency({ baseMs: 10, outputMs: null, heardMs: [] }),
    ).toMatchObject({ usedMs: null, source: "none", verified: false });
  });
});
