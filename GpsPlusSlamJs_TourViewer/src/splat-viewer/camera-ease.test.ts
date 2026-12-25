/**
 * Why these tests matter: this is what the eye feels. A camera that swings
 * the long way round, falls below the ground or never arrives makes a person
 * dizzy or lost, and no error is thrown for any of it.
 */
import { describe, expect, it } from "vitest";

import { seenIn } from "../test-support/splat-viewer-camera.js";
import {
  type Eased,
  eased,
  isThere,
  outsideView,
  walkView,
} from "./camera-ease.js";
import { type PathPose, walkPath } from "./walk-path.js";

const LEVEL: Eased = { atM: 0, yaw: 0, pitch: 0, side: 0, lift: 0, near: 1 };
const GLIDE = { calm: false, dragged: false };

describe("following the person", () => {
  it("arrives, and then stands still", () => {
    const wanted = { ...LEVEL, atM: 3, yaw: -1, lift: 1, near: 2 };
    let at = LEVEL;
    for (let i = 0; i < 240; i++) at = eased(at, wanted, 1 / 60, GLIDE);
    expect(at).toEqual(wanted);
    expect(isThere(at, wanted)).toBe(true);
  });

  it("never runs, but keeps up with a dragged dot", () => {
    const wanted = { ...LEVEL, atM: 80 };
    expect(eased(LEVEL, wanted, 0.1, GLIDE).atM).toBeCloseTo(0.5, 6);
    expect(
      eased(LEVEL, wanted, 0.1, { calm: false, dragged: true }).atM,
    ).toBeGreaterThan(30);
  });

  it("does not glide with reduced motion", () => {
    const wanted = { ...LEVEL, atM: 80, yaw: 2 };
    expect(eased(LEVEL, wanted, 0.016, { ...GLIDE, calm: true })).toEqual(
      wanted,
    );
  });

  // Why: a stretch looked at from outside can be turned all the way round, and
  // its turn is counted from -180 to 180 degrees. Over that seam a small turn
  // must stay a small one, not swing the view round the other way.
  it.each([1, -1])("turns over the back the short way: %d", (side) => {
    const [from, to] = [179, -179].map((d) => (side * d * Math.PI) / 180);
    const wanted = { ...LEVEL, yaw: to! };
    let at: Eased = { ...LEVEL, yaw: from! };
    for (let i = 0; i < 240; i++) {
      at = eased(at, wanted, 1 / 60, GLIDE);
      // 178 degrees or more from the front, in every frame.
      expect(Math.cos(at.yaw)).toBeLessThan(-0.999);
    }
    expect(at).toEqual(wanted);
    expect(isThere(at, wanted)).toBe(true);
  });
});

describe("the view on the walk", () => {
  /** Along -x, looking along it. */
  const path = walkPath([
    [0, 1, 2, 3, 4].map((m) => ({
      atM: m,
      position: [-m, 1.5, 0] as const,
      look: [-1, 0, 0] as const,
    })),
  ])!;
  const noTop = (): PathPose => {
    throw new Error("not risen");
  };

  it("looks along the recorded direction, with right on the right", () => {
    const view = walkView(path, { ...LEVEL, atM: 2 }, noTop);
    expect(seenIn(view, [-10, 1.5, 0])?.x).toBeCloseTo(0, 6);
    // Going towards -x, north (-z) is on the right.
    expect(seenIn(view, [-10, 1.5, -2])?.x).toBeGreaterThan(0.1);
    expect(seenIn(view, [-10, 3, 0])?.y).toBeGreaterThan(0.1);
  });

  it("steps to the right for a positive side, and turns left for a positive yaw", () => {
    const right = walkView(path, { ...LEVEL, atM: 2, side: 0.7 }, noTop);
    expect(right.position[2]).toBeCloseTo(-0.7, 6);
    const left = walkView(path, { ...LEVEL, atM: 2, yaw: 0.3 }, noTop);
    expect(seenIn(left, [-10, 1.5, 0])?.x).toBeGreaterThan(0.1);
  });

  it("ends in the view from above, turned the short way round", () => {
    const top: PathPose = { position: [0, 30, 0], yaw: -3, pitch: -0.9 };
    const view = (lift: number) =>
      walkView(path, { ...LEVEL, atM: 2, yaw: 1.4, lift }, () => top);
    const up = view(1);
    expect(up.position[1]).toBeCloseTo(30, 6);
    expect(Math.cos(up.yaw - top.yaw)).toBeCloseTo(1, 6);
    // From about 171 degrees left to 172 right is 17 degrees, not 343.
    expect(Math.abs(view(0.5).yaw - view(0).yaw)).toBeLessThan(0.3);
  });
});

describe("a stretch from outside", () => {
  const BOX = { min: [10, 0, -30], max: [16, 4, 0] } as const;

  it("is nearer when somebody comes nearer", () => {
    const far = (near: number) => {
      const { position } = outsideView(BOX, { yaw: 0, pitch: 0, near }, 1);
      return Math.hypot(position[0] - 13, position[1] - 2, position[2] + 15);
    };
    expect(far(2)).toBeCloseTo(far(1) / 2, 6);
  });
});
