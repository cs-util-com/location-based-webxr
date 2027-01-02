/**
 * Which lanes lie across a road, from its left edge to its right one: cars,
 * buses and cycles, which way each goes and where it may turn.
 *
 * ONLY WHAT THE MAP SAYS, and where it is silent only what nearly every such
 * road has: two lanes on a main road that is driven both ways, and on a
 * motorway's carriageway.
 *
 * ACROSS a road is counted in metres from its middle, positive to the LEFT of
 * the way it is drawn.
 *
 * @see lane-layout.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import type { Rgb } from "./feature-colours.js";
import type { RoadHabits } from "./road-habits.js";
import { mappedSurfaceColour } from "./road-tones.js";

/** 1 the way the road is drawn, -1 against it, 0 for a lane of both. */
export type LaneWay = 1 | -1 | 0;

export interface Lane {
  /** Its edges: metres from the middle, the left one is the larger. */
  readonly left: number;
  readonly right: number;
  readonly use: "car" | "bus" | "cycle";
  readonly way: LaneWay;
  /** What `turn:lanes` says of it: `left`, `through`... */
  readonly turns: readonly string[];
  /** The colour of its asphalt, where it has one of its own. */
  readonly colour: Rgb | undefined;
  /** A cycle lane that cars may cross: its line is broken. */
  readonly isSoft: boolean;
}

export interface LaneLayout {
  /** From left to right. */
  readonly lanes: readonly Lane[];
  /** All cars go one way. */
  readonly isOneWay: boolean;
  /** False where the map does not say which lanes go which way. */
  readonly isSplitKnown: boolean;
}

/** The classes that have lane lines. */
const LINED: ReadonlySet<string> = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
]);

/** Driven both ways these have two lanes where the map names no number. */
const SURELY_TWO: ReadonlySet<string> = new Set([
  "trunk",
  "primary",
  "secondary",
]);

/** Surfaces nobody paints lines on. */
const UNPAINTED =
  /sett|cobble|unhewn|gravel|dirt|ground|earth|mud|sand|grass|unpaved|compacted|wood|pebble/;

/** A cycle lane on the road, metres: no wider, and in a narrow road less. */
const CYCLE_LANE_M = 1.5;
const CYCLE_SHARE = 0.2;

const wholeNumber = (raw: string | undefined): number | undefined =>
  raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw) : undefined;

/** The way all cars go: 1 as drawn, -1 against it, 0 for both ways. */
export function oneWayOf(tags: OsmTags): LaneWay {
  const oneway = tags["oneway"];
  if (oneway === "-1" || oneway === "reverse") return -1;
  const isOne =
    oneway === "yes" ||
    tags["junction"] === "roundabout" ||
    (tags["highway"] === "motorway" && oneway !== "no");
  return isOne ? 1 : 0;
}

/** Whether lines are painted on such a road at all. */
export const isPainted = (tags: OsmTags): boolean =>
  tags["lane_markings"] !== "no" && !UNPAINTED.test(tags["surface"] ?? "");

/** The number of lanes of a road that has lines; undefined where unsure. */
function laneCount(tags: OsmTags): number | undefined {
  const highway = tags["highway"] ?? "";
  const mapped = tags["lanes"];
  const isSmall = !LINED.has(highway);
  if (isSmall && tags["lane_markings"] !== "yes") return undefined;
  const count =
    mapped === undefined ? presumedCount(tags) : wholeNumber(mapped);
  return count !== undefined && count >= 1 && count <= 12 ? count : undefined;
}

function presumedCount(tags: OsmTags): number | undefined {
  const highway = tags["highway"] ?? "";
  if (oneWayOf(tags) !== 0) {
    return ["motorway", "trunk"].includes(highway) ? 2 : undefined;
  }
  return SURELY_TWO.has(highway) ? 2 : undefined;
}

/** How many lanes go each way; undefined where the map leaves it open. */
function splitOf(
  tags: OsmTags,
  count: number,
): readonly [forward: number, both: number, backward: number] | undefined {
  const oneWay = oneWayOf(tags);
  if (oneWay !== 0) return oneWay === 1 ? [count, 0, 0] : [0, 0, count];
  const both = wholeNumber(tags["lanes:both_ways"]) ?? 0;
  const forward = wholeNumber(tags["lanes:forward"]);
  const backward = wholeNumber(tags["lanes:backward"]);
  const left = count - both;
  const ahead =
    forward ??
    (backward === undefined
      ? left % 2 === 0
        ? left / 2
        : undefined
      : left - backward);
  if (ahead === undefined || ahead < 1 || ahead >= left) return undefined;
  if (backward !== undefined && ahead + backward !== left) return undefined;
  return [ahead, both, left - ahead];
}

const WAY_NAMES: readonly (readonly [LaneWay, string])[] = [
  [1, ":forward"],
  [-1, ":backward"],
  [0, ":both_ways"],
];

/**
 * A list such as `turn:lanes` for the `count` lanes that go `way`, from the
 * left as they are driven. A list that counts the cycle lane beside them too
 * loses that entry; any other length says nothing certain.
 */
function listFor(
  tags: OsmTags,
  key: string,
  way: LaneWay,
  lanes: { readonly count: number; readonly cycleAt: "left" | "right" | "" },
): readonly string[] | undefined {
  const suffix = WAY_NAMES.find(([one]) => one === way)![1];
  const raw =
    tags[`${key}${suffix}`] ?? (oneWayOf(tags) === way ? tags[key] : undefined);
  const list = raw?.split("|").map((one) => one.trim());
  if (list === undefined || list.length === lanes.count) return list;
  if (list.length !== lanes.count + 1 || lanes.cycleAt === "") return undefined;
  return lanes.cycleAt === "left" ? list.slice(1) : list.slice(0, -1);
}

/** Which of the `count` lanes that go `way` are for buses, from the left. */
function busLanes(
  tags: OsmTags,
  way: LaneWay,
  lanes: Parameters<typeof listFor>[3],
  keepsLeft: boolean,
): readonly boolean[] {
  const { count } = lanes;
  for (const who of ["bus", "psv"]) {
    const list = listFor(tags, `${who}:lanes`, way, lanes);
    if (list) return list.map((one) => one === "designated");
    const suffix = WAY_NAMES.find(([one]) => one === way)![1];
    const number =
      wholeNumber(tags[`lanes:${who}${suffix}`]) ??
      (oneWayOf(tags) === way ? wholeNumber(tags[`lanes:${who}`]) : undefined);
    // BESIDE THE KERB where only their number is known.
    if (number !== undefined && number < count) {
      return Array.from({ length: count }, (_, i) =>
        keepsLeft ? i < number : i >= count - number,
      );
    }
  }
  // `busway:right=lane`: one, at the kerb the cars of this way keep to.
  const kerb = (way === 1) === keepsLeft ? "left" : "right";
  const isAtKerb =
    way !== 0 &&
    count > 1 &&
    [tags[`busway:${kerb}`], tags["busway:both"], tags["busway"]].includes(
      "lane",
    );
  return Array.from(
    { length: count },
    (_, i) => isAtKerb && i === (keepsLeft ? 0 : count - 1),
  );
}

type Side = "left" | "right";

/** The cycle lane on one side of the road, if the map names one there. */
function cycleLaneAt(
  tags: OsmTags,
  side: Side,
  habits: RoadHabits,
): Pick<Lane, "way" | "colour" | "isSoft"> | undefined {
  const oneWay = oneWayOf(tags);
  const kerb: Side = habits.keepsLeft === (oneWay !== -1) ? "left" : "right";
  const plain = tags["cycleway"];
  const isThere =
    (tags[`cycleway:${side}`] ?? tags["cycleway:both"]) === "lane" ||
    (tags[`cycleway:${side}`] === undefined &&
      tags["cycleway:both"] === undefined &&
      ((plain === "lane" && (oneWay === 0 || side === kerb)) ||
        (plain === "opposite_lane" && side !== kerb)));
  if (!isThere) return undefined;
  const read = (what: string): string | undefined =>
    tags[`cycleway:${side}:${what}`] ??
    tags[`cycleway:both:${what}`] ??
    tags[`cycleway:${what}`];
  const along: LaneWay = (side === "right") === !habits.keepsLeft ? 1 : -1;
  const against =
    read("oneway") === "-1" || (plain === "opposite_lane" && side !== kerb);
  const way: LaneWay =
    oneWay === 0 ? along : against ? (-oneWay as LaneWay) : oneWay;
  const mapped = mappedSurfaceColour(read("surface:colour"));
  return {
    way,
    colour: mapped === "plain" ? undefined : (mapped ?? habits.cycleLane),
    isSoft: ["advisory", "dashed", "pictogram"].includes(read("lane") ?? ""),
  };
}

/** The lanes across a road; undefined where it has no lines. */
export function laneLayout(
  tags: OsmTags,
  widthM: number,
  habits: RoadHabits,
): LaneLayout | undefined {
  if (!isPainted(tags) || !(widthM > 0)) return undefined;
  const [onLeft, onRight] = [
    cycleLaneAt(tags, "left", habits),
    cycleLaneAt(tags, "right", habits),
  ];
  const count = laneCount(tags) ?? (onLeft || onRight ? 1 : undefined);
  if (count === undefined) return undefined;
  const split = splitOf(tags, count);
  const cycleM = Math.min(CYCLE_LANE_M, widthM * CYCLE_SHARE);
  const from = widthM / 2 - (onLeft ? cycleM : 0);
  const to = -widthM / 2 + (onRight ? cycleM : 0);
  const laneM = (from - to) / count;
  const cars: Omit<Lane, "left" | "right">[] = [];
  const add = (way: LaneWay, number: number): void => {
    // SEEN AS IT IS DRIVEN: against the road its left lane is our last.
    const [l, r] = way === -1 ? [onRight, onLeft] : [onLeft, onRight];
    const isLeft = l?.way === way && way !== 0;
    const isRight = r?.way === way && way !== 0;
    const lanes = {
      count: number,
      cycleAt: isLeft === isRight ? "" : isLeft ? "left" : "right",
    } as const;
    const turns = listFor(tags, "turn:lanes", way, lanes);
    const buses = busLanes(tags, way, lanes, habits.keepsLeft);
    const own = buses.map((isBus, i): (typeof cars)[number] => ({
      use: isBus ? "bus" : "car",
      way,
      turns: (turns?.[i] ?? "").split(";").filter((one) => one !== ""),
      colour: isBus ? habits.busLane : undefined,
      isSoft: false,
    }));
    cars.push(...(way === -1 ? own.reverse() : own));
  };
  if (split === undefined) {
    const nothing = { turns: [], colour: undefined, isSoft: false };
    for (let i = 0; i < count; i += 1) {
      cars.push({ use: "car", way: 0, ...nothing });
    }
  } else {
    const [forward, both, backward] = split;
    const [first, last] = habits.keepsLeft
      ? ([1, -1] as const)
      : ([-1, 1] as const);
    add(first, first === 1 ? forward : backward);
    add(0, both);
    add(last, last === 1 ? forward : backward);
  }
  const plain = { use: "cycle", turns: [] } as const;
  return {
    isOneWay: oneWayOf(tags) !== 0,
    isSplitKnown: split !== undefined,
    lanes: [
      ...(onLeft
        ? [{ ...plain, ...onLeft, left: widthM / 2, right: from }]
        : []),
      ...cars.map((lane, i) => ({
        ...lane,
        left: from - i * laneM,
        right: from - (i + 1) * laneM,
      })),
      ...(onRight
        ? [{ ...plain, ...onRight, left: to, right: -widthM / 2 }]
        : []),
    ],
  };
}
