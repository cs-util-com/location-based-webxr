// Why these tests matter: only the head is recorded, so the walk is made up
// from its path. Legs that go on walking in place, or that slip while the
// figure crosses the stage, are the first thing anybody sees.
import { describe, expect, it } from "vitest";

import { createMotion, DEMO_AT, DEMO_S, demoAt, headPose, MOVES, withPose } from "./move.js";

const SIZE = { sizeM: 1.7, headM: 1.5 };
const walk = (speed, seconds, size = SIZE) => {
  const motion = createMotion(size);
  const seen = [];
  for (let n = 0; n <= seconds * 60; n++) seen.push(motion(headPose([(speed * n) / 60, size.headM, 0], Math.PI / 2), n ? 1 / 60 : 0, { toViewer: 0 }));
  return seen;
};

describe("the walk", () => {
  it("takes steps by the way it goes, longer ones when it is faster", () => {
    for (const speed of [0.4, 0.8, 1.4]) {
      const seen = walk(speed, 10);
      const [a, b] = [seen[120], seen[600]];
      const steps = (b.phase - a.phase) / Math.PI;
      expect((speed * 8) / steps).toBeCloseTo(0.07 + 0.72 * speed, 2);
    }
  });

  it("stands still below its slowest speed and keeps within its angles above", () => {
    for (const m of walk(0.03, 4)) {
      expect(m.limbs.legR.swing).toBeCloseTo(0, 6);
      expect(m.hop).toBe(0);
    }
    const most = (MOVES.leg * Math.PI) / 180;
    const swings = walk(1, 6).slice(60).map((m) => m.limbs.legR.swing);
    expect(Math.max(...swings)).toBeCloseTo(most, 2);
    expect(Math.min(...swings)).toBeCloseTo(-most, 2);
  });

  // An arm that goes with the leg of its own side looks like a wound-up toy.
  it("swings each arm against the leg of its own side", () => {
    const steps = walk(1, 5).slice(60).filter(({ limbs }) => Math.abs(limbs.legR.swing) > 0.05);
    expect(steps.length).toBeGreaterThan(100);
    for (const { limbs } of steps) expect(limbs.armR.swing * limbs.legR.swing).toBeLessThan(0);
  });

  it("breathes at rest", () => {
    const breaths = walk(0, 5).map((m) => m.breath);
    expect(Math.max(...breaths)).toBeCloseTo(MOVES.breath, 4);
  });
});

describe("the demo path", () => {
  // It starts again without a jump, and the named seconds show what they say.
  it("is one round, without a jump, that holds every movement", () => {
    let last = demoAt(0, SIZE);
    for (let n = 1; n <= DEMO_S * 60; n++) {
      const next = demoAt(n / 60, SIZE);
      expect(Math.abs(next.head.position[0] - last.head.position[0])).toBeLessThan(0.02);
      const same = next.head.rotation.reduce((sum, v, i) => sum + v * last.head.rotation[i], 0);
      expect(Math.abs(same)).toBeGreaterThan(0.998);
      last = next;
    }
    const x = (t) => demoAt(t, SIZE).head.position[0];
    expect(x(DEMO_AT.walk + 0.1)).toBeGreaterThan(x(DEMO_AT.walk));
    expect(demoAt(DEMO_AT.stand, SIZE).loudness).toBe(0);
  });
});

// A page where a person pulls at single parts: nothing else may move, or the
// part does not feel as if it were held.
describe("a pose by hand", () => {
  it("turns only the parts it names and stops the walk", () => {
    const moving = walk(1, 2).at(-1);
    const held = withPose(moving, { armR: 0.4, head: 0.3 });
    expect(held.limbs.armR).toEqual({ swing: 0.4, bend: 0, lift: 0 });
    for (const limb of ["armL", "legR", "legL"]) expect(held.limbs[limb]).toEqual({ swing: 0, bend: 0, lift: 0 });
    expect(held.headRoll).toBe(-0.3);
    expect([held.hop, held.rock, held.lift, held.breath]).toEqual([0, 0, 0, 0]);
    expect(moving.limbs.legR.swing).not.toBe(0);
  });
});
