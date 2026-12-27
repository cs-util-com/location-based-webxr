import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { LINES } from "./play.js";
import { LEAD_S, SHORTEST_S, crop, planOf, sceneOf } from "./scene.js";
import { BREATH_S, createRun, reduce, roleOf } from "./turns.js";

const voiceS = { 1: 4, 4: 5, 7: 3, 9: 3.5, 12: 4 };
const fresh = () => createRun({ lines: LINES, who: "jester", voiceS });

/** The whole play: each own line is thought about, said, and tapped. */
function acted(turns, stopAfter = Infinity) {
  let now = 5;
  let run = reduce(fresh(), { type: "start", now });
  let n = 0;
  while (run.phase === "line") {
    if (roleOf(run, LINES[run.at]) !== "own") {
      now += 0.5;
      run = reduce(run, { type: "tick", now });
      continue;
    }
    if (n >= stopAfter) return reduce(reduce(run, { type: "pause", now }), { type: "end" });
    const { thinkS, sayS, restS } = turns[n++ % turns.length];
    const fromS = run.beganS + thinkS;
    now = fromS + sayS + restS;
    run = reduce(run, { type: "said", now, voice: { fromS, toS: fromS + sayS } });
  }
  return run;
}
const slow = [{ thinkS: 3, sayS: 2, restS: 4 }];
const kings = (blocks) => blocks.filter((b) => b.role === "voiced");

describe("the scene that comes of a recording", () => {
  // Why this test matters: the first screen shows the King as he was recorded,
  // alone, with his gaps for the others.
  it("begins with the King's own gaps", () => {
    const { blocks } = planOf(fresh());
    expect(kings(blocks).map((b) => b.index)).toEqual([1, 4, 7, 9, 12]);
    expect(blocks.filter((b) => b.role === "own")).toEqual([]);
  });

  // Why this test matters: the time that somebody needed is a pause for all.
  // The King is moved, his voice is never cut or stretched, and the strip says
  // by how much.
  it("makes the King wait for as long as it took", () => {
    const run = acted(slow);
    const { blocks, waits } = sceneOf(run);
    expect(kings(blocks).map((b) => b.lengthS)).toEqual(Object.values(voiceS));
    const king = blocks.find((b) => b.index === 1);
    // Only a short lead is kept before the very first word; then 2 s of voice,
    // 4 s until the tap, and a breath.
    expect(king.atS).toBeCloseTo(LEAD_S + 2 + 4 + BREATH_S);
    const planned = planOf(fresh()).blocks.find((b) => b.index === 1);
    const wait = waits.find((w) => w.index === 1);
    expect(wait.lengthS).toBeCloseTo(king.atS - planned.atS);
    expect(wait.atS + wait.lengthS).toBeCloseTo(king.atS);
  });

  // Why this test matters: a line cut at its ends must not move anybody: the
  // person hears the scene again and wants to hear the same one.
  it("moves nobody when a line is cropped", () => {
    const run = acted(slow);
    const before = sceneOf(run).blocks;
    const own = run.said.find((e) => e.index === 0);
    const after = sceneOf(crop(run, 0, "fromS", own.fromS + 0.5)).blocks;
    expect(after[0].atS).toBeCloseTo(before[0].atS + 0.5);
    expect(after[0].lengthS).toBeCloseTo(before[0].lengthS - 0.5);
    expect(after.slice(1)).toEqual(before.slice(1));
  });

  // Why this test matters: a finger that pulls too far must neither turn a
  // block around nor pull the sound of the tap into it.
  it("crops within the line and never to nothing", () => {
    const run = acted(slow);
    const own = (r) => r.said.find((e) => e.index === 2);
    const { beganS, endS } = own(run);
    expect(own(crop(run, 2, "toS", 1e6)).toS).toBeLessThan(endS);
    expect(own(crop(run, 2, "fromS", -5)).fromS).toBe(beganS);
    const short = own(crop(run, 2, "fromS", 1e6));
    expect(short.toS - short.fromS).toBeCloseTo(SHORTEST_S);
  });

  // Why this test matters: whoever stops early still has the rest of the King.
  it("keeps all of the King after a stop", () => {
    const { blocks } = sceneOf(acted(slow, 2));
    expect(kings(blocks)).toHaveLength(5);
    expect(blocks.filter((b) => b.role === "own")).toHaveLength(2);
  });

  // Why this test matters: whatever somebody's pace is, no two voices may
  // overlap, the order of the play stays, and the waits explain exactly where
  // the King went.
  it("shifts the others without a voice cut or an order broken", () => {
    const s = (max) => fc.double({ min: 0.05, max, noNaN: true });
    const turn = fc.record({ thinkS: s(9), sayS: s(6), restS: s(9) });
    fc.assert(
      fc.property(fc.array(turn, { minLength: 1, maxLength: 6 }), fc.integer({ min: 0, max: 7 }), (turns, stop) => {
        const run = acted(turns, stop);
        const { blocks, waits, lengthS } = sceneOf(run);
        expect(blocks.map((b) => b.index)).toEqual([...blocks.map((b) => b.index)].sort((a, b) => a - b));
        for (let i = 1; i < blocks.length; i++) {
          expect(blocks[i].atS).toBeGreaterThanOrEqual(blocks[i - 1].atS + blocks[i - 1].lengthS - 1e-6);
        }
        expect(lengthS).toBeGreaterThanOrEqual(blocks.at(-1).atS + blocks.at(-1).lengthS - 1e-6);
        const planned = kings(planOf(fresh()).blocks);
        const moved = kings(blocks);
        const gap = (list, i) => list[i].atS - (i ? list[i - 1].atS + list[i - 1].lengthS : 0);
        moved.forEach((b, i) => {
          expect(b.lengthS).toBe(planned[i].lengthS);
          const longer = gap(moved, i) - gap(planned, i);
          const wait = waits.find((w) => w.index === b.index)?.lengthS ?? 0;
          expect(wait).toBeCloseTo(longer > 0.05 ? longer : 0, 5);
        });
      }),
      { numRuns: 200 },
    );
  });
});
