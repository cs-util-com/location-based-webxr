/**
 * WHY THESE TESTS MATTER. A motorway on a bridge hung in the air like a plank.
 * The map hardly ever names a pillar, so these are invented, and an invented
 * one must not stand where something else is: on a street, a track, a lower
 * bridge or in a house.
 */

import { describe, expect, it } from "vitest";

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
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
});
