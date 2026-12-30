import { describe, expect, it } from "vitest";

import { SHORE_REACH_M, WaterBanks } from "./water-banks.js";

/** A point on a line through 0 at `angle`, moved `off` to its left. */
const on = (angle: number, along: number, off = 0) => ({
  x: Math.cos(angle) * along - Math.sin(angle) * off,
  y: Math.sin(angle) * along + Math.cos(angle) * off,
});
const ANGLES = [0.02, 0.4, 0.8, 1.3, 1.57, 2.2, 3];

describe("WaterBanks", () => {
  // Why this test matters: foam lies by this distance; a wrong one draws a
  // line of foam in the middle of a river.
  it("measures to the nearest bank, up to its reach", () => {
    const banks = new WaterBanks();
    banks.add({ x: 0, y: -40 }, { x: 0, y: 40 }, true);
    expect(banks.distanceM(-7, 3)).toBeCloseTo(7, 9);
    expect(banks.distanceM(-17, 3)).toBeCloseTo(17, 9);
    expect(banks.distanceM(-3, 44)).toBeCloseTo(5, 9);
    expect(banks.distanceM(-60, 0)).toBe(SHORE_REACH_M);
  });

  // Why this test matters: neighbouring pieces of a river can be mapped a few
  // centimetres apart. A bank there is a line of foam across the whole river.
  it.each(ANGLES)("sees no bank in a narrow gap, at %f rad", (angle) => {
    const banks = new WaterBanks();
    const isLandEast = Math.sin(angle) < 0;
    // Water left of the line, a gap of 4.5 cm, water again.
    banks.add(on(angle, -20, 0.045), on(angle, 13, 0.045), !isLandEast);
    banks.add(on(angle, 13), on(angle, -20), isLandEast);
    expect(banks.distanceM(0, 0)).toBe(SHORE_REACH_M);
  });

  // Why this test matters: two pieces of a harbour can meet along a line of equal
  // y with a gap too; and the land's side decides whether that is a seam.
  it("sees no bank in a narrow gap from west to east", () => {
    const banks = new WaterBanks();
    banks.addLevel(-60, 20, 0, true);
    banks.addLevel(-60, 0, 0.045, false);
    expect(banks.distanceM(-40, -1)).toBe(SHORE_REACH_M);
    expect(banks.distanceM(10, -1)).toBeCloseTo(1, 9);
  });

  // Why this test matters: only the shared part of a long edge is no bank.
  it("keeps the bank where the other piece has ended", () => {
    const banks = new WaterBanks();
    banks.add({ x: 0, y: -40 }, { x: 0, y: 40 }, true);
    banks.add({ x: 0.04, y: -40 }, { x: 0.04, y: 0 }, false);
    expect(banks.distanceM(-1, -30)).toBe(SHORE_REACH_M);
    expect(banks.distanceM(-1, 20)).toBeCloseTo(1, 9);
  });

  // Why this test matters: the two banks of a ditch are as close as a seam,
  // and what lies between them is the water.
  it("keeps both banks of a ditch", () => {
    const banks = new WaterBanks();
    banks.add({ x: 0, y: -9 }, { x: 0, y: 9 }, false);
    banks.add({ x: 0.2, y: -9 }, { x: 0.2, y: 9 }, true);
    expect(banks.distanceM(0.1, 0)).toBeCloseTo(0.1, 9);
  });
});
