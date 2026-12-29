import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { buildBarriers } from "./barrier-volumes.js";
import {
  bridgeWaysBeyond,
  isBridgeWay,
  streetsBeyond,
  streetsOf,
  waysAtBridges,
  withBridgeDecks,
} from "./bridge-decks.js";
import { buildCity } from "./city.js";
import { enuFrameAt } from "./enu.js";
import { buildAreaPlates } from "./plates.js";
import { buildPoiMarkers } from "./poi.js";
import { buildRoads } from "./roads.js";
import { buildStreetFurniture } from "./street-furniture.js";
import { waterBankLines } from "./water.js";

/**
 * WHY THESE TESTS MATTER. A road is draped on the ground, so a bridge used to
 * run down the bank and lie on the river. The deck rule lifts it, and it can
 * go wrong in ways that look worse than the fault: a step where the bridge
 * meets its road, a deck cut by a hill, a road beside the bridge that moves,
 * a bridge that hangs from a bank the data does not hold yet.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
let id = 0;
type Points = readonly (readonly [number, number])[];
const way = (
  tags: Record<string, string>,
  points: Points,
): Extract<OsmFeature, { type: "way" }> => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => at(x, y)),
});
const node = (
  tags: Record<string, string>,
  x: number,
  y: number,
): OsmFeature => ({ type: "node", id: ++id, tags, position: at(x, y) });

/** A river from x = -100 to 100: west bank 10 m, east bank 6 m, water 0. */
const river = (position: LatLng): number => {
  const { x } = frame.toEnu(position);
  // 0.1 m of play: positions go through degrees and back.
  return x <= -99.9 ? 10 : x >= 99.9 ? 6 : 0;
};
const ROAD = { highway: "residential" };
const BRIDGE = { ...ROAD, bridge: "yes" };
const west = way(ROAD, [
  [-200, 0],
  [-100, 0],
]);
const east = way(ROAD, [
  [100, 0],
  [200, 0],
]);
const span = way(BRIDGE, [
  [-100, 0],
  [-50, 0],
  [50, 0],
  [100, 0],
]);

/** The deck heights of `feature` at points on its middle line. */
function heights(
  feature: OsmFeature,
  all: readonly OsmFeature[],
  points: Points,
  ground = river,
): number[] {
  const { heightFor } = withBridgeDecks({ frame, groundHeightM: ground }, all);
  const height = heightFor?.(feature) ?? ground;
  return points.map(([x, y]) => height(at(x, y)));
}

const expectNear = (got: readonly number[], want: readonly number[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((value, i) => expect(value).toBeCloseTo(want[i]!, 1));
};

describe("a bridge over a river", () => {
  it("runs straight from bank to bank, and its roads stay as they were", () => {
    const all = [west, span, east];
    const plain = buildRoads(all, { frame, groundHeightM: river });
    const decked = buildRoads(
      all,
      withBridgeDecks({ frame, groundHeightM: river }, all),
    );
    // THE FAULT: a middle vertex on the water.
    expect(Math.min(...ys(plain[1]!.mesh.positions))).toBeLessThan(0.1);
    expect(Math.min(...ys(decked[1]!.mesh.positions))).toBeGreaterThan(5.9);
    expectNear(
      heights(span, all, [
        [-100, 0],
        [-50, 0],
        [0, 0],
        [50, 0],
        [100, 0],
      ]),
      [10, 9, 8, 7, 6],
    );
    expect(decked[0]!.mesh).toEqual(plain[0]!.mesh);
    expect(decked[2]!.mesh).toEqual(plain[2]!.mesh);
  });

  it("is one deck however it is split and branched", () => {
    const first = way(BRIDGE, [
      [-100, 0],
      [0, 0],
    ]);
    const second = way(BRIDGE, [
      [0, 0],
      [100, 0],
    ]);
    // Branches off in the middle and ends in the air (its road is not known).
    const branch = way(BRIDGE, [
      [0, 0],
      [0, 40],
      [0, 80],
    ]);
    const all = [west, first, second, branch, east];
    expectNear(heights(first, all, [[0, 0]]), [8]);
    expectNear(
      heights(branch, all, [
        [0, 0],
        [0, 80],
      ]),
      [8, 8],
    );
  });

  it("goes on level while its far bank is not loaded, then settles", () => {
    const middle: Points = [
      [50, 0],
      [100, 0],
    ];
    expectNear(heights(span, [west, span], middle), [10, 10]);
    expectNear(heights(span, [west, span, east], middle), [7, 6]);
  });

  it("hangs from its own ends when nothing leads to it", () => {
    expectNear(heights(span, [span], [[0, 0]]), [8]);
  });

  it("is never under the ground, and stays tight over a hill", () => {
    const hill = (p: LatLng): number =>
      Math.abs(frame.toEnu(p).x) < 1 ? 20 : river(p);
    const over = way(BRIDGE, [
      [-100, 0],
      [-50, 0],
      [0, 0],
      [50, 0],
      [100, 0],
    ]);
    expectNear(
      heights(
        over,
        [west, over, east],
        [
          [-50, 0],
          [0, 0],
          [50, 0],
        ],
        hill,
      ),
      [15, 20, 13],
    );
  });

  it("is not pulled down by stairs from the quay, but by a road that joins", () => {
    const half: Points = [
      [-100, 0],
      [0, 0],
      [100, 0],
    ];
    const deck = way(BRIDGE, half);
    const down: Points = [
      [0, 0],
      [0, 20],
    ];
    const stairs = way({ highway: "steps" }, down);
    const ramp = way({ highway: "footway" }, down);
    expectNear(heights(deck, [west, deck, east, stairs], [[0, 0]]), [8]);
    // Many flights carry the bridge tag themselves. They climb all the same,
    // and none is lifted off the quay to the height of the deck.
    const flight = way({ highway: "steps", bridge: "yes" }, down);
    const flown = [west, deck, east, flight];
    expectNear(heights(deck, flown, [[0, 0]]), [8]);
    expectNear(heights(flight, flown, [[0, 10]]), [0]);
    // Their shared node has one height, and the ramp must not move.
    expectNear(heights(deck, [west, deck, east, ramp], [[0, 0]]), [0]);
  });

  it("carries a raised piece between two spans, not one at ground level", () => {
    const spans = [
      way(BRIDGE, [
        [-100, 0],
        [-20, 0],
      ]),
      way(BRIDGE, [
        [20, 0],
        [100, 0],
      ]),
    ];
    const gap: Points = [
      [-20, 0],
      [0, 0],
      [20, 0],
    ];
    const raised = way({ ...ROAD, layer: "1" }, gap);
    const low = way(ROAD, gap);
    expectNear(heights(raised, [west, ...spans, east, raised], [[0, 0]]), [8]);
    expectNear(heights(low, [west, ...spans, east, low], [[0, 0]]), [0]);
    // Mapped as two raised pieces, neither has both ends on a bridge.
    const two = [gap.slice(0, 2), gap.slice(1)].map((points) =>
      way({ ...ROAD, layer: "1" }, points),
    );
    const all = [west, ...spans, east, ...two];
    expectNear(heights(two[0]!, all, [[0, 0]]), [8]);
    expectNear(heights(spans[0]!, all, [[-20, 0]]), [8.4]);
    // A raised piece that leads nowhere is a ramp: it stays on the ground.
    const ramp = [west, ...spans, east, two[0]!];
    expectNear(heights(two[0]!, ramp, [[0, 0]]), [0]);
    // Also when two downloads hold it: one ramp is not two pieces that meet.
    expectNear(heights(two[0]!, [...ramp, { ...two[0]! }], [[0, 0]]), [0]);
  });

  it("goes on over ground whose height is not known", () => {
    // WHY: height tiles have holes. A hole must not pull a deck to 0, nor
    // hand a road no height where its deck has one.
    const holed = (p: LatLng): number =>
      Math.abs(frame.toEnu(p).x) < 60 ? NaN : river(p);
    expectNear(heights(span, [west, span, east], [[0, 0]], holed), [8]);
    const noEast = (p: LatLng): number =>
      frame.toEnu(p).x > 60 ? NaN : river(p);
    const got = heights(span, [west, span, east], [[0, 0]], noEast);
    expectNear(got, [10]);
    const nowhere = heights(span, [west, span, east], [[0, 0]], () => NaN);
    expect(nowhere).toEqual([NaN]);
  });

  it("leaves tunnels, culverts and bridge=no alone", () => {
    const kinds: Record<string, string>[] = [
      { ...BRIDGE, bridge: "no" },
      { ...BRIDGE, layer: "-1" },
      { ...BRIDGE, tunnel: "yes" },
      { waterway: "canal", bridge: "aqueduct" },
    ];
    for (const tags of kinds) {
      expect(isBridgeWay(way(tags, [[0, 0]]))).toBe(false);
      const ground = { frame, groundHeightM: river };
      const one = way(tags, [
        [-100, 0],
        [0, 0],
        [100, 0],
      ]);
      expect(withBridgeDecks(ground, [west, one, east])).toBe(ground);
    }
  });

  it("carries every kind of track, also one marked disused", () => {
    // WHY: the bridge still stands when no train uses it. Without its deck
    // its plate and railings drop into the river.
    for (const tags of [
      { railway: "rail" },
      { railway: "rail", disused: "yes" },
      { railway: "rail", abandoned: "yes" },
      { railway: "funicular" },
      { railway: "monorail" },
      { railway: "preserved" },
    ] as Record<string, string>[]) {
      const one = way({ ...tags, bridge: "yes" }, [
        [-100, 0],
        [0, 0],
        [100, 0],
      ]);
      const ground = { frame, groundHeightM: river };
      const decks = withBridgeDecks(ground, [west, one, east]);
      expect(decks.heightFor?.(one)?.(at(0, 0))).toBeCloseTo(8, 1);
    }
    expect(
      isBridgeWay(
        way({ railway: "abandoned", bridge: "yes" }, [
          [0, 0],
          [9, 0],
        ]),
      ),
    ).toBe(false);
  });

  it("ends on a square as on a road", () => {
    // WHY: a square is no road, so a bridge onto one would hang above it.
    const square = way({ highway: "pedestrian", area: "yes" }, [
      [100, 0],
      [140, 30],
      [140, -30],
      [100, 0],
    ]);
    expectNear(heights(span, [west, span, square], [[0, 0]]), [8]);
  });

  it("settles a deck of a thousand nodes", () => {
    // WHY: a solver that stops early leaves a hump, and nothing says so.
    const long = way(
      BRIDGE,
      Array.from({ length: 1001 }, (_, i) => [-100 + i / 5, 0] as const),
    );
    const [middle] = heights(long, [west, long, east], [[0, 0]]);
    expect(Math.abs(middle! - 8)).toBeLessThan(0.1);
  });

  it("does nothing on flat ground and settles once", () => {
    const flat = { frame };
    expect(withBridgeDecks(flat, [span])).toBe(flat);
    const settled = withBridgeDecks({ frame, groundHeightM: river }, [span]);
    expect(withBridgeDecks(settled, [west, span, east])).toBe(settled);
  });
});

const ys = (positions: ArrayLike<number>): number[] =>
  Array.from(positions).filter((_, i) => i % 3 === 1);

describe("what lies on a bridge", () => {
  const water = way({ natural: "water" }, [
    [-100, -90],
    [100, -90],
    [100, 90],
    [-100, 90],
    [-100, -90],
  ]);
  const ground = (extra: readonly OsmFeature[]) =>
    withBridgeDecks({ frame, groundHeightM: river }, [
      west,
      span,
      east,
      water,
      ...extra,
    ]);

  it("carries the mapped plate and the railing", () => {
    const plate = way({ man_made: "bridge" }, [
      [-100, -5],
      [0, -5],
      [100, -5],
      [100, 5],
      [-100, 5],
      [-100, -5],
    ]);
    const railing = way({ barrier: "fence", layer: "1" }, [
      [-100, 5],
      [100, 5],
    ]);
    const quay = way({ barrier: "fence" }, [
      [5, -10],
      [5, 10],
    ]);
    const on = ground([plate, railing, quay]);
    expect(on.heightFor?.(plate)?.(at(0, 5))).toBeCloseTo(8, 1);
    // The roads draw it: twice would flicker.
    expect(buildAreaPlates([plate], on)).toEqual([]);
    const [fence, below] = buildBarriers([railing, quay], on);
    const bottoms = ys(fence!.mesh.positions).filter((_, i) => i >= 0);
    expect(Math.min(...bottoms)).toBeGreaterThan(5.9);
    // A LEVEL BLOCK PER PIECE: one over the whole river would stand 2 m off
    // at both ends.
    expect(Math.max(...bottoms)).toBeCloseTo(10 + 1.2, 0);
    expect(Math.min(...ys(below!.mesh.positions))).toBe(0);
  });

  it("carries a wall along the bridge that has no layer, no quay wall", () => {
    // As mapped in the field: from ramp to ramp, no vertex over the river.
    const parapet = way({ barrier: "wall" }, [
      [-180, 8],
      [180, 8],
    ]);
    // In the water's edge, crossing under the deck, with a kink along it.
    const quay = way({ barrier: "wall" }, [
      [95, -60],
      [95, 0],
      [85, 0],
      [85, 60],
    ]);
    // Along the river bank road, nowhere over water.
    const ramp = way({ barrier: "wall" }, [
      [-180, -8],
      [-101, -8],
    ]);
    // A long promenade railing with more than a kink along the deck.
    const promenade = way({ barrier: "fence" }, [
      [95, -400],
      [95, 0],
      [75, 0],
      [75, 400],
    ]);
    const on = ground([parapet, quay, ramp, promenade]);
    expect(on.heightFor?.(promenade)).toBeUndefined();
    expect(on.heightFor?.(parapet)?.(at(0, 8))).toBeCloseTo(8, 1);
    expect(on.heightFor?.(quay)).toBeUndefined();
    expect(on.heightFor?.(ramp)).toBeUndefined();
    const [drawn] = buildBarriers([parapet], on);
    expect(Math.min(...ys(drawn!.mesh.positions))).toBeGreaterThan(5.5);
  });

  it("carries a lamp over water or with a layer, not one under the bridge", () => {
    const bank = (p: LatLng) => (frame.toEnu(p).y > 100 ? 0 : river(p));
    const over = node({ highway: "street_lamp" }, 0, 3);
    const far = node({ highway: "street_lamp" }, 0, 60);
    const options = {
      ...ground([over, far]),
      window: { south: 46, north: 48, west: 7, east: 9 },
    };
    const [a, b] = buildStreetFurniture([over, far], options);
    expect(a!.groundHeightM).toBeCloseTo(8, 1);
    expect(b!.groundHeightM).toBe(0);
    const bench = node({ amenity: "bench" }, 0, 3);
    expect(buildPoiMarkers([bench], options)[0]!.groundHeightM).toBeCloseTo(8);
    // The same place without mapped water: it may stand under the bridge.
    const dry = withBridgeDecks({ frame, groundHeightM: bank }, [
      west,
      span,
      east,
    ]);
    const tagged = node({ highway: "street_lamp", layer: "1" }, 0, 3);
    const both = buildStreetFurniture([over, tagged], { ...options, ...dry });
    expect(both[0]!.groundHeightM).toBe(0);
    expect(both[1]!.groundHeightM).toBeCloseTo(8, 1);
  });

  it("does not hang railings, plates and lamps on a monorail", () => {
    // WHY: a monorail is one beam. A quay railing and a lamp in the river
    // beside it rose to it.
    const beam = { ...span, tags: { railway: "monorail", bridge: "yes" } };
    const all = [water, beam];
    const railing = way({ barrier: "fence", layer: "1" }, [
      [-90, 4],
      [90, 4],
    ]);
    const lamp = node({ highway: "street_lamp" }, 0, 3);
    const mesh: Points = [[0, 4]];
    expectNear(heights(beam, all, [[0, 0]]), [8]);
    for (const thing of [railing, lamp]) {
      expect(heights(thing, [...all, thing], mesh)).toEqual([0]);
      const onRoad = [water, west, span, east, thing];
      expectNear(heights(thing, onRoad, mesh), [8]);
    }
  });

  it("carries a railing that goes on far beyond the bridge", () => {
    // WHY: mapped with two points, its middle lies past the bridge's end.
    const points: Points = [
      [-110, 5],
      [350, 5],
    ];
    const raised = way({ barrier: "fence", layer: "1" }, points);
    const plain = way({ barrier: "fence" }, points);
    const on = ground([raised, plain]);
    for (const railing of [raised, plain]) {
      expect(on.heightFor?.(railing)?.(at(0, 5))).toBeCloseTo(8, 1);
    }
  });

  it("does not touch what is far from it or below the surface", () => {
    // WHY: one bridge in a city must not reshape walls a kilometre away.
    const slope = (p: LatLng): number => river(p) + frame.toEnu(p).y / 10;
    const wall = way({ barrier: "wall", layer: "1" }, [
      [0, 1000],
      [0, 1120],
    ]);
    const sunk = node({ amenity: "bench", layer: "-1" }, 0, 4);
    const on = withBridgeDecks({ frame, groundHeightM: slope }, [
      west,
      span,
      east,
      water,
      wall,
      sunk,
    ]);
    expect(buildBarriers([wall], on)).toEqual(
      buildBarriers([wall], { frame, groundHeightM: slope }),
    );
    expect(on.heightFor?.(sunk)).toBeUndefined();
    const below = node({ location: "bridge", layer: "-1" }, 0, 4);
    expect(on.heightFor?.(below)).toBeUndefined();
    const buried = way({ barrier: "wall", layer: "-1" }, [
      [-90, 5],
      [90, 5],
    ]);
    expect(on.heightFor?.(buried)).toBeUndefined();
  });

  it("answers the same between two decks in any order", () => {
    const deck = (y: number, length: number) =>
      way(BRIDGE, [
        [-100, y],
        [length, y],
      ]);
    // WHY: the same place would differ from one download to the next. One deck
    // falls to the far bank (7 m here), the other, held by its own ends, to the
    // river (2 m). The higher one counts.
    const pair = [west, deck(0, 100), east, deck(14, 90)];
    const lamp = node({ highway: "street_lamp", layer: "1" }, 50, 7);
    const [one, two] = [pair, [...pair].reverse()].map(
      (all) => heights(lamp, all, [[50, 7]])[0]!,
    );
    expect(one).toBe(two);
    expectNear([one!], [7]);
  });

  it("answers the same between two decks in the frame of any download", () => {
    // WHY: every download has a frame of its own, and each rounds the two
    // distances differently. Half way between the decks that must not pick one.
    const deck = (y: number, length: number) =>
      way(BRIDGE, [
        [-100, y],
        [length, y],
      ]);
    const all = [west, deck(0, 100), east, deck(14, 90)];
    const lamp = node({ highway: "street_lamp", layer: "1" }, 50, 7);
    const got = Array.from({ length: 20 }, (_, i) => {
      const other = enuFrameAt(at(-900 + 97 * i, 1100 - 113 * i));
      const ground = { frame: other, groundHeightM: river };
      return withBridgeDecks(ground, all).heightFor!(lamp)!(at(50, 7));
    });
    expectNear(
      got,
      got.map(() => 7),
    );
  });

  it("leaves a zebra under the bridge on its road", () => {
    const under = way({ highway: "residential" }, [
      [0, -30],
      [0, 0.001],
      [0, 30],
    ]);
    const zebra: OsmFeature = {
      type: "node",
      id: ++id,
      tags: { highway: "crossing", crossing: "zebra" },
      position: under.geometry[1]!,
    };
    const { roads, zebraStripeCount } = buildCity(
      [west, span, east, under, zebra],
      { frame, groundHeightM: river },
      {
        window: { south: 46, north: 48, west: 7, east: 9 },
        roads: true,
      },
    );
    expect(zebraStripeCount).toBeGreaterThan(0);
    // Between the street at 0 and the deck at 8 there is nothing.
    const between = roads
      .flatMap((chunk) => ys(chunk.mesh.positions))
      .filter((y) => y > 0.1 && y < 5.9);
    expect(between).toEqual([]);
  });
});

describe("a bridge between two downloads", () => {
  it("finds the far bank through any number of bridge ways", () => {
    const a = way(BRIDGE, [
      [-100, 0],
      [0, 0],
    ]);
    const b = way(BRIDGE, [
      [0, 0],
      [50, 0],
    ]);
    const c = way(BRIDGE, [
      [50, 0],
      [100, 0],
    ]);
    const other = way(BRIDGE, [
      [0, 500],
      [50, 500],
    ]);
    const own = waysAtBridges([west, a]);
    const others = waysAtBridges([a, east, c, other, b, water()]);
    expect(own).toEqual([west, a]);
    const beyond = bridgeWaysBeyond([own, others]);
    expect(new Set(beyond(own))).toEqual(new Set([b, c, east]));
    expect(beyond(waysAtBridges([west]))).toEqual([]);
  });
  const water = () =>
    way({ natural: "water" }, [
      [0, 0],
      [1, 0],
    ]);
});

describe("a bridge whose ways lie in two downloads", () => {
  it("finds the bridge way beside its own, with the bank it hangs from", () => {
    // WHY: its height is half of this one's, and the surface ends at its edge.
    const own = way(BRIDGE, [
      [-100, 0],
      [100, 0],
    ]);
    const tram = way({ railway: "tram", bridge: "yes" }, [
      [-100, 30],
      [100, 30],
    ]);
    const bank = way({ railway: "tram" }, [
      [100, 30],
      [200, 30],
    ]);
    const far = way(BRIDGE, [
      [-100, 200],
      [100, 200],
    ]);
    const beyond = bridgeWaysBeyond([waysAtBridges([tram, bank, far])]);
    expect(new Set(beyond([own]))).toEqual(new Set([tram, bank]));
    // Also for a raised piece that is all a cell has of its bridge.
    const piece = way({ ...ROAD, layer: "1" }, [
      [-20, 0],
      [20, 0],
    ]);
    expect(new Set(beyond([piece]))).toEqual(new Set([tram, bank]));
  });
});

describe("a bridge's outline in another download than its ways", () => {
  it("finds the ways, and the ways find the outline", () => {
    // WHY: the first cell that has the outline draws it, also one that has no
    // way in it. And the outline decides whether two ways are one bridge.
    const outline = way({ man_made: "bridge", layer: "1" }, [
      [-100, -9],
      [100, -9],
      [100, 9],
      [-100, 9],
      [-100, -9],
    ]);
    const bridge = way(BRIDGE, [
      [-100, 0],
      [100, 0],
    ]);
    const beyond = bridgeWaysBeyond([
      waysAtBridges([outline]),
      waysAtBridges([bridge, east]),
    ]);
    expect(new Set(beyond(waysAtBridges([outline])))).toEqual(
      new Set([bridge, east]),
    );
    expect(beyond(waysAtBridges([bridge, east]))).toEqual([outline]);
  });
});

describe("the streets another download has under a bridge", () => {
  it("are the roads and tracks on land near its ways that this one lacks", () => {
    const bridge = way(BRIDGE, [
      [-100, 0],
      [100, 0],
    ]);
    const road = (x: number, tags: Record<string, string> = {}) =>
      way({ ...ROAD, ...tags }, [
        [x, -80],
        [x, 80],
      ]);
    const [own, under, far] = [road(-50), road(50), road(400)];
    const rail = road(55, { highway: "no", railway: "rail" });
    // WHY these two: the streets of a cell itself have them.
    const stairs = road(52, { highway: "steps" });
    const sunken = road(57, { layer: "-1" });
    const others = [
      under,
      far,
      rail,
      stairs,
      sunken,
      road(60, { tunnel: "yes" }),
      road(70, BRIDGE),
    ];
    const cells = [[bridge, own], [own, ...others], []];
    const beyond = streetsBeyond(cells.map(streetsOf));
    const has = (key: string) =>
      [bridge, own].some((one) => featureKey(one) === key);
    expect(beyond(waysAtBridges([bridge, own]), has)).toEqual([
      under,
      rail,
      stairs,
      sunken,
    ]);
    expect(beyond(waysAtBridges([own]), has)).toEqual([]);
  });
});

describe("a street of another download", () => {
  it("is one of its streets inside a mapped outline", () => {
    // WHY: the surface covers the outline as a whole, not only its edge.
    const plate = way({ man_made: "bridge" }, [
      [-200, -200],
      [200, -200],
      [200, 200],
      [-200, 200],
      [-200, -200],
    ]);
    const inside = way(ROAD, [
      [-10, 0],
      [10, 0],
    ]);
    const beyond = streetsBeyond([[plate], [inside]].map(streetsOf));
    expect(beyond(waysAtBridges([plate]), () => false)).toEqual([inside]);
  });
});

describe("a bridge split at a piece without the tag", () => {
  it("finds the far bank through the raised piece", () => {
    // WHY: missed, this half would be held at the water and never repaired.
    const a = way(BRIDGE, [
      [-100, 0],
      [-20, 0],
    ]);
    const tower = way({ ...ROAD, layer: "1" }, [
      [-20, 0],
      [20, 0],
    ]);
    const c = way(BRIDGE, [
      [20, 0],
      [100, 0],
    ]);
    const beyond = (own: readonly OsmFeature[], others = [tower, c, east]) =>
      new Set(bridgeWaysBeyond([waysAtBridges(others)])(waysAtBridges(own)));
    expect(beyond([west, a])).toEqual(new Set([tower, c, east]));
    expect(beyond([west, a, tower])).toEqual(new Set([c, east]));
    // A cell in the middle of the river can hold the raised piece alone.
    expect(beyond([tower], [west, a, c, east])).toEqual(
      new Set([west, a, c, east]),
    );
  });
});

/** NO RAMPS here: a funicular's slope says nothing (`bridge-ramps.ts`). */
const CABLE = { railway: "funicular" };

describe("any bridge on any ground", () => {
  it("holds its joints, is never under the ground and never sags freely", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            step: fc.double({ min: 1, max: 80, noNaN: true }),
            ground: fc.double({ min: -30, max: 30, noNaN: true }),
          }),
          { minLength: 3, maxLength: 25 },
        ),
        (nodes) => {
          let x = 0;
          const points = nodes.map(({ step }): [number, number] => [
            (x += step),
            0,
          ]);
          const ground = (p: LatLng): number => {
            const e = frame.toEnu(p).x;
            let best = 0;
            points.forEach(([px], i) => {
              if (Math.abs(px - e) < Math.abs(points[best]![0] - e)) best = i;
            });
            return nodes[best]!.ground;
          };
          const deck = way({ ...CABLE, bridge: "yes" }, points);
          const last = points.at(-1)!;
          const all = [
            way(CABLE, [[-50, 0], points[0]!]),
            deck,
            way(CABLE, [last, [last[0] + 50, 0]]),
          ];
          const got = heights(deck, all, points, ground);
          expect(got[0]).toBeCloseTo(nodes[0]!.ground, 6);
          expect(got.at(-1)).toBeCloseTo(nodes.at(-1)!.ground, 6);
          got.forEach((h, i) => {
            expect(h).toBeGreaterThanOrEqual(nodes[i]!.ground - 1e-9);
            if (i === 0 || i === got.length - 1) return;
            const [a, b] = [
              points[i]![0] - points[i - 1]![0],
              nodes[i + 1]!.step,
            ];
            const straight = (got[i - 1]! * b + got[i + 1]! * a) / (a + b);
            expect(h).toBeGreaterThan(straight - 0.01);
            // Over the straight line only where the ground pushes it there.
            const isFree = h > nodes[i]!.ground + 0.01;
            expect(h).toBeLessThan(isFree ? straight + 0.01 : Infinity);
          });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("any branched bridge on any ground", () => {
  it("lies on the ground or straight between its neighbours at every node", () => {
    // WHY: real decks fork, and the solver runs over the whole of one. A wrong
    // weight at a fork would not show on the single line above.
    const step = fc.record({
      from: fc.nat(),
      ground: fc.double({ min: -30, max: 30, noNaN: true }),
      road: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(step, { minLength: 2, maxLength: 20 }), (steps) => {
        // A tree: every piece starts at an earlier node. ON A PARABOLA, so no
        // piece runs beside another one's node and takes its height.
        const nodes = [{ x: 0, y: 0, ground: 5, road: true }];
        const next: { to: number; length: number }[][] = [[]];
        const pieces = steps.map(({ from, ground, road }, i) => {
          const start = from % nodes.length;
          const { x, y } = nodes[start]!;
          const to = { x: 600 * (i + 1), y: 60 * (i + 1) ** 2, ground, road };
          const long = Math.hypot(to.x - x, to.y - y);
          next[start]!.push({ to: nodes.length, length: long });
          next.push([{ to: start, length: long }]);
          nodes.push(to);
          return way({ ...CABLE, bridge: "yes" }, [
            [x, y],
            [to.x, to.y],
          ]);
        });
        const roads = nodes
          .filter((n) => n.road)
          .map((n) =>
            way(CABLE, [
              [n.x, n.y],
              [n.x - 5, n.y],
            ]),
          );
        const ground = (p: LatLng): number => {
          const { x, y } = frame.toEnu(p);
          return nodes.find((n) => Math.hypot(n.x - x, n.y - y) < 1)!.ground;
        };
        const on = withBridgeDecks({ frame, groundHeightM: ground }, [
          ...roads,
          ...pieces,
        ]);
        const got = nodes.map(({ x, y }, i) =>
          on.heightFor!(pieces[Math.max(0, i - 1)]!)!(at(x, y)),
        );
        got.forEach((height, i) => {
          const node = nodes[i]!;
          expect(height).toBeGreaterThanOrEqual(node.ground - 1e-9);
          const weight = next[i]!.reduce((s, n) => s + 1 / n.length, 0);
          const straight =
            next[i]!.reduce((s, n) => s + got[n.to]! / n.length, 0) / weight;
          const wanted = node.road
            ? node.ground
            : Math.max(node.ground, straight);
          expect(height).toBeCloseTo(wanted, 1);
        });
      }),
      { numRuns: 100 },
    );
  });
});

describe("any bridge that leads to ordinary ways", () => {
  it("starts at least at the ground, at the height of the way behind it", () => {
    // WHY: the two properties above take the one kind of way whose slope says
    // nothing. Roads and tracks raise the ends, and could leave a step there.
    const step = fc.record({
      from: fc.nat(),
      ground: fc.double({ min: -30, max: 30, noNaN: true }),
      behind: fc.double({ min: -30, max: 30, noNaN: true }),
    });
    fc.assert(
      fc.property(
        fc.array(step, { minLength: 2, maxLength: 12 }),
        fc.constantFrom(
          [ROAD, 0.15] as const,
          [{ railway: "rail" }, 0.04] as const,
          [{ railway: "tram" }, 0.08] as const,
        ),
        (steps, [tags, slope]) => {
          // A TREE ON A PARABOLA AGAIN, each node with a way on land behind it.
          const nodes = [{ x: 0, y: 0, ground: 5, behind: 5 }];
          const pieces = steps.map(({ from, ground, behind }, i) => {
            const start = nodes[from % nodes.length]!;
            const [x, y] = [60 * (i + 1), 25 * (i + 1) ** 2];
            nodes.push({ x, y, ground, behind });
            const to = nodes.at(-1)!;
            return way({ ...tags, bridge: "yes" }, [
              [start.x, start.y],
              [to.x, to.y],
            ]);
          });
          // AWAY FROM THE CURVE'S INSIDE, where the decks run: a way that passes
          // under one lifts it (`bridge-clearance.ts`), and none may here.
          const onLand = nodes.map(({ x, y }) =>
            way(tags, [
              [x, y],
              [x, y - 10],
            ]),
          );
          const ground = (p: LatLng): number => {
            const { x, y } = frame.toEnu(p);
            const [near] = [...nodes].sort(
              (a, b) =>
                Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y),
            );
            return Math.abs(near!.y - y) < 1 ? near!.ground : near!.behind;
          };
          const all = [...onLand, ...pieces];
          const on = withBridgeDecks({ frame, groundHeightM: ground }, all);
          // Ramps only fall from ground that is there: none can pass its top.
          const top = Math.max(...nodes.flatMap((n) => [n.ground, n.behind]));
          nodes.forEach(({ x, y, ground: own }, i) => {
            const height = (of: OsmFeature) =>
              (on.heightFor?.(of) ?? ground)(at(x, y));
            const deck = height(pieces[Math.max(0, i - 1)]!);
            expect(deck).toBeGreaterThanOrEqual(own - 1e-6);
            expect(deck).toBeLessThanOrEqual(top + 1e-6);
            // The other end of the way behind it, ten metres off, holds it.
            expect(deck).toBeGreaterThan(nodes[i]!.behind - 10 * slope - 0.01);
            // Less than 5 cm is no ramp.
            expect(Math.abs(deck - height(onLand[i]!))).toBeLessThan(0.051);
          });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("a real bascule bridge", () => {
  // The roadway through the towers carries `layer=1` and no `bridge`: held on
  // the water there, all three spans would hang down to the river.
  it("carries its roadway over the river in one line", () => {
    const site = loadSite("london-tower-bridge");
    const features = parseOverpassJson(site.payload).features;
    const siteFrame = enuFrameAt(site.centre);
    const rings = features
      .map((f) => waterBankLines(f))
      .filter((r) => r.length);
    const groundHeightM = ({ lat, lng }: LatLng): number =>
      rings.some(
        (r) =>
          r.filter((ring) => containsPoint(ring, { x: lng, y: lat })).length %
            2 ===
          1,
      )
        ? -8
        : 0;
    const ground = withBridgeDecks(
      { frame: siteFrame, groundHeightM },
      features,
    );
    const roadway = features.filter(
      (f) =>
        f.type === "way" && /^(trunk|primary)$/.test(f.tags["highway"] ?? ""),
    );
    const decks = roadway.filter((f) => ground.heightFor?.(f) !== undefined);
    expect(decks.length).toBeGreaterThan(4);
    const lowest = (sample: (f: OsmFeature) => (p: LatLng) => number) =>
      Math.min(
        ...decks.flatMap((f) =>
          f.type === "way" ? f.geometry.map((p) => sample(f)(p)) : [],
        ),
      );
    expect(lowest(() => groundHeightM)).toBe(-8);
    expect(lowest((f) => ground.heightFor!(f)!)).toBeGreaterThan(-0.1);
  });
});
