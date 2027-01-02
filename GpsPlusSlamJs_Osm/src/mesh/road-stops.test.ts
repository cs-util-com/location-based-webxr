import { describe, expect, it } from "vitest";

import { FRAME, nodeOf, wayOf } from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { roadNetwork } from "./road-network.js";
import { roadSigns, roadStops } from "./road-stops.js";

/** A road of 200 m from the west with its nodes where the signs stand. */
const roadWith = (at: readonly number[], tags: Record<string, string> = {}) =>
  wayOf(
    1,
    { highway: "primary", lanes: "2", ...tags },
    [...new Set([-100, 0, 100, ...at])]
      .sort((a, b) => a - b)
      .map((x) => [x, 0] as const),
  );
const CROSS = wayOf(9, { highway: "primary" }, [
  [0, -50],
  [0, 0],
  [0, 50],
]);
const sign = (x: number, tags: Record<string, string>) =>
  nodeOf(Math.round(500 + x), tags, [x, 0]);
const light = (x: number, more: Record<string, string> = {}) =>
  sign(x, { highway: "traffic_signals", ...more });
const zebra = (x: number, more: Record<string, string> = {}) =>
  sign(x, { highway: "crossing", crossing: "marked", ...more });

/** Each stop as its way and its distance from the west end, metres. */
function stops(features: readonly OsmFeature[]) {
  const network = roadNetwork(features, FRAME);
  const street = network.streets[0]!;
  return roadStops(street, network.planOf(street), roadSigns(features)).map(
    ({ way, atM, isYield }) =>
      `${way === 1 ? "east" : "west"} ${String(Math.round(atM))}${isYield ? " yield" : ""}`,
  );
}

describe("roadStops", () => {
  // Why this test matters: a light on the junction itself is for every way
  // that comes to it, and the line lies before the junction, not on it.
  it("stops both ways before a junction with a light on it", () => {
    expect(stops([roadWith([]), CROSS, light(0)])).toEqual([
      "east 96",
      "west 104",
    ]);
    const oneWay = roadWith([], { oneway: "yes" });
    expect(stops([oneWay, CROSS, light(0)])).toEqual(["east 96"]);
    const against = roadWith([], { oneway: "-1" });
    expect(stops([against, CROSS, light(0)])).toEqual(["west 104"]);
  });

  // Why this test matters: lights mapped before the junction are for the cars
  // that come to it, unless the map says the other way.
  it("takes a light before a junction for the cars that come to it", () => {
    expect(stops([roadWith([-15]), CROSS, light(-15)])).toEqual(["east 85"]);
    expect(
      stops([
        roadWith([-15]),
        CROSS,
        light(-15, { "traffic_signals:direction": "backward" }),
      ]),
    ).not.toContain("east 85");
  });

  // Why this test matters: cars wait before the people who cross, so the line
  // may not lie between the crossing and the junction.
  it("stops before the crossing, not behind it", () => {
    const at = stops([roadWith([-9]), CROSS, light(0), zebra(-9)]);
    expect(at).toContain("east 88");
  });

  // Why this test matters: a stop sign says who waits only where it stands
  // before the junction; on the junction it would stop the main road too.
  it("reads stop and give way signs beside the junction only", () => {
    const stop = { highway: "stop" };
    expect(stops([roadWith([-8]), CROSS, sign(-8, stop)])).toEqual(["east 92"]);
    expect(stops([roadWith([]), CROSS, sign(0, stop)])).toEqual([]);
    expect(
      stops([roadWith([]), CROSS, sign(0, { ...stop, stop: "all" })]),
    ).toEqual(["east 96", "west 104"]);
    expect(
      stops([roadWith([-8]), CROSS, sign(-8, { highway: "give_way" })]),
    ).toEqual(["east 92 yield"]);
  });

  // Why this test matters: a light at a crossing away from any junction stops
  // both ways, each on its own side of it.
  it("stops both ways at a crossing with lights", () => {
    const lit = zebra(50, { crossing: "traffic_signals" });
    expect(stops([roadWith([50]), lit])).toEqual(["east 147", "west 153"]);
  });

  // Why this test matters: a light far from everything, without a direction,
  // gives no certain side to stop on.
  it("leaves out a sign nobody can place", () => {
    expect(stops([roadWith([50]), light(50)])).toEqual([]);
    expect(stops([roadWith([]), CROSS])).toEqual([]);
  });
});

describe("roadSigns", () => {
  // Why this test matters: a crossing that is mapped as unmarked has no paint,
  // so the lines of the road run over it.
  it("knows a crossing with paint from one without", () => {
    const { crossings } = roadSigns([
      zebra(1),
      zebra(2, { crossing: "unmarked" }),
      zebra(3, { "crossing:markings": "no" }),
      zebra(4, { "crossing:markings": "lines" }),
    ]);
    expect([...crossings.values()]).toEqual(["", "lines"]);
  });
});
