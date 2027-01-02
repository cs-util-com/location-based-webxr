import { describe, expect, it } from "vitest";

import { laneLayout, oneWayOf, type LaneLayout } from "./lane-layout.js";
import { LANE_GREEN, LANE_RED, type RoadHabits } from "./road-habits.js";

const RIGHT: RoadHabits = {
  keepsLeft: false,
  yellowCentre: false,
  doubleCentre: false,
  cycleLane: undefined,
  busLane: undefined,
  writesBus: true,
  dash: [3, 6],
};
const LEFT: RoadHabits = { ...RIGHT, keepsLeft: true };

/** The lanes from left to right, as `car+1`, `bus-1`, `cycle+1`. */
const named = (layout: LaneLayout | undefined): string[] | undefined =>
  layout?.lanes.map(
    ({ use, way }) => `${use}${way === 0 ? "0" : way === 1 ? "+" : "-"}`,
  );
const lanesOf = (tags: Record<string, string>, habits = RIGHT, widthM = 12) =>
  named(laneLayout(tags, widthM, habits));

const twoWay = { highway: "secondary", lanes: "4" };

describe("laneLayout", () => {
  // Why this test matters: the side of the road decides where every arrow,
  // stop line and cycle lane lies; here it is settled once.
  it("puts the lanes of each way on their side", () => {
    expect(lanesOf(twoWay)).toEqual(["car-", "car-", "car+", "car+"]);
    expect(lanesOf(twoWay, LEFT)).toEqual(["car+", "car+", "car-", "car-"]);
  });

  // Why this test matters: a line where there is none tells something wrong.
  it("has none where the map does not make the lanes certain", () => {
    const unsure: Record<string, string>[] = [
      { highway: "residential" },
      { highway: "residential", lanes: "2" },
      { highway: "tertiary" },
      { highway: "primary", oneway: "yes" },
      { highway: "primary", lanes: "2;3" },
      { highway: "primary", lanes: "0" },
      { highway: "primary", lanes: "4", lane_markings: "no" },
      { highway: "primary", lanes: "2", surface: "sett" },
      { highway: "footway" },
      {},
    ];
    expect(unsure.filter((tags) => lanesOf(tags) !== undefined)).toEqual([]);
  });

  // Why this test matters: most main roads carry no `lanes`, and all of these
  // have two; without the presumption they stay blank grey bands.
  it("takes two lanes for what surely has two", () => {
    expect(lanesOf({ highway: "secondary" })).toEqual(["car-", "car+"]);
    expect(lanesOf({ highway: "motorway" })).toEqual(["car+", "car+"]);
    expect(
      lanesOf({ highway: "residential", lanes: "2", lane_markings: "yes" }),
    ).toEqual(["car-", "car+"]);
  });

  // Why this test matters: with an odd count the middle lane belongs to one
  // way, and guessing which would put the yellow line in the wrong place.
  it("leaves the split open where the map does", () => {
    const odd = { highway: "primary", lanes: "3" };
    expect(laneLayout(odd, 9, RIGHT)?.isSplitKnown).toBe(false);
    expect(lanesOf({ ...odd, "lanes:forward": "1" })).toEqual([
      "car-",
      "car-",
      "car+",
    ]);
    expect(lanesOf({ ...odd, "lanes:both_ways": "1" })).toEqual([
      "car-",
      "car0",
      "car+",
    ]);
    const wrong = { ...odd, "lanes:forward": "1", "lanes:backward": "1" };
    expect(laneLayout(wrong, 9, RIGHT)?.isSplitKnown).toBe(false);
  });

  // Why this test matters: `turn:lanes` is listed as the DRIVER sees it, so
  // against the way the road is drawn it runs from our right to our left.
  it("reads turn lanes from the left of their driver", () => {
    const turns = (layout: LaneLayout | undefined) =>
      layout?.lanes.map((lane) => lane.turns.join("+"));
    const tags = {
      ...twoWay,
      "turn:lanes:forward": "left|through;right",
      "turn:lanes:backward": "left|right",
    };
    expect(turns(laneLayout(tags, 12, RIGHT))).toEqual([
      "right",
      "left",
      "left",
      "through+right",
    ]);
    const tooMany = { ...twoWay, "turn:lanes:forward": "left|through|right" };
    expect(turns(laneLayout(tooMany, 12, RIGHT))).toEqual(["", "", "", ""]);
  });

  // Why this test matters: some lists count the cycle lane too. Taken as they
  // are, every arrow would sit one lane beside its own.
  it("drops the entry of the cycle lane from such a list", () => {
    const layout = laneLayout(
      {
        highway: "primary",
        oneway: "yes",
        lanes: "2",
        "cycleway:right": "lane",
        "turn:lanes": "left|through|",
      },
      8,
      RIGHT,
    );
    expect(layout?.lanes.map((lane) => lane.turns)).toEqual([
      ["left"],
      ["through"],
      [],
    ]);
  });

  // Why this test matters: a bus lane in the middle of the road, or in the
  // wrong colour, is worse than none.
  it("finds the bus lanes, beside the kerb where only their number is known", () => {
    const red = { ...RIGHT, busLane: LANE_RED };
    const oneWay = { highway: "primary", oneway: "yes", lanes: "3" };
    expect(lanesOf({ ...oneWay, "lanes:bus": "1" }, red)).toEqual([
      "car+",
      "car+",
      "bus+",
    ]);
    expect(lanesOf({ ...oneWay, "lanes:psv": "1" }, LEFT)).toEqual([
      "bus+",
      "car+",
      "car+",
    ]);
    expect(lanesOf({ ...oneWay, "busway:right": "lane" }, red)).toEqual([
      "car+",
      "car+",
      "bus+",
    ]);
    const bothSides = { ...twoWay, "busway:left": "lane" };
    expect(lanesOf(bothSides, LEFT)).toEqual(["bus+", "car+", "car-", "car-"]);
    expect(lanesOf({ ...twoWay, "busway:both": "lane" })).toEqual([
      "bus-",
      "car-",
      "car+",
      "bus+",
    ]);
    const listed = { ...oneWay, "bus:lanes": "yes|designated|yes" };
    const layout = laneLayout(listed, 9, red);
    expect(named(layout)).toEqual(["car+", "bus+", "car+"]);
    expect(layout?.lanes.map(({ colour }) => colour)).toEqual([
      undefined,
      LANE_RED,
      undefined,
    ]);
  });

  // Why this test matters: cyclists go with the cars beside them; one way
  // streets and contraflow lanes are where that is easily got wrong.
  it("puts cycle lanes at the edge, each the way it is ridden", () => {
    const both = { highway: "residential", cycleway: "lane" };
    expect(lanesOf(both)).toEqual(["cycle-", "car0", "cycle+"]);
    expect(lanesOf(both, LEFT)).toEqual(["cycle+", "car0", "cycle-"]);
    const oneWay = { highway: "residential", oneway: "yes" };
    expect(lanesOf({ ...oneWay, cycleway: "lane" })).toEqual([
      "car+",
      "cycle+",
    ]);
    expect(lanesOf({ ...oneWay, cycleway: "lane" }, LEFT)).toEqual([
      "cycle+",
      "car+",
    ]);
    expect(lanesOf({ ...oneWay, cycleway: "opposite_lane" })).toEqual([
      "cycle-",
      "car+",
    ]);
    expect(
      lanesOf({ ...both, "cycleway:left": "no", "cycleway:right": "track" }),
    ).toBeUndefined();
  });

  // Why this test matters: a mapped colour is data and wins over the habit of
  // the country, also where it says the lane is plain.
  it("paints a cycle lane as mapped, else as the country does", () => {
    const green = { ...RIGHT, cycleLane: LANE_GREEN };
    const colour = (more: Record<string, string>) =>
      laneLayout(
        { highway: "residential", "cycleway:right": "lane", ...more },
        8,
        green,
      )?.lanes.at(-1)?.colour;
    expect(colour({})).toBe(LANE_GREEN);
    expect(colour({ "cycleway:right:surface:colour": "red" })).toBe(LANE_RED);
    expect(colour({ "cycleway:surface:colour": "none" })).toBeUndefined();
  });
});

describe("oneWayOf", () => {
  // Why this test matters: a roundabout carries no `oneway` tag, and -1 turns
  // every arrow of the road.
  it("knows the way cars go", () => {
    expect(oneWayOf({ highway: "primary" })).toBe(0);
    expect(oneWayOf({ highway: "primary", oneway: "yes" })).toBe(1);
    expect(oneWayOf({ highway: "primary", oneway: "-1" })).toBe(-1);
    expect(oneWayOf({ highway: "primary", junction: "roundabout" })).toBe(1);
    expect(oneWayOf({ highway: "motorway" })).toBe(1);
    expect(oneWayOf({ highway: "motorway", oneway: "no" })).toBe(0);
  });
});
