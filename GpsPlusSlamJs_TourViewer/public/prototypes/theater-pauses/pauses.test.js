import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { recordedAt, pull, stretched, tidy } from "./pauses.js";

const REST = 0.1;
/** A lane from `[start, length]` pairs, as it was recorded. */
const lane = (...pairs) => ({
  lengthS: 60,
  speeches: pairs.map(([at, len]) => ({ at, len, from: at })),
});
/** When each speech of each lane is played, to the millisecond. */
const starts = (lanes) => lanes.map((l) => l.speeches.map((s) => Math.round(s.at * 1000) / 1000));

/** Three lanes whose speeches begin anywhere, at least the rest apart. */
const anyLanes = fc.array(
  fc.array(fc.tuple(fc.integer({ min: 100, max: 5000 }), fc.integer({ min: 250, max: 4000 })), { minLength: 1, maxLength: 6 }),
  { minLength: 3, maxLength: 3, size: "max" },
).map((rows) =>
  rows.map((row) => {
    let t = 0;
    return lane(...row.map(([gap, len]) => {
      const at = t + gap;
      t = at + len;
      return [at / 1000, len / 1000];
    }));
  }),
);
const anyPull = fc.record({
  lanes: anyLanes,
  who: fc.nat(2),
  which: fc.nat(5),
  by: fc.integer({ min: -6000, max: 6000 }).map((ms) => ms / 1000),
});
const toPull = ({ lanes, who, which, by }) => ({ lane: who, index: which % lanes[who].speeches.length, by });

describe("a gap is pulled", () => {
  // The heart of the page: what was an answer stays an answer.
  it("moves every later speech of everybody, and leaves the one that is running", () => {
    const lanes = [lane([1, 2], [8, 2]), lane([4, 6], [12, 1]), lane([9, 1])];
    const { lanes: after, by } = pull(lanes, { lane: 0, index: 1, by: 1.5 });
    expect(by).toBe(1.5);
    expect(starts(after)).toEqual([[1, 9.5], [4, 13.5], [10.5]]);
  });

  // Two who start almost together answer the same thing.
  it("takes one along that begins 0.3 s earlier, but not one 0.35 s earlier", () => {
    const lanes = [lane([5, 1]), lane([4.7, 1]), lane([4.65, 1])];
    expect(starts(pull(lanes, { lane: 0, index: 0, by: 1 }).lanes)).toEqual([[6], [5.7], [4.65]]);
  });

  // The grip must be able to say why it stops.
  it("stops where the first lane has only its rest left, and names that lane", () => {
    const lanes = [lane([1, 1], [6, 1]), lane([5, 1.5], [7, 1])];
    const { by, stoppedBy } = pull(lanes, { lane: 0, index: 1, by: -3 });
    expect(by).toBeCloseTo(-0.4, 6);
    expect(stoppedBy).toBe(1);
  });

  // The other mode, to compare: nobody else is touched, also as a stop.
  it("moves one lane alone when only this character is meant", () => {
    const lanes = [lane([1, 1], [6, 1]), lane([5, 1.5], [7, 1])];
    const { lanes: after, by } = pull(lanes, { lane: 0, index: 1, by: -3 }, { only: true });
    expect(by).toBe(-3);
    expect(starts(after)).toEqual([[1, 3], [5, 7]]);
  });

  // Two voices of one figure at once cannot be played by anybody.
  it("never lets a lane overlap itself, whatever is pulled how often", () => {
    fc.assert(
      fc.property(anyLanes, fc.array(anyPull, { maxLength: 12, size: "max" }), fc.boolean(), (start, pulls, only) => {
        let lanes = start;
        for (const one of pulls) {
          lanes = pull(lanes, toPull({ ...one, lanes }), { only }).lanes;
          for (const { speeches } of lanes) {
            speeches.forEach((s, i) => {
              const end = i ? speeches[i - 1].at + speeches[i - 1].len : 0;
              expect(s.at - end).toBeGreaterThanOrEqual(REST - 2e-3);
            });
          }
        }
      }),
    );
  });

  // The rule itself, said the other way round: who moved, and by how much.
  it("moves exactly those that begin from 0.3 s before the pulled one on", () => {
    fc.assert(
      fc.property(anyPull, (one) => {
        const what = toPull(one);
        const { lanes: after, by } = pull(one.lanes, what);
        const g = one.lanes[what.lane].speeches[what.index].at;
        expect(Math.abs(by)).toBeLessThanOrEqual(Math.abs(what.by) + 1e-9);
        expect(by * what.by).toBeGreaterThanOrEqual(0);
        one.lanes.forEach(({ speeches }, l) =>
          speeches.forEach(({ at }, i) => {
            const isLater = l === what.lane ? i >= what.index : at >= g - 0.3 - 1e-6;
            expect(after[l].speeches[i].at).toBeCloseTo(isLater ? at + by : at, 6);
          }),
        );
      }),
    );
  });

  // A gap can be made longer and put back at any time, without the undo.
  it("gives the play of before when a longer gap is pulled back", () => {
    fc.assert(
      fc.property(anyPull, (one) => {
        const what = toPull({ ...one, by: Math.abs(one.by) });
        const there = pull(one.lanes, what);
        expect(starts(pull(there.lanes, { ...what, by: -there.by }).lanes)).toEqual(starts(one.lanes));
      }),
    );
  });

  // The one weak place of the plain rule, kept as a fact: the pulled speech
  // passes the start of one that is running, and is then no longer the later one.
  it("does not give it back once the pulled speech has passed the start of a running one", () => {
    const lanes = [lane([1, 1], [8, 1]), lane([6, 4])];
    const there = pull(lanes, { lane: 0, index: 1, by: -4 });
    expect(starts(there.lanes)).toEqual([[1, 4], [6]]);
    expect(starts(pull(there.lanes, { lane: 0, index: 1, by: 4 }).lanes)).toEqual([[1, 8], [10]]);
  });

  // The better rule: it stops there, and then every pull can be pulled back.
  it("gives it back always when it also stops at the start of a running one", () => {
    const lanes = [lane([1, 1], [8, 1]), lane([6, 4])];
    const { by, stoppedBy } = pull(lanes, { lane: 0, index: 1, by: -4 }, { keepsOrder: true });
    expect(by).toBeCloseTo(-1.699, 6);
    expect(stoppedBy).toBe(1);
    fc.assert(
      fc.property(anyPull, (one) => {
        const what = toPull(one);
        const there = pull(one.lanes, what, { keepsOrder: true });
        expect(starts(pull(there.lanes, { ...what, by: -there.by }, { keepsOrder: true }).lanes)).toEqual(starts(one.lanes));
      }),
    );
  });
});

describe("the movement in a gap", () => {
  it("is stretched evenly up to double length", () => {
    expect(stretched(3, 6, 4)).toEqual({ rec: 2, still: 0 });
    expect(stretched(1, 2, 4).rec).toBe(2);
  });

  // Slower than half looks like a film in slow motion: he stands instead.
  it("rests in the middle of a longer one", () => {
    expect(stretched(10, 20, 4)).toEqual({ rec: 2, still: 1 });
    expect(stretched(1, 20, 4)).toEqual({ rec: 0.5, still: 0 });
  });

  // No figure may jump: not in time, not at a border, and not while the finger
  // makes the gap longer and passes the point where the rest begins.
  it("runs forwards without a jump and arrives with the next word", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 40, noNaN: true }), fc.double({ min: 0.05, max: 12, noNaN: true }), (now, was) => {
        expect(stretched(0, now, was).rec).toBeCloseTo(0, 9);
        expect(stretched(now, now, was).rec).toBeCloseTo(was, 9);
        let last = 0;
        const fastest = Math.max(0.5, was / now) * (now / 200) + 1e-9;
        for (let i = 0; i <= 200; i++) {
          const { rec, still } = stretched((now * i) / 200, now, was);
          expect(rec - last).toBeGreaterThanOrEqual(-1e-9);
          expect(rec - last).toBeLessThanOrEqual(fastest);
          expect(still).toBeGreaterThanOrEqual(0);
          expect(still).toBeLessThanOrEqual(1);
          last = rec;
        }
        for (const part of [0.2, 0.45, 0.7]) {
          const a = stretched(part * 2 * was, 2 * was, was).rec;
          expect(stretched(part * 2 * was, 2 * was + 1e-4, was).rec).toBeCloseTo(a, 3);
        }
      }),
    );
  });

  // The voice is never made faster or slower.
  it("plays every speech at its own speed, wherever it was moved", () => {
    fc.assert(
      fc.property(anyPull, fc.double({ min: 0, max: 1, noNaN: true }), (one, part) => {
        for (const l of pull(one.lanes, toPull(one)).lanes) {
          for (const { at, len, from } of l.speeches) {
            expect(recordedAt(l, at + part * len).rec).toBeCloseTo(from + part * len, 6);
          }
        }
      }),
    );
  });

  // After its last word a figure acts on as recorded, then stands.
  it("goes on after the last speech to the end of the recording", () => {
    const l = { lengthS: 10, speeches: [{ at: 7, len: 2, from: 5 }] };
    expect(recordedAt(l, 10)).toEqual({ rec: 8, still: 0 });
    expect(recordedAt(l, 20)).toEqual({ rec: 10, still: 1 });
  });
});

describe("tidy up", () => {
  const plain = () => ({});
  // Pauses are counted from voice to voice; a speech has 0.1 s of room at
  // each end, so 0.2 s between two speeches are 0.4 s to the ear.
  it("brings a gap that is far off to 0.4 s, and an overlap too", () => {
    const lanes = [lane([1, 2], [12, 1]), lane([7, 2]), lane([8.5, 2])];
    const { lanes: after, changes } = tidy(lanes, plain);
    expect(starts(after)).toEqual([[1, 7.6], [3.2], [5.4]]);
    expect(changes.map(({ lane: l, index, from, to }) => [l, index, +from.toFixed(3), +to.toFixed(3)])).toEqual([
      [1, 0, 4.2, 0.4],
      [2, 0, -0.3, 0.4],
      [0, 1, 1.7, 0.4],
    ]);
  });

  it("leaves a gap that is off by 0.3 s or less", () => {
    const lanes = [lane([1, 2]), lane([3.45, 1])];
    expect(tidy(lanes, plain).changes).toEqual([]);
  });

  it("takes the pause that the text plans", () => {
    const lanes = [lane([1, 2]), lane([7, 1])];
    expect(starts(tidy(lanes, (l) => (l === 1 ? { pauseS: 1.2 } : {})).lanes)).toEqual([[1], [4]]);
  });

  // The joke is in the interruption: it stays as far into the other's words.
  it("leaves one who falls in on purpose where he falls in", () => {
    const lanes = [lane([1, 1], [8, 4]), lane([10, 1])];
    const { lanes: after, changes } = tidy(lanes, (l) => (l === 1 ? { fallsIn: true } : {}));
    expect(starts(after)).toEqual([[1, 2.2], [4.2]]);
    expect(changes).toHaveLength(1);
  });

  // A pause somebody made with the finger is meant.
  it("leaves a gap that was pulled by hand", () => {
    const lanes = [lane([1, 1]), lane([6, 1]), lane([12, 1])];
    const { lanes: after } = tidy(lanes, plain, (l) => l === 1);
    expect(starts(after)).toEqual([[1], [6], [7.2]]);
  });

  // The others do not wait for the end of what only goes on beside them.
  it("does not wait for a speech that goes on beside the others", () => {
    const lanes = [lane([1, 1], [9, 1]), lane([2.2, 10])];
    expect(starts(tidy(lanes, (l) => (l === 1 ? { aside: true } : {})).lanes)).toEqual([[1, 2.2], [2.2]]);
  });

  // Why this test matters: a question that begins before what it asks about
  // makes no sense, and the stricter rule is there to prevent just that.
  it("passes an earlier speech with the plain rule only", () => {
    const lanes = [lane([1, 1], [10, 1]), lane([9, 3])];
    const isBeside = (l) => (l === 1 ? { aside: true } : {});
    const byHand = (l) => l === 1;
    expect(starts(tidy(lanes, isBeside, byHand).lanes)).toEqual([[1, 2.2], [9]]);
    const [[, asks]] = starts(tidy(lanes, isBeside, byHand, { keepsOrder: true }).lanes);
    expect(asks).toBeCloseTo(9.3, 2);
  });

  // Pressing it again must not go on moving things.
  it("has nothing left to do after itself, unless a lane has no room", () => {
    fc.assert(
      fc.property(anyLanes, (lanes) => {
        const once = tidy(lanes, plain);
        for (const { from, to } of tidy(once.lanes, plain).changes) expect(Math.abs(to - from)).toBeGreaterThan(0);
        expect(once.lanes.every(({ speeches }) => speeches.every((s, i) => i === 0 || s.at - speeches[i - 1].at - speeches[i - 1].len > REST - 2e-3))).toBe(true);
      }),
    );
  });
});
