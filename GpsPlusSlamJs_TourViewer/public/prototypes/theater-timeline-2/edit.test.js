import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cutsOf, REST_S, sceneLength } from "../theater-pauses/pauses.js";
import { crop, gapNear, gapsInOrder, LEAD_S, LEAST_S, NATURAL_S, pauseOf, replayOf, shift } from "./edit.js";

/** A lane from `[start, length]` pairs, as it was recorded. */
const lane = (...pairs) => ({ lengthS: 60, speeches: pairs.map(([at, len]) => ({ at, len, from: at })) });
const starts = (lanes) => lanes.map((l) => l.speeches.map((s) => s.at));

const anyLanes = fc
  .array(fc.array(fc.tuple(fc.integer({ min: 100, max: 5000 }), fc.integer({ min: 400, max: 4000 })), { minLength: 1, maxLength: 6 }), {
    minLength: 3,
    maxLength: 3,
    size: "max",
  })
  .map((rows) =>
    rows.map((row) => {
      let t = 0;
      return lane(
        ...row.map(([gap, len]) => {
          const at = t + gap;
          t = at + len;
          return [at / 1000, len / 1000];
        }),
      );
    }),
  );
const anyBy = fc.integer({ min: -6000, max: 6000 }).map((v) => v / 1000);
const anyEdit = fc.record({ who: fc.nat(2), which: fc.nat(5), by: anyBy, how: fc.constantFrom("move", "start", "end") });
const spotOf = (lanes, { who, which }) => ({ lane: who, index: which % lanes[who].speeches.length });
const apply = (lanes, edit) => {
  const spot = spotOf(lanes, edit);
  return (edit.how === "move" ? shift(lanes, spot, edit.by) : crop(lanes, { ...spot, end: edit.how }, edit.by)).lanes;
};

/** What no edit may ever break: every speech that breaks it, and how. */
const broken = (lanes, recorded) =>
  lanes.flatMap(({ speeches }, l) =>
    speeches.flatMap((s, i) => {
      const was = recorded[l].speeches[i];
      const before = speeches[i - 1];
      const rules = {
        "starts before its recording": s.from < was.from - 1e-6,
        "ends after its recording": s.from + s.len > was.from + was.len + 1e-6,
        "is gone": s.len < LEAST_S - 1e-6,
        "runs into the one before": s.at < (before ? before.at + before.len + REST_S : 0) - 0.0015,
      };
      return Object.keys(rules)
        .filter((rule) => rules[rule])
        .map((rule) => `${l}:${i} ${rule}`);
    }),
  );

describe("any number of edits", () => {
  // The one promise of the page: whatever fingers do, no speech grows beyond
  // its recording, runs into the next one of its lane, or vanishes.
  it("leave every speech within its recording and apart from its neighbours", () => {
    fc.assert(
      fc.property(anyLanes, fc.array(anyEdit, { maxLength: 12, size: "max" }), (recorded, edits) => {
        expect(broken(edits.reduce(apply, recorded), recorded)).toEqual([]);
      }),
    );
  });
});

describe("a speech is moved", () => {
  // Moving a block and pulling its gap is one rule: what follows comes along.
  it("takes everything along that comes after, in every lane", () => {
    const lanes = [lane([1, 1], [6, 1]), lane([3, 1], [8, 1])];
    expect(starts(shift(lanes, { lane: 0, index: 1 }, 2).lanes)).toEqual([
      [1, 8],
      [3, 10],
    ]);
  });

  // Without this a question can come before what it asks about.
  it("never goes before a speech that began earlier, so that back is back", () => {
    fc.assert(
      fc.property(anyLanes, anyEdit, (lanes, edit) => {
        const spot = spotOf(lanes, edit);
        const there = shift(lanes, spot, edit.by);
        expect(starts(shift(there.lanes, spot, -there.by).lanes)).toEqual(starts(lanes));
      }),
    );
  });
});

describe("the natural pause", () => {
  const two = [lane([1, 2]), lane([5, 1])];
  const gap = { lane: 1, index: 0 };

  // From voice to voice: the room that a block keeps at each end is quiet too.
  it("is counted from voice to voice", () => {
    expect(pauseOf(two, gap).pauseS).toBeCloseTo(2.2, 9);
    expect(pauseOf(two, gap)).toMatchObject({ after: 0, index: 0 });
    expect(NATURAL_S).toBe(0.4);
  });

  // It helps, and it must never hold on: every other pause can be reached.
  it("draws a pull that is near, and lets every other one be what the finger says", () => {
    fc.assert(
      fc.property(anyLanes, anyEdit, fc.integer({ min: 0, max: 150 }), (lanes, edit, radiusMs) => {
        const spot = spotOf(lanes, edit);
        const radius = radiusMs / 1000;
        const plain = shift(lanes, spot, edit.by);
        const drawn = shift(lanes, spot, edit.by, radius);
        expect(Math.abs(drawn.by - plain.by)).toBeLessThanOrEqual(radius + 0.0015);
        const isRight = drawn.isNatural ? Math.abs(pauseOf(drawn.lanes, spot).pauseS - NATURAL_S) < 0.005 : drawn.by === plain.by;
        expect(isRight).toBe(true);
      }),
    );
  });

  it("is reached exactly from near by, and passed by going on", () => {
    const at = (by) => shift(two, gap, by, 0.1);
    expect(at(-1.75)).toMatchObject({ by: -1.8, isNatural: true });
    expect(at(-1.88)).toMatchObject({ by: -1.8, isNatural: true });
    expect(at(-1.95)).toMatchObject({ by: -1.95, isNatural: false });
  });
});

describe("a speech is cropped", () => {
  const lanes = [lane([1, 1], [5, 3], [12, 1]), lane([9, 1])];

  // What stays is heard at the same moment as before: only the pause grows.
  it("at its start keeps the rest where it was heard", () => {
    const { lanes: after, by } = crop(lanes, { lane: 0, index: 1, end: "start" }, 0.8);
    expect(by).toBe(0.8);
    expect(after[0].speeches[1]).toMatchObject({ at: 5.8, from: 5.8, len: 2.2 });
    expect(starts(after)).toEqual([[1, 5.8, 12], [9]]);
  });

  // What was cut can be had back, to the last bit and not further.
  it("comes back to what was recorded and stops there", () => {
    fc.assert(
      fc.property(anyLanes, anyEdit, (recorded, edit) => {
        const spot = { ...spotOf(recorded, edit), end: edit.how === "start" ? "start" : "end" };
        const cut = crop(recorded, spot, edit.by).lanes;
        const back = crop(cut, spot, spot.end === "start" ? -99 : 99).lanes;
        const [was, is] = [recorded, back].map((all) => all[spot.lane].speeches[spot.index]);
        expect(is.at).toBeCloseTo(was.at, 6);
        expect(is.len).toBeCloseTo(was.len, 6);
        expect(is.from).toBeCloseTo(was.from, 6);
      }),
    );
  });

  // The words that were cut would else be heard in the gap, which is played
  // as it was recorded.
  it("names what was cut, so that it is silent in the gap", () => {
    const one = crop(lanes, { lane: 0, index: 1, end: "start" }, 0.8).lanes;
    const both = crop(one, { lane: 0, index: 1, end: "end" }, -0.5).lanes;
    expect(cutsOf(both[0])).toEqual([
      { from: 5, to: 5.8 },
      { from: 7.5, to: 8 },
    ]);
    expect(sceneLength(both)).toBeCloseTo(sceneLength(lanes), 6);
  });

  // The quiet at a block's edge is gone when the edge is cut into a word.
  it("counts the pause from the new edge", () => {
    const cut = crop(lanes, { lane: 1, index: 0, end: "start" }, 0.3).lanes;
    expect(pauseOf(cut, { lane: 1, index: 0 }).pauseS).toBeCloseTo(9.3 - 8 + 0.1, 6);
  });
});

describe("it is heard again", () => {
  const lanes = [lane([1, 2], [9, 1]), lane([5, 2])];

  // One hears whether a pause is right only with the words before it.
  it("starts 2 s before the gap that was changed", () => {
    // The voice before is done at 2.9: 0.1 s of room is at the end of a block.
    expect(replayOf(lanes, { lane: 1, index: 0 }).from).toBeCloseTo(2.9 - LEAD_S, 6);
    expect(replayOf(lanes, { lane: 0, index: 1, end: "end" }).from).toBeCloseTo(9.9 - LEAD_S, 6);
  });

  it("never starts before the play, nor after the speech whose gap it is", () => {
    fc.assert(
      fc.property(anyLanes, anyEdit, (all, edit) => {
        const spot = spotOf(all, edit);
        const { from, to } = replayOf(all, spot);
        const { at } = all[spot.lane].speeches[spot.index];
        expect(from).toBeGreaterThanOrEqual(0);
        expect(from).toBeLessThanOrEqual(Math.max(0, at + 0.1 - LEAD_S) + 1e-9);
        expect(to).toBeGreaterThanOrEqual(at);
      }),
    );
  });
});

describe("gap by gap", () => {
  const lanes = [lane([1, 2], [9, 1]), lane([5, 2])];

  // Going through the play has to come past every pause, once, in its order.
  it("goes through every speech but the first, as they are heard", () => {
    expect(gapsInOrder(lanes)).toEqual([
      { lane: 1, index: 0 },
      { lane: 0, index: 1 },
    ]);
  });

  // A lane is empty while others talk too: a tap there means the silence
  // under the finger if there is one, else the next speech of that lane.
  it("finds the gap that a finger means", () => {
    expect(gapNear(lanes, 0, 4)).toEqual({ lane: 1, index: 0 });
    expect(gapNear(lanes, 0, 6)).toEqual({ lane: 0, index: 1 });
    expect(gapNear(lanes, 1, 11)).toBeNull();
  });
});
