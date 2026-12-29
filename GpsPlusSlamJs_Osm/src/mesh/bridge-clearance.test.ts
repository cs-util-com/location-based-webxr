/**
 * WHY THESE TESTS MATTER. A bridge ran from bank to bank at the height of its
 * ends, and in a flat city those lie at street level: trains crossed a street
 * as on a level crossing. What lifts them can also lift a street that nothing
 * passes under, or leave a step between two map cells.
 */

import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import {
  bridgeWaysBeyond,
  streetsBeyond,
  streetsOf,
  waysAtBridges,
  withBridgeDecks,
} from "./bridge-decks.js";
import { clearancesOf } from "./bridge-clearance.js";
import { enuFrameAt } from "./enu.js";
import { featureKey } from "../model/osm-feature.js";

const frame = enuFrameAt({ lat: 47, lng: 8 });
type Way = Extract<OsmFeature, { type: "way" }>;
type Points = readonly (readonly [number, number])[];
const at = (x: number, y = 0): LatLng => frame.toLatLng({ x, y });
let id = 0;
const way = (tags: Record<string, string>, points: Points): Way => ({
  type: "way",
  id: ++id,
  tags,
  geometry: points.map(([x, y]) => at(x, y)),
});
const RAIL = { railway: "rail" };
const ROAD = { highway: "secondary" };

/** A line from west to east: a bridge from -20 to 20 m, land on both sides. */
const line = (tags: Record<string, string>) => {
  const bridge = way({ ...tags, bridge: "yes", layer: "1" }, [
    [-20, 0],
    [20, 0],
  ]);
  const west = way(tags, [
    [-400, 0],
    [-20, 0],
  ]);
  const east = way(tags, [
    [20, 0],
    [400, 0],
  ]);
  return { west, bridge, east, all: [west, bridge, east] };
};
/** What passes under it, from south to north. */
const under = (tags: Record<string, string>): Way =>
  way(tags, [
    [0, -100],
    [0, 100],
  ]);

const FLAT = (_position: LatLng): number => 10;
const settled = (features: readonly OsmFeature[], groundHeightM = FLAT) => {
  const { heightFor } = withBridgeDecks({ frame, groundHeightM }, features);
  return (feature: OsmFeature, x: number, y = 0): number =>
    (heightFor?.(feature) ?? groundHeightM)(at(x, y));
};

describe("a bridge over a street", () => {
  it("leaves a truck room, and the street where it is", () => {
    const { bridge, all } = line(RAIL);
    const street = under(ROAD);
    const height = settled([...all, street]);
    for (const x of [-20, 0, 20]) {
      expect(height(bridge, x)).toBeCloseTo(14.5, 3);
    }
    expect(height(street, 0)).toBe(10);
  });

  it("comes down on both sides as slowly as such a way can", () => {
    for (const [tags, slope] of [
      [RAIL, 0.04],
      [ROAD, 0.15],
    ] as const) {
      const { west, east, all } = line(tags);
      const height = settled([...all, under(RAIL)]);
      for (const [side, sign] of [
        [west, -1],
        [east, 1],
      ] as const) {
        const half = 4.5 / slope / 2;
        expect(height(side, sign * (20 + half))).toBeCloseTo(12.25, 1);
        expect(height(side, sign * (20 + 2 * half + 13))).toBeCloseTo(10, 2);
      }
    }
  });

  it("stays as it was where there is room already", () => {
    const { bridge, all } = line(RAIL);
    const cutting = (position: LatLng): number =>
      Math.abs(frame.toEnu(position).x) < 10 ? 3 : 10;
    const height = settled([...all, under(ROAD)], cutting);
    expect(height(bridge, 0)).toBeCloseTo(10, 6);
  });

  it("asks no room for a path, a joining street or what is raised itself", () => {
    const { bridge, all } = line(RAIL);
    const joins = way(ROAD, [
      [-20, 0],
      [-20, 100],
    ]);
    const others = [
      under({ highway: "footway" }),
      under({ ...ROAD, bridge: "yes", layer: "2" }),
      under({ ...ROAD, tunnel: "yes" }),
      joins,
    ];
    for (const other of others) {
      expect(settled([...all, other])(bridge, 0)).toBeCloseTo(10, 6);
    }
  });

  it("gives no reason over ground that is not known", () => {
    const { bridge } = line(RAIL);
    const clear = clearancesOf([bridge], [under(ROAD)], {
      frame,
      groundHeightM: () => Number.NaN,
    });
    expect(clear).toEqual([]);
  });
});

describe("a crossing that only another map cell has", () => {
  it("lifts the bridge and its ramp there too", () => {
    // THE CELL IN THE WEST has the track on land alone, the one in the middle
    // the bridge, and only the one in the east the street under it.
    const { west, bridge, east, all } = line(RAIL);
    const street = under(ROAD);
    const cells = [[west], [west, bridge, east], [east, street]];
    const atBridges = cells.map(waysAtBridges);
    const beyond = bridgeWaysBeyond(atBridges);
    const passing = streetsBeyond(cells.map(streetsOf));
    const whole = settled([...all, street]);
    cells.forEach((own, i) => {
      const keys = new Set(own.map(featureKey));
      const isKnown = (key: string) => keys.has(key as never);
      const ways = beyond(atBridges[i]!, isKnown);
      const streets = passing([...atBridges[i]!, ...ways], isKnown);
      const height = settled([...own, ...ways, ...streets]);
      for (const feature of own) {
        for (const x of [-110, -60, -20, 0, 20, 60, 110]) {
          const isOn = feature === bridge ? Math.abs(x) <= 20 : true;
          if (!isOn || feature === street) continue;
          if (feature === west && x > -20) continue;
          if (feature === east && x < 20) continue;
          expect(height(feature, x)).toBeCloseTo(whole(feature, x), 6);
        }
      }
    });
  });
});
