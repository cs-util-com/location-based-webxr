import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import {
  buildGraves,
  GRAVE_BLOCK_FIELDS,
  GRAVE_LOOK_FIELDS,
  rowDirection,
} from "./graves.js";

const yard = (more: Record<string, string> = {}, degrees = 0) =>
  rectOf(1, { landuse: "cemetery", ...more }, [120, 80], degrees);
const path = wayOf(2, { highway: "footway" }, [
  [-60, 0],
  [60, 0],
]);

function graves(features: readonly OsmFeature[], box = BOX) {
  const built = buildGraves(features, {
    frame: FRAME,
    box,
    groundHeightM: groundOf((x) => x * 0.1),
  });
  const stones = Array.from({ length: built.places.length / 4 }, (_, i) => {
    const [x, h, z, yaw] = built.places.subarray(i * 4, i * 4 + 4);
    const look = built.looks.subarray(
      i * GRAVE_LOOK_FIELDS,
      (i + 1) * GRAVE_LOOK_FIELDS,
    );
    const [outline, width, height, depth, tone, tilt] = look;
    return {
      ...{ x: x!, y: -z!, h: h!, yaw: yaw! },
      ...{ outline, width: width!, height: height!, depth: depth!, tone, tilt },
    };
  });
  return { built, stones };
}

const isWithin = (
  { x, y }: { readonly x: number; readonly y: number },
  halfX: number,
  halfY: number,
): boolean => Math.abs(x) <= halfX && Math.abs(y) <= halfY;

/** The stones of a scene that begins elsewhere, in metres from `FRAME`. */
function stonesFrom(
  east: number,
  north: number,
  features: readonly OsmFeature[],
) {
  const frame = enuFrameAt(FRAME.toLatLng({ x: east, y: north }));
  const box = { minX: -1500, minY: -1500, maxX: 1500, maxY: 1500 };
  const { places, looks } = buildGraves(features, { frame, box });
  const stones = Array.from({ length: places.length / 4 }, (_, i) => {
    const [x, , z] = places.subarray(i * 4, i * 4 + 4);
    const p = FRAME.toEnu(frame.toLatLng({ x: x!, y: -z! }));
    return { ...p, look: looks.slice(i * 6, i * 6 + 6).join() };
  });
  return stones.sort((a, b) => a.look.localeCompare(b.look) || a.x - b.x);
}

describe("buildGraves", () => {
  // Why this test matters: a stone on the path, in the wall or in the chapel
  // is the first thing one sees, and it would look careless in this place.
  it("fills a cemetery with stones, clear of paths, walls, houses and trees", () => {
    const chapel = rectOf(3, { building: "chapel" }, [16, 10]);
    const tree = nodeOf(4, { natural: "tree" }, [30, 20]);
    const pond = rectOf(5, { natural: "water" }, [40, 24]);
    const { stones } = graves([yard(), path, chapel, tree]);
    expect(stones.length).toBeGreaterThan(400);
    expect(stones.length).toBeLessThan(1200);
    for (const stone of stones) {
      expect(isWithin(stone, 59.5, 39.5)).toBe(true);
      expect(Math.abs(stone.y)).toBeGreaterThan(1.5);
      expect(isWithin(stone, 8.5, 5.5)).toBe(false);
      expect(Math.hypot(stone.x - 30, stone.y - 20)).toBeGreaterThan(0.9);
      expect(stone.h).toBeCloseTo(stone.x * 0.1, 3);
    }
    const wet = graves([yard(), pond]).stones;
    expect(wet.some((stone) => isWithin(stone, 20, 12))).toBe(false);
    expect(wet.length).toBeGreaterThan(300);
  });

  // Why this test matters: a path whose width is a slip of the keyboard kept
  // every stone of the cemetery away.
  it("does not believe a path as wide as the cemetery", () => {
    const slip = wayOf(2, { highway: "footway", width: "3000" }, [
      [-60, 0],
      [60, 0],
    ]);
    expect(graves([yard(), slip]).built).toEqual(graves([yard(), path]).built);
  });

  // Why this test matters: no cemetery, no stone; a grave under the ground or
  // a single mapped tomb in a park must not start a field of them.
  it("draws none without a cemetery", () => {
    const park = rectOf(1, { leisure: "park" }, [120, 80]);
    const tomb = nodeOf(2, { cemetery: "grave" }, [0, 0]);
    expect(graves([park, tomb, path]).stones).toEqual([]);
  });

  // Why this test matters: rows follow the paths, as people walk along them.
  it("runs its rows along the paths", () => {
    const slanted = wayOf(2, { highway: "footway" }, [
      [-40, -40],
      [40, 40],
    ]);
    const yaws = graves([yard(), slanted]).stones.map(({ yaw }) => yaw);
    const quarter = Math.PI / 2;
    for (const yaw of yaws) {
      const off = ((yaw % quarter) + quarter) % quarter;
      expect(Math.abs(off - Math.PI / 4)).toBeLessThan(0.07);
    }
    const ring = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 20 },
      { x: 0, y: 20 },
    ];
    expect(rowDirection([], ring)).toEqual({ x: 1, y: 0 });
  });

  // Why this test matters: a visitor comes back to the same cemetery, and
  // from another place: no stone may have moved.
  it("puts the same stones at every visit", () => {
    const all = graves([yard({}, 20), path]);
    expect(graves([yard({}, 20), path]).built).toEqual(all.built);
    const east = graves([yard({}, 20), path], { ...BOX, minX: 0 }).stones;
    expect(east).toHaveLength(all.stones.filter(({ x }) => x >= 0).length);
  });

  // Why this test matters: the scene's origin is where the page was opened, and
  // the map comes in another order there. Whoever opens it one street further
  // on has to find each stone where it was, with its own look.
  it("puts the same stones wherever the scene has its origin", () => {
    const churchyard = rectOf(8, { amenity: "grave_yard" }, [70, 50], 35);
    const features = [yard({}, 20), churchyard, path];
    const here = stonesFrom(0, 0, features);
    expect(here.length).toBeGreaterThan(400);
    for (const [east, north] of [
      [1000.7, 0],
      [-611.3, 803.9],
    ] as const) {
      const there = stonesFrom(east, north, [...features].reverse());
      expect(there.map(({ look }) => look)).toEqual(
        here.map(({ look }) => look),
      );
      there.forEach(({ x, y }, i) => {
        expect(Math.hypot(x - here[i]!.x, y - here[i]!.y)).toBeLessThan(0.02);
      });
    }
  });

  // Why this test matters: a metre of the scene is a little longer or shorter
  // with its origin. A stone just at a limit came or went with that.
  it("decides at a limit by metres that do not depend on the origin", () => {
    const looks = (north: number, features: readonly OsmFeature[]) =>
      stonesFrom(0, north, features).map(({ look }) => look);
    // Two stones of these lie 1.60008 m apart, measured from here.
    const overlapping = [
      rectOf(1, { landuse: "cemetery" }, [120, 80], 80.125),
      rectOf(2, { landuse: "cemetery" }, [117, 78], 8.125),
    ];
    // A wide road whose middle runs 10 m beside the cemetery, on the limit
    // from which it was not looked at.
    const beside = [
      yard(),
      wayOf(2, { highway: "primary", lanes: "4" }, [
        [-60, 50],
        [60, 50],
      ]),
    ];
    for (const features of [overlapping, beside]) {
      const here = looks(0, features);
      expect(here.length).toBeGreaterThan(400);
      for (const north of [-1200, 1200]) {
        expect(looks(north, features)).toEqual(here);
      }
    }
  });

  // Why this test matters: not every culture has the same stones, and a war
  // cemetery is known by stones that are all alike.
  it("chooses the form by what the map names", () => {
    const of = (more: Record<string, string>) =>
      graves([yard(more), path]).stones;
    const mean = (more: Record<string, string>, k: "width" | "depth") => {
      const stones = of(more);
      return stones.reduce((sum, s) => sum + s[k], 0) / stones.length;
    };
    expect(mean({ religion: "muslim" }, "width")).toBeLessThan(
      mean({ religion: "christian" }, "width") - 15,
    );
    expect(mean({ religion: "buddhist" }, "depth")).toBeGreaterThan(29);
    const looks = (more: Record<string, string>) =>
      new Set(
        of(more).map((s) => [s.outline, s.width, s.height, s.tone].join()),
      ).size;
    expect(looks({ cemetery: "war_cemetery" })).toBe(1);
    expect(looks({})).toBeGreaterThan(100);
  });

  // Why this test matters: what the map names wins over what is guessed.
  it("gives a mapped grave its own stone and its own room", () => {
    const grave = nodeOf(7, { cemetery: "grave" }, [20, 20]);
    const near = graves([yard(), path, grave]).stones.filter(
      ({ x, y }) => Math.hypot(x - 20, y - 20) < 2,
    );
    expect(near).toHaveLength(1);
    expect(near[0]!.x).toBeCloseTo(20, 2);
  });

  // Why this test matters: a churchyard inside a cemetery, or one mapped
  // twice, would put two stones into each other.
  it("puts one stone in a place where two cemeteries overlap", () => {
    const twice = { ...yard(), id: 8 };
    const { stones } = graves([yard(), twice, path]);
    expect(stones.length).toBeGreaterThan(400);
    const nearest = stones.map((a, i) =>
      Math.min(
        ...stones.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)),
      ),
    );
    expect(Math.min(...nearest)).toBeGreaterThanOrEqual(1.6);
  });

  // Why this test matters: the page draws the blocks that are near from these
  // numbers; a stone outside its block's sphere would vanish close by.
  it("sorts the stones into blocks that hold them", () => {
    const { built, stones } = graves([yard(), path]);
    let next = 0;
    for (let b = 0; b < built.blocks.length; b += GRAVE_BLOCK_FIELDS) {
      const [x, y, z, radius, first, count] = built.blocks.subarray(b, b + 6);
      expect(first).toBe(next);
      next += count!;
      for (const stone of stones.slice(first, next)) {
        const away = Math.hypot(stone.x - x!, stone.h - y!, -stone.y - z!);
        expect(away).toBeLessThanOrEqual(radius!);
      }
    }
    expect(next).toBe(stones.length);
  });

  // Why this test matters: a cemetery can be mapped far beyond the ground that
  // is drawn, and each of its places took time and memory before it was dropped.
  it("works out only the stones inside the box", () => {
    const large = rectOf(1, { landuse: "cemetery" }, [1500, 1500], 30);
    const small = { minX: -40, minY: -40, maxX: 40, maxY: 40 };
    // Every place in a row draws its numbers with this, whether it is kept.
    const { imul } = Math;
    let draws = 0;
    Math.imul = (a, b) => {
      draws += 1;
      return imul(a, b);
    };
    try {
      const { stones } = graves([large, path], small);
      expect(stones.length).toBeGreaterThan(400);
      expect(stones.every((stone) => isWithin(stone, 40, 40))).toBe(true);
    } finally {
      Math.imul = imul;
    }
    // The box holds 900 places, the cemetery 315,000.
    expect(draws).toBeLessThan(100_000);
  });

  // Why this test matters: a grass track can run round the graves; only the
  // track itself is no place for them.
  it("keeps the graves inside the loop of a track", () => {
    const track = areaOf(9, { leisure: "track", sport: "running" }, [
      [-40, -30],
      [40, -30],
      [40, 30],
      [-40, 30],
    ]);
    const { stones } = graves([yard(), track]);
    expect(stones.some((stone) => isWithin(stone, 20, 15))).toBe(true);
    expect(
      stones.some(({ x, y }) => Math.abs(x) < 38 && Math.abs(y - 30) < 2),
    ).toBe(false);
  });
});
