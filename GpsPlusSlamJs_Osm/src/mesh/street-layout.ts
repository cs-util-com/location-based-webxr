/**
 * How the width of a street is shared out: the lanes that are driven in, and
 * the strips beside them where cars stand. One answer for both, so a car at the
 * kerb never stands in the way of one that drives.
 *
 * ACROSS a street is measured in metres to the right of the way it is drawn.
 *
 * @see street-layout.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { roadWidthM } from "./roads.js";

/** Cars per kilometre of one lane by day, and how fast they go (m/s). */
interface Traffic {
  readonly perKm: number;
  readonly speed: number;
}

/** The classes cars drive on. */
const TRAFFIC: ReadonlyMap<string, Traffic> = new Map([
  ["motorway", { perKm: 16, speed: 24 }],
  ["trunk", { perKm: 19, speed: 16 }],
  ["primary", { perKm: 20, speed: 12.5 }],
  ["secondary", { perKm: 18, speed: 11.5 }],
  ["tertiary", { perKm: 13, speed: 10.5 }],
  ["motorway_link", { perKm: 9, speed: 14 }],
  ["trunk_link", { perKm: 9, speed: 11 }],
  ["primary_link", { perKm: 9, speed: 9 }],
  ["secondary_link", { perKm: 8, speed: 9 }],
  ["tertiary_link", { perKm: 7, speed: 9 }],
  ["unclassified", { perKm: 6, speed: 9 }],
  ["residential", { perKm: 4, speed: 8 }],
  ["living_street", { perKm: 1, speed: 3.5 }],
]);

/** How full the kerb is where the map says nothing, in a dense town. */
const KERB_GUESS: ReadonlyMap<string, number> = new Map([
  ["residential", 0.66],
  ["living_street", 0.3],
  ["unclassified", 0.45],
  ["tertiary", 0.4],
  ["secondary", 0.2],
]);

/** How full a strip is that the map names. */
const MAPPED_FILL = 0.82;

/** The room a row of cars takes across the street, along and across it. */
const STRIP_M = { along: 1.95, across: 4.7 } as const;
/** What a driven lane needs at least, metres. */
const LANE_MIN_M = 2.3;
const ONLY_LANE_MIN_M = 2.7;
/** A row keeps at least this much of itself on the carriageway, metres. */
const IN_ROAD_MIN_M = 0.5;

export interface StreetLane {
  /** Its middle, metres to the right of the way. */
  readonly rightM: number;
  readonly forward: boolean;
  readonly widthM: number;
  /** 0 is the lane beside the middle of the road, higher is nearer the kerb. */
  readonly index: number;
  /** The lanes of its direction. */
  readonly of: number;
}

export interface ParkingStrip {
  /** Its middle, metres to the right of the way. */
  readonly rightM: number;
  /** `along` the kerb, or `across`: nose to the kerb. */
  readonly row: "along" | "across";
  /** The share of its places that are taken; a guess is for a dense town. */
  readonly fill: number;
  readonly isGuess: boolean;
}

export interface StreetLayout extends Traffic {
  readonly widthM: number;
  readonly lanes: readonly StreetLane[];
  readonly parking: readonly ParkingStrip[];
}

const wholeNumber = (raw: string | undefined): number | undefined =>
  raw !== undefined && /^\d{1,2}$/.test(raw.trim()) && Number(raw) > 0
    ? Number(raw)
    : undefined;

/** 1 along the way, -1 against it, 0 both. */
export function wayDirection(tags: OsmTags): 1 | 0 | -1 {
  const oneway = tags["oneway"];
  if (oneway === "-1" || oneway === "reverse") return -1;
  if (oneway === "yes" || oneway === "1" || oneway === "true") return 1;
  if (oneway === "no") return 0;
  return tags["junction"] === "roundabout" ||
    tags["junction"] === "circular" ||
    tags["highway"] === "motorway"
    ? 1
    : 0;
}

/** Whether cars drive on it. */
export const isDriven = (tags: OsmTags): boolean =>
  TRAFFIC.has(tags["highway"] ?? "") &&
  !["no", "private"].includes(
    tags["motor_vehicle"] ?? tags["vehicle"] ?? tags["access"] ?? "",
  ) &&
  tags["construction"] === undefined;

/** The lanes each way, and one in the middle nobody drives in for long. */
function laneCounts(
  tags: OsmTags,
  direction: 1 | 0 | -1,
  widthM: number,
): { forward: number; backward: number; middle: number } | undefined {
  const lanes = wholeNumber(tags["lanes"]);
  if (direction !== 0) {
    const isFast = /^(motorway|trunk)$/.test(tags["highway"] ?? "");
    const most = Math.max(1, Math.floor(widthM / LANE_MIN_M));
    const count = Math.min(most, lanes ?? (isFast ? 2 : 1));
    return direction === 1
      ? { forward: count, backward: 0, middle: 0 }
      : { forward: 0, backward: count, middle: 0 };
  }
  const all = lanes ?? 2;
  const mapped = [
    wholeNumber(tags["lanes:forward"]),
    wholeNumber(tags["lanes:backward"]),
  ] as const;
  /** What the map says of one way, else what the other leaves of all. */
  const count = (own: number | undefined, other: number | undefined) =>
    own ?? Math.max(1, other === undefined ? Math.floor(all / 2) : all - other);
  const forward = count(mapped[0], mapped[1]);
  const backward = count(mapped[1], mapped[0]);
  const middle = Math.max(0, all - forward - backward);
  // TOO NARROW FOR TWO: cars would meet head on, so none drive here.
  if (widthM / (forward + backward + middle) < LANE_MIN_M - 0.1) {
    return widthM >= 2 * LANE_MIN_M
      ? { forward: 1, backward: 1, middle: 0 }
      : undefined;
  }
  return { forward, backward, middle };
}

const NO_PARKING = new Set([
  "no",
  "none",
  "separate",
  "no_parking",
  "no_stopping",
  "fire_lane",
]);

/** What the map says of one side: no cars, a row, or nothing. */
function mappedSide(
  tags: OsmTags,
  side: "left" | "right",
): "no" | "along" | "across" | undefined {
  const first = (...keys: readonly string[]): string | undefined =>
    keys.map((key) => tags[key]).find((value) => value !== undefined);
  const said = first(
    `parking:${side}`,
    "parking:both",
    `parking:lane:${side}`,
    "parking:lane:both",
  );
  if (said === undefined) {
    return NO_PARKING.has(tags["parking:lane"] ?? "") ? "no" : undefined;
  }
  if (NO_PARKING.has(said)) return "no";
  const turned =
    first(`parking:${side}:orientation`, "parking:both:orientation") ?? said;
  return turned === "perpendicular" || turned === "diagonal"
    ? "across"
    : "along";
}

/** Streets where a guess would put cars in the way. */
function allowsGuess(tags: OsmTags): boolean {
  const lanes = wholeNumber(tags["lanes"]);
  return !(
    (lanes !== undefined && lanes > 3) ||
    tags["junction"] !== undefined ||
    (tags["bridge"] !== undefined && tags["bridge"] !== "no") ||
    Object.keys(tags).some(
      (key) =>
        key.startsWith("cycleway") && !["no", "none"].includes(tags[key] ?? ""),
    )
  );
}

/** A row of cars on one side: 1 is the right of the way, -1 its left. */
type Row = Omit<ParkingStrip, "rightM"> & { readonly sign: 1 | -1 };

/** The rows a street has, mapped or guessed, that leave room to drive. */
function kerbRows(
  tags: OsmTags,
  left: boolean,
  roomFor: (count: number) => number,
): readonly Row[] {
  const guess = allowsGuess(tags)
    ? KERB_GUESS.get(tags["highway"] ?? "")
    : undefined;
  let rows = ([-1, 1] as const).flatMap((sign): Row[] => {
    const said = mappedSide(tags, sign === 1 ? "right" : "left");
    if (said === "no") return [];
    if (said !== undefined) {
      return [{ sign, row: said, fill: MAPPED_FILL, isGuess: false }];
    }
    return guess === undefined
      ? []
      : [{ sign, row: "along", fill: guess, isGuess: true }];
  });
  // ONE SIDE WHERE TWO ROWS leave no way through, the one cars drive on.
  if (rows.length === 2 && roomFor(2) < IN_ROAD_MIN_M) {
    const kept = left ? -1 : 1;
    rows = rows.filter((row) => !row.isGuess || row.sign === kept);
  }
  return roomFor(rows.length) < IN_ROAD_MIN_M
    ? rows.filter((row) => !row.isGuess)
    : rows;
}

/**
 * The lanes and rows of a street; undefined for what cars do not drive on.
 * `left`: whether traffic keeps left. `lanes` is empty where two cars could
 * not pass.
 */
export function streetLayout(
  tags: OsmTags,
  left: boolean,
): StreetLayout | undefined {
  const traffic = TRAFFIC.get(tags["highway"] ?? "");
  if (traffic === undefined || !isDriven(tags)) return undefined;
  const widthM = roadWidthM(tags);
  const direction = wayDirection(tags);
  const counts = laneCounts(tags, direction, widthM);
  const total = counts ? counts.forward + counts.backward + counts.middle : 0;
  const needM = total === 1 ? ONLY_LANE_MIN_M : Math.max(1, total) * LANE_MIN_M;
  const roomFor = (count: number): number =>
    (widthM - needM) / Math.max(1, count);
  const rows = kerbRows(tags, left, roomFor);
  const inRoadM = (row: "along" | "across"): number =>
    Math.min(
      STRIP_M[row],
      Math.max(IN_ROAD_MIN_M - 0.3, roomFor(rows.length)),
      row === "across" ? 0.6 : STRIP_M.along,
    );
  const parking = rows.map(({ sign, row, fill, isGuess }): ParkingStrip => ({
    rightM: sign * (widthM / 2 - inRoadM(row) + STRIP_M[row] / 2),
    row,
    fill,
    isGuess,
  }));

  const edge = (sign: number): number =>
    sign *
    (widthM / 2 -
      rows
        .filter((row) => row.sign === sign)
        .reduce((sum, { row }) => sum + inRoadM(row), 0));
  return {
    ...traffic,
    widthM,
    parking,
    lanes: counts === undefined ? [] : lanesIn(edge(-1), edge(1), counts, left),
  };
}

/** The lanes between two edges, side by side and equally wide. */
function lanesIn(
  from: number,
  to: number,
  counts: { forward: number; backward: number; middle: number },
  left: boolean,
): StreetLane[] {
  const { forward, backward, middle } = counts;
  const total = forward + backward + middle;
  const widthM = (to - from) / total;
  const at = (slot: number): number => from + (slot + 0.5) * widthM;
  const lanes: StreetLane[] = [];
  const add = (count: number, isForward: boolean): void => {
    // WHO DRIVES ON THE RIGHT has the right half in front of them.
    const isOnRight = isForward !== left;
    for (let index = 0; index < count; index += 1) {
      const slot = isOnRight ? total - count + index : count - 1 - index;
      lanes.push({
        rightM: at(slot),
        forward: isForward,
        widthM,
        index,
        of: count,
      });
    }
  };
  add(forward, true);
  add(backward, false);
  return lanes;
}
