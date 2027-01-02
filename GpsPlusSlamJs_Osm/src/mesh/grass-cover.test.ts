import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import {
  buildGrassCover,
  GRASS_CLEARANCE_STEP_M,
  GRASS_SLOTS,
  grassAt,
  type GrassCover,
} from "./grass-cover.js";
import { GROUND_TINT_PALETTE_LENGTH } from "./ground-tint.js";

const lawn = rectOf(1, { landuse: "grass" }, [100, 80]);

const cover = (
  features: readonly OsmFeature[],
  openCountry = false,
): GrassCover =>
  buildGrassCover(features, { frame: FRAME, box: BOX, openCountry });

const kindAt = (c: GrassCover, x: number, y: number): string | undefined =>
  grassAt(c, { x, y })?.slot.kind;

describe("buildGrassCover", () => {
  // Why this test matters: grass is the map's word, never a guess on ground
  // that the map calls something else or nothing at all.
  it("grows on a mapped lawn and not beside it", () => {
    const c = cover([lawn]);
    expect(kindAt(c, 0, 0)).toBe("lawn");
    expect(kindAt(c, 70, 0)).toBeUndefined();
  });

  // Why this test matters: only a look whose plain ground is open country may
  // grow grass where the map names nothing.
  it("grows on unmapped ground only in open country", () => {
    expect(kindAt(cover([lawn], true), 70, 0)).toBe("open");
  });

  // Why this test matters: a lawn and a meadow differ by their height, which
  // comes from the kind alone.
  it("tells a lawn from a meadow", () => {
    const meadow = rectOf(2, { landuse: "meadow" }, [100, 80]);
    expect(kindAt(cover([meadow]), 3, 3)).toBe("meadow");
    const heightOf = (kind: string): number =>
      GRASS_SLOTS.find((slot) => slot.kind === kind)!.heightM;
    expect(heightOf("lawn")).toBeLessThan(0.15);
    expect(heightOf("meadow")).toBeGreaterThan(0.3);
  });

  // Why this test matters: a blade in a street, a house or a pond is the
  // first thing that gives the grass away as false.
  it.each([
    [
      "a street",
      wayOf(3, { highway: "residential" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
    [
      "a narrow path",
      wayOf(3, { highway: "footway" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
    [
      "a railway",
      wayOf(3, { railway: "rail" }, [
        [-60, 0],
        [60, 0],
      ]),
    ],
    ["a house", rectOf(3, { building: "yes" }, [20, 10])],
    ["a pond", rectOf(3, { natural: "water" }, [20, 10])],
    ["a square", rectOf(3, { highway: "pedestrian", area: "yes" }, [20, 10])],
    ["a pitch", rectOf(3, { leisure: "pitch" }, [20, 10])],
    ["a flower bed", rectOf(3, { landuse: "flowerbed" }, [20, 10])],
  ])("keeps clear of %s", (_, thing) => {
    const c = cover([lawn, thing]);
    expect(kindAt(c, 0, 0)).toBeUndefined();
    expect(kindAt(c, 0, 20)).toBe("lawn");
  });

  // Why this test matters: a wall is thinner than a texel, so no texel is
  // wholly under it, and only the room keeps the tufts out of it.
  it("leaves a tuft beside a wall no more room than there is", () => {
    const wall = wayOf(3, { barrier: "wall" }, [
      [-60, 0],
      [60, 0],
    ]);
    // The middle of the texel is half a metre off, less half the wall.
    const at = grassAt(cover([lawn, wall]), { x: 0, y: 0 });
    expect(at?.roomM ?? 0).toBeLessThanOrEqual(0.45);
  });

  // Why this test matters: a street in a tunnel takes no ground away.
  it("grows over a tunnel", () => {
    const tunnel = wayOf(
      3,
      { highway: "primary", tunnel: "yes", layer: "-1" },
      [
        [-60, 0],
        [60, 0],
      ],
    );
    expect(kindAt(cover([lawn, tunnel]), 0, 0)).toBe("lawn");
  });

  // Why this test matters: a tuft is wider than a texel, so it has to know how
  // much room it has before it hangs over the kerb.
  it("says how far the nearest edge is", () => {
    const street = wayOf(3, { highway: "residential", width: "6" }, [
      [-60, 0],
      [60, 0],
    ]);
    const c = cover([lawn, street]);
    const room = (y: number) => grassAt(c, { x: 0, y })?.roomM ?? 0;
    // Texel centres lie at halves, so 4.5 is 1.5 m from the kerb.
    expect(Math.abs(room(4.5) - 1.5)).toBeLessThanOrEqual(
      GRASS_CLEARANCE_STEP_M,
    );
    expect(room(4.5)).toBeLessThan(room(5.5));
    expect(room(20)).toBeGreaterThan(2);
  });

  // Why this test matters: the map of the grass is moved to the page and held
  // there, and one byte a square metre is what a phone is asked to hold.
  it("is a square of one byte a metre inside the box", () => {
    const c = cover([lawn]);
    expect(c.data).toHaveLength(c.side ** 2);
    expect(c.side).toBeLessThanOrEqual(768);
    expect(c.originX).toBeGreaterThanOrEqual(BOX.minX - 1);
  });

  // Why this test matters: at the edge of the loaded map the middle of the
  // painted ground is far from the eye, which then stood in no grass at all.
  it("lies round the asked place, shifted only to stay in the box", () => {
    const box = { minX: -2000, minY: -2000, maxX: 300, maxY: 2000 };
    const c = buildGrassCover([lawn], {
      frame: FRAME,
      box,
      openCountry: true,
      middle: { x: 0, y: 0 },
    });
    expect(c.side).toBe(768);
    expect([c.originX, c.originY]).toEqual([300 - 768, -384]);
    expect(kindAt(c, 0, 0)).toBe("lawn");
  });

  it("is empty without any grass", () => {
    // Why this test matters: a city without a lawn sends and draws nothing.
    expect(cover([]).side).toBe(0);
    // Nor the same buffer twice: a worker gives away what it sends.
    expect(cover([]).data.buffer).not.toBe(cover([]).data.buffer);
    expect(
      cover([
        areaOf(9, { building: "yes" }, [
          [0, 0],
          [9, 0],
          [9, 9],
        ]),
      ]).side,
    ).toBe(0);
  });
});

describe("GRASS_SLOTS", () => {
  // Why this test matters: a slot is four bits of the byte and names its colour
  // in the ground's palette; one too many would read as another kind.
  it("fits its four bits and names one palette entry each", () => {
    expect(GRASS_SLOTS.length).toBeLessThanOrEqual(15);
    const entries = GRASS_SLOTS.map((slot) => slot.palette);
    expect(new Set(entries).size).toBe(entries.length);
    expect(Math.max(...entries)).toBeLessThan(GROUND_TINT_PALETTE_LENGTH);
  });
});
