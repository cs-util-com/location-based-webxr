/**
 * Dashed lines between the lanes of larger roads, and a stop line at every
 * mapped traffic light whose lanes are certain.
 *
 * ONLY WHERE THE LANES ARE KNOWN: from `lanes`, or on a one-way carriageway of
 * a motorway or trunk road, which has two. No line crosses a junction, and a
 * road the map says has none (`lane_markings=no`) gets none.
 *
 * @see lane-lines.ts.md
 */

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import type { EnuBox } from "./ground-tint.js";
import type { NearDetailBuilder, Point3 } from "./near-details.js";
import { roadGroundIndex, type RoadGround } from "./road-surface.js";
import {
  buildRoads,
  dedupe,
  isRoad,
  roadMarkingLiftM,
  roadRank,
  roadWidthM,
  type BuildRoadsOptions,
} from "./roads.js";
import { walkLine } from "./stair-steps.js";

/** How far lines are seen, metres: farther out they flicker. */
const LINES_REACH_M = 160;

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

/** A dash, the gap behind it, and how wide it is, metres. */
const DASH_M = 3;
const GAP_M = 6;
const LINE_M = 0.14;
/** A stop line's depth, metres. */
const STOP_M = 0.4;
/** Free of lines past the edge of the road that crosses, metres. */
const CLEAR_M = 2;

export interface LaneLinesOptions extends BuildRoadsOptions {
  readonly box: EnuBox;
  readonly roadLiftM: number;
  /** The colour of the paint. */
  readonly line: Rgb;
}

/** The lanes of a road and how many of them go the way it is drawn. */
export interface Lanes {
  readonly count: number;
  /** All of them on a one-way road; undefined where the map does not say. */
  readonly forward: number | undefined;
}

const wholeNumber = (raw: string | undefined): number | undefined =>
  raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw) : undefined;

/** The lanes the tags make certain; undefined where they do not. */
export function lanesOf(tags: OsmTags): Lanes | undefined {
  if (tags["lane_markings"] === "no") return undefined;
  const highway = tags["highway"] ?? "";
  if (!LINED.has(highway)) return undefined;
  const isOneWay =
    tags["oneway"] === "yes" ||
    tags["junction"] === "roundabout" ||
    (highway === "motorway" && tags["oneway"] !== "no");
  const count =
    wholeNumber(tags["lanes"]) ??
    (isOneWay && (highway === "motorway" || highway === "trunk")
      ? 2
      : undefined);
  if (count === undefined || count < 1 || count > 12) return undefined;
  if (isOneWay) return { count, forward: count };
  const forward =
    wholeNumber(tags["lanes:forward"]) ??
    (count % 2 === 0 ? count / 2 : undefined);
  return { count, forward };
}

/** A road that carries cars, as the junctions are found by. */
interface Road {
  readonly feature: OsmFeature & { type: "way" };
  readonly points: readonly EnuPoint[];
  readonly widthM: number;
}

const nodeKey = ({ lat, lng }: LatLng): string =>
  `${lat.toFixed(7)},${lng.toFixed(7)}`;

/**
 * The half width of the widest road through each junction, by its node. A node
 * where only two ends of one road meet is none.
 */
function junctionsOf(roads: readonly Road[]): Map<string, number> {
  const arms = new Map<string, { arms: number; halfM: number }>();
  for (const { feature, widthM } of roads) {
    const last = feature.geometry.length - 1;
    feature.geometry.forEach((node, i) => {
      const key = nodeKey(node);
      const known = arms.get(key) ?? { arms: 0, halfM: 0 };
      arms.set(key, {
        arms: known.arms + (i === 0 || i === last ? 1 : 2),
        halfM: Math.max(known.halfM, widthM / 2),
      });
    });
  }
  return new Map(
    [...arms].flatMap(([key, one]) =>
      one.arms > 2 ? [[key, one.halfM] as const] : [],
    ),
  );
}

type Stretch = readonly [fromM: number, toM: number];

/** The stretches of a line of `lengthM` that no junction clears. */
export function freeStretches(
  lengthM: number,
  cleared: readonly Stretch[],
): Stretch[] {
  const free: Stretch[] = [];
  let from = 0;
  for (const [a, b] of [...cleared].sort((p, q) => p[0] - q[0])) {
    if (a > from) free.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < lengthM) free.push([from, lengthM]);
  return free;
}

/** Adds the lines; answers how many dashes and stop lines there are. */
export function addLaneLines(
  out: NearDetailBuilder,
  features: readonly OsmFeature[],
  options: LaneLinesOptions,
): { readonly dashes: number; readonly stops: number } {
  const { frame, box } = options;
  const roads: Road[] = [];
  const lights = new Map<string, string | undefined>();
  for (const feature of features) {
    if (feature.type === "node") {
      if (feature.tags["highway"] === "traffic_signals") {
        const way = feature.tags["traffic_signals:direction"];
        lights.set(nodeKey(feature.position), way);
      }
      continue;
    }
    if (feature.type !== "way" || !isRoad(feature)) continue;
    // DRIVEWAYS join a road without ending its lines.
    if (roadRank(feature.tags) < 2) continue;
    const points = dedupe(feature.geometry.map((p) => frame.toEnu(p)));
    if (points.length < 2) continue;
    roads.push({ feature, points, widthM: roadWidthM(feature.tags) });
  }
  const junctions = junctionsOf(roads);
  let [dashes, stops] = [0, 0];
  for (const road of roads) {
    const lanes = lanesOf(road.feature.tags);
    if (lanes === undefined) continue;
    if (!road.points.some((p) => isIn(box, p))) continue;
    const [ribbon] = buildRoads([road.feature], options);
    if (ribbon === undefined) continue;
    const brush = brushOf(road, roadGroundIndex([ribbon]), options);
    const marks = marksOf(road, junctions, frame);
    const stopLines = stopsOf(road, lanes, marks, lights);
    for (const { atM, from, to } of stopLines) {
      if (brush(out, [atM, atM + STOP_M], [from, to])) stops += 1;
    }
    const cleared = [
      ...marks.junctions.map(({ atM, halfM }): Stretch => [
        atM - halfM - CLEAR_M,
        atM + halfM + CLEAR_M,
      ]),
      ...stopLines.map(({ atM }): Stretch => [atM, atM + STOP_M + 1]),
    ];
    const laneM = road.widthM / lanes.count;
    for (const [from, to] of freeStretches(marks.lengthM, cleared)) {
      const count = Math.floor((to - from + GAP_M) / (DASH_M + GAP_M));
      const start = from + (to - from - count * (DASH_M + GAP_M) + GAP_M) / 2;
      for (let k = 0; k < count; k += 1) {
        const a = start + k * (DASH_M + GAP_M);
        for (let lane = 1; lane < lanes.count; lane += 1) {
          const t = road.widthM / 2 - lane * laneM;
          const across = [t - LINE_M / 2, t + LINE_M / 2] as const;
          if (brush(out, [a, a + DASH_M], across)) dashes += 1;
        }
      }
    }
  }
  return { dashes, stops };
}

const isIn = (box: EnuBox, { x, y }: EnuPoint): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** Paints a rectangle along a road: `along` and `across` it, in metres. */
type Brush = (
  out: NearDetailBuilder,
  along: Stretch,
  across: Stretch,
) => boolean;

function brushOf(
  { points }: Road,
  surface: RoadGround,
  { roadLiftM, line, rankStepM }: LaneLinesOptions,
): Brush {
  const walk = walkLine(points);
  const liftM = roadLiftM + roadMarkingLiftM(rankStepM);
  const at = (alongM: number, t: number): Point3 | undefined => {
    const { p, d } = walk.at(alongM);
    const q = { x: p.x - d.y * t, y: p.y + d.x * t };
    const h = surface.highestAt(q) ?? surface.highestAt(p);
    return h === undefined ? undefined : { ...q, h: h + liftM };
  };
  return (out, [s0, s1], [t0, t1]) => {
    const corners = [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)];
    const [first] = corners;
    if (first === undefined || corners.includes(undefined)) return false;
    out.at(first, LINES_REACH_M).face(corners as Point3[], line);
    return true;
  };
}

/** Where along a road its nodes lie, and which of them are junctions. */
interface Marks {
  readonly lengthM: number;
  readonly nodes: readonly { readonly key: string; readonly atM: number }[];
  readonly junctions: readonly {
    readonly atM: number;
    readonly halfM: number;
  }[];
}

function marksOf(
  { feature }: Road,
  junctions: ReadonlyMap<string, number>,
  frame: EnuFrame,
): Marks {
  let atM = 0;
  const nodes = feature.geometry.map((node, i) => {
    const before = feature.geometry[i - 1];
    if (before !== undefined) {
      const [a, b] = [frame.toEnu(before), frame.toEnu(node)];
      atM += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return { key: nodeKey(node), atM };
  });
  return {
    lengthM: atM,
    nodes,
    junctions: nodes.flatMap((node) => {
      const halfM = junctions.get(node.key);
      return halfM === undefined ? [] : [{ atM: node.atM, halfM }];
    }),
  };
}

/** A stop line: where it begins, and from where to where across the road. */
interface Stop {
  readonly atM: number;
  readonly from: number;
  readonly to: number;
}

/**
 * The stop lines of a one-way road. NOT OF A TWO-WAY ONE: which half of it a
 * driver keeps to hangs on the country, which the map does not say here.
 */
function stopsOf(
  { widthM }: Road,
  { count, forward }: Lanes,
  { nodes, junctions, lengthM }: Marks,
  lights: ReadonlyMap<string, string | undefined>,
): Stop[] {
  if (forward !== count) return [];
  const [from, to] = [-widthM / 2 + 0.2, widthM / 2 - 0.2];
  return nodes.flatMap(({ key, atM }) => {
    if (!lights.has(key) || lights.get(key) === "backward") return [];
    const own = junctions.find((one) => one.atM === atM);
    const setBackM = own === undefined ? 0 : own.halfM + CLEAR_M + 1;
    const at = atM - setBackM - STOP_M;
    // A LIGHT BEHIND THE JUNCTION repeats the one before it.
    const isBehind =
      own === undefined &&
      junctions.some(
        (one) => atM - one.atM > 0 && atM - one.atM < one.halfM + 4,
      );
    return at < 1 || at > lengthM - STOP_M || isBehind
      ? []
      : [{ atM: at, from, to }];
  });
}
