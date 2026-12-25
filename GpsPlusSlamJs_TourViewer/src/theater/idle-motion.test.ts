/**
 * Why these tests matter: a figure that waits is looked at longer than one
 * that acts. A jump in every loop, feet that slide or another picture after
 * each seek is what one sees of it.
 */
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createIdle, idleFrom } from "./idle-motion";
import type { PlacedFigure } from "./figure-place";
import type { HeadOffset, QuietStretch } from "./quiet-stretches";

const HEAD_M = 1.36;
/** A moment that sways as far as is quiet, from `phase` on. */
const stretch = (lengthS: number, phase = 0): QuietStretch => ({
  fromS: 0,
  lengthS,
  at: (t) => ({
    x: 0.06 * Math.sin(t + phase),
    y: 0.02 * Math.sin(2 * t + phase),
    z: 0.03 * Math.cos(t + phase),
    yaw: 0.1 * Math.sin(1.3 * t + phase),
    pitch: -0.2,
    roll: 0,
  }),
});
const placedOf = (yaw: number, pitch: number): PlacedFigure => {
  const q = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, "YXZ"));
  return {
    feet: [1, 0.4, 2],
    head: { position: [0, 1.3, 0], rotation: [q.x, q.y, q.z, q.w] },
  };
};
const largest = (a: HeadOffset, b: HeadOffset): number =>
  Math.max(
    ...Object.keys(a).map((key) => {
      const c = key as keyof HeadOffset;
      return Math.abs(a[c] - b[c]);
    }),
  );

describe("a figure nobody acts", () => {
  it.each([
    ["nothing", []],
    ["one moment", [stretch(3)]],
    ["three moments", [stretch(8), stretch(5, 2), stretch(3, 4)]],
  ])("never jumps, with %s to go on with", (_, stretches) => {
    const idle = createIdle(stretches, HEAD_M);
    for (let t = 0; t < 60; t += 0.02) {
      expect(largest(idle(t), idle(t + 0.02))).toBeLessThan(0.01);
    }
  });

  it("breathes and stands level when it has no quiet moment", () => {
    const idle = createIdle([], HEAD_M);
    const heights = Array.from({ length: 41 }, (_, i) => idle(i / 10).y);
    expect(Math.min(...heights)).toBe(0);
    expect(Math.max(...heights)).toBeCloseTo(0.0068, 4);
    expect(idle(3)).toMatchObject({ x: 0, z: 0, yaw: 0, roll: 0 });
  });

  it("holds its head as the actor did", () => {
    const idle = createIdle([stretch(6)], HEAD_M);
    expect(idle(4).pitch).toBeCloseTo(-0.2, 6);
  });

  it.each([1.36, 0.24])(
    "keeps its feet in place, its head at %s m",
    (headM) => {
      // Why this test matters: the feet go where the head goes. What is a sway
      // of a person carries a squirrel half its height to the side.
      const idle = createIdle([stretch(8), stretch(6, 1)], headM);
      for (let t = 0; t < 30; t += 0.1) {
        const { x, z } = idle(t);
        expect(Math.hypot(x, z)).toBeLessThanOrEqual(0.02 * headM + 1e-9);
      }
    },
  );

  it("plays each of its moments", () => {
    const seen = [stretch(4), stretch(4), stretch(4)].map((one, i) => ({
      ...one,
      at: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: i }),
    }));
    const idle = createIdle(seen, HEAD_M);
    expect([2, 5, 8, 11].map((t) => idle(t).roll)).toEqual([0, 1, 2, 0]);
  });
});

describe("where a figure stands on", () => {
  it("is where it stood, its sway turned with it", () => {
    const right: HeadOffset = {
      x: 0.02,
      y: 0.01,
      z: 0,
      yaw: 0.3,
      pitch: -0.1,
      roll: 0,
    };
    // It looked along -x, down at its feet: its right is towards -z.
    const { feet, head } = idleFrom(placedOf(Math.PI / 2, -1.2), right);
    expect(feet[0]).toBeCloseTo(1, 9);
    // Only the head goes up and down, the feet stay on what they stand on.
    expect(feet[1]).toBe(0.4);
    expect(feet[2]).toBeCloseTo(1.98, 9);
    expect(head.position[1]).toBeCloseTo(1.31, 9);
    const looks = new Vector3(0, 0, -1).applyQuaternion(
      new Quaternion(...head.rotation),
    );
    expect(looks.y).toBeCloseTo(Math.sin(-0.1), 9);
    expect(Math.atan2(-looks.x, -looks.z)).toBeCloseTo(Math.PI / 2 + 0.3, 9);
  });
});
