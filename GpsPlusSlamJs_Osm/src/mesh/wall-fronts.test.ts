import { describe, expect, it } from "vitest";

import {
  box,
  building,
  facing,
  flats,
  frontsOf,
  round,
  street,
  type Point,
} from "./fronts-fixture.js";
import { freeOnFloor, type WallFront } from "./wall-fronts.js";

/** How much of a front is free at half its height, metres. */
const freeM = (front: WallFront): number => {
  const middle = (front.footM + front.topM) / 2;
  const [from, to] = freeOnFloor(front, middle - 1, middle + 1);
  return to - from;
};

describe("which walls are free", () => {
  // Why this test matters: windows into the neighbour's living room are the
  // plainest mistake in a closed street.
  it("covers a wall two houses share", () => {
    const row = [0, 1, 2].map((i) =>
      building(10 + i, flats, box(i * 14, 0, 14, 12)),
    );
    const fronts = frontsOf(row, "way/11");
    for (const side of ["e", "w"] as const) {
      expect(facing(fronts, side).map(freeM)).toEqual([0]);
    }
    for (const side of ["n", "s"] as const) {
      expect(facing(fronts, side).map(freeM)[0]).toBeCloseTo(14, 1);
    }
  });

  // Why this test matters: a fire wall above a slightly lower neighbour is
  // blank, but a tower beside a shop looks out over it.
  it("opens the wall of a tower over a low neighbour only", () => {
    const east = (levels: string, neighbour: string): number => {
      const office = { building: "office" };
      const [front] = facing(
        frontsOf(
          [
            building(
              21,
              { ...office, "building:levels": levels },
              box(0, 0, 25, 25),
            ),
            building(
              22,
              { ...office, "building:levels": neighbour },
              box(25, 0, 25, 25),
            ),
          ],
          "way/21",
        ),
        "e",
      );
      const [from, to] = freeOnFloor(front!, front!.topM - 3, front!.topM);
      return to - from;
    };
    expect(east("20", "2")).toBeCloseTo(25, 1);
    expect(east("20", "20")).toBe(0);
    expect(east("5", "4")).toBe(0);
  });

  // Why this test matters: the parts of one building stand against each other
  // everywhere. Taken for neighbours, they would leave every step of it bare.
  it("frees a part above the part beside it", () => {
    const part = { "building:part": "yes" };
    const [west] = facing(
      frontsOf(
        [
          building(24, { building: "office" }, box(0, 0, 40, 20)),
          building(25, { ...part, "building:levels": "5" }, box(0, 0, 20, 20)),
          building(26, { ...part, "building:levels": "7" }, box(20, 0, 20, 20)),
        ],
        "way/26",
      ),
      "w",
    );
    const at = (up: number): number => {
      const [from, to] = freeOnFloor(west!, up, up + 3);
      return to - from;
    };
    expect(at(1)).toBe(0);
    expect(at(west!.topM - 3)).toBeCloseTo(20, 1);
  });
});

describe("walls of two parts in one plane", () => {
  // Why this test matters: a tower that rises from its own base is often
  // mapped down to the ground, so both have a wall in the same place. Each
  // with its own floors draws two sets of windows over each other.
  const outline = building(1, { building: "office" }, box(0, 0, 40, 20));
  const part = (id: number, levels: number, width: number) =>
    building(
      id,
      { "building:part": "office", "building:levels": `${levels}` },
      box(0, 0, width, 20),
    );
  const south = (key: string) =>
    facing(frontsOf([outline, part(2, 12, 15), part(3, 4, 40)], key), "s")[0]!;

  it("gives the shared stretch to the higher one alone", () => {
    const [tower, base] = [south("way/2"), south("way/3")];
    expect(freeOnFloor(tower, 3, 6)).toEqual([0, tower.lengthM]);
    const [from, to] = freeOnFloor(base, 3, 6);
    expect(from).toBeCloseTo(15, 0);
    expect(to).toBeCloseTo(40, 0);
  });

  // Why this test matters: two equal ones must not both give way, or the
  // house has no window at all.
  it("leaves one of two equal parts its windows", () => {
    const twins = [outline, part(2, 4, 40), part(3, 4, 40)];
    const free = ["way/2", "way/3"].map((key) => {
      const front = facing(frontsOf(twins, key), "s")[0]!;
      const [from, to] = freeOnFloor(front, 3, 6);
      return Math.round(to - from);
    });
    expect(free.sort()).toEqual([0, 40]);
  });
});

describe("one front per straight run", () => {
  // Why this test matters: mappers put a point on a straight wall where a
  // neighbour ends. The windows run on across it as if it were not there.
  it("joins walls in one plane into one piece", () => {
    const south = facing(
      frontsOf([
        building(31, flats, [
          [0, 0],
          [9, 0],
          [24, 0],
          [24, 20],
          [0, 20],
        ]),
      ]),
      "s",
    );
    expect(south).toHaveLength(1);
    expect(south[0]?.pieces).toHaveLength(1);
    expect(south[0]?.lengthM).toBeCloseTo(24, 1);
  });

  // Why this test matters: a round tower is 36 short walls in the map and one
  // curved front to a viewer.
  it("knows a round tower as one curved front", () => {
    const fronts = frontsOf([
      building(
        32,
        { building: "office", "building:levels": "12", start_date: "1975" },
        round(20, 36),
      ),
    ]);
    expect(fronts).toHaveLength(1);
    expect(fronts[0]?.curved).toBe(true);
    expect(fronts[0]?.pieces).toHaveLength(36);
    expect(fronts[0]?.choice.id).toBe("office-ribbon");
  });
});

describe("the side to the street", () => {
  const house = building(50, flats, box(0, 0, 20, 12));
  const streets = (fronts: readonly WallFront[]): Point[] =>
    fronts
      .filter((f) => f.street)
      .map((f) => [Math.round(f.normal.x), Math.round(f.normal.y)]);

  // Why this test matters: shops, doors and the rich side of a front belong to
  // the street, and everything that is later put on a wall asks this.
  it("is the side a street runs along", () => {
    const south = street(1, [
      [-50, -8],
      [70, -8],
    ]);
    const north = street(2, [
      [-50, 20],
      [70, 20],
    ]);
    expect(streets(frontsOf([house, south]))).toEqual([[0, -1]]);
    expect(streets(frontsOf([house, north]))).toEqual([[0, 1]]);
  });

  // Why this test matters: a corner house has two fronts, but one door.
  it("is two sides at a corner, one of them the main one", () => {
    const fronts = frontsOf([
      house,
      street(1, [
        [-50, -8],
        [70, -8],
      ]),
      street(2, [
        [28, -60],
        [28, 60],
      ]),
    ]);
    expect(streets(fronts)).toHaveLength(2);
    expect(fronts.filter((f) => f.main).map((f) => f.normal.y)).toEqual([
      expect.closeTo(-1, 3),
    ]);
  });

  // Why this test matters: the driveway in the yard is mapped nearer than the
  // street is, and would turn a house round.
  it("is not the side of a footpath when there is a street", () => {
    const fronts = frontsOf([
      house,
      street(1, [
        [-50, -9],
        [70, -9],
      ]),
      street(
        2,
        [
          [-50, 16],
          [70, 16],
        ],
        "service",
      ),
    ]);
    expect(fronts.find((f) => f.main)?.normal.y).toBeCloseTo(-1, 3);
  });

  // Why this test matters: where the map has no street yet, a house still has
  // one front side and not four or none.
  it("is the longest free side where no street is near", () => {
    const fronts = frontsOf([house]);
    expect(fronts.filter((f) => f.main)).toHaveLength(1);
    expect(Math.abs(fronts.find((f) => f.main)!.normal.y)).toBeCloseTo(1, 3);
  });
});

describe("what is not a front", () => {
  // Why this test matters: posts and the thin edge of an open roof have walls
  // in the mesh, and a window on one is absurd.
  it("posts and low edges", () => {
    expect(
      frontsOf([
        building(
          60,
          { building: "apartments", height: "9" },
          box(0, 0, 1.5, 1.5),
        ),
      ]),
    ).toHaveLength(0);
  });

  // Why this test matters: a narrow end wall without windows is what tells a
  // slab from a block. A narrow house in a row has its only front there.
  it("marks the narrow ends of a long block, never a row house's front", () => {
    const slab = frontsOf([building(61, flats, box(0, 0, 50, 11))]);
    expect(facing(slab, "e")[0]?.end).toBe(true);
    expect(facing(slab, "s")[0]?.end).toBe(false);
    const row = [0, 1, 2].map((i) =>
      building(70 + i, flats, box(i * 6, 0, 6, 18)),
    );
    expect(facing(frontsOf(row, "way/71"), "s")[0]?.end).toBe(false);
  });
});
