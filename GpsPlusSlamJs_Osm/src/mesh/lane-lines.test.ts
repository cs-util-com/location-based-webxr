import { describe, expect, it } from "vitest";

import {
  BOX,
  FRAME,
  nodeOf,
  trianglesOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { addLaneLines, freeStretches, lanesOf } from "./lane-lines.js";
import { NEAR_BLOCK_FIELDS, NearDetailBuilder } from "./near-details.js";

const oneWay = { highway: "primary", oneway: "yes", lanes: "3" };
const road = (id: number, tags: Record<string, string> = oneWay) =>
  wayOf(id, tags, [
    [-100, 0],
    [0, 0],
    [100, 0],
  ]);
const crossing = wayOf(9, { highway: "residential" }, [
  [0, -50],
  [0, 0],
  [0, 50],
]);
const light = (x: number, tags: Record<string, string> = {}) =>
  nodeOf(50, { highway: "traffic_signals", ...tags }, [x, 0]);

function lines(features: readonly OsmFeature[]) {
  const out = new NearDetailBuilder();
  const counts = addLaneLines(out, features, {
    frame: FRAME,
    box: BOX,
    roadLiftM: 0.08,
    line: 0xffffff,
  });
  const built = out.build();
  const corners = trianglesOf(built).flatMap((t) => t.corners);
  // WHY: a page without its roads hides what is marked as lying on one. A line
  // without the mark would stay on the bare ground.
  for (let b = 0; b < built.blocks.length; b += NEAR_BLOCK_FIELDS) {
    expect(built.blocks[b + 5]).toBe(1);
  }
  return { ...counts, corners };
}

describe("lanesOf", () => {
  // Why this test matters: a line where there is none tells a driver
  // something wrong; only the map's own count, or a motorway's carriageway,
  // is certain enough.
  it("answers only where the lanes are certain", () => {
    expect(lanesOf(oneWay)).toEqual({ count: 3, forward: 3 });
    expect(lanesOf({ highway: "secondary", lanes: "4" })).toEqual({
      count: 4,
      forward: 2,
    });
    expect(
      lanesOf({ highway: "secondary", lanes: "3", "lanes:forward": "1" }),
    ).toEqual({ count: 3, forward: 1 });
    expect(lanesOf({ highway: "secondary", lanes: "3" })?.forward).toBe(
      undefined,
    );
    expect(lanesOf({ highway: "motorway" })).toEqual({ count: 2, forward: 2 });
    const unsure: Record<string, string>[] = [
      { highway: "secondary" },
      { highway: "residential", lanes: "2" },
      { highway: "primary", lanes: "2;3" },
      { highway: "primary", lanes: "0" },
      { highway: "primary", lanes: "4", lane_markings: "no" },
    ];
    for (const tags of unsure) {
      expect(lanesOf(tags)).toBeUndefined();
    }
  });
});

describe("freeStretches", () => {
  it("cuts out what is cleared, also where two overlap", () => {
    expect(
      freeStretches(100, [
        [40, 50],
        [-5, 5],
        [45, 60],
        [95, 110],
      ]),
    ).toEqual([
      [5, 40],
      [60, 95],
    ]);
    expect(freeStretches(10, [])).toEqual([[0, 10]]);
  });
});

describe("addLaneLines", () => {
  // Why this test matters: three lanes have two lines between them, a third
  // of the road's width apart, and none on its edges.
  it("draws dashes between the lanes", () => {
    const { dashes, stops, corners } = lines([road(1)]);
    expect(dashes).toBe(2 * 22);
    expect(stops).toBe(0);
    const middles = new Set(corners.map(({ y }) => Math.round(y * 10) / 10));
    expect([...middles].map(Math.abs).every((y) => y > 1.3 && y < 1.7)).toBe(
      true,
    );
    // Over every road, on the paint's own height.
    expect(corners.every(({ h }) => h > 0.09 && h < 0.12)).toBe(true);
  });

  // Why this test matters: lines run on through a junction in no country.
  it("keeps every junction clear, but not a joint of one road", () => {
    const free = lines([road(1), crossing]).corners;
    expect(Math.min(...free.map(({ x }) => Math.abs(x)))).toBeGreaterThan(6);
    const [west, east] = [-100, 100].map((x, i) =>
      wayOf(
        i + 1,
        oneWay,
        i === 0
          ? [
              [x, 0],
              [0, 0],
            ]
          : [
              [0, 0],
              [x, 0],
            ],
      ),
    );
    const joint = lines([west!, east!]).corners;
    expect(Math.min(...joint.map(({ x }) => Math.abs(x)))).toBeLessThan(5);
  });

  // Why this test matters: a stop line stands before the junction, on the
  // side the cars come from, across all lanes that go this way.
  it("draws a stop line at a light, before the junction", () => {
    const at = lines([road(1), crossing, light(0)]);
    expect(at.stops).toBe(1);
    const own = lines([road(1), light(0)]);
    expect(own.stops).toBe(1);
    const stop = at.corners.filter(({ y }) => Math.abs(y) > 3);
    expect(stop.length).toBeGreaterThan(0);
    for (const { x } of stop) {
      expect(x).toBeGreaterThan(-12);
      expect(x).toBeLessThan(-5);
    }
  });

  // Why this test matters: on a two-way road the side to stop on hangs on the
  // country, and a light for the other way is none of ours.
  it("draws none where the side or the way is not known", () => {
    const twoWay = { highway: "primary", lanes: "2" };
    expect(lines([road(1, twoWay), crossing, light(0)]).stops).toBe(0);
    const back = light(0, { "traffic_signals:direction": "backward" });
    expect(lines([road(1), back]).stops).toBe(0);
  });
});
