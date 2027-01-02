import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import {
  areaOf,
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  wayOf,
} from "../test-utils/enu-features.js";
import { buildParkedCars, PARKED_FIELDS } from "./parked-cars.js";
import { trafficRoads } from "./traffic-network.js";
import { VEHICLE_KINDS, VEHICLE_SIZE_M } from "./vehicle-kinds.js";

const LIFT_M = 0.05;

function parkedIn(
  features: readonly OsmFeature[],
  { left = false, height = (_x: number, _y: number): number => 0 } = {},
) {
  const options = {
    frame: FRAME,
    groundHeightM: groundOf(height),
    box: BOX,
    roadLiftM: LIFT_M,
    left,
  };
  const roads = trafficRoads(features, options);
  const cars = buildParkedCars(features, roads, {
    ...options,
    area: "europe",
  });
  return Array.from({ length: cars.length / PARKED_FIELDS }, (_, i) => {
    const [x, up, back, heading, ahead, right, kind, seed] = cars.subarray(
      i * PARKED_FIELDS,
      (i + 1) * PARKED_FIELDS,
    ) as unknown as number[];
    return {
      x: x!,
      up: up!,
      y: -back!,
      heading: heading!,
      ahead: ahead!,
      right: right!,
      kind: VEHICLE_KINDS[kind!]!,
      seed: seed!,
    };
  });
}

/** A street of 300 m along x whose map names a row on the right. */
const mapped = (tags: Record<string, string> = {}) =>
  wayOf(
    1,
    {
      highway: "residential",
      width: "9",
      "parking:right": "lane",
      "parking:left": "no",
      ...tags,
    },
    [
      [-150, 0],
      [0, 0],
      [150, 0],
    ],
  );

/** Houses on both sides of it, as in a dense town. */
const houses = [-1, 1].flatMap((side, k) =>
  [-120, -80, -40, 0, 40, 80, 120].map((x, i) =>
    areaOf(100 + k * 20 + i, { building: "yes" }, [
      [x - 18, side * 9],
      [x + 18, side * 9],
      [x + 18, side * 30],
      [x - 18, side * 30],
    ]),
  ),
);

describe("buildParkedCars", () => {
  // Why this test matters: what the map says of a side is never contradicted,
  // and a row that looks the wrong way is seen from far.
  it("fills the side the map names, looking the way it is driven", () => {
    const cars = parkedIn([mapped()]);
    expect(cars.length).toBeGreaterThan(25);
    for (const { y, heading } of cars) {
      expect(y).toBeLessThan(-2.5);
      expect(y).toBeGreaterThan(-5);
      expect(Math.abs(Math.cos(heading))).toBeLessThan(0.05);
    }
    const eastwards = cars.filter(({ heading }) => Math.sin(heading) > 0);
    expect(eastwards.length / cars.length).toBeGreaterThan(0.75);
    const across = parkedIn([
      mapped({ "parking:right:orientation": "perpendicular" }),
    ]);
    expect(across.length).toBeGreaterThan(cars.length * 1.5);
    for (const { heading } of across) {
      expect(Math.abs(Math.cos(heading))).toBeGreaterThan(0.99);
    }
  });

  // Why this test matters: a guess belongs where people really park in the
  // street. A village has its cars in its yards.
  it("guesses in a dense town and nowhere else", () => {
    const street = wayOf(1, { highway: "residential", width: "9" }, [
      [-150, 0],
      [150, 0],
    ]);
    expect(parkedIn([street])).toHaveLength(0);
    expect(parkedIn([street, ...houses]).length).toBeGreaterThan(20);
  });

  // Why this test matters: a car on a zebra crossing, in a drive or at a bus
  // stop is what nobody would believe.
  it("keeps clear of corners, crossings, drives, stops, trees and rails", () => {
    const away = (cars: readonly { x: number }[], x: number) =>
      Math.min(...cars.map((car) => Math.abs(car.x - x)));
    const features = [
      wayOf(
        1,
        { highway: "residential", width: "9", "parking:both": "lane" },
        [-150, -100, -60, 0, 50, 150].map((x) => [x, 0] as const),
      ),
      wayOf(2, { highway: "residential" }, [
        [0, 0],
        [0, 80],
      ]),
      nodeOf(3, { highway: "crossing", crossing: "zebra" }, [-60, 0]),
      wayOf(4, { highway: "service" }, [
        [50, 0],
        [50, 40],
      ]),
      nodeOf(5, { highway: "bus_stop" }, [-100, -6]),
      ...[90, 94, 98, 102, 106].map((x, i) =>
        nodeOf(60 + i, { natural: "tree" }, [x, -4.3]),
      ),
    ];
    const cars = parkedIn(features);
    const half = 1.7;
    expect(away(cars, 0)).toBeGreaterThan(7 + half);
    expect(away(cars, -60)).toBeGreaterThan(3.5 + half);
    expect(away(cars, 50)).toBeGreaterThan(0.6 + half);
    const right = cars.filter(({ y }) => y < 0);
    expect(away(right, -100)).toBeGreaterThan(8);
    const beside = right.filter(({ x }) => Math.abs(x - 98) < 9);
    expect(beside).toHaveLength(0);
    const rails = wayOf(7, { railway: "tram" }, [
      [-150, -3.6],
      [150, -3.6],
    ]);
    expect(parkedIn([mapped(), rails])).toHaveLength(0);
  });

  // Why this test matters: the promises every car keeps, on any slope and
  // bend: on its wheels, out of the houses and out of each other.
  it("stands on the ground, in no house and in no other car", () => {
    fc.assert(
      fc.property(
        fc.record({
          bend: fc.double({ min: -60, max: 60, noNaN: true }),
          slope: fc.double({ min: -0.12, max: 0.12, noNaN: true }),
          wave: fc.double({ min: 0, max: 3, noNaN: true }),
          row: fc.constantFrom("parallel", "perpendicular"),
          left: fc.boolean(),
        }),
        ({ bend, slope, wave, row, left }) => {
          const height = (x: number, y: number) =>
            slope * x + wave * Math.sin(y / 30);
          const street = wayOf(
            1,
            {
              highway: "residential",
              width: "9",
              "parking:both": "lane",
              "parking:both:orientation": row,
            },
            [
              [-120, 0],
              [0, 0],
              [120, bend],
            ],
          );
          const cars = parkedIn([street, ...houses], { height, left });
          for (const [i, car] of cars.entries()) {
            expect(Object.values(car).every((v) => v === v)).toBe(true);
            const ground = height(car.x, car.y);
            expect(car.up - ground).toBeGreaterThan(-0.25);
            expect(car.up - ground).toBeLessThan(0.6);
            const [length] = VEHICLE_SIZE_M[car.kind];
            for (const k of [-0.5, 0, 0.5]) {
              const x = car.x + Math.sin(car.heading) * length * k;
              const y = car.y + Math.cos(car.heading) * length * k;
              const isInHouse =
                Math.abs(y) > 9 &&
                Math.abs(y) < 30 &&
                Math.abs(x - Math.round(x / 40) * 40) < 18 &&
                Math.abs(x) < 138;
              expect(isInHouse).toBe(false);
            }
            for (const other of cars.slice(0, i)) {
              const away = Math.hypot(other.x - car.x, other.y - car.y);
              expect(away).toBeGreaterThan(1.9);
            }
          }
        },
      ),
      { numRuns: 30 },
    );
  });

  // Why this test matters: the same street has the same cars at every visit.
  it("is the same every time", () => {
    const features = [mapped(), ...houses];
    expect(parkedIn(features)).toEqual(parkedIn(features));
  });
});
