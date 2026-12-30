/**
 * WHY THESE TESTS MATTER. A motorway on a bridge hung in the air like a plank.
 * The map hardly ever names a pillar, so these are invented, and an invented
 * one must not stand where something else is: on a street, a track, a lower
 * bridge or in a house.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { buildBridgePillars } from "./bridge-pillars.js";
import { enuFrameAt } from "./enu.js";

const frame = enuFrameAt({ lat: 37, lng: -122 });
type Points = readonly (readonly [number, number])[];
let id = 0;
const way = (tags: Record<string, string>, points: Points): OsmFeature => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
const MOTORWAY = { highway: "motorway", lanes: "3" };
const bridge = (tags: Record<string, string> = {}, y = 0) =>
  way({ ...MOTORWAY, bridge: "yes", layer: "1", ...tags }, [
    [-150, y],
    [150, y],
  ]);

/** A valley `depthM` under the banks, which lie at 20 m. */
const valley =
  (depthM: number) =>
  (p: LatLng): number =>
    Math.abs(frame.toEnu(p).x) < 149 ? 20 - depthM : 20;

/** Where the pillars stand, from west to east, with their foot and head. */
function pillarsOf(all: readonly OsmFeature[], groundHeightM = valley(10)) {
  const ground = withBridgeDecks({ frame, groundHeightM }, all);
  return buildBridgePillars(all, ground)
    .flatMap(({ feature, mesh }) => {
      const { positions } = mesh;
      // FOUR WALLS of four corners each: sixteen vertices make one pillar.
      expect(positions.length % 48).toBe(0);
      return Array.from({ length: positions.length / 48 }, (_, k) => {
        const of = (axis: number) =>
          Array.from(
            { length: 16 },
            (_, i) => positions[48 * k + 3 * i + axis]!,
          );
        const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
        const size = (v: number[]) => Math.max(...v) - Math.min(...v);
        return {
          feature,
          x: middle(of(0)),
          y: -middle(of(2)),
          along: size(of(0)),
          across: size(of(2)),
          foot: Math.min(...of(1)),
          head: Math.max(...of(1)),
        };
      });
    })
    .sort((a, b) => a.x - b.x);
}

describe("the pillars of a bridge", () => {
  it("stand every 30 m from the ground to the deck, narrower than it", () => {
    const deck = bridge();
    const pillars = pillarsOf([deck]);
    expect(pillars).toHaveLength(10);
    pillars.forEach((pillar, i) => {
      expect(pillar.x).toBeCloseTo(-135 + 30 * i, 1);
      expect(pillar.y).toBeCloseTo(0, 3);
      expect(pillar.foot).toBeLessThan(10);
      expect(pillar.head).toBeGreaterThan(19.5);
      expect(pillar.head).toBeLessThan(20);
      expect(pillar.across).toBeGreaterThan(pillar.along);
      expect(pillar.across).toBeLessThan(9);
      expect(pillar.feature).toBe(featureKey(deck));
    });
  });

  it("stand farther apart under a high bridge", () => {
    // A ROW EVERY 30 M under a deck of 60 m is a comb, not a bridge.
    const gaps = pillarsOf([bridge()], valley(50));
    expect(gaps).toHaveLength(3);
  });

  it("are none under a low one, nor where the map says it hangs or arches", () => {
    expect(pillarsOf([bridge()], valley(3))).toEqual([]);
    for (const structure of ["suspension", "cable-stayed", "arch"]) {
      expect(pillarsOf([bridge({ "bridge:structure": structure })])).toEqual(
        [],
      );
    }
  });

  it("step aside from a street, a track and a lower bridge", () => {
    const over = [
      way({ highway: "residential" }, [
        [15, -80],
        [15, 80],
      ]),
      way({ railway: "rail" }, [
        [-15, -80],
        [-15, 80],
      ]),
      way({ highway: "tertiary", bridge: "yes", layer: "0" }, [
        [45, -80],
        [45, 80],
      ]),
    ];
    const pillars = pillarsOf([bridge(), ...over]);
    expect(pillars).toHaveLength(10);
    for (const { x } of pillars) {
      for (const [at, half] of [
        [15, 3],
        [-15, 1.5],
        [45, 3],
      ] as const) {
        expect(Math.abs(x - at)).toBeGreaterThan(half);
      }
    }
  });

  it("step aside wherever the place lies (property)", () => {
    // WHY: what is in the way is looked up by squares of 60 m. A street or a
    // house just across the edge of one was not asked, and a pillar stood on it.
    const shift = uniformIn(-60, 60);
    fc.assert(
      fc.property(shift, shift, (dx, dy) => {
        const moved = (tags: Record<string, string>, points: Points) =>
          way(
            tags,
            points.map(([x, y]) => [x + dx, y + dy] as const),
          );
        const deck = moved({ ...MOTORWAY, bridge: "yes", layer: "1" }, [
          [-150, 0],
          [150, 0],
        ]);
        // 2 m BESIDE a pillar's place, so that it has to step aside for it.
        const street = moved({ highway: "residential" }, [
          [17, -80],
          [17, 80],
        ]);
        // UNDER ONE EDGE of the deck only.
        const house = moved({ building: "yes" }, [
          [-20, 1],
          [-10, 1],
          [-10, 20],
          [-20, 20],
          [-20, 1],
        ]);
        const pillars = pillarsOf([deck, street, house], (p) =>
          Math.abs(frame.toEnu(p).x - dx) < 149 ? 10 : 20,
        );
        expect(pillars).toHaveLength(10);
        for (const { x } of pillars) {
          expect(Math.abs(x - dx - 17)).toBeGreaterThan(3);
          expect(Math.abs(x - dx + 15)).toBeGreaterThan(5);
        }
      }),
    );
  });

  // Why this test matters: a pillar is 1.2 m thick, and only its middle and its
  // sides were asked for. A house a little before or behind them stood in it.
  it("step aside from a house at their front or back", () => {
    const wallAt = (x: number, to: number) =>
      way({ building: "yes" }, [
        [x, -20],
        [to, -20],
        [to, 20],
        [x, 20],
        [x, -20],
      ]);
    for (const [from, to] of [
      [-14.7, -11],
      [-19, -15.3],
    ] as const) {
      const pillars = pillarsOf([bridge(), wallAt(from, to)]);
      expect(pillars).toHaveLength(10);
      for (const { x } of pillars) {
        expect(x + 0.6 <= from || x - 0.6 >= to).toBe(true);
      }
    }
  });

  // Why this test matters: a pillar is much wider than thick, and a corner of a
  // house can poke into its side between two of its own corners.
  it("step aside from the corner of a house in their side", () => {
    const house = way({ building: "yes" }, [
      [-15, 2],
      [-10, 7],
      [-15, 12],
      [-20, 7],
      [-15, 2],
    ]);
    const pillars = pillarsOf([bridge(), house]);
    expect(pillars).toHaveLength(10);
    // Half a pillar's width is 2.25 m, so the house is 0.25 m wide there.
    for (const { x } of pillars) expect(Math.abs(x + 15)).toBeGreaterThan(0.85);
  });

  // Why this test matters: a pillar under a wide deck is as wide as a house. A
  // street along the bridge passed between the places that were asked for, and
  // a whole row of pillars stood on it.
  it("stand on no street that passes under a wide deck beside its middle", () => {
    const wide = bridge({ width: "30" });
    const [across] = pillarsOf([wide]).map((pillar) => pillar.across);
    expect(across).toBeCloseTo(15, 1);
    for (const y of [-6, -3.75, -1, 2, 3.75, 5.5]) {
      const street = way({ highway: "residential" }, [
        [-148, y],
        [148, y],
      ]);
      expect(pillarsOf([wide, street]), `the street at ${y}`).toEqual([]);
    }
    // OUTSIDE IT there is room: half the pillar, half the street, 0.5 m.
    const beside = (y: number) =>
      way({ highway: "residential" }, [
        [-148, y],
        [148, y],
      ]);
    expect(pillarsOf([wide, beside(11.1)])).toHaveLength(10);
    expect(pillarsOf([wide, beside(10.9)])).toEqual([]);
  });

  // Why this test matters: a house 2 m wide under a wide deck stood between the
  // corners and the middle of a pillar.
  it("step aside from a narrow house under a wide deck", () => {
    const shed = way({ building: "yes" }, [
      [-17, 3],
      [-13, 3],
      [-13, 5],
      [-17, 5],
      [-17, 3],
    ]);
    const pillars = pillarsOf([bridge({ width: "30" }), shed]);
    expect(pillars).toHaveLength(10);
    for (const { x } of pillars) expect(Math.abs(x + 15)).toBeGreaterThan(2.6);
  });

  it("are left out where a street or a house takes all the room", () => {
    const along = way({ highway: "primary" }, [
      [-148, 0],
      [0, 0],
    ]);
    const house = way({ building: "yes" }, [
      [0, -20],
      [150, -20],
      [150, 20],
      [0, 20],
      [0, -20],
    ]);
    expect(pillarsOf([bridge(), along, house])).toEqual([]);
  });

  it("stand in one row under ways side by side", () => {
    // WHY: each roadway of a bridge is mapped by itself and begins elsewhere.
    // Each with its own beat they made a comb.
    const halves = [
      [-150, -12],
      [-12, 150],
    ].map((ends) =>
      way(
        { ...MOTORWAY, bridge: "yes", layer: "1" },
        ends.map((x) => [x, 14] as const),
      ),
    );
    const pillars = pillarsOf([bridge(), ...halves]);
    const rows = new Set(pillars.map(({ x }) => Math.round(x)));
    expect(pillars).toHaveLength(20);
    expect(rows.size).toBe(10);
  });

  it("are the same in any order of the features", () => {
    const pair = [bridge(), bridge({}, 4)];
    const other = way({ highway: "residential" }, [
      [15, -80],
      [15, 80],
    ]);
    const at = (all: OsmFeature[]) => pillarsOf(all).map(({ x, y }) => [x, y]);
    const one = at([...pair, other]);
    expect(at([other, ...pair].reverse())).toEqual(one);
    // ONE ROW for two ways that lie closer than a pillar is wide.
    expect(one).toHaveLength(10);
  });

  it("lie on their deck, and are the same however it is cut (property)", () => {
    // THE MAP HAS A NODE wherever somebody set one, two on one spot too.
    const points = (xs: readonly number[]): Points =>
      xs.map((x) => [x, x / 4] as const);
    const deck = { ...MOTORWAY, bridge: "yes", layer: "1" };
    const pier = way({ "bridge:support": "pier" }, [
      [38, 8],
      [42, 8],
      [42, 12],
      [38, 12],
      [38, 8],
    ]);
    const river = way({ natural: "water" }, [
      [-90, -400],
      [90, -400],
      [90, 400],
      [-90, 400],
      [-90, -400],
    ]);
    const cuts = fc.array(uniformIn(-150, 150), {
      maxLength: 12,
    });
    const twice = fc.boolean();
    fc.assert(
      fc.property(cuts, twice, (at, isTwice) => {
        const sorted = [...at].sort((a, b) => a - b);
        const xs = [-150, ...sorted, ...(isTwice ? sorted : []), 150];
        xs.sort((a, b) => a - b);
        const places = (line: readonly number[]) =>
          pillarsOf([way(deck, points(line)), river, pier]);
        const whole = places([-150, 150]);
        const found = places(xs);
        expect(found.map(({ x }) => Math.round(x))).toEqual(
          whole.map(({ x }) => Math.round(x)),
        );
        for (const { x, y } of found) {
          expect(Math.abs(x)).toBeLessThanOrEqual(150);
          expect(y).toBeCloseTo(x / 4, 1);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("are none where the ground under one of their corners is not known", () => {
    // ITS MIDDLE can be known and a corner not, at the edge of the heights: one
    // such corner made the whole mesh a mesh of nothing.
    const edge = (p: LatLng) =>
      frame.toEnu(p).y > 1 ? Number.NaN : valley(10)(p);
    expect(pillarsOf([bridge()], edge)).toEqual([]);
    const half = (p: LatLng) =>
      frame.toEnu(p).x > 14.9 ? Number.NaN : valley(10)(p);
    const pillars = pillarsOf([bridge()], half);
    expect(pillars.length).toBeGreaterThan(0);
    for (const { x, foot, head } of pillars) {
      expect(x).toBeLessThan(14.5);
      expect([foot, head].every(Number.isFinite)).toBe(true);
    }
  });

  describe("over open water", () => {
    // WHY: a dense row of thin posts stood in the river under New York's and
    // Porto's great bridges, which cross it in one leap. Piers in a river are
    // rare and large, so one stands there only on evidence.
    const river = (from: number, to: number) =>
      way({ natural: "water" }, [
        [from, -400],
        [to, -400],
        [to, 400],
        [from, 400],
        [from, -400],
      ]);
    const inWater = (all: OsmFeature[], from: number, to: number) =>
      pillarsOf(all).filter(({ x }) => x > from && x < to);

    it("are none on a long crossing, and as before on its banks", () => {
      const deck = bridge();
      const pillars = pillarsOf([deck, river(-90, 90)]);
      expect(pillars.map(({ x }) => Math.round(x))).toEqual([
        -135, -105, 105, 135,
      ]);
    });

    it("stand in a brook or a canal", () => {
      expect(inWater([bridge(), river(-20, 20)], -20, 20)).toHaveLength(2);
    });

    // WHY: the water draws a wake behind each of these. One it does not hear of
    // stands in a river that flows through it, one on land foams on the grass.
    it("name those that stand in the water, and no other", () => {
      const all = [bridge(), river(-25, 25)];
      const ground = withBridgeDecks({ frame, groundHeightM: valley(10) }, all);
      const named = buildBridgePillars(all, ground).flatMap((p) => p.inWater);
      const drawn = pillarsOf(all).filter(({ x }) => Math.abs(x) < 25);
      expect(named.map(({ x }) => Math.round(x))).toEqual(
        drawn.map(({ x }) => Math.round(x)),
      );
      expect(named.length).toBeGreaterThan(0);
      const [one] = named;
      expect(Math.abs(one!.along.x)).toBeCloseTo(1, 3);
      expect(one!.alongM).toBeCloseTo(drawn[0]!.along, 1);
      expect(one!.acrossM).toBeCloseTo(drawn[0]!.across, 1);
    });

    it("stand in water up to 60 m wide, and in none that is wider", () => {
      // WIDER, one of the great bridges over the Seine gets a comb of posts;
      // from 40 m on up to there, city canals keep the pillars they have.
      expect(inWater([bridge(), river(-29, 29)], -29, 29)).toHaveLength(2);
      expect(inWater([bridge(), river(-32, 32)], -32, 32)).toEqual([]);
    });

    it("stand where the bridge is mapped as a beam or a viaduct", () => {
      const water = river(-90, 90);
      const onPosts: Record<string, string>[] = [
        { "bridge:structure": "beam" },
        { bridge: "viaduct" },
        { bridge: "trestle" },
      ];
      for (const tags of onPosts) {
        expect(inWater([bridge(tags), water], -90, 90)).toHaveLength(6);
      }
    });

    it("go by the structure of the mapped outline too", () => {
      const outline = (structure: string) =>
        way({ man_made: "bridge", "bridge:structure": structure }, [
          [-150, -10],
          [150, -10],
          [150, 10],
          [-150, 10],
          [-150, -10],
        ]);
      const water = river(-90, 90);
      expect(inWater([bridge(), water, outline("beam")], -90, 90)).toHaveLength(
        6,
      );
      // An arch leaps over a canal as well; the land keeps
      // its pillars, and gets none that would have stood in the water.
      const canal = [bridge(), river(-20, 20), outline("arch")];
      expect(inWater(canal, -20, 20)).toEqual([]);
      expect(pillarsOf(canal)).toHaveLength(8);
    });

    it("stand on a pier at the last node, however the deck is cut", () => {
      // THE PIECES ADD UP TO A LITTLE MORE than they come to one by one: the
      // pillar then stood at the other end of the last piece.
      const pier: OsmFeature = {
        type: "node",
        id: ++id,
        tags: { "bridge:support": "pier" },
        position: frame.toLatLng({ x: 40, y: 0 }),
      };
      const water = river(-90, 90);
      for (let cut = -60; cut < 10; cut += 1) {
        const [first, second] = [
          [-150, cut, 40],
          [40, 150],
        ].map((ends) =>
          way(
            { ...MOTORWAY, bridge: "yes", layer: "1" },
            ends.map((x) => [x, 0] as const),
          ),
        );
        const found = inWater([first!, second!, water, pier], -90, 90);
        expect(
          found.map(({ x }) => Math.round(x)),
          `cut at ${cut}`,
        ).toEqual([40]);
      }
    });

    it("stand on a pier where the deck has two nodes on one spot", () => {
      // WHY: the piece between them is 0 m long, and dividing by it lost the
      // pier.
      const pier: OsmFeature = {
        type: "node",
        id: ++id,
        tags: { "bridge:support": "pier" },
        position: frame.toLatLng({ x: 7, y: 0 }),
      };
      const deck = way(
        { ...MOTORWAY, bridge: "yes", layer: "1" },
        [-150, 7, 7, 150].map((x) => [x, 0] as const),
      );
      const found = inWater([deck, river(-90, 90), pier], -90, 90);
      expect(found.map(({ x }) => Math.round(x))).toEqual([7]);
    });

    it("stand on the mapped piers, and then nowhere else in that water", () => {
      const pier = (x: number) =>
        way({ "bridge:support": "pier" }, [
          [x - 2, -8],
          [x + 2, -8],
          [x + 2, 8],
          [x - 2, 8],
          [x - 2, -8],
        ]);
      const tagged = bridge({ "bridge:structure": "beam" });
      const all = [tagged, river(-90, 90), pier(-31), pier(40)];
      expect(inWater(all, -90, 90).map(({ x }) => Math.round(x))).toEqual([
        -31, 40,
      ]);
    });
  });
});
