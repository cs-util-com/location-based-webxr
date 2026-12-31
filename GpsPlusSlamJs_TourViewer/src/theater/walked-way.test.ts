/**
 * Why these tests matter: steps that come from a clock slide over the ground
 * whenever somebody is slower or faster, and a play that is wound back would
 * show other steps than the first time.
 */
import { describe, expect, it } from "vitest";
import { STANCE } from "./figure-gait";
import { walkedWay, type WayPlace } from "./walked-way";

const SIZE_M = 1.7;
const HALF_STEP = 0.15;
const STRIDE_M = ((2 * HALF_STEP) / STANCE) * SIZE_M;
const over = (placeAt: (t: number) => WayPlace, lengthS = 6) =>
  walkedWay(placeAt, lengthS, { sizeM: SIZE_M, halfStep: HALF_STEP });
/** Looks to +x and goes there from second 1 to 4. */
const going =
  (speed: number, yaw = Math.PI / 2) =>
  (t: number): WayPlace => ({
    x: speed * Math.max(0, Math.min(3, t - 1)),
    ...{ z: 0, yaw },
  });

describe("walkedWay", () => {
  it("makes as many strides as the way is long, backwards for one who goes backwards", () => {
    for (const [speed, yaw, sign] of [
      [1, Math.PI / 2, 1],
      [0.5, Math.PI / 2, 1],
      [1, -Math.PI / 2, -1],
    ] as const) {
      const way = over(going(speed, yaw));
      const made = way(3.5).strides - way(1.5).strides;
      expect(made).toBeCloseTo((sign * speed * 2) / STRIDE_M, 5);
      expect(way(2.5).share).toBe(1);
    }
  });

  it("stands before and after, and ends with one foot beside the other", () => {
    const way = over(going(1));
    expect(way(0.5).share).toBe(0);
    expect(way(5).share).toBe(0);
    const p = way(5).strides * 2;
    expect(Math.abs(p - Math.round(p - 0.6) - 0.6)).toBeLessThan(1e-6);
  });

  it("makes no more than three steps a second", () => {
    const way = over(going(3));
    expect(way(3).strides - way(2).strides).toBeCloseTo(1.5, 5);
  });

  // Why: the hand that holds a phone is never still, and somebody who goes
  // slowly must not start and stop again and again.
  it("makes no step for one who trembles, or goes aside", () => {
    const trembling = over((t) => ({
      x: 0.012 * Math.sin(2 * Math.PI * 4 * t),
      z: 0.008 * Math.sin(2 * Math.PI * 1.3 * t),
      yaw: Math.PI / 2,
    }));
    const aside = over(going(1, 0));
    for (let t = 0; t <= 6; t += 0.05) {
      expect([t, trembling(t).share, aside(t).share]).toEqual([t, 0, 0]);
    }
  });

  it("starts once at a speed that trembles about the threshold", () => {
    const way = over((t) => ({
      x: 0.15 * t + 0.01 * Math.sin(2 * Math.PI * 0.9 * t),
      ...{ z: 0, yaw: Math.PI / 2 },
    }));
    let starts = 0;
    for (let t = 0.02; t <= 6; t += 0.02) {
      if (way(t).share > 0 && way(t - 0.02).share === 0) starts++;
    }
    expect(starts).toBeLessThanOrEqual(1);
  });
});
