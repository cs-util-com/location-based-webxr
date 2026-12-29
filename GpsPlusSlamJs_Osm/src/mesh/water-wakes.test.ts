import { describe, expect, it } from "vitest";

import { WAKE_M, wakesOf, type WaterPillar } from "./water-wakes.js";

const EAST = () => [1, 0] as const;
/** 4 m across the current and 19 m along it. */
const pillar: WaterPillar = {
  x: 10,
  y: 20,
  along: { x: 0, y: 1 },
  alongM: 4,
  acrossM: 19,
};

describe("wakesOf", () => {
  // Why this test matters: a wake before the pillar says that the river runs
  // the other way.
  it("lies behind the pillar, seen with the current", () => {
    const wakes = wakesOf([pillar], EAST);
    const behind = wakes.at(10 + 9.5 + 6, 20);
    expect(behind.wake).toBeGreaterThan(0.8);
    expect(wakes.at(10 - 9.5 - 6, 20).wake).toBe(0);
    expect(wakes.at(25, 20 + 12).wake).toBeLessThan(0.01);
    expect(wakes.at(10 + 9.5 + WAKE_M + 1, 20).wake).toBe(0);
  });

  // Why this test matters: whirls to one side only would bend the river; to
  // none, the wake is a straight smear.
  it("slows the water and turns it to both sides in turn", () => {
    const wakes = wakesOf([pillar], EAST);
    expect(wakes.at(10 + 9.5 + 40, 20).flow[0]).toBeLessThan(0);
    const sides = Array.from(
      { length: 40 },
      (_, i) => wakes.at(20 + i, 20).flow[1],
    );
    expect(Math.min(...sides)).toBeLessThan(-0.1);
    expect(Math.max(...sides)).toBeGreaterThan(0.1);
  });

  // Why this test matters: a bridge with several decks has up to six pillars one
  // behind the other. Their whirls added up run at a mountain stream's speed.
  it.each([5, 8, 12, 30])("does not add up in a row %i m apart", (step) => {
    const row = Array.from({ length: 6 }, (_, i) => ({
      ...pillar,
      x: 10 + i * step,
      acrossM: 1.2,
    }));
    const wakes = wakesOf(row, EAST);
    const one = wakesOf([row[0]!], EAST);
    let fastest = 0;
    for (let x = 0; x < 250; x += 0.5) {
      for (let y = 8; y < 32; y += 0.5) {
        const [east, north] = wakes.at(x, y).flow;
        fastest = Math.max(fastest, Math.hypot(1 + east, north));
        // The foam lies by the wake: a row has at least that of its first.
        expect(wakes.at(x, y).wake).toBeGreaterThanOrEqual(one.at(x, y).wake);
      }
    }
    expect(fastest).toBeLessThan(1.71);
    expect(fastest).toBeGreaterThan(1.2);
  });

  // Why this test matters: the limit is for rows; a single pillar's whirls are
  // the look, and it has to be free to make them.
  it.each([1.2, 4, 16])("leaves a single pillar of %f m alone", (wide) => {
    const wakes = wakesOf([{ ...pillar, alongM: wide }], EAST);
    let fastest = 0;
    for (let x = 0; x < 110; x += 0.5) {
      for (let y = 0; y < 40; y += 0.5) {
        const [east, north] = wakes.at(x, y).flow;
        fastest = Math.max(fastest, Math.hypot(1 + east, north));
      }
    }
    expect(fastest).toBeGreaterThan(1.3);
    expect(fastest).toBeLessThan(1.65);
  });

  // Why this test matters: still water with a wake has a motor boat in it.
  it("draws none where the water stands", () => {
    const wakes = wakesOf([pillar], () => [0.01, 0]);
    expect(wakes.isNear(26, 20)).toBe(false);
    expect(wakes.at(26, 20)).toEqual({ wake: 0, flow: [0, 0] });
  });

  // Why this test matters: bridges cross at an angle. A long pillar across the
  // current holds back more water than one along it.
  it("is as wide as the pillar is across the current", () => {
    const across = wakesOf([{ ...pillar, along: { x: 1, y: 0 } }], EAST);
    const along = wakesOf([pillar], EAST);
    const beside = [10 + 9.5 + 5, 20 + 7] as const;
    expect(across.at(...beside).wake).toBeGreaterThan(0.4);
    expect(along.at(...beside).wake).toBeLessThan(0.05);
  });

  // Why this test matters: the mesh is made fine where `isNear` says so; a
  // wake outside of it would be drawn on triangles too large for it.
  it("is near wherever there is a wake", () => {
    const wakes = wakesOf([pillar], () => [0.6, 0.5]);
    const inWake: (readonly [number, number])[] = [];
    for (let x = -90; x < 120; x += 3) {
      for (let y = -90; y < 130; y += 3) {
        if (wakes.at(x, y).wake > 0.2) inWake.push([x, y]);
      }
    }
    expect(inWake.length).toBeGreaterThan(20);
    expect(inWake.filter(([x, y]) => !wakes.isNear(x, y))).toEqual([]);
  });
});
