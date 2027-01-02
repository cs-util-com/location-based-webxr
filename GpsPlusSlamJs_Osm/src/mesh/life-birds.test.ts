import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  groundOf,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { BIRDS } from "./bird-kinds.js";
import {
  BIRD_GROUP_FIELDS,
  buildBirds,
  DUCK_ROW,
  FLOCK_FIELDS,
  flightOver,
  PERCH_FIELDS,
} from "./life-birds.js";
import { buildLifeGround, LIFE_COVER } from "./life-ground.js";

const LIFT = 0.05;

function birdsOf(
  features: readonly OsmFeature[],
  climate = "temperate" as const,
) {
  const ground = buildLifeGround(features, {
    frame: FRAME,
    box: BOX,
    groundHeightM: groundOf((x) => 100 + x / 50),
  });
  const { birds, paths } = buildBirds(features, {
    ground,
    climate,
    roadLiftM: LIFT,
  });
  const rows = (numbers: Float32Array, fields: number) =>
    Array.from({ length: numbers.length / fields }, (_, i) => [
      ...numbers.subarray(i * fields, (i + 1) * fields),
    ]);
  return {
    ...{ ground, birds, paths },
    flocks: rows(birds.flocks, FLOCK_FIELDS).map(
      ([x, h, z, radiusM, heightM, bird, count, , first, perches]) => ({
        ...{ x: x!, y: -z!, h: h!, radiusM: radiusM!, heightM: heightM! },
        ...{
          bird: BIRDS[bird!],
          count: count!,
          first: first!,
          perches: perches!,
        },
      }),
    ),
    perches: rows(birds.perches, PERCH_FIELDS).map(([x, h, z]) => ({
      ...{ x: x!, y: -z!, h: h! },
    })),
    groups: rows(birds.groups, BIRD_GROUP_FIELDS).map(
      ([x, h, z, roamM, bird, count]) => ({
        ...{ x: x!, y: -z!, h: h!, roamM: roamM!, count: count! },
        bird: BIRDS[bird!],
      }),
    ),
  };
}

const river = rectOf(1, { natural: "water" }, [900, 90]);
const houseAt = (id: number, x: number, y: number, height: string) =>
  areaOf(id, { building: "yes", height }, [
    [x - 10, y - 10],
    [x + 10, y - 10],
    [x + 10, y + 10],
    [x - 10, y + 10],
  ]);

describe("buildBirds", () => {
  // Why this test matters: an empty map must stay empty: a bird over nothing
  // is invented twice.
  it("has none where neither water nor a square is mapped", () => {
    const { flocks, groups, paths } = birdsOf([houseAt(1, 0, 0, "12")]);
    expect([flocks, groups, paths]).toEqual([[], [], []]);
  });

  // Why this test matters: birds start from where the ground says. At height
  // 0 they would be under a city on a hill.
  it("has flocks over a river and groups on it, at its height", () => {
    const { flocks, groups, ground } = birdsOf([river]);
    expect(flocks.length).toBeGreaterThan(1);
    expect(groups.length).toBeGreaterThan(4);
    for (const { x, y, h } of [...flocks, ...groups]) {
      expect(h).toBeCloseTo(100 + x / 50, 2);
      // A heron stands on the bank.
      expect(ground.share({ x, y }, 5, LIFE_COVER.water)).toBeGreaterThan(0);
    }
  });

  // Why this test matters: a gull that flies through a house is the first
  // thing anybody sees.
  it("lets each flock fly over every roof in its circle", () => {
    const quay = [-3, -2, -1, 0, 1, 2, 3].flatMap((i) => [
      houseAt(10 + i, i * 60, 62, i % 2 === 0 ? "22" : "70"),
      houseAt(30 + i, i * 60, -62, "15"),
    ]);
    const { flocks, ground } = birdsOf([river, ...quay]);
    expect(flocks.length).toBeGreaterThan(0);
    for (const flock of flocks) {
      expect(flock.heightM).toBeGreaterThan(
        ground.topWithin(flock, flock.radiusM),
      );
      expect(flock.heightM).toBeLessThan(40);
    }
    expect(flightOver(ground, { x: 60, y: 62 }, [20], 36)).toBeUndefined();
  });

  // Why this test matters: what swims must have water all round it, or a duck
  // crosses the quay.
  it("lets groups roam on open water only", () => {
    const bridge = wayOf(2, { highway: "primary", bridge: "yes" }, [
      [100, -80],
      [100, 80],
    ]);
    const { groups, ground } = birdsOf([river, bridge]);
    for (const group of groups.filter(({ roamM }) => roamM > 0)) {
      expect(
        ground.isAll(
          group,
          group.roamM,
          LIFE_COVER.water,
          LIFE_COVER.bridge | LIFE_COVER.house,
        ),
      ).toBe(true);
    }
  });

  const square = rectOf(5, { highway: "pedestrian", area: "yes" }, [90, 80]);

  // Why this test matters: birds sit on the paving as it is drawn, not inside
  // it, and never in the house or on the rails that cross the square.
  it("has pigeons on free ground of a square, at the height it is drawn", () => {
    const { flocks, perches, ground } = birdsOf([
      square,
      houseAt(6, 20, 10, "9"),
      wayOf(7, { railway: "tram" }, [
        [-45, -15],
        [45, -15],
      ]),
    ]);
    expect(flocks).toHaveLength(1);
    expect(flocks[0]).toMatchObject({ bird: "pigeon", first: 0 });
    expect(flocks[0]!.perches).toBe(perches.length);
    expect(perches.length).toBeGreaterThan(3);
    for (const perch of perches) {
      expect(ground.at(perch)).toBe(LIFE_COVER.paved);
      expect(perch.h).toBeCloseTo(100 + perch.x / 50 + LIFT, 2);
    }
  });

  // Why this test matters: they fly up in a straight line from where they
  // sit. Between close houses there is no such line, and they stay down.
  it("lets a flock between houses stay on the ground", () => {
    const close = [-1, 1].flatMap((side) =>
      [-30, -10, 10, 30].map((x, i) =>
        houseAt(20 + i + side * 8, x, side * 19, "15"),
      ),
    );
    const narrow = rectOf(5, { highway: "pedestrian", area: "yes" }, [80, 18]);
    const { flocks } = birdsOf([narrow, ...close]);
    for (const { radiusM } of flocks) expect(radiusM).toBe(0);
    expect(birdsOf([square]).flocks[0]!.radiusM).toBeGreaterThan(10);
  });

  // Why this test matters: a square is often mapped twice, as a place and as
  // paving. Two flocks in one spot fly through each other.
  it("has one flock where a square is mapped twice", () => {
    const place = rectOf(9, { place: "square" }, [50, 40]);
    const small = rectOf(5, { highway: "pedestrian", area: "yes" }, [50, 40]);
    expect(birdsOf([small, place]).flocks).toHaveLength(1);
  });

  // Why this test matters: map cells come in any order, and every visit has to
  // show the same.
  it("is the same whatever order the map came in", () => {
    const features = [river, square, houseAt(6, 20, 110, "9")];
    expect(birdsOf([...features].reverse()).birds).toEqual(
      birdsOf(features).birds,
    );
  });

  // Why this test matters: a row of ducks follows the mapped line of a canal;
  // where that runs under a roof or ends on land the row must end as well.
  it("has rows of ducks along a canal, on its water only", () => {
    const line = wayOf(3, { waterway: "canal" }, [
      [-700, 0],
      [700, 0],
    ]);
    const { paths } = birdsOf([river, line]);
    expect(paths.length).toBeGreaterThan(0);
    for (const { kind, points } of paths) {
      expect(kind).toBe(DUCK_ROW);
      for (let i = 0; i < points.length; i += 5) {
        expect(Math.abs(points[i]!)).toBeLessThanOrEqual(450);
      }
    }
  });
});
