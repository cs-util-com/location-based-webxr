import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  box,
  building,
  facing,
  flats,
  frontsOf,
  layoutsOf,
  round,
  street,
  type Point,
} from "./fronts-fixture.js";
import {
  cellUnit,
  layoutFront,
  storeysOf,
  windowsOf,
  type FrontLayout,
} from "./window-layout.js";

const south = street(1, [
  [-90, -8],
  [120, -8],
]);
const windows = (layout: FrontLayout) => layout.runs.flatMap(windowsOf);
const some = (from: number, count = 60) =>
  Array.from({ length: count }, (_, i) => from + i);

describe("floors", () => {
  // Why this test matters: the number of floors is the one thing about a front
  // the map often knows, and a viewer counts them.
  it("are as many as the map says", () => {
    for (const levels of [1, 2, 3, 5, 8, 14, 40]) {
      const fronts = frontsOf([
        building(
          7,
          { ...flats, "building:levels": `${levels}` },
          box(0, 0, 30, 25),
        ),
      ]);
      expect(fronts.length).toBeGreaterThan(0);
      for (const front of fronts) expect(storeysOf(front)).toHaveLength(levels);
    }
  });

  // Why this test matters: on a slope the wall goes down to the lowest ground.
  // A floor counted from there is buried at the other end; the eave is level.
  it("are counted down from the eave on a slope", () => {
    const [flat, slope] = [
      undefined,
      (p: { lng: number }) => (p.lng - 8) * 9000,
    ].map((ground) =>
      frontsOf([building(41, flats, box(0, 0, 30, 14))], undefined, ground),
    );
    const heights = (fronts: typeof flat) =>
      fronts!.map((f) =>
        storeysOf(f).map(({ lowM }) => Number((f.topM - lowM).toFixed(2))),
      );
    expect(heights(slope)).toEqual(heights(flat));
  });
});

describe("windows", () => {
  // Why this test matters: whole windows only, none over a corner, over the
  // eave or under the floor, on walls of every size and for every kind.
  it("lie inside their wall and do not touch one another", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 4, max: 90, noNaN: true }),
        fc.double({ min: 4, max: 90, noNaN: true }),
        fc.double({ min: 2.5, max: 120, noNaN: true }),
        fc.integer({ min: 1, max: 5000 }),
        fc.constantFrom(
          "house",
          "apartments",
          "office",
          "retail",
          "industrial",
          "church",
          "school",
          "hotel",
          "train_station",
          "parking",
        ),
        (w, d, height, id, kind) => {
          const tags = { building: kind, height: height.toFixed(1) };
          for (const layout of layoutsOf([
            building(id, tags, box(0, 0, w, d)),
          ])) {
            const { front } = layout;
            const all = windows(layout);
            for (const { fromM, toM, lowM, highM } of all) {
              expect(fromM).toBeGreaterThan(0.2);
              expect(toM).toBeLessThan(front.lengthM - 0.2);
              expect(lowM).toBeGreaterThanOrEqual(front.footM - 1e-6);
              expect(highM).toBeLessThan(front.topM);
              expect(toM - fromM).toBeGreaterThan(0.2);
              expect(highM - lowM).toBeGreaterThan(0.3);
            }
            const rows = [...all]
              .sort((a, b) => a.fromM - b.fromM)
              .slice(0, 80);
            rows.forEach((a, i) =>
              rows.slice(i + 1).forEach((b) => {
                const isApart =
                  b.fromM > a.toM - 0.01 ||
                  b.lowM > a.highM - 0.01 ||
                  a.lowM > b.highM - 0.01;
                expect(isApart, front.choice.id).toBe(true);
              }),
            );
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  // Why this test matters: equal little squares side by side are what makes
  // invented windows look painted on. Most fronts of more than a few windows
  // have at least two sizes, and a town has tall, wide and square ones.
  it("are not all alike on a front, nor in a town", () => {
    const shapes: number[] = [];
    let mixed = 0;
    let fronts = 0;
    for (const id of some(1000, 200)) {
      const kind = ["apartments", "house", "office"][id % 3]!;
      const levels = kind === "house" ? "2" : "5";
      const [front] = facing(
        frontsOf([
          south,
          building(
            id,
            { building: kind, "building:levels": levels },
            box(0, 0, 24, 12),
          ),
        ]),
        "s",
      );
      const all = windows(layoutFront(front!));
      if (all.length < 6) continue;
      fronts += 1;
      const sizes = new Set(
        all.map(
          (w) =>
            `${(w.toM - w.fromM).toFixed(1)}/${(w.highM - w.lowM).toFixed(1)}`,
        ),
      );
      if (sizes.size > 1) mixed += 1;
      shapes.push(
        (all[0]!.toM - all[0]!.fromM) / (all[0]!.highM - all[0]!.lowM),
      );
    }
    expect(mixed / fronts).toBeGreaterThan(0.55);
    expect(shapes.filter((s) => s < 0.7).length).toBeGreaterThan(15);
    expect(shapes.filter((s) => s > 1.4).length).toBeGreaterThan(15);
  });

  // Why this test matters: a street is what one sees, and two neighbours with
  // one drawing are noticed at once.
  it("differ between neighbours", () => {
    const row = some(0, 12).map((i) =>
      building(400 + i, flats, box(i * 15, 0, 15, 12)),
    );
    const drawings = facing(frontsOf([south, ...row]), "s").map((front) =>
      JSON.stringify(
        layoutFront(front).runs.map((r) => [
          r.cols,
          r.rows,
          r.width.toFixed(1),
          r.glazing,
          r.frame,
        ]),
      ),
    );
    expect(drawings).toHaveLength(12);
    drawings.slice(1).forEach((d, i) => expect(d).not.toBe(drawings[i]));
  });

  // Why this test matters: a round tower looks right with bands of glass that
  // run on from wall to wall, and wrong with a gap at each corner of the map.
  it("run on around a round tower as one band", () => {
    const [layout] = layoutsOf([
      building(
        32,
        { building: "office", "building:levels": "12", start_date: "1975" },
        round(20, 36),
      ),
    ]);
    const second = windowsOf(layout!.runs.find((r) => r.piece === 1)!);
    const piece = layout!.front.pieces[1]!;
    expect(Math.min(...second.map((w) => w.fromM))).toBeCloseTo(
      piece.startM,
      2,
    );
    expect(Math.max(...second.map((w) => w.toM))).toBeCloseTo(
      piece.startM + piece.lengthM,
      2,
    );
  });

  // Why this test matters: glass all around a shop is rare in a street and
  // common in a rule without this one.
  it("are a shop's on the street side only", () => {
    const shops = some(200).flatMap((id) =>
      layoutsOf([south, building(id, flats, box(0, 0, 30, 14))]).filter(
        ({ runs }) => runs.some((r) => r.glazing === "shop"),
      ),
    );
    for (const { front } of shops) expect(front.normal.y).toBeCloseTo(-1, 2);
    expect(shops.length).toBeGreaterThan(8);
  });

  // Why this test matters: some bare end walls are what one remembers of a
  // slab of flats; all of them bare would be a rule one sees.
  it("leave some narrow ends bare", () => {
    const bare = some(300).filter(
      (id) =>
        facing(
          layoutsOf([building(id, flats, box(0, 0, 50, 11))]).map((l) => ({
            ...l,
            normal: l.front.normal,
          })),
          "e",
        )[0]?.runs.length === 0,
    ).length;
    expect(bare).toBeGreaterThan(8);
    expect(bare).toBeLessThan(52);
  });

  // Why this test matters: a stepped front is many short walls. They are the
  // front, not ends, and all have windows.
  it("stay on a stepped front", () => {
    const stepped: Point[] = [
      [0, 0],
      [30, 0],
      [30, 14],
      [24, 14],
      [24, 11],
      [17, 11],
      [17, 14],
      [8, 14],
      [8, 11],
      [0, 11],
    ];
    for (const id of some(300, 20)) {
      const long = layoutsOf([building(id, flats, stepped)]).filter(
        (l) => l.front.lengthM > 5,
      );
      expect(long).toHaveLength(7);
      for (const l of long) expect(l.runs.length).toBeGreaterThan(0);
    }
  });
});

describe("the door", () => {
  // Why this test matters: one house, one front door, at the street, with no
  // window behind it; doors are drawn by someone who only reads this place.
  it("has one free place at the street", () => {
    for (const id of some(100)) {
      const layouts = layoutsOf([
        south,
        building(id, flats, box(0, 0, 20, 12)),
      ]);
      const [layout, ...others] = layouts.filter((l) => l.door !== undefined);
      expect(others).toHaveLength(0);
      expect(layout?.front.normal.y).toBeCloseTo(-1, 2);
      const { alongM, freeM, lowM } = layout!.door!;
      expect(lowM).toBeCloseTo(0, 3);
      if (freeM === 0) continue;
      for (const w of windows(layout!).filter((w) => w.lowM < 2)) {
        expect(w.toM < alongM - 0.5 || w.fromM > alongM + 0.5).toBe(true);
      }
    }
  });

  // Why this test matters: a front with a middle of its own has its door in
  // the very bay that middle marks; the paired windows there hid it.
  it("is not behind the windows of a wide middle", () => {
    let wide = 0;
    for (const id of some(3000, 300)) {
      const ring = box(0, 0, 40, 14);
      const tags = { building: "civic", start_date: "1895" };
      const all = layoutsOf([building(id, tags, ring), south], `way/${id}`);
      const layout = all.find((l) => l.door !== undefined);
      if (layout === undefined || !layout.front.choice.axis) continue;
      const { alongM, freeM, lowM } = layout.door!;
      if (freeM === 0) continue;
      wide++;
      const over = windows(layout).filter(
        (w) => w.lowM < lowM + 2 && w.fromM < alongM && w.toM > alongM,
      );
      expect(over).toEqual([]);
    }
    expect(wide).toBeGreaterThan(20);
  });

  // Why this test matters: a part that starts on the third floor has no door.
  it("is not up in the air", () => {
    const layouts = layoutsOf([
      building(
        170,
        { ...flats, min_height: "6", height: "21" },
        box(0, 0, 20, 12),
      ),
    ]);
    expect(layouts.length).toBeGreaterThan(0);
    for (const l of layouts) expect(l.door).toBeUndefined();
  });
});

describe("cellUnit", () => {
  // Why this test matters: the shader repeats these integer steps. A value
  // that changes here moves the gaps away from what stands on the walls.
  it("is this exact number, evenly spread", () => {
    expect(Math.round(cellUnit(4711, 3, 7, 1) * 2 ** 32)).toMatchInlineSnapshot(
      `2604039277`,
    );
    const all = some(0, 2000).map((i) =>
      cellUnit(99, i % 50, Math.floor(i / 50), 1),
    );
    expect(all.filter((u) => u < 0.2).length / 2000).toBeCloseTo(0.2, 1);
  });
});
