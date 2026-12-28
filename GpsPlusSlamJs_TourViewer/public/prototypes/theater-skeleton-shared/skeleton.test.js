// Why these tests matter: the first guess is what a person sees moving before
// they touch anything. A guess that swings an arm it cannot tell from the
// body tears the figure, and a weight that leaks from the hand to the hip
// drags the coat along.
import { describe, expect, it } from "vitest";

import { cellAt, groundOf, spread } from "./ground.js";
import { guessSkeleton } from "./guess.js";
import { partsOf } from "./parts.js";
import { LIMBS, MARKED, pointsOf, readSkeleton, withLimb, withPoint } from "./skeleton.js";

const [W, H] = [240, 240];
/** A person of boxes, `[x, y, w, h]`: head, neck, body, legs, and arms. */
const PERSON = [[100, 5, 40, 40], [112, 45, 16, 8], [85, 53, 70, 90], [87, 143, 26, 90], [127, 143, 26, 90]];
const HANGING = [[62, 55, 24, 10], [62, 65, 14, 70], [154, 55, 24, 10], [164, 65, 14, 70]];
const LAYOUT = { crownTop: 5 / H, neck: 49 / H, neckX: 0 };

function pictureOf(boxes) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (const [x, y, w, h] of boxes) for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) data[(r * W + c) * 4 + 3] = 255;
  return { data, width: W, height: H };
}
const guess = (boxes) => guessSkeleton(pictureOf(boxes), LAYOUT, "neck");

describe("distances inside the outline", () => {
  it("go through the arm, not across the gap beside it", () => {
    const ground = groundOf(pictureOf([...PERSON, ...HANGING]));
    const at = (x, y) => y * W + x;
    const { far } = spread(ground, [at(69, 130)], (i) => ground.solid[i] === 1);
    // The hip is 20 cells away as the crow flies.
    expect(far[at(90, 130)]).toBeGreaterThan(110);
    expect(far[at(2, 2)]).toBe(Infinity);
  });
});

describe("the first guess", () => {
  it("finds the joints of a plain person, and lets free arms swing", () => {
    const { points, limbs, sure } = guess([...PERSON, ...HANGING]);
    const px = (name) => [points[name][0] * H + W / 2, points[name][1] * H];
    expect(Object.keys(points).sort()).toEqual([...MARKED, "crown"].sort());
    expect(px("handR")[0]).toBeLessThan(80);
    expect(px("handL")[0]).toBeGreaterThan(160);
    for (const hand of ["handR", "handL"]) expect(px(hand)[1]).toBeGreaterThan(105);
    expect(Math.abs(px("crotch")[1] - 143)).toBeLessThan(6);
    expect(Math.abs(px("footR")[0] - 100)).toBeLessThan(6);
    expect(limbs.armR.swings && limbs.armL.swings).toBe(true);
    expect(sure.crotch).toBeGreaterThan(0.8);
  });

  it("leaves an arm on the body that holds something out or cannot be told apart", () => {
    const torch = [[154, 60, 40, 12], [184, 10, 10, 100]];
    expect(guess([...PERSON, ...torch]).limbs.armL.swings).toBe(false);
    const { limbs, sure } = guess(PERSON);
    expect(limbs.armR.swings || limbs.armL.swings).toBe(false);
    expect(sure.handR).toBeLessThan(guess([...PERSON, ...HANGING]).sure.handR);
  });
});

describe("a skeleton", () => {
  const skeleton = guess([...PERSON, ...HANGING]);
  const ground = groundOf(pictureOf([...PERSON, ...HANGING]));

  // It is kept on the device and pasted by hand.
  it("is the same after it was kept, and refuses anything else", () => {
    expect(readSkeleton(JSON.stringify(skeleton))).toEqual(skeleton);
    for (const text of ["", "{", "null", "{}", JSON.stringify({ ...skeleton, version: 2 }), JSON.stringify({ ...skeleton, points: { ...skeleton.points, neck: [0, null] } }), JSON.stringify({ ...skeleton, limbs: {} })]) {
      expect(readSkeleton(text)).toBeNull();
    }
  });

  it("derives what nobody moved and keeps what somebody did", () => {
    const all = pointsOf(skeleton, ground);
    for (const names of Object.values(LIMBS)) for (const name of names) expect(all[name]).toHaveLength(2);
    const moved = withPoint(skeleton, "kneeR", [-0.2, 0.7]);
    expect(pointsOf(moved, ground).kneeR).toEqual([-0.2, 0.7]);
    const hand = withPoint(skeleton, "handR", [-0.3, 0.4]);
    expect(hand.sure.handR).toBe(1);
    expect(skeleton.points.handR).not.toEqual([-0.3, 0.4]);
  });

  it("cuts the moving parts from the body and leaves the others on it", () => {
    const layersOf = (s) => partsOf(ground, pointsOf(s, ground), s.limbs);
    const { layers, own } = layersOf(skeleton);
    expect(layers.map(({ name }) => name)).toEqual(["legR", "legL", "body", "head", "armR", "armL"]);
    const hand = cellAt(ground, [(69 - W / 2) / H, 120 / H]);
    const belly = cellAt(ground, [0, 110 / H]);
    const face = cellAt(ground, [0, 20 / H]);
    expect(own.armR[hand]).toBeGreaterThan(0);
    expect(own.body[hand]).toBeLessThan(0);
    expect(own.body[belly]).toBeGreaterThan(0);
    expect(own.head[face]).toBeGreaterThan(0);
    const stays = layersOf(withLimb(skeleton, "armR", { swings: false }));
    expect(stays.layers.some(({ name }) => name === "armR")).toBe(false);
    expect(stays.own.body[hand]).toBeGreaterThan(0);
    expect(layersOf(withLimb(skeleton, "armR", { front: false })).layers[0].name).toBe("armR");
  });
});
