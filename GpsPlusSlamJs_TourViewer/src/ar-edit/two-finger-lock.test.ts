/**
 * Why these tests matter: two fingers never move in just one way. If a pinch
 * also turns the item, or the item jumps when the meaning is settled, the
 * person fights the tool.
 */
import fc from "fast-check";
import { uniformIn } from "gps-plus-slam-app-framework/test-utils/uniform-arbitrary";
import { describe, expect, it } from "vitest";

import {
  gearedTurnDeg,
  meaningOf,
  movedPair,
  type FingerPair,
} from "./two-finger-lock.js";

const LOCK = { pinchShare: 0.08, twistDeg: 10, shiftPx: 24 };

/** Two fingers round a middle. */
function pair(spanPx: number, deg: number, x = 200, y = 400): FingerPair {
  const dx = (Math.cos((deg * Math.PI) / 180) * spanPx) / 2;
  const dy = (Math.sin((deg * Math.PI) / 180) * spanPx) / 2;
  return {
    a: { x: x - dx, y: y - dy },
    b: { x: x + dx, y: y + dy },
    twistDeg: 0,
  };
}
const after = (from: FingerPair, to: FingerPair) => movedPair(from, to.a, to.b);

describe("meaningOf", () => {
  const start = pair(200, 30);
  it.each([
    ["nothing yet", pair(210, 35, 210), null],
    ["a pinch open", pair(217, 30), "pinch"],
    ["a pinch closed", pair(184, 30), "pinch"],
    ["a twist", pair(200, 41), "twist"],
    ["a twist the other way", pair(200, 19), "twist"],
    ["a shift", pair(200, 30, 200, 425), "shift"],
    ["the larger share when two are reached", pair(260, 42), "pinch"],
  ])("reads %s", (_, now, meaning) => {
    expect(meaningOf(start, after(start, now), LOCK)).toBe(meaning);
  });

  it("does not divide by fingers that touch", () => {
    const touching = pair(0, 0);
    expect(meaningOf(touching, touching, LOCK)).toBeNull();
  });
});

describe("movedPair", () => {
  it("counts a turn on past a full circle", () => {
    let now = pair(200, 0);
    for (let deg = 0; deg <= 400; deg += 20) now = after(now, pair(200, deg));
    expect(now.twistDeg).toBeCloseTo(400);
  });
});

describe("gearedTurnDeg", () => {
  it("turns half and as far as the fingers", () => {
    expect(gearedTurnDeg(-30, "half")).toBe(-15);
    expect(gearedTurnDeg(30, "full")).toBe(30);
  });

  it("starts soft at a quarter and reaches the fingers' speed at 45 degrees", () => {
    const speed = (t: number) =>
      (gearedTurnDeg(t + 0.01, "soft") - gearedTurnDeg(t, "soft")) / 0.01;
    expect(speed(0)).toBeCloseTo(0.25, 2);
    expect(speed(45)).toBeCloseTo(1, 2);
    expect(speed(120)).toBeCloseTo(1, 6);
  });

  it("has no jump and no change of direction, and is the same both ways", () => {
    fc.assert(
      fc.property(uniformIn(-400, 400), uniformIn(0.01, 2), (t, dt) => {
        const by = gearedTurnDeg(t + dt, "soft") - gearedTurnDeg(t, "soft");
        expect(by).toBeGreaterThanOrEqual(0.25 * dt - 1e-9);
        expect(by).toBeLessThanOrEqual(dt + 1e-9);
        expect(gearedTurnDeg(-t, "soft")).toBeCloseTo(
          -gearedTurnDeg(t, "soft"),
          9,
        );
      }),
    );
  });
});
