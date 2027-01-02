import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import {
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  wayOf,
} from "../test-utils/enu-features.js";
import {
  buildTrafficNetwork,
  LANE,
  LANE_END,
  LANE_FIELDS,
  LANE_POINT_FIELDS,
  LINK_FIELDS,
  NODE_FIELDS,
  STOP_FIELDS,
  trafficRoads,
  turnAt,
  type TrafficNetwork,
} from "./traffic-network.js";
import { buildRoads } from "./roads.js";
import { roadGroundIndex } from "./road-surface.js";

const LIFT_M = 0.05;

function networkOf(
  features: readonly OsmFeature[],
  height = (_x: number, _y: number): number => 0,
): TrafficNetwork {
  const options = {
    frame: FRAME,
    groundHeightM: groundOf(height),
    box: BOX,
    roadLiftM: LIFT_M,
    left: false,
    cyclistsPerKm: 5,
  };
  return buildTrafficNetwork(
    features,
    trafficRoads(features, options),
    options,
  );
}

const rows = (buffer: Float32Array, fields: number): number[][] =>
  Array.from({ length: buffer.length / fields }, (_, i) => [
    ...buffer.subarray(i * fields, (i + 1) * fields),
  ]);

/** A crossing of two roads of two lanes each way. */
const cross = (tags: Record<string, string> = {}): OsmFeature[] => [
  wayOf(1, { highway: "primary", lanes: "4", ...tags }, [
    [-100, 0],
    [0, 0],
    [100, 0],
  ]),
  wayOf(2, { highway: "primary", lanes: "4", ...tags }, [
    [0, -100],
    [0, 0],
    [0, 100],
  ]),
];

/** What a lane is and where its links lead, in plan. */
function readLanes({ lanes, points, links }: TrafficNetwork) {
  const all = rows(lanes, LANE_FIELDS);
  const at = (point: number) => {
    const o = point * LANE_POINT_FIELDS;
    return { x: points[o]!, up: points[o + 1]!, y: -points[o + 2]! };
  };
  return all.map((lane) => {
    const first = lane[LANE.firstPoint]!;
    const count = lane[LANE.points]!;
    return {
      lane,
      start: at(first),
      end: at(first + count - 1),
      points: Array.from({ length: count }, (_, i) => at(first + i)),
      next: Array.from(
        { length: lane[LANE.links]! },
        (_, i) => links[(lane[LANE.firstLink]! + i) * LINK_FIELDS]!,
      ),
    };
  });
}

describe("buildTrafficNetwork", () => {
  // Why this test matters: a turn from the wrong lane crosses the cars that go
  // straight on beside it.
  it("turns to the right from the kerb and to the left from the middle", () => {
    const lanes = readLanes(networkOf(cross()));
    expect(lanes).toHaveLength(16);
    // Eastbound on the western arm: it ends left of the crossing.
    const coming = lanes.filter(
      ({ start, end }) => end.x > start.x + 1 && end.x < 0,
    );
    expect(coming).toHaveLength(2);
    const kerb = coming.find(({ end }) => end.y < -4)!;
    const middle = coming.find(({ end }) => end.y > -4)!;
    const goes = (from: typeof kerb) =>
      from.next
        .map((i) => lanes[i]!)
        .map(({ start, end }) =>
          end.y < start.y - 1 ? "right" : end.y > start.y + 1 ? "left" : "on",
        )
        .sort();
    expect(goes(kerb)).toEqual(["on", "right"]);
    expect(goes(middle)).toEqual(["left", "on"]);
  });

  // Why this test matters: lights of both directions at once let the cars of
  // both drive into the crossing.
  it("gives the two roads of a crossing with lights turns of their own", () => {
    const light = nodeOf(9, { highway: "traffic_signals" }, [0, 0]);
    const ends = (features: readonly OsmFeature[]) =>
      readLanes(networkOf(features))
        .filter(({ end }) => Math.hypot(end.x, end.y) < 20)
        .map(({ lane, start, end }) => ({
          way: Math.abs(end.x - start.x) > 1 ? "east" : "north",
          end: lane[LANE.end]!,
        }));
    expect(new Set(ends(cross()).map(({ end }) => end))).toEqual(
      new Set([LANE_END.yield]),
    );
    const lit = ends([...cross(), light]);
    const east = new Set(lit.filter((l) => l.way === "east").map((l) => l.end));
    const north = new Set(
      lit.filter((l) => l.way === "north").map((l) => l.end),
    );
    expect(east.size).toBe(1);
    expect(north.size).toBe(1);
    expect([...east, ...north].sort()).toEqual([
      LANE_END.lightA,
      LANE_END.lightB,
    ]);
  });

  // Why this test matters: the two carriageways of a wide road meet a side
  // road in two places; a car that waits between them blocks both.
  it("makes one junction of crossings no car fits between", () => {
    const features = (gap: number) => [
      wayOf(1, { highway: "primary", oneway: "yes" }, [
        [-100, 0],
        [0, 0],
        [100, 0],
      ]),
      wayOf(2, { highway: "primary", oneway: "yes" }, [
        [100, gap],
        [0, gap],
        [-100, gap],
      ]),
      wayOf(3, { highway: "residential" }, [
        [0, -100],
        [0, 0],
        [0, gap],
        [0, 100],
      ]),
    ];
    const junctions = (gap: number) =>
      new Set(
        rows(networkOf(features(gap)).nodes, NODE_FIELDS)
          .map((node) => node[3]!)
          .filter((root) => root >= 0),
      ).size;
    expect(junctions(12)).toBe(1);
    expect(junctions(60)).toBe(2);
  });

  // Why this test matters: cars of both directions wait for the same people,
  // and a zebra at a corner is waited for before it, not on it.
  it("stops both directions at one crossing, and before one at a corner", () => {
    const zebra = { highway: "crossing", crossing: "zebra" };
    const stops = (x: number) =>
      networkOf([
        wayOf(1, { highway: "residential" }, [
          [-100, 0],
          [x, 0],
          [0, 0],
          [100, 0],
        ]),
        wayOf(2, { highway: "residential" }, [
          [0, 0],
          [0, 100],
        ]),
        nodeOf(3, zebra, [x, 0]),
      ]);
    const far = rows(stops(-50).stops, STOP_FIELDS);
    expect(far).toHaveLength(2);
    expect(far[0]![3]).toBe(far[1]![3]);
    const near = stops(-9);
    expect(near.stops).toHaveLength(0);
    const coming = readLanes(near).find(
      ({ start, end }) => start.x < -50 && end.x > start.x,
    )!;
    expect(coming.end.x).toBeLessThan(-10.5);
  });

  // Why this test matters: bicycles and cars would follow each other into
  // places the other cannot go.
  it("keeps cycle lanes apart from the lanes of cars", () => {
    const lanes = readLanes(
      networkOf([
        ...cross({ "cycleway:right": "lane" }),
        wayOf(3, { highway: "cycleway" }, [
          [0, 100],
          [50, 150],
        ]),
      ]),
    );
    const isCycle = (i: number) => lanes[i]!.lane[LANE.isCycle];
    expect(lanes.some((_, i) => isCycle(i) === 1)).toBe(true);
    lanes.forEach(({ next }, i) => {
      for (const to of next) expect(isCycle(to)).toBe(isCycle(i));
    });
  });

  // Why this test matters: the heights are what a car stands on. They come
  // from the road as it is drawn, on any slope, and a turn over a crossing
  // lies on the higher of the two roads, which is the one that is seen.
  it("lies on the drawn road on every slope, and holds no odd number", () => {
    fc.assert(
      fc.property(
        fc.record({
          a: fc.double({ min: -6, max: 6, noNaN: true }),
          b: fc.double({ min: 25, max: 200, noNaN: true }),
          slope: fc.double({ min: -0.15, max: 0.15, noNaN: true }),
          bend: fc.double({ min: -80, max: 80, noNaN: true }),
        }),
        ({ a, b, slope, bend }) => {
          const height = (x: number, y: number) =>
            a * Math.sin(x / b) + a * Math.cos(y / b) + slope * x;
          const features = [
            wayOf(1, { highway: "secondary" }, [
              [-90, bend],
              [0, 0],
              [90, 0],
            ]),
            wayOf(2, { highway: "residential" }, [
              [0, 0],
              [bend / 4, -90],
            ]),
          ];
          // ONE THAT LEAVES AT A SMALL ANGLE lies over the other's lanes.
          features.push(
            wayOf(9, { highway: "residential" }, [
              [0, 0],
              [60, 9],
              [100, 40],
            ]),
          );
          const network = networkOf(features, height);
          for (const buffer of Object.values(network)) {
            expect(buffer.every(Number.isFinite)).toBe(true);
          }
          const ribbons = buildRoads(features, {
            frame: FRAME,
            groundHeightM: groundOf(height),
          });
          const drawn = (p: { x: number; y: number }) =>
            Math.max(
              ...ribbons.map(
                (ribbon) =>
                  (roadGroundIndex([ribbon]).highestAt(p) ?? -Infinity) +
                  ribbon.liftM +
                  LIFT_M,
              ),
            );
          for (const { points } of readLanes(network)) {
            for (const p of points) {
              expect(Math.abs(p.up - drawn(p))).toBeLessThan(0.03);
            }
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  // Why this test matters: with the slope turned round, a car on a hillside
  // has its wheels in the air on one side and in the road on the other.
  it("says to which side the road falls", () => {
    const street = (y: number, tags: Record<string, string>) =>
      wayOf(y + 500, { highway: "primary", ...tags }, [
        [-100, y],
        [100, y],
      ]);
    const { points, lanes } = networkOf(
      [street(0, {}), street(99, { oneway: "yes", lanes: "2" })],
      (_x, y) => 0.1 * y,
    );
    const all = rows(points, LANE_POINT_FIELDS);
    for (const lane of rows(lanes, LANE_FIELDS)) {
      const first = lane[LANE.firstPoint]!;
      // East has the lower south on its right, west the higher north.
      const isEast = all[first + 1]![0]! > all[first]![0]!;
      for (const [, , , slope] of all.slice(first, first + lane[LANE.points]!))
        expect(slope).toBeCloseTo(isEast ? -0.1 : 0.1, 2);
    }
    expect(lanes.length).toBe(4 * LANE_FIELDS);
  });

  // Why this test matters: cars appear in the same places at every visit only
  // when the lanes are the same.
  it("is the same for the same roads, and empty without any", () => {
    expect(networkOf(cross())).toEqual(networkOf(cross()));
    const none = networkOf([
      wayOf(1, { highway: "footway" }, [
        [0, 0],
        [9, 0],
      ]),
    ]);
    expect(none.lanes).toHaveLength(0);
  });
});

describe("turnAt", () => {
  // Why this test matters: a turn that does not meet its lanes makes every car
  // jump at a corner.
  it("begins and ends on its lanes", () => {
    const [a, d] = [
      { x: 1, y: 2 },
      { x: 1, y: 0 },
    ];
    const [b, e] = [
      { x: 9, y: 8 },
      { x: 0, y: 1 },
    ];
    expect(turnAt(a, d, b, e, 0)).toEqual(a);
    expect(turnAt(a, d, b, e, 1)).toEqual(b);
    const early = turnAt(a, d, b, e, 0.01);
    expect(Math.abs(early.y - a.y)).toBeLessThan((early.x - a.x) / 20);
  });
});
