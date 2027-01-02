/**
 * The paint on roads: lines between lanes and between the two ways, coloured
 * cycle and bus lanes, turn arrows, and the lines where cars wait.
 *
 * ONLY WHERE THE LANES ARE KNOWN (`lane-layout.ts`). No line runs through a
 * junction or a crossing (`road-network.ts`), and each country paints as it does
 * (`road-habits.ts`).
 *
 * @see lane-lines.ts.md
 */

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { Rgb } from "./feature-colours.js";
import type { EnuBox } from "./ground-tint.js";
import {
  isPainted,
  laneLayout,
  oneWayOf,
  type Lane,
  type LaneLayout,
  type LaneWay,
} from "./lane-layout.js";
import { isInBox, type NearDetailBuilder } from "./near-details.js";
import { roadBrush, type RoadBrush, type Stretch } from "./road-brush.js";
import { roadHabitsAt, type RoadHabits } from "./road-habits.js";
import {
  freeStretches,
  roadNetwork,
  type Street,
  type StreetPlan,
} from "./road-network.js";
import {
  CROSSING_HALF_M,
  roadSigns,
  roadStops,
  type RoadSigns,
  type RoadStop,
} from "./road-stops.js";
import { roadGroundIndex } from "./road-surface.js";
import { BICYCLE, BUS, laneArrow, type RoadSymbol } from "./road-symbols.js";
import {
  buildRoads,
  roadMarkingLiftM,
  type BuildRoadsOptions,
} from "./roads.js";

/** How far lines are seen, metres: farther out they flicker. */
const LINES_REACH_M = 160;
/** Broad things are seen farther: a whole lane, a stop line. */
const LANES_REACH_M = 480;
const STOPS_REACH_M = 240;
const SYMBOLS_REACH_M = LINES_REACH_M;
/** Signs and lines lie over a coloured lane, metres. */
const OVER_LANE_M = 0.005;

/** How wide lines are, metres. */
const LINE_M = 0.14;
const BROAD_LINE_M = 0.22;
/** Between the two lines of a double one, edge to edge, metres. */
const DOUBLE_GAP_M = 0.14;
/** A stop line's depth, metres, and the blocks of a broken one. */
const STOP_M = 0.4;
const YIELD_BLOCK: Dash = [0.6, 0.4];
/** From the edge of the road to the line along it, metres. */
const EDGE_INSET_M = 0.25;
/** Before a stop line the lanes are parted by a solid line this long, metres. */
const SOLID_BEFORE_STOP_M = 18;
/** A stretch shorter than this has no lines, metres. */
const LEAST_STRETCH_M = 7;
/** Nor one shorter than this inside a junction of two carriageways, metres. */
const LEAST_BETWEEN_M = 28;
/** From a stop line back to the tip of an arrow, and on to the next, metres. */
const ARROW_BACK_M = 2.5;
const ARROWS_APART_M = 26;
/** From one bicycle or BUS to the next, metres. */
const SYMBOLS_APART_M = 64;

const YELLOW: Rgb = 0xd08a14;
const FAST_DASH: Dash = [6, 12];
const SOFT_DASH: Dash = [1, 1];

/** A dash and the gap behind it, metres. */
type Dash = readonly [lengthM: number, gapM: number];

export interface LaneLinesOptions extends BuildRoadsOptions {
  readonly box: EnuBox;
  readonly roadLiftM: number;
  /** The colour of the paint. */
  readonly line: Rgb;
}

/** What was painted, by kind. */
export interface LaneLineCounts {
  readonly dashes: number;
  readonly stops: number;
  readonly arrows: number;
  readonly lanes: number;
}

type Tally = { -readonly [K in keyof LaneLineCounts]: LaneLineCounts[K] };

/** A line along a road: where across it, how broad, solid without a dash. */
interface Line {
  readonly across: number;
  readonly widthM: number;
  readonly rgb: Rgb;
  readonly dash?: Dash | undefined;
  /** The lanes it parts go this way: before their stop it is solid. */
  readonly way?: LaneWay;
}

/** Everything about one street its paint is made from. */
interface Job {
  readonly street: Street;
  readonly plan: StreetPlan;
  readonly layout: LaneLayout | undefined;
  readonly habits: RoadHabits;
  readonly stops: readonly RoadStop[];
  /** Where its lines may lie, clear of junctions, crossings and stops. */
  readonly free: readonly Stretch[];
  readonly isCovered: (along: number, across: number) => boolean;
  readonly brush: RoadBrush;
  readonly white: Rgb;
  readonly tally: Tally;
}

/** Adds the paint of all streets; answers how much of each kind there is. */
export function addLaneLines(
  out: NearDetailBuilder,
  features: readonly OsmFeature[],
  options: LaneLinesOptions,
): LaneLineCounts {
  const { frame, box } = options;
  const network = roadNetwork(features, frame);
  const signs = roadSigns(features);
  const tally: Tally = { dashes: 0, stops: 0, arrows: 0, lanes: 0 };
  for (const street of network.streets) {
    const { feature, points, widthM } = street;
    if (!points.some((p) => isInBox(box, p))) continue;
    const habits = roadHabitsAt(feature.geometry[0]!);
    const layout = laneLayout(feature.tags, widthM, habits);
    const plan = network.planOf(street);
    const stops = isPainted({ ...feature.tags, lane_markings: "yes" })
      ? roadStops(street, plan, signs)
      : [];
    if (layout === undefined && stops.length === 0) continue;
    const brush = roadBrush(
      out,
      points,
      roadGroundIndex(buildRoads([feature], options)),
      options.roadLiftM + roadMarkingLiftM(options.rankStepM),
    );
    const isUnder = network.coverOf(street);
    const job: Job = {
      street,
      plan,
      layout,
      habits,
      stops,
      free: freeStretches(
        brush.lengthM,
        clearedOf(plan, stops, signs, habits),
      ).filter(([from, to]) => {
        const isBetween = from > 0 && to < brush.lengthM;
        return to - from >= (isBetween ? LEAST_BETWEEN_M : LEAST_STRETCH_M);
      }),
      isCovered: (along, across) =>
        isUnder !== undefined && isUnder(brush.at([along, across])),
      brush,
      white: options.line,
      tally,
    };
    paintStops(job);
    if (layout === undefined) continue;
    paintLanes(job, layout);
    for (const line of linesOf(feature.tags, widthM, layout, job)) {
      paintLine(job, line);
    }
    paintSymbols(job, layout);
  }
  return tally;
}

/** Where no line lies: junctions, crossings, and from a stop to what it is for. */
function clearedOf(
  { junctions, nodes }: StreetPlan,
  stops: readonly RoadStop[],
  signs: RoadSigns,
  { yellowCentre }: RoadHabits,
): Stretch[] {
  const halfM = CROSSING_HALF_M + 0.3;
  return [
    // A YELLOW LINE parts at every street; a white one runs past a side street.
    ...junctions.flatMap(({ from, to, isMinor }): Stretch[] =>
      isMinor && !yellowCentre ? [] : [[from, to]],
    ),
    ...nodes.flatMap(({ key, atM }): Stretch[] =>
      signs.crossings.has(key) ? [[atM - halfM, atM + halfM]] : [],
    ),
    ...stops.map(({ atM, untilM }): Stretch => [
      Math.min(atM, untilM),
      Math.max(atM, untilM),
    ]),
  ];
}

/** Whether cars are fast here: such a road has lines along its edges. */
function isFast(tags: OsmTags): boolean {
  if (/^(motorway|trunk)/.test(tags["highway"] ?? "")) return true;
  const speed = /^(\d+)( mph)?$/.exec(tags["maxspeed"] ?? "");
  if (speed === null) return false;
  return Number(speed[1]) * (speed[2] === undefined ? 1 : 1.609) >= 65;
}

/** How the lines of one road are painted. */
interface LineStyle {
  readonly white: Rgb;
  /** The colour of the line between the two ways, and whether it is double. */
  readonly centre: Rgb;
  readonly isDouble: boolean;
  readonly mayOvertake: boolean;
  readonly dash: Dash;
}

const lineAt = (
  across: number,
  rgb: Rgb,
  more: Partial<Pick<Line, "dash" | "way" | "widthM">> = {},
): Line => ({ across, rgb, widthM: LINE_M, ...more });

/** From the middle of a double line to each of its two, metres. */
const DOUBLE_OFF_M = (LINE_M + DOUBLE_GAP_M) / 2;

/** The line between two lanes that go different ways. */
function centreLines(left: Lane, right: Lane, style: LineStyle): Line[] {
  const { centre, dash } = style;
  const at = left.right;
  if (left.way === 0 || right.way === 0) {
    // A LANE TO TURN FROM BOTH WAYS: broken on its own side, solid outside.
    const inwards = left.way === 0 ? DOUBLE_OFF_M : -DOUBLE_OFF_M;
    return [
      lineAt(at + inwards, centre, { dash }),
      lineAt(at - inwards, centre),
    ];
  }
  if (style.isDouble) {
    return [
      lineAt(at + DOUBLE_OFF_M, centre),
      lineAt(at - DOUBLE_OFF_M, centre),
    ];
  }
  // Solid before either way's stop.
  return [lineAt(at, centre, style.mayOvertake ? { dash, way: 0 } : {})];
}

/** The line between two lanes, whatever they are. */
function linesBetween(
  left: Lane,
  right: Lane,
  isSplitKnown: boolean,
  style: LineStyle,
): Line[] {
  const { white, dash } = style;
  const at = left.right;
  if (left.use === "cycle" || right.use === "cycle") {
    const isSoft = left.isSoft || right.isSoft;
    return [lineAt(at, white, isSoft ? { dash: SOFT_DASH } : {})];
  }
  if (!isSplitKnown) return [lineAt(at, white, { dash })];
  if (left.way !== right.way) return centreLines(left, right, style);
  const isBusEdge = left.use !== right.use;
  return [
    lineAt(
      at,
      white,
      isBusEdge ? { widthM: BROAD_LINE_M } : { dash, way: left.way },
    ),
  ];
}

/** The lines a layout has, each where it lies across the road. */
function linesOf(
  tags: OsmTags,
  widthM: number,
  { lanes, isOneWay, isSplitKnown }: LaneLayout,
  { habits, white }: Pick<Job, "habits" | "white">,
): Line[] {
  const fast = isFast(tags);
  const cars = lanes.filter(({ use }) => use !== "cycle");
  const style: LineStyle = {
    white,
    centre: habits.yellowCentre ? YELLOW : white,
    isDouble: habits.doubleCentre || cars.length >= 4,
    mayOvertake: tags["overtaking"] !== "no",
    dash: fast ? FAST_DASH : habits.dash,
  };
  const lines = lanes
    .slice(1)
    .flatMap((right, i) => linesBetween(lanes[i]!, right, isSplitKnown, style));
  if (fast) {
    const edge = widthM / 2 - EDGE_INSET_M;
    const inner = habits.yellowCentre && isOneWay ? YELLOW : white;
    const isAgainst = lanes[0]!.way === -1;
    lines.push(
      lineAt(edge, isAgainst ? white : inner),
      lineAt(-edge, isAgainst ? inner : white),
    );
  }
  return lines;
}

/** The pieces of a stretch nothing covers, looked at every two metres. */
function openPieces(
  { isCovered }: Job,
  [from, to]: Stretch,
  across: number,
): Stretch[] {
  const count = Math.max(1, Math.ceil((to - from) / 2));
  const at = (k: number): number => from + ((to - from) * k) / count;
  const pieces: Stretch[] = [];
  let start: number | undefined;
  for (let k = 0; k <= count; k += 1) {
    if (isCovered(at(k), across)) {
      if (start !== undefined) pieces.push([start, at(k - 1)]);
      start = undefined;
    } else {
      start ??= at(k);
    }
  }
  if (start !== undefined) pieces.push([start, to]);
  return pieces;
}

/** Dashes over a stretch, as far from one end as from the other. */
function dashesOver([from, to]: Stretch, [dashM, gapM]: Dash): Stretch[] {
  const pitchM = dashM + gapM;
  const count = Math.floor((to - from + gapM) / pitchM);
  const start = from + (to - from - count * pitchM + gapM) / 2;
  return Array.from({ length: count }, (_, k): Stretch => [
    start + k * pitchM,
    start + k * pitchM + dashM,
  ]);
}

/** A stretch in two: where its dashes lie, and its solid ends before a stop. */
function partsOf(
  stops: readonly RoadStop[],
  [from, to]: Stretch,
  way: LaneWay | undefined,
): { readonly broken: Stretch; readonly solid: Stretch[] } {
  let [a, b] = [from, to];
  const solid: Stretch[] = [];
  const longM = Math.min(SOLID_BEFORE_STOP_M, (to - from) / 2);
  for (const stop of way === undefined ? [] : stops) {
    if (stop.isYield || (way !== 0 && stop.way !== way)) continue;
    if (stop.way === 1 && Math.abs(stop.atM - to) < 0.5) {
      b = to - longM;
      solid.push([b, to]);
    }
    if (stop.way === -1 && Math.abs(stop.atM - from) < 0.5) {
      a = from + longM;
      solid.push([from, a]);
    }
  }
  return { broken: [a, b], solid };
}

function paintLine(job: Job, line: Line): void {
  const { brush, free, stops, tally } = job;
  const { across, widthM, rgb, dash, way } = line;
  const sides = [across - widthM / 2, across + widthM / 2] as const;
  const paint = { rgb, reachM: LINES_REACH_M, overM: OVER_LANE_M };
  const solid = (stretch: Stretch): void => {
    for (const piece of openPieces(job, stretch, across)) {
      brush.strip(piece, sides, paint);
    }
  };
  for (const stretch of free) {
    if (dash === undefined) {
      solid(stretch);
      continue;
    }
    const parts = partsOf(stops, stretch, way);
    parts.solid.forEach(solid);
    for (const one of dashesOver(parts.broken, dash)) {
      if (one.some((along) => job.isCovered(along, across))) continue;
      tally.dashes += Number(brush.strip(one, sides, paint));
    }
  }
}

/** The coloured asphalt of cycle and bus lanes, up to the lines beside it. */
function paintLanes(job: Job, { lanes }: LaneLayout): void {
  const { brush, free, tally } = job;
  for (const { left, right, colour } of lanes) {
    if (colour === undefined) continue;
    const paint = { rgb: colour, reachM: LANES_REACH_M };
    const sides = [right + 0.05, left - 0.05] as const;
    for (const stretch of free) {
      for (const piece of openPieces(job, stretch, (left + right) / 2)) {
        tally.lanes += Number(brush.strip(piece, sides, paint));
      }
    }
  }
}

/** Where across the road the cars of one way stand. */
function sideOf(
  { layout, habits, street: { widthM } }: Job,
  way: 1 | -1,
): Stretch {
  const inset = 0.15;
  const own = layout?.lanes.filter((lane) => lane.way === way) ?? [];
  if (own.length > 0) {
    return [
      Math.min(...own.map(({ right }) => right)) + inset,
      Math.max(...own.map(({ left }) => left)) - inset,
    ];
  }
  const isLeft = habits.keepsLeft === (way === 1);
  return isLeft ? [inset, widthM / 2 - inset] : [inset - widthM / 2, -inset];
}

function paintStops(job: Job): void {
  const { stops, brush, white, tally, street, layout } = job;
  const isOneWay = oneWayOf(street.feature.tags) !== 0;
  for (const stop of stops) {
    const { way, atM, isYield } = stop;
    const half = street.widthM / 2 - 0.15;
    const [from, to] =
      layout === undefined && isOneWay ? [-half, half] : sideOf(job, way);
    const along: Stretch = [
      Math.min(atM, atM + way * STOP_M),
      Math.max(atM, atM + way * STOP_M),
    ];
    if (job.isCovered(atM, (from + to) / 2)) continue;
    const blocks = isYield ? dashesOver([from, to], YIELD_BLOCK) : [];
    const paint = { rgb: white, reachM: STOPS_REACH_M, overM: OVER_LANE_M };
    const isThere = (isYield ? blocks : [[from, to] as const])
      .map((across) => brush.strip(along, across, paint))
      .includes(true);
    tally.stops += Number(isThere);
  }
}

/** Turn arrows, bicycles and BUS on the lanes of a street. */
function paintSymbols(job: Job, { lanes }: LaneLayout): void {
  const { free, habits, tally } = job;
  for (const lane of lanes) {
    if (lane.way === 0) continue;
    const arrow = laneArrow(lane.turns);
    const sign = signOf(lane, habits);
    for (const stretch of free) {
      const long = stretch[1] - stretch[0];
      let arrowsM = 0;
      if (arrow) {
        const backs = arrowsBack(job, stretch, lane.way, arrow.lengthM);
        for (const back of backs) {
          tally.arrows += Number(paintSymbol(job, lane, stretch, arrow, back));
          arrowsM = Math.max(arrowsM, back);
        }
      }
      if (sign === undefined) continue;
      for (
        let back = long - 2;
        back > arrowsM + 2 * sign.lengthM;
        back -= SYMBOLS_APART_M
      ) {
        paintSymbol(job, lane, stretch, sign, back);
      }
    }
  }
}

function signOf(lane: Lane, { writesBus }: RoadHabits): RoadSymbol | undefined {
  const widthM = lane.left - lane.right;
  if (lane.use === "cycle") return widthM > 1.1 ? BICYCLE : undefined;
  return lane.use === "bus" && writesBus && widthM > 2.3 ? BUS : undefined;
}

/**
 * How far before the end of a stretch its arrows begin: two where it ends at a
 * junction, one in its middle where the road only goes on there.
 */
function arrowsBack(
  { plan: { junctions }, stops }: Job,
  [from, to]: Stretch,
  way: 1 | -1,
  lengthM: number,
): number[] {
  const end = way === 1 ? to : from;
  const long = to - from;
  const isAtJunction =
    stops.some((stop) => stop.way === way && Math.abs(stop.atM - end) < 0.5) ||
    junctions.some(({ from: a, to: b }) => end > a - 8 && end < b + 8);
  if (!isAtJunction) return long > 5 * lengthM ? [(long + lengthM) / 2] : [];
  const first = ARROW_BACK_M + lengthM;
  return [first, first + ARROWS_APART_M].filter((back) => back < long - 1);
}

/** Paints a sign that begins `back` metres before the end of a stretch. */
function paintSymbol(
  job: Job,
  lane: Lane,
  [from, to]: Stretch,
  { shapes, lengthM }: RoadSymbol,
  back: number,
): boolean {
  const { brush, white } = job;
  const way = lane.way;
  const start = way === 1 ? to - back : from + back;
  const middle = (lane.left + lane.right) / 2;
  if (job.isCovered(start, middle)) return false;
  if (job.isCovered(start + way * lengthM, middle)) return false;
  const paint = { rgb: white, reachM: SYMBOLS_REACH_M, overM: OVER_LANE_M };
  return shapes
    .map((shape) =>
      brush.shape(
        shape.map(([s, t]) => [start + way * s, middle + way * t] as const),
        paint,
      ),
    )
    .includes(true);
}
