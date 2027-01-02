/**
 * Why these tests matter: steps that come from a clock slide over the ground
 * whenever somebody is slower or faster, and a play that is wound back would
 * show other steps than the first time.
 */
import { describe, expect, it } from "vitest";
import { STANCE } from "./figure-gait";
import { MOST_STEPS_A_SECOND, walkedWay, type WayPlace } from "./walked-way";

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
      const made = way(6).strides - way(0).strides;
      const asked = (sign * speed * 3) / STRIDE_M;
      // Whole steps, so each is a little longer or shorter than the way asks.
      expect(Math.abs(made - asked)).toBeLessThanOrEqual(0.25 + 1e-6);
      const [half, rest] = [way(2.5), way(3)].map((at) => at.strides);
      const during = (sign * speed * 0.5) / STRIDE_M;
      expect((rest! - half!) / during).toBeCloseTo(made / asked, 2);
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

  it("makes no more steps a second than somebody can", () => {
    const way = over(going(3));
    const made = way(3).strides - way(2).strides;
    expect(made / (MOST_STEPS_A_SECOND / 2)).toBeCloseTo(1, 1);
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
