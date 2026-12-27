import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { demo, DEMO_SECONDS, firstWishes, onGround, pull } from "./gestures";
import { flatCamera } from "./pen";
import { firstLook, type SceneName } from "./place";

const num = (min: number, max: number): fc.Arbitrary<number> =>
  fc.double({ min, max, noNaN: true });
const scenes = fc.constantFrom<SceneName>("lost", "look", "walk", "move");
const pulls = fc.record({
  dx: num(-3000, 3000),
  dy: num(-3000, 3000),
  scale: num(20, 200),
  az: num(0, 0.8),
  el: num(0.4, 0.8),
});

describe("pull, for any way of the finger", () => {
  // Why this test matters: a finger can leave the stage, and a phone behind the
  // wall or a print outside the picture could not be taken back.
  it("stays inside the scene, however often it is repeated", () => {
    fc.assert(
      fc.property(scenes, fc.array(pulls, { maxLength: 6 }), (scene, list) => {
        const w = list.reduce(
          (from, by) => pull(scene, from, by),
          firstWishes(),
        );
        const inside = (v: number, a: number, b: number): boolean =>
          v >= a && v <= b;
        expect([
          inside(w.sheet[0], -1.4, 4.6) && inside(w.sheet[1], -3.4, 1.2),
          inside(w.orbit[0], -0.95, 0.95) && inside(w.orbit[1], 1.9, 3.7),
          inside(w.walked, 0, 1),
          inside(w.moved[0], -1.3, 1.6) && inside(w.moved[1], -1.4, 0.9),
        ]).toEqual([true, true, true, true]);
      }),
    );
  });
});

describe("onGround, for any view", () => {
  // Why this test matters: the thing under the finger has to stay under it. The
  // way on the ground, drawn again, must be the way of the finger.
  it("is the inverse of the drawing", () => {
    fc.assert(
      fc.property(pulls, (by) => {
        const [x, y] = onGround(by);
        const now = { ...firstLook(), az: by.az, el: by.el };
        const cam = flatCamera(now, { width: 0, height: 0, scale: by.scale });
        const [a, b] = [cam.p([0, 0, 0]), cam.p([x, y, 0])];
        expect(b[0] - a[0]).toBeCloseTo(by.dx, 6);
        expect(b[1] - a[1]).toBeCloseTo(by.dy, 6);
      }),
    );
  });
});

describe("demo, for any moment", () => {
  // Why this test matters: after its rounds the page has to be at rest.
  it("does not change any more once it is over", () => {
    fc.assert(
      fc.property(scenes, num(0, 1e6), (scene, more) => {
        const end = DEMO_SECONDS[scene];
        expect(demo(scene, end + more)).toEqual(demo(scene, end));
      }),
    );
  });
});
