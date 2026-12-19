import { describe, expect, it } from "vitest";
import { judgeLatency, summarizeShifts } from "./timing-measures";

describe("summarizeShifts", () => {
  // Why this test matters: one fixed correction is only right when the takes
  // agree; the answer is given at three bounds, so the reader sees where it
  // turns.
  it("says at which bounds one value serves every take", () => {
    const s = summarizeShifts([100, 130, 160, 120, 140])!;
    expect(s.medianMs).toBe(130);
    expect(s.spreadMs).toBe(60);
    expect(s.oneValueServes).toEqual([
      { boundMs: 40, holds: false },
      { boundMs: 80, holds: true },
      { boundMs: 120, holds: true },
    ]);
  });

  // Why this test matters: a knock paired with the wrong moment is off by
  // up to a second. It must not move the correction of every take, and the
  // spread must ask for a repeat.
  it("is not shifted by one wrong pair, and calls the takes unusable", () => {
    const s = summarizeShifts([-60, -62, -58, -61, -59, 900])!;
    expect(s.medianMs).toBeCloseTo(-59.5, 5);
    expect(s.usable).toBe(false);
    expect(summarizeShifts([0, 0, 0, 0, 120])!.usable).toBe(true);
    expect(summarizeShifts([0, 0, 0, 0, 121])!.usable).toBe(false);
    expect(summarizeShifts([0, 0, 0, 0])!.usable).toBe(false);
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
      judgeLatency({
        baseMs: 10,
        outputMs: 40,
        heardMs: [210, 220, 215],
        corrected: true,
      }),
    ).toEqual({
      reportedMs: 50,
      measuredMs: 215,
      measuredSpreadMs: 10,
      usedMs: 215,
      source: "measured",
      corrected: true,
      plausible: true,
      verified: true,
    });
  });

  // Why this test matters: a file that starts later than it says pairs each
  // click with the window of the one before, and gives about 890 ms.
  it.each([-5, 890])("does not use or confirm a delay of %d ms", (heard) => {
    expect(
      judgeLatency({
        baseMs: 10,
        outputMs: 40,
        heardMs: [heard],
        corrected: true,
      }),
    ).toMatchObject({
      measuredMs: heard,
      usedMs: 50,
      source: "reported",
      plausible: false,
      verified: false,
    });
  });

  // Why this test matters: clicks paired with a neighbour are off by uneven
  // amounts. One click alone, or clicks that disagree, may be such a pair.
  it.each([[[150]], [[100, 221]], [[100, -30]]])(
    "does not use or confirm the clicks %j",
    (heardMs) => {
      const reading = { baseMs: 10, outputMs: 40, corrected: true };
      expect(judgeLatency({ ...reading, heardMs })).toMatchObject({
        usedMs: 50,
        plausible: false,
        verified: false,
      });
      expect(judgeLatency({ ...reading, heardMs: [100, 220] })).toMatchObject({
        usedMs: 160,
        verified: true,
      });
    },
  );

  it("does not confirm a delay that still holds the microphone's own", () => {
    // Why this test matters: without the swings the number is too large by
    // an unknown amount; nobody may take it for the real delay.
    expect(
      judgeLatency({
        baseMs: 10,
        outputMs: 40,
        heardMs: [250, 250],
        corrected: false,
      }),
    ).toMatchObject({ usedMs: 250, corrected: false, verified: false });
  });

  it("uses the report when the microphone agrees", () => {
    // Why this test matters: the report is there on every device, also where
    // no loopback is possible; agreement is what makes it usable.
    const r = judgeLatency({
      baseMs: 10,
      outputMs: 40,
      heardMs: [55, 55],
      corrected: true,
    });
    expect(r).toMatchObject({ usedMs: 50, source: "reported", verified: true });
  });

  it("marks a report nothing confirmed, and the case of neither", () => {
    // Why this test matters: earbuds held too far away leave only the
    // report; the file must say that nobody checked it.
    expect(
      judgeLatency({ baseMs: 10, outputMs: 190, heardMs: [], corrected: true }),
    ).toMatchObject({ usedMs: 200, source: "reported", verified: false });
    expect(
      judgeLatency({
        baseMs: 10,
        outputMs: null,
        heardMs: [],
        corrected: true,
      }),
    ).toMatchObject({ usedMs: null, source: "none", verified: false });
  });
});
