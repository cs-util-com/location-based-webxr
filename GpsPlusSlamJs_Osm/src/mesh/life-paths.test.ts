import { describe, expect, it } from "vitest";

import type { EnuPoint } from "./enu.js";
import {
  joinedPaths,
  LIFE_PATH_FIELDS,
  lifePaths,
  PATH_STEP_M,
  type PathPiece,
  type PathTravel,
} from "./life-paths.js";

const piece = (
  id: number,
  points: readonly (readonly [number, number])[],
  oneWay = false,
): PathPiece => ({
  id,
  tags: {},
  line: points.map(([x, y]) => ({ x, y })),
  oneWay,
  heightAt: ({ x }) => x / 10,
});
const JOIN = { maxTurnRad: 0.8, maxLengthM: 5000 };
const TRAVEL: PathTravel = {
  kind: "test",
  perKm: 5,
  speed: 2,
  liftM: 0.5,
  sideOf: () => [1, 1],
  minM: 10,
};
const placesOf = (points: Float32Array): (EnuPoint & { h: number })[] =>
  Array.from({ length: points.length / LIFE_PATH_FIELDS }, (_, i) => ({
    x: points[i * LIFE_PATH_FIELDS]!,
    h: points[i * LIFE_PATH_FIELDS + 1]!,
    y: -points[i * LIFE_PATH_FIELDS + 2]!,
  }));

describe("joinedPaths", () => {
  // Why this test matters: a mapped street is many short ways. Unjoined, a
  // tram would vanish and another appear at each of their ends.
  it("joins what goes straight on, and leaves the side street", () => {
    const west = piece(3, [
      [-50, 0],
      [0, 0],
    ]);
    const east = piece(1, [
      [60, 4],
      [0, 0],
    ]);
    const side = piece(2, [
      [0, 0],
      [0, 50],
    ]);
    const joined = joinedPaths([west, east, side], JOIN);
    expect(joined.map((runs) => runs.map(({ piece: p }) => p.id))).toEqual([
      [1, 3],
      [2],
    ]);
  });

  // Why this test matters: a car that runs against a one-way street is seen
  // at once.
  it("never runs a one-way piece against its line", () => {
    const line = (from: number, to: number) =>
      [
        [from, 0],
        [to, 0],
      ] as const;
    const on = joinedPaths(
      [piece(1, line(0, 50), true), piece(2, line(50, 90), true)],
      JOIN,
    );
    expect(on).toHaveLength(1);
    const against = joinedPaths(
      [piece(1, line(0, 50), true), piece(2, line(90, 50), true)],
      JOIN,
    );
    expect(against).toHaveLength(2);
    expect(against.flat().every(({ forward }) => forward)).toBe(true);
    const before = joinedPaths(
      [piece(1, line(0, 50)), piece(2, line(-40, 0), true)],
      JOIN,
    );
    expect(before).toEqual([
      [
        { piece: expect.objectContaining({ id: 2 }), forward: true },
        { piece: expect.objectContaining({ id: 1 }), forward: true },
      ],
    ]);
  });

  // Why this test matters: map cells arrive in any order. Paths that hang on
  // it would put everything elsewhere at the next visit.
  it("joins the same whatever order the map came in", () => {
    const pieces = [0, 1, 2, 3].map((i) =>
      piece(i + 1, [
        [i * 40, 0],
        [i * 40 + 40, 0],
      ]),
    );
    expect(joinedPaths([...pieces].reverse(), JOIN)).toEqual(
      joinedPaths(pieces, JOIN),
    );
  });
});

describe("lifePaths", () => {
  const runs = (points: readonly (readonly [number, number])[]) => [
    { piece: piece(7, points), forward: true },
  ];

  // Why this test matters: between two points things go in a straight line.
  // Far apart, they would sink into a hill.
  it("has a point every few metres, at the height of the ground", () => {
    const [path] = lifePaths(
      runs([
        [0, 0],
        [100, 0],
      ]),
      TRAVEL,
    );
    const places = placesOf(path!.points);
    expect(places.length).toBeGreaterThan(15);
    places.forEach(({ x, h }, i) => {
      expect(h).toBeCloseTo(x / 10 + 0.5, 4);
      if (i > 0) expect(x - places[i - 1]!.x).toBeLessThanOrEqual(PATH_STEP_M);
    });
  });

  // Why this test matters: a path is cut where a house or a quay is in the
  // way. Going on over the gap is a duck that swims through a wall.
  it("is cut where it is not open, and drops what is left too short", () => {
    const paths = lifePaths(
      runs([
        [0, 0],
        [100, 0],
      ]),
      { ...TRAVEL, isOpen: ({ x }) => x < 40 || (x > 60 && x < 65) },
    );
    expect(paths).toHaveLength(1);
    expect(
      Math.max(...placesOf(paths[0]!.points).map(({ x }) => x)),
    ).toBeLessThan(40);
  });

  // Why this test matters: stops are mapped beside the line and often twice,
  // once for each direction. Two waits in a row look like a broken tram.
  it("stops once at stops that lie close together", () => {
    const [path] = lifePaths(
      runs([
        [0, 0],
        [300, 0],
      ]),
      {
        ...TRAVEL,
        stopsAt: [
          { x: 100, y: 2 },
          { x: 115, y: -2 },
          { x: 250, y: 0 },
          { x: 200, y: 40 },
        ],
      },
    );
    expect(path!.stops).toHaveLength(2);
    expect(Math.abs(path!.stops[0]! - 100)).toBeLessThan(6);
    expect(Math.abs(path!.stops[1]! - 250)).toBeLessThan(6);
  });
});
