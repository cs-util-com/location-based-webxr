/**
 * The lanes of a city as a network: every lane a line on the drawn road, with
 * the lanes that go on from its end, and where its cars have to stop.
 *
 * HEIGHTS COME FROM THE DRAWN ROAD (`road-surface.ts`), never from the ground
 * under it: a road is a straight chord between its points, so on a slope the
 * ground lies well over or under it, and cars would sink into their street.
 *
 * @see traffic-network.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import type { EnuPoint } from "./enu.js";
import type { EnuBox } from "./ground-tint.js";
import { isInBox } from "./near-details.js";
import { roadGroundIndex, type RoadGround } from "./road-surface.js";
import {
  buildRoads,
  dedupe,
  isRoad,
  roadWidthM,
  type BuildRoadsOptions,
  type RoadRibbon,
} from "./roads.js";
import { mixedBits } from "./stable-jitter.js";
import { walkLine } from "./stair-steps.js";
import {
  isDriven,
  streetLayout,
  wayDirection,
  type StreetLayout,
} from "./street-layout.js";

/** East, up, minus north and the slope across to the right, per lane point. */
export const LANE_POINT_FIELDS = 4;

/** What a lane's numbers mean, by their place. */
export const LANE = {
  firstPoint: 0,
  points: 1,
  lengthM: 2,
  speed: 3,
  perKm: 4,
  startNode: 5,
  endNode: 6,
  /** What a car does at its end: one of `LANE_END`. */
  end: 7,
  /** 0 for cars, 1 for bicycles. */
  isCycle: 8,
  firstLink: 9,
  links: 10,
  seed: 11,
} as const;
export const LANE_FIELDS = 12;

/** What holds a car at the end of a lane. */
export const LANE_END = {
  /** The street goes on, or ends. */
  open: 0,
  /** A junction without lights: one after the other. */
  yield: 1,
  /** Lights: green in the first or in the second half of their round. */
  lightA: 2,
  lightB: 3,
} as const;

/** The heights a turn gets between its ends. */
const TURN_HEIGHTS = 5;
/**
 * A lane to go on with, how many take it, and the height of the drawn road at
 * equal parts of the turn (`turnAt`) between both.
 */
export const LINK_FIELDS = 2 + TURN_HEIGHTS;
/** East, up, minus north, and the number of its junction or -1. */
export const NODE_FIELDS = 4;
/** The lane, metres along it, 1 where it has lights, and the crossing's number. */
export const STOP_FIELDS = 4;

/** Plain buffers: this crosses a worker boundary. */
export interface TrafficNetwork {
  readonly points: Float32Array;
  readonly lanes: Float32Array;
  readonly links: Float32Array;
  readonly nodes: Float32Array;
  readonly stops: Float32Array;
}

export interface TrafficNetworkOptions extends BuildRoadsOptions {
  readonly box: EnuBox;
  /** Metres the page draws its roads over the ground. */
  readonly roadLiftM: number;
  /** Whether traffic keeps left. */
  readonly left: boolean;
  /** Cyclists on a kilometre of a cycle lane. */
  readonly cyclistsPerKm: number;
}

/** The farthest two points of a lane lie apart, metres. */
const STEP_M = 6;
/** Half the track of a car: the slope is taken between its wheels, metres. */
const WHEEL_M = 0.75;
/** Cars wait this far before the edge of the road they cross, metres. */
const SET_BACK_M = 3;
/** This near a junction its other roads may lie over a lane, metres. */
const JUNCTION_NEAR_M = 45;
/** A crossing this near a junction is part of it, metres. */
const CROSSING_NEAR_M = 17;
/** A light this far before a junction is for it, metres. */
const LIGHT_NEAR_M = 30;
/** How far beside the line of a cycle path its riders keep, metres. */
const CYCLE_SIDE_M = 0.65;
const CYCLE_SPEED = 4.6;

/**
 * The place at part `t` of the turn from one lane to the next, from the end and
 * direction of the one to the start and direction of the other.
 */
export function turnAt(
  from: EnuPoint,
  fromD: EnuPoint,
  to: EnuPoint,
  toD: EnuPoint,
  t: number,
): EnuPoint {
  const reach = 0.38 * Math.hypot(to.x - from.x, to.y - from.y);
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  const axis = (k: "x" | "y"): number =>
    a * from[k] +
    b * (from[k] + fromD[k] * reach) +
    c * (to[k] - toD[k] * reach) +
    d * to[k];
  return { x: axis("x"), y: axis("y") };
}

type Way = OsmFeature & { readonly type: "way" };

/** A street or cycle path, and its height. */
export interface TrafficRoad {
  readonly way: Way;
  readonly points: readonly EnuPoint[];
  readonly widthM: number;
  /** Undefined for a path of bicycles alone. */
  readonly layout: StreetLayout | undefined;
  /** The height of the drawn road at a point, or undefined beside it. */
  readonly heightAt: (p: EnuPoint) => number | undefined;
}

const isCyclePath = (tags: OsmTags): boolean =>
  tags["highway"] === "cycleway" && tags["access"] !== "no";

const nodeKey = ({ lat, lng }: LatLng): string =>
  `${lat.toFixed(7)},${lng.toFixed(7)}`;

const lineOf = (way: Way, { frame }: BuildRoadsOptions): EnuPoint[] =>
  dedupe(way.geometry.map((p) => frame.toEnu(p)));

/** The roads with traffic in the box, each once. */
export function trafficRoads(
  features: readonly OsmFeature[],
  options: Omit<TrafficNetworkOptions, "cyclistsPerKm">,
): TrafficRoad[] {
  const ways = features.filter(
    (feature): feature is Way =>
      feature.type === "way" &&
      isRoad(feature) &&
      (isDriven(feature.tags) || isCyclePath(feature.tags)) &&
      feature.geometry.some((p) =>
        isInBox(options.box, options.frame.toEnu(p)),
      ),
  );
  const ribbons = new Map(
    buildRoads(ways, options).map((ribbon) => [ribbon.feature, ribbon]),
  );
  return ways.flatMap((way) => {
    const points = lineOf(way, options);
    const ribbon = ribbons.get(featureKey(way));
    if (points.length < 2 || ribbon === undefined) return [];
    return [
      {
        way,
        points,
        widthM: roadWidthM(way.tags),
        layout: streetLayout(way.tags, options.left),
        heightAt: heightOn(ribbon, options.roadLiftM),
      },
    ];
  });
}

/** The height of one ribbon as it is drawn; indexed when first asked. */
function heightOn(
  ribbon: RoadRibbon,
  roadLiftM: number,
): TrafficRoad["heightAt"] {
  let index: RoadGround | undefined;
  return (p) => {
    index ??= roadGroundIndex([ribbon]);
    const height = index.highestAt(p);
    return height === undefined ? undefined : height + ribbon.liftM + roadLiftM;
  };
}

/** A stretch of road between two nodes where roads meet or end. */
interface Edge {
  readonly road: TrafficRoad;
  readonly from: number;
  readonly to: number;
  /** Metres along the road where it begins and ends. */
  readonly s0: number;
  readonly s1: number;
  /** Metres along the road of crossings: `lights` or a zebra. */
  readonly crossings: readonly {
    readonly atM: number;
    readonly lights: boolean;
    readonly number: number;
  }[];
}

interface Crossing {
  readonly lights: boolean;
  readonly number: number;
}

interface Node {
  readonly p: EnuPoint;
  readonly arms: number;
  /** Whether roads meet here, or so near that it is part of a junction. */
  isJunction: boolean;
  halfM: number;
  /** Which way its roads leave. */
  readonly leaving: EnuPoint[];
  hasLight: boolean;
  /** The junction it belongs to, as the number of one of its nodes. */
  root: number;
}

const isZebra = (tags: OsmTags): boolean =>
  ["zebra", "marked", "uncontrolled"].includes(tags["crossing"] ?? "") ||
  tags["crossing_ref"] === "zebra" ||
  !["no", "surface", undefined].includes(tags["crossing:markings"]);

const hasLights = (tags: OsmTags): boolean =>
  tags["highway"] === "traffic_signals" ||
  (tags["highway"] === "crossing" &&
    (tags["crossing"] === "traffic_signals" ||
      tags["crossing:signals"] === "yes"));

/** The network of the roads; the same bytes for the same roads. */
export function buildTrafficNetwork(
  features: readonly OsmFeature[],
  roads: readonly TrafficRoad[],
  options: TrafficNetworkOptions,
): TrafficNetwork {
  const crossings = new Map<string, Crossing>();
  for (const feature of features) {
    if (feature.type !== "node") continue;
    const lights = hasLights(feature.tags);
    if (
      lights ||
      (feature.tags["highway"] === "crossing" && isZebra(feature.tags))
    )
      crossings.set(nodeKey(feature.position), {
        lights,
        number: crossings.size,
      });
  }
  const { nodes, edges } = edgesOf(roads, crossings, options);
  joinJunctions(nodes, edges);
  const builder = new LaneBuilder(nodes, edges, options);
  for (const edge of edges) builder.addLanes(edge);
  return builder.build(signalledJunctions(nodes, edges));
}

/** Cuts the roads where they meet. */
function edgesOf(
  roads: readonly TrafficRoad[],
  crossings: ReadonlyMap<string, Crossing>,
  { frame }: TrafficNetworkOptions,
): { nodes: Node[]; edges: Edge[] } {
  const arms = new Map<string, number>();
  const ends = new Set<string>();
  for (const { way } of roads) {
    const last = way.geometry.length - 1;
    way.geometry.forEach((node, i) => {
      const key = nodeKey(node);
      const isEnd = i === 0 || i === last;
      if (isEnd) ends.add(key);
      arms.set(key, (arms.get(key) ?? 0) + (isEnd ? 1 : 2));
    });
  }
  const nodes: Node[] = [];
  const numbers = new Map<string, number>();
  const nodeAt = (place: LatLng, halfM: number): number => {
    const key = nodeKey(place);
    let number = numbers.get(key);
    if (number === undefined) {
      number = nodes.length;
      numbers.set(key, number);
      nodes.push({
        p: frame.toEnu(place),
        arms: arms.get(key)!,
        isJunction: arms.get(key)! > 2,
        halfM: 0,
        leaving: [],
        hasLight: crossings.get(key)?.lights === true,
        root: number,
      });
    }
    nodes[number]!.halfM = Math.max(nodes[number]!.halfM, halfM);
    return number;
  };
  const edges: Edge[] = [];
  for (const road of roads) {
    const { geometry } = road.way;
    let atM = 0;
    let start = { node: nodeAt(geometry[0]!, road.widthM / 2), atM: 0 };
    let between: (Crossing & { atM: number })[] = [];
    for (let i = 1; i < geometry.length; i += 1) {
      const [a, b] = [frame.toEnu(geometry[i - 1]!), frame.toEnu(geometry[i]!)];
      atM += Math.hypot(b.x - a.x, b.y - a.y);
      const key = nodeKey(geometry[i]!);
      const isCut = ends.has(key) || arms.get(key)! > 2;
      if (!isCut) {
        const crossing = crossings.get(key);
        if (crossing !== undefined) between.push({ atM, ...crossing });
        continue;
      }
      const to = nodeAt(geometry[i]!, road.widthM / 2);
      if (atM - start.atM > 0.3) {
        const walk = walkLine(road.points);
        const [out, back] = [walk.at(start.atM + 1).d, walk.at(atM - 1).d];
        nodes[start.node]!.leaving.push(out);
        nodes[to]!.leaving.push({ x: -back.x, y: -back.y });
        edges.push({
          road,
          from: start.node,
          to,
          s0: start.atM,
          s1: atM,
          crossings: between,
        });
      }
      start = { node: to, atM };
      between = [];
    }
  }
  return { nodes, edges };
}

/** Nodes so near that no car fits between them are one junction. */
function joinJunctions(nodes: Node[], edges: readonly Edge[]): void {
  const rootOf = (i: number): number => {
    let at = i;
    while (nodes[at]!.root !== at) at = nodes[at]!.root;
    return at;
  };
  for (const { from, to, s0, s1 } of edges) {
    const [a, b] = [nodes[from]!, nodes[to]!];
    if (a.arms < 2 || b.arms < 2 || (a.arms < 3 && b.arms < 3)) continue;
    // A WAY THAT ENDS just before a junction has room for no car to wait.
    const room = a.arms > 2 && b.arms > 2 ? 12 : 5;
    if (s1 - s0 > a.halfM + b.halfM + room) continue;
    a.isJunction = true;
    b.isJunction = true;
    const [p, q] = [rootOf(from), rootOf(to)];
    nodes[Math.max(p, q)]!.root = Math.min(p, q);
  }
  nodes.forEach((node, i) => (node.root = rootOf(i)));
}

/** The junctions with lights on them or shortly before them. */
function litJunctions(
  nodes: readonly Node[],
  edges: readonly Edge[],
): ReadonlySet<number> {
  const lit = new Set(
    nodes
      .filter(({ hasLight, isJunction }) => hasLight && isJunction)
      .map((n) => n.root),
  );
  for (const { from, to, s0, s1, crossings } of edges) {
    for (const { atM } of crossings.filter(({ lights }) => lights)) {
      for (const [node, away] of [
        [nodes[from]!, atM - s0],
        [nodes[to]!, s1 - atM],
      ] as const) {
        if (node.isJunction && away < LIGHT_NEAR_M) lit.add(node.root);
      }
    }
  }
  return lit;
}

/** The junctions with lights, each with the direction of its main road. */
function signalledJunctions(
  nodes: readonly Node[],
  edges: readonly Edge[],
): ReadonlyMap<number, EnuPoint> {
  const lit = litJunctions(nodes, edges);
  const axes = new Map<
    number,
    { readonly d: EnuPoint; readonly rank: number }
  >();
  for (const { road, from, to, s0, s1 } of edges) {
    const rank = (road.layout?.perKm ?? 0) * road.widthM;
    const walk = walkLine(road.points);
    for (const [node, atM] of [
      [nodes[from]!, s0 + 1],
      [nodes[to]!, s1 - 1],
    ] as const) {
      if (!lit.has(node.root) || rank <= (axes.get(node.root)?.rank ?? 0))
        continue;
      axes.set(node.root, { d: walk.at(atM).d, rank });
    }
  }
  return new Map([...axes].map(([root, { d }]) => [root, d]));
}

/** Two ways that meet at an angle need room for the turn, metres. */
function bendRoomM({ leaving: [a, b], halfM }: Node): number {
  if (a === undefined || b === undefined) return 1.5;
  const bend =
    Math.PI - Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)));
  return 1.5 + Math.min(9, (halfM + 2) * Math.tan(Math.min(1.3, bend / 2)));
}

/** A lane before it is written down. */
interface Built {
  readonly numbers: number[];
  readonly edge: Edge;
  readonly startNode: number;
  readonly endNode: number;
  readonly startD: EnuPoint;
  readonly endD: EnuPoint;
  readonly isCycle: boolean;
  /** From the middle of the road, and of how many. */
  readonly index: number;
  readonly of: number;
  readonly perKm: number;
}

/** Collects the lanes of all edges. */
class LaneBuilder {
  private readonly points: number[] = [];
  private readonly stops: number[] = [];
  private readonly lanes: Built[] = [];

  private readonly nodes: readonly Node[];
  private readonly options: TrafficNetworkOptions;

  /** The roads of each junction, by its number. */
  private readonly meeting = new Map<number, TrafficRoad[]>();

  constructor(
    nodes: readonly Node[],
    edges: readonly Edge[],
    options: TrafficNetworkOptions,
  ) {
    this.nodes = nodes;
    this.options = options;
    for (const { road, from, to } of edges) {
      for (const at of [from, to]) {
        const { root } = nodes[at]!;
        const known = this.meeting.get(root);
        if (known === undefined) this.meeting.set(root, [road]);
        else if (!known.includes(road)) known.push(road);
      }
    }
  }

  addLanes(edge: Edge): void {
    const { road } = edge;
    const { layout, way, widthM } = road;
    const sign = this.options.left ? -1 : 1;
    const add = (
      rightM: number,
      forward: boolean,
      of: { index: number; of: number; speed: number; perKm: number },
      isCycle: boolean,
    ) => this.addLane(edge, rightM, forward, of, isCycle);
    const cyclists = {
      index: 0,
      of: 1,
      speed: CYCLE_SPEED,
      perKm: this.options.cyclistsPerKm,
    };
    if (layout === undefined) {
      const direction = wayDirection(way.tags);
      const side = Math.min(CYCLE_SIDE_M, widthM / 4);
      if (direction !== -1)
        add(direction === 0 ? sign * side : 0, true, cyclists, true);
      if (direction !== 1)
        add(direction === 0 ? -sign * side : 0, false, cyclists, true);
      return;
    }
    const { lanes, speed, perKm } = layout;
    for (const lane of lanes) {
      const { index, of } = lane;
      add(lane.rightM, lane.forward, { index, of, speed, perKm }, false);
    }
    for (const { rightM, forward } of cycleLanes(
      way.tags,
      layout,
      this.options.left,
    )) {
      add(rightM, forward, cyclists, true);
    }
  }

  /** One lane of an edge, from where it is clear of the junctions. */
  private addLane(
    edge: Edge,
    rightM: number,
    forward: boolean,
    of: { index: number; of: number; speed: number; perKm: number },
    isCycle: boolean,
  ): void {
    const { road, s0 } = edge;
    const walk = walkLine(road.points);
    const [from, to] = this.clearPart(edge, forward);
    const first = this.points.length / LANE_POINT_FIELDS;
    const lengthM = this.addPoints(edge, rightM, forward, [from, to]);
    const count = this.points.length / LANE_POINT_FIELDS - first;
    if (count < 2 || !(lengthM > 0.2)) {
      this.points.length = first * LANE_POINT_FIELDS;
      return;
    }
    const turned = (atM: number): EnuPoint => {
      const { d } = walk.at(atM);
      return forward ? d : { x: -d.x, y: -d.y };
    };
    const [startNode, endNode] = forward
      ? [edge.from, edge.to]
      : [edge.to, edge.from];
    const number = this.lanes.length;
    const seed = Math.floor(
      mixedBits(
        (road.way.id % 4_294_967_291) ^ Math.round(s0 * 7 + rightM * 31),
      ) * 1_000_003,
    );
    this.lanes.push({
      numbers: [
        first,
        count,
        lengthM,
        of.speed,
        of.perKm,
        startNode,
        endNode,
        0,
        Number(isCycle),
        0,
        0,
        seed,
      ],
      edge,
      startNode,
      endNode,
      startD: turned(forward ? from : to),
      endD: turned(forward ? to : from),
      isCycle,
      index: of.index,
      of: of.of,
      perKm: of.perKm,
    });
    if (this.isInside(edge)) return;
    this.addStops(edge, number, lengthM, (atM) =>
      forward ? atM - from : to - atM,
    );
  }

  /** Where the crossings of an edge hold the cars of a lane. */
  private addStops(
    edge: Edge,
    number: number,
    lengthM: number,
    alongLane: (atM: number) => number,
  ): void {
    for (const { atM, lights, number: crossing } of edge.crossings) {
      const along = alongLane(atM) - SET_BACK_M;
      if (along > 3 && along < lengthM - 3) {
        this.stops.push(number, along, Number(lights), crossing);
      }
    }
  }

  /** The metres of an edge a lane runs over, clear of both its nodes. */
  private clearPart(edge: Edge, forward: boolean): readonly [number, number] {
    const { s0, s1 } = edge;
    let a = this.clearOf(edge, edge.from, forward ? "leave" : "arrive");
    let b = this.clearOf(edge, edge.to, forward ? "arrive" : "leave");
    const room = s1 - s0 - 0.6;
    if (a + b > room) [a, b] = [(a * room) / (a + b), (b * room) / (a + b)];
    return [s0 + Math.max(0, a), s1 - Math.max(0, b)];
  }

  /** Writes the points of a lane on the drawn road and measures it. */
  private addPoints(
    edge: Edge,
    rightM: number,
    forward: boolean,
    [from, to]: readonly [number, number],
  ): number {
    const { road, s0, s1 } = edge;
    const walk = walkLine(road.points);
    const marks = lineMarks(road, from, to);
    if (!forward) marks.reverse();
    const nearAt = (atM: number): number | undefined => {
      if (atM - s0 < JUNCTION_NEAR_M) return edge.from;
      return s1 - atM < JUNCTION_NEAR_M ? edge.to : undefined;
    };
    // WHO DRIVES HERE has the kerb on the right, or else the middle.
    const isOuter = rightM > 0 === forward;
    let lengthM = 0;
    let before: EnuPoint | undefined;
    for (const atM of marks) {
      const q = placeBeside(walk, atM, rightM);
      const middle = walk.at(atM).p;
      const place = this.heightOf(road, q, middle, isOuter, nearAt(atM));
      if (place === undefined) continue;
      if (before) lengthM += Math.hypot(q.x - before.x, q.y - before.y);
      before = q;
      this.points.push(q.x, place.up, -q.y, place.slope);
    }
    return lengthM;
  }

  /** Whether an edge lies between two nodes of one junction. */
  private isInside({ from, to }: Edge): boolean {
    const [a, b] = [this.nodes[from]!, this.nodes[to]!];
    return a.isJunction && b.isJunction && a.root === b.root;
  }

  /** How far before or behind a node a lane keeps clear of it, metres. */
  private clearOf(edge: Edge, at: number, way: "arrive" | "leave"): number {
    const node = this.nodes[at]!;
    if (!node.isJunction) return node.arms === 2 ? bendRoomM(node) : 0;
    const clear = node.halfM + (way === "arrive" ? SET_BACK_M : 1);
    if (this.isInside(edge) || way === "leave") return clear;
    const isEnd = at === edge.to;
    const crossings = edge.crossings.map(({ atM }) =>
      isEnd ? edge.s1 - atM : atM - edge.s0,
    );
    // BEFORE THE ZEBRA at the corner, not on it.
    return Math.max(
      clear,
      ...crossings
        .filter((m) => m < CROSSING_NEAR_M)
        .map((m) => m + SET_BACK_M),
    );
  }

  /** The drawn road under a point of a lane, and its slope to the right. */
  private heightOf(
    { heightAt }: TrafficRoad,
    q: EnuPoint,
    middle: EnuPoint,
    isOuter: boolean,
    near: number | undefined,
  ): { up: number; slope: number } | undefined {
    // WHERE ROADS MEET the higher one is seen, and driven on.
    const topAt = (p: EnuPoint): number | undefined => {
      const own = heightAt(p);
      const over = near === undefined ? undefined : this.highestAt(near, p);
      return own === undefined || (over !== undefined && over > own)
        ? over
        : own;
    };
    const up = topAt(q) ?? topAt(middle);
    if (up === undefined) return undefined;
    // TOWARDS THE MIDDLE, where the road surely is.
    const away = Math.hypot(middle.x - q.x, middle.y - q.y);
    if (away < 0.2) return { up, slope: 0 };
    const part = Math.min(1, (2 * WHEEL_M) / away);
    const inner = topAt({
      x: q.x + (middle.x - q.x) * part,
      y: q.y + (middle.y - q.y) * part,
    });
    if (inner === undefined) return { up, slope: 0 };
    const outwards = (up - inner) / (part * away);
    return { up, slope: isOuter ? outwards : -outwards };
  }

  build(lit: ReadonlyMap<number, EnuPoint>): TrafficNetwork {
    const { nodes, lanes } = this;
    const starting = new Map<number, number[]>();
    lanes.forEach(({ startNode }, i) => {
      const list = starting.get(startNode);
      if (list) list.push(i);
      else starting.set(startNode, [i]);
    });
    const links: number[] = [];
    const out = new Float32Array(lanes.length * LANE_FIELDS);
    lanes.forEach((lane, i) => {
      const next = linksOf(
        lane,
        starting.get(lane.endNode) ?? [],
        lanes,
        this.options.left,
      );
      lane.numbers[LANE.end] = this.endOf(lane, lit);
      lane.numbers[LANE.firstLink] = links.length / LINK_FIELDS;
      lane.numbers[LANE.links] = next.length;
      for (const [to, weight] of next) {
        links.push(to, weight, ...this.turnHeights(lane, lanes[to]!));
      }
      out.set(lane.numbers, i * LANE_FIELDS);
    });
    return {
      points: Float32Array.from(this.points),
      lanes: out,
      links: Float32Array.from(links),
      nodes: Float32Array.from(
        nodes.flatMap(({ p, isJunction, root }, i) => [
          p.x,
          this.highestAt(i, p) ?? 0,
          -p.y,
          isJunction ? root : -1,
        ]),
      ),
      stops: Float32Array.from(this.stops),
    };
  }

  /** An end of a lane, and its height. */
  private endPoint(
    lane: Built,
    at: "first" | "last",
  ): EnuPoint & { up: number } {
    const first = lane.numbers[LANE.firstPoint]!;
    const count = lane.numbers[LANE.points]!;
    const i = (at === "first" ? first : first + count - 1) * LANE_POINT_FIELDS;
    return {
      x: this.points[i]!,
      y: -this.points[i + 2]!,
      up: this.points[i + 1]!,
    };
  }

  /** The highest of the roads drawn at a junction, along a turn over it. */
  private turnHeights(from: Built, to: Built): number[] {
    const a = this.endPoint(from, "last");
    const b = this.endPoint(to, "first");
    return Array.from({ length: TURN_HEIGHTS }, (_, i) => {
      const t = (i + 1) / (TURN_HEIGHTS + 1);
      const p = turnAt(a, from.endD, b, to.startD, t);
      // A CORNER CUT beside every road is as high as the turn's ends.
      return this.highestAt(from.endNode, p) ?? a.up + (b.up - a.up) * t;
    });
  }

  /** The roads of the junction a node belongs to. */
  private roadsAt(node: number): readonly TrafficRoad[] {
    return this.meeting.get(this.nodes[node]!.root) ?? [];
  }

  /** The highest drawn road at a point, of those of a node's junction. */
  private highestAt(node: number, p: EnuPoint): number | undefined {
    let highest: number | undefined;
    for (const { heightAt } of this.roadsAt(node)) {
      const up = heightAt(p);
      if (up !== undefined && !(up <= (highest ?? -Infinity))) highest = up;
    }
    return highest;
  }

  private endOf(lane: Built, lit: ReadonlyMap<number, EnuPoint>): number {
    const node = this.nodes[lane.endNode]!;
    if (!node.isJunction || this.isInside(lane.edge)) return LANE_END.open;
    const axis = lit.get(node.root);
    if (axis === undefined) return LANE_END.yield;
    const along = Math.abs(axis.x * lane.endD.x + axis.y * lane.endD.y);
    return along > Math.SQRT1_2 ? LANE_END.lightA : LANE_END.lightB;
  }
}

/** The lanes for bicycles the map names beside those of the cars. */
function cycleLanes(
  tags: OsmTags,
  { widthM, lanes, parking }: StreetLayout,
  left: boolean,
): { rightM: number; forward: boolean }[] {
  return (["left", "right"] as const).flatMap((side) => {
    const said =
      tags[`cycleway:${side}`] ?? tags["cycleway:both"] ?? tags["cycleway"];
    if (said !== "lane" && said !== "track") return [];
    const sign = side === "right" ? 1 : -1;
    if (parking.some(({ rightM }) => Math.sign(rightM) === sign)) return [];
    const forward =
      (side === "right") !== left || lanes.every((l) => l.forward);
    if (!lanes.some((lane) => lane.forward === forward)) return [];
    // ON THE EDGE of the carriageway: the cars beside keep to their lane.
    return [{ rightM: sign * (widthM / 2 + 0.1), forward }];
  });
}

/** Metres along a road where a lane gets a point: its bends, and between. */
function lineMarks(
  { points }: TrafficRoad,
  from: number,
  to: number,
): number[] {
  const marks = [from];
  const upTo = (end: number): void => {
    const start = marks.at(-1)!;
    const count = Math.ceil((end - start) / STEP_M);
    for (let k = 1; k <= count; k += 1) {
      marks.push(start + ((end - start) * k) / count);
    }
  };
  let atM = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!];
    atM += Math.hypot(b.x - a.x, b.y - a.y);
    if (atM > from + 0.5 && atM < to - 0.5) upTo(atM);
  }
  upTo(to);
  return marks;
}

/** The place `rightM` beside a line, on the bisector where it bends. */
function placeBeside(
  walk: ReturnType<typeof walkLine>,
  atM: number,
  rightM: number,
): EnuPoint {
  const { p } = walk.at(atM);
  const reach = Math.min(1, walk.lengthM / 4);
  const [a, b] = [walk.at(atM - reach).d, walk.at(atM + reach).d];
  const sum = Math.hypot(a.x + b.x, a.y + b.y);
  const d = sum < 0.2 ? b : { x: (a.x + b.x) / sum, y: (a.y + b.y) / sum };
  return { x: p.x + d.y * rightM, y: p.y - d.x * rightM };
}

/** The angle from one direction to another, to the right, radians. */
const turnRight = (a: EnuPoint, b: EnuPoint): number =>
  -Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);

const STRAIGHT = 0.62;
/** Sharper than this nobody turns, unless there is no other way. */
const SHARPEST = 2.5;

/** Where a lane goes on, and how many go there. */
function linksOf(
  lane: Built,
  starting: readonly number[],
  lanes: readonly Built[],
  left: boolean,
): [number, number][] {
  const outs = starting.flatMap((number) => {
    const to = lanes[number]!;
    if (to.edge === lane.edge || to.isCycle !== lane.isCycle) return [];
    return [{ number, to, turn: turnRight(lane.endD, to.startD) }];
  });
  const usual = outs.filter(({ turn }) => Math.abs(turn) < SHARPEST);
  const all = usual.length > 0 ? usual : outs;
  // THE KERB LANE turns to the kerb, the one in the middle across the road.
  const isOutward = (turn: number): boolean => turn > 0 !== left;
  const fits = ({ to, turn }: (typeof outs)[number]): boolean => {
    if (Math.abs(turn) < STRAIGHT) {
      const isLast = lane.index === lane.of - 1;
      return (
        to.index === Math.min(lane.index, to.of - 1) ||
        // A road that gets wider fills its new lanes.
        (isLast && to.index > lane.index)
      );
    }
    return isOutward(turn)
      ? lane.index === lane.of - 1 && to.index === to.of - 1
      : lane.index === 0 && to.index === 0;
  };
  const fitting = all.filter(fits);
  return (fitting.length > 0 ? fitting : all).map(({ number, to, turn }) => [
    number,
    (Math.abs(turn) < STRAIGHT ? 1 : 0.3) * (0.5 + to.perKm * to.of),
  ]);
}
