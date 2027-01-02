import { describe, expect, it } from "vitest";

import { FRAME, wayOf } from "../test-utils/enu-features.js";
import { freeStretches, roadNetwork } from "./road-network.js";

type Metres = readonly [number, number];
const street = (
  id: number,
  points: readonly Metres[],
  tags: Record<string, string> = { highway: "primary", lanes: "2" },
) => wayOf(id, tags, points);

const MAIN = street(1, [
  [-100, 0],
  [0, 0],
  [100, 0],
]);
const across = (highway: string) =>
  street(
    2,
    [
      [0, -50],
      [0, 0],
      [0, 50],
    ],
    { highway },
  );

function junctionsOf(features: readonly ReturnType<typeof street>[]) {
  const network = roadNetwork(features, FRAME);
  return network.planOf(network.streets[0]!).junctions;
}

describe("roadNetwork", () => {
  // Why this test matters: lines that run through a junction, or stop far
  // before it, are the first thing that looks wrong from above.
  it("clears as much of a street as the one across is wide", () => {
    const [junction, ...others] = junctionsOf([MAIN, across("primary")]);
    expect(others).toEqual([]);
    expect(junction!.atM).toBeCloseTo(100, 3);
    // Half of 6 m and a metre before it.
    expect(junction!.from).toBeCloseTo(96, 1);
    expect(junction!.to).toBeCloseTo(104, 1);
    expect(junction!.isMinor).toBe(false);
  });

  // Why this test matters: a street that comes in flat covers far more of the
  // other one on the side it comes from.
  it("clears more on the side a street comes in flat", () => {
    const flat = street(2, [
      [0, 0],
      [45, 45],
    ]);
    const [junction] = junctionsOf([MAIN, flat]);
    expect(junction!.to - 100).toBeGreaterThan(8);
    expect(100 - junction!.from).toBeLessThan(8);
  });

  // Why this test matters: the map cuts a street wherever a tag changes. A gap
  // in the lines at each such place would be one nobody painted.
  it("sees no junction where a street only goes on", () => {
    const west = street(1, [
      [-100, 0],
      [0, 0],
    ]);
    const east = street(2, [
      [0, 0],
      [100, 10],
    ]);
    expect(junctionsOf([west, east])).toEqual([]);
    const drive = street(
      3,
      [
        [0, 0],
        [0, 30],
      ],
      { highway: "service", service: "driveway" },
    );
    const plan = junctionsOf([MAIN, drive]);
    expect(plan.every(({ isMinor }) => isMinor)).toBe(true);
  });

  // Why this test matters: a main road keeps its lines past a side street.
  it("knows a side street from one of weight", () => {
    expect(junctionsOf([MAIN, across("residential")])[0]!.isMinor).toBe(true);
    expect(junctionsOf([MAIN, across("tertiary")])[0]!.isMinor).toBe(false);
    expect(
      junctionsOf([across("residential"), { ...MAIN, id: 5 }])[0]!.isMinor,
    ).toBe(false);
  });

  // Why this test matters: who comes to a roundabout gives way; the ring does
  // not.
  it("knows the ring of a roundabout", () => {
    const corners = Array.from({ length: 13 }, (_, k): Metres => {
      const a = (k / 12) * 2 * Math.PI;
      return [20 * Math.cos(a), 20 * Math.sin(a)];
    });
    const ring = street(1, [...corners.slice(0, 12), corners[0]!], {
      highway: "primary",
      junction: "roundabout",
    });
    const arm = street(2, [
      [90, 0],
      [20, 0],
    ]);
    const network = roadNetwork([ring, arm], FRAME);
    const [onRing, onArm] = network.streets.map(
      (one) => network.planOf(one).junctions,
    );
    expect(onArm!.map(({ isRing }) => isRing)).toEqual([true]);
    expect(onRing!.map(({ isRing }) => isRing)).not.toContain(true);
    expect(onRing!.length).toBeGreaterThan(0);
  });

  // Why this test matters: where two roads lie over one another the smaller
  // one's lines would cross the larger one; a bridge over it is not in its way.
  it("tells where a street that matters more covers it", () => {
    const small = street(
      1,
      [
        [0, -50],
        [0, 50],
      ],
      { highway: "tertiary", lanes: "2" },
    );
    const covered = (tags: Record<string, string>) => {
      const big = street(
        2,
        [
          [-50, 0],
          [50, 0],
        ],
        tags,
      );
      const network = roadNetwork([small, big], FRAME);
      const cover = network.coverOf(network.streets[0]!);
      return [0, 30].map((y) => cover?.({ x: 0, y }) ?? false);
    };
    expect(covered({ highway: "primary" })).toEqual([true, false]);
    expect(covered({ highway: "residential" })).toEqual([false, false]);
    expect(covered({ highway: "primary", bridge: "yes", layer: "1" })).toEqual([
      false,
      false,
    ]);
  });
});

describe("freeStretches", () => {
  // Why this test matters: crossings and junctions overlap and lie at the very
  // ends; a stretch of less than nothing would paint a line backwards.
  it("leaves what nothing clears", () => {
    expect(freeStretches(100, [])).toEqual([[0, 100]]);
    expect(
      freeStretches(100, [
        [40, 50],
        [-5, 5],
        [45, 60],
      ]),
    ).toEqual([
      [5, 40],
      [60, 100],
    ]);
    expect(freeStretches(100, [[90, 120]])).toEqual([[0, 90]]);
    expect(freeStretches(100, [[-1, 101]])).toEqual([]);
  });
});
