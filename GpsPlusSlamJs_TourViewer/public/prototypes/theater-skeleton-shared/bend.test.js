// Why these tests matter: the turn, the lean and the back of a figure are as
// the theater has them today. This file is a second copy of that arithmetic,
// so it must not drift from it, and the limbs must not change it.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createFigureWarp } from "../../../src/theater/figure-warp";
import { createBend } from "./bend.js";

const SIZE_M = 1.7;
const LAYOUT = { crownTop: 0.03, neck: 0.33 };
const NECK_Y = SIZE_M * (1 - LAYOUT.neck);
const HEAD_H = SIZE_M * (LAYOUT.neck - LAYOUT.crownTop);
const HALF = 0.3;
const THEATER_NOD = { down: { squash: 0.42, slide: 0.42 }, up: { squash: 0.2, slide: 0.35 }, mostSlide: 0.2 };
const REST = { bodyYaw: Math.PI, bodyPitch: 0, bodyRoll: 0, headYaw: Math.PI, headPitch: 0, headRoll: 0, bob: 0, lift: 0, headLag: 0 };
const STILL = Object.fromEntries(["armR", "armL", "legR", "legL"].map((limb) => [limb, { swing: 0, bend: 0, lift: 0 }]));
const smooth = (v, a, b) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

const places = Array.from({ length: 63 }, (_, i) => ({ x: ((i % 7) / 6 - 0.5) * 2 * HALF, y: (Math.floor(i / 7) / 8) * SIZE_M }));
const pointOf = ({ x, y }, pulls = []) => {
  const inside = 1 - (x / HALF) ** 2;
  const up = ((y - NECK_Y) / HEAD_H) * 2 - 1;
  return { x, y, head: smooth(y, NECK_Y - 0.06 * SIZE_M, NECK_Y), inside, insideHead: Math.max(0, 1 - up * up), room: HALF * inside, pulls };
};
const bendOf = (points, more) => createBend({ sizeM: SIZE_M, neck: [0, NECK_Y], headH: HEAD_H, joints: { armR: [[-0.2, 1.1], [-0.3, 0.8]] }, points, ...more });
const run = (warp, m, toViewer = 0) => {
  const out = [];
  const { isAway } = warp(m, toViewer, (i, x, y) => (out[i] = [x, y]));
  return { out, isAway };
};

describe("bend", () => {
  it("is the theater's own bend for a figure without limbs", () => {
    const angle = (most) => fc.double({ min: -most, max: most, noNaN: true });
    const pose = fc.record({ bodyYaw: angle(7), bodyPitch: angle(0.3), bodyRoll: angle(0.3), headYaw: angle(7), headPitch: angle(1), headRoll: angle(0.6), bob: angle(0.03), headLag: angle(0.02) });
    fc.assert(
      fc.property(pose, angle(4), (pose, toViewer) => {
        const theirs = run(createFigureWarp({ sizeM: SIZE_M, layout: LAYOUT, points: places, outlineAt: () => ({ mid: 0, half: HALF }) }), { ...REST, ...pose }, toViewer);
        const ours = run(bendOf(places.map((p) => pointOf(p)), { nod: THEATER_NOD }), { ...REST, ...pose, limbs: STILL }, toViewer);
        expect(ours.isAway).toBe(theirs.isAway);
        ours.out.forEach(([x, y], i) => {
          expect(x).toBeCloseTo(theirs.out[i][0], 6);
          expect(y).toBeCloseTo(theirs.out[i][1], 6);
        });
      }),
    );
  });

  // A nod that moves the head under its pivot is what looked broken: the face
  // sank into the armour.
  it("keeps the head above the neck in a nod and in its order from top to bottom", () => {
    const column = Array.from({ length: 21 }, (_, n) => pointOf({ x: 0, y: NECK_Y + (n / 20) * HEAD_H }));
    for (const headPitch of [-1, -0.7, -0.4, 0.4, 0.7, 1]) {
      const { out } = run(bendOf(column), { ...REST, headPitch, limbs: STILL });
      expect(out[0][1]).toBeCloseTo(NECK_Y, 6);
      for (let n = 1; n < out.length; n++) expect(out[n][1] - out[n - 1][1]).toBeGreaterThan(0.35 * (HEAD_H / 20));
    }
  });

  // A limb turns about its joint as one piece: an arm must not get longer.
  it("turns an arm about its shoulder and leaves the body where it is", () => {
    const hand = pointOf({ x: -0.35, y: 0.6 }, [["armR", 1, 0, 0]]);
    const body = pointOf({ x: 0, y: 0.6 });
    const { out } = run(bendOf([hand, body]), { ...REST, limbs: { ...STILL, armR: { swing: 0.3, bend: 0, lift: 0 } } });
    expect(Math.hypot(out[0][0] + 0.2, out[0][1] - 1.1)).toBeCloseTo(Math.hypot(0.15, 0.5), 6);
    expect(out[0][0]).toBeGreaterThan(-0.35);
    expect(out[1]).toEqual([0, 0.6]);
  });
});
