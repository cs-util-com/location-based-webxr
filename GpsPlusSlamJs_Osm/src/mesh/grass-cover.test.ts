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
  buildGrassCover,
  GRASS_KIND,
  GRASS_TILE_M,
  grassAt,
  grassHeightAt,
} from "./grass-cover.js";

const cover = (features: readonly OsmFeature[], box = BOX) =>
  buildGrassCover(features, {
    frame: FRAME,
    box,
    groundHeightM: groundOf((x) => x * 0.1),
  });

const lawn = rectOf(1, { landuse: "grass" }, [60, 40]);

describe("buildGrassCover", () => {
  // Why this test matters: each kind has its own height and plants, so a
  // meadow taken for a lawn is what a visitor sees first.
  it.each([
    [{ landuse: "grass" }, GRASS_KIND.lawn],
    [{ leisure: "park" }, GRASS_KIND.park],
    [{ landuse: "cemetery" }, GRASS_KIND.lawn],
    [{ landuse: "meadow" }, GRASS_KIND.meadow],
    [{ natural: "grassland" }, GRASS_KIND.meadow],
    [{ landuse: "orchard" }, GRASS_KIND.meadow],
    [{ natural: "heath" }, GRASS_KIND.rough],
  ])("gives %o its kind", (tags, kind) => {
    expect(grassAt(cover([rectOf(1, tags, [60, 40])]), 0, 0)).toBe(kind);
  });

  // Why this test matters: a detail shown at the wrong place is worse than
  // none. Ground nobody mapped can be anything, and these have no grass.
  it.each([
    [{ landuse: "residential" }],
    [{ landuse: "vineyard" }],
    [{ landuse: "farmland" }],
    [{ leisure: "pitch", surface: "grass" }],
    [{ natural: "wood" }],
    [{ natural: "sand" }],
    [{ natural: "scrub" }],
    [{ leisure: "garden", "garden:type": "roof_garden" }],
    [{ leisure: "park", surface: "gravel" }],
  ])("grows nothing on %o", (tags) => {
    expect(grassAt(cover([rectOf(1, tags, [60, 40])]), 0, 0)).toBe(0);
  });

  it("grows nothing where the map names nothing", () => {
    expect(grassAt(cover([]), 0, 0)).toBe(0);
  });

  // Why this test matters: blades in a house, on a path or in a pond give the
  // whole scene away as false.
  it.each<[string, OsmFeature]>([
    ["a house", rectOf(2, { building: "yes" }, [10, 10])],
    ["a pond", rectOf(2, { natural: "water" }, [10, 10])],
    ["a flower bed", rectOf(2, { landuse: "flowerbed" }, [10, 10])],
    ["a playground", rectOf(2, { leisure: "playground" }, [10, 10])],
    ["a square", rectOf(2, { highway: "pedestrian", area: "yes" }, [10, 10])],
    [
      "a path",
      wayOf(2, { highway: "footway" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
    [
      "a hedge",
      wayOf(2, { barrier: "hedge" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
    [
      "a track",
      wayOf(2, { railway: "rail" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
  ])("leaves room for %s", (_, thing) => {
    const built = cover([lawn, thing]);
    expect(grassAt(built, 0, 0)).toBe(0);
    expect(grassAt(built, 0, 12)).toBe(GRASS_KIND.lawn);
  });

  it("grows on over a tunnel", () => {
    const tunnel = wayOf(
      2,
      { highway: "primary", tunnel: "yes", layer: "-1" },
      [
        [-60, 0],
        [60, 0],
      ],
    );
    expect(grassAt(cover([lawn, tunnel]), 0, 0)).toBe(GRASS_KIND.lawn);
  });

  // Why this test matters: the smaller use nested in a larger one is the one
  // the ground is painted as, and blades of another kind would contradict it.
  it("follows the paint where uses overlap", () => {
    const park = rectOf(1, { leisure: "park" }, [100, 80]);
    const meadow = rectOf(2, { landuse: "meadow" }, [20, 20]);
    for (const order of [
      [park, meadow],
      [meadow, park],
    ]) {
      const built = cover(order);
      expect(grassAt(built, 0, 0)).toBe(GRASS_KIND.meadow);
      expect(grassAt(built, 30, 20)).toBe(GRASS_KIND.park);
    }
  });

  it("knows the height of the ground between its samples", () => {
    const built = cover([lawn]);
    for (const x of [-20.3, 0, 7.7, 25]) {
      expect(grassHeightAt(built, x, 3)).toBeCloseTo(x * 0.1, 2);
    }
  });

  // Why this test matters: an open meadow fills the whole reach. Kept metre by
  // metre it is 4 MB a build, and nearly all of it says the same.
  it("keeps ground of one kind without a byte a metre", () => {
    const wide = { minX: -500, minY: -500, maxX: 500, maxY: 500 };
    const built = cover([rectOf(1, { landuse: "meadow" }, [2000, 2000])], wide);
    expect(grassAt(built, 400, -400)).toBe(GRASS_KIND.meadow);
    expect(built.cells.length).toBeLessThan(200_000);
  });

  // Why this test matters: a walk moves the scene's origin, and grass that
  // jumps then is grass that was never there.
  it("keeps its lattice on the Earth when the scene begins elsewhere", () => {
    const here = cover([lawn]);
    const moved = enuFrameAt(FRAME.toLatLng({ x: 203.4, y: -87.6 }));
    const there = buildGrassCover([lawn], {
      frame: moved,
      box: {
        minX: BOX.minX - 203.4,
        maxX: BOX.maxX - 203.4,
        minY: BOX.minY + 87.6,
        maxY: BOX.maxY + 87.6,
      },
    });
    /** The lattice number of a place, as the blades are seeded by it. */
    const numberAt = (c: typeof here, x: number, y: number) => [
      c.latticeX + x - c.originX,
      c.latticeY + y - c.originY,
    ];
    const [a, b] = [numberAt(here, 5, 5), numberAt(there, 5 - 203.4, 5 + 87.6)];
    expect(a[0]).toBeCloseTo(b[0]!, 1);
    expect(a[1]).toBeCloseTo(b[1]!, 1);
  });

  it("stays inside its box and answers nothing outside of it", () => {
    const built = cover([rectOf(1, { landuse: "meadow" }, [9000, 9000])]);
    expect(built.cols * GRASS_TILE_M).toBeLessThanOrEqual(
      BOX.maxX - BOX.minX + 2 * GRASS_TILE_M,
    );
    expect(grassAt(built, 1e5, 0)).toBe(0);
    expect(grassAt(built, Number.NaN, 0)).toBe(0);
  });

  it("ignores a point and a broken area", () => {
    const broken = areaOf(3, { landuse: "grass" }, [
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    const tree = nodeOf(4, { natural: "tree" }, [3, 3]);
    expect(cover([broken, tree]).cells.length).toBe(0);
  });
});
