/**
 * The streets as their paint needs them: where a junction begins and ends on
 * each of them, where people cross, and where another street covers them.
 *
 * A JUNCTION IS AS LONG AS THE STREETS THAT CROSS ARE WIDE, by the angle they
 * come in at. A street that only goes on under another number makes none, and
 * a side street of a lower class does not stop the lines of the street it joins.
 *
 * @see road-network.ts.md
 */

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { Stretch } from "./road-brush.js";
import { dedupe, isRoad, roadRank, roadWidthM } from "./roads.js";

/** A street that carries cars. */
export interface Street {
  readonly feature: OsmFeature & { type: "way" };
  readonly points: readonly EnuPoint[];
  readonly widthM: number;
  /** Who keeps its paint where two overlap: the higher one. */
  readonly order: number;
  /** Bridges and tunnels: streets of another level never cover it. */
  readonly level: number;
}

/** A junction on a street, from where to where it takes the street's lines. */
export interface Junction {
  readonly atM: number;
  readonly from: number;
  readonly to: number;
  /** The lines of this street run on: only smaller streets join it here. */
  readonly isMinor: boolean;
  /** On a roundabout's ring, as one of the streets that lead to it. */
  readonly isRing: boolean;
}

export interface StreetNode {
  readonly key: string;
  readonly atM: number;
}

export interface StreetPlan {
  readonly lengthM: number;
  readonly nodes: readonly StreetNode[];
  /** In the order they come. */
  readonly junctions: readonly Junction[];
}

export interface RoadNetwork {
  readonly streets: readonly Street[];
  planOf(street: Street): StreetPlan;
  /** Tells for a point whether a street that matters more covers it. */
  coverOf(street: Street): ((p: EnuPoint) => boolean) | undefined;
}

export const nodeKey = ({ lat, lng }: LatLng): string =>
  `${lat.toFixed(7)},${lng.toFixed(7)}`;

/** The classes by weight; a slip road is half a step under its road. */
const ORDER: ReadonlyMap<string, number> = new Map([
  ["motorway", 6],
  ["trunk", 5],
  ["primary", 4],
  ["secondary", 3],
  ["tertiary", 2],
]);

function orderOf(tags: OsmTags): number {
  const highway = tags["highway"] ?? "";
  const main = highway.replace(/_link$/, "");
  return (ORDER.get(main) ?? 1) - (main === highway ? 0 : 0.5);
}

function levelOf(tags: OsmTags): number {
  const layer = Number.parseInt(tags["layer"] ?? "", 10);
  if (Number.isFinite(layer)) return layer;
  return (tags["bridge"] ?? "no") === "no" ? 0 : 1;
}

/** Two streets closer to one line than this go on as one (the cosine, 35 deg). */
const ONE_LINE = 0.82;
/** A street that joins flatter than this is measured as if at it (the sine). */
const FLATTEST = 0.4;
/** Paint ends this far before the street that crosses, metres. */
const CLEAR_M = 1;
/** The side of a cell of the index, metres. */
const CELL_M = 32;

/** A street as it leaves a junction. */
interface Arm {
  readonly street: Street;
  /** Away from the junction, a unit vector. */
  readonly d: EnuPoint;
}

interface Segment {
  readonly street: Street;
  readonly a: EnuPoint;
  readonly d: EnuPoint;
  readonly length: number;
}

/** The streets, without DRIVEWAYS: those join a road without ending its lines. */
function streetsOf(features: readonly OsmFeature[], frame: EnuFrame): Street[] {
  return features.flatMap((feature) => {
    if (feature.type !== "way" || !isRoad(feature)) return [];
    if (roadRank(feature.tags) < 2) return [];
    const points = dedupe(feature.geometry.map((p) => frame.toEnu(p)));
    if (points.length < 2) return [];
    const { tags } = feature;
    return [
      {
        feature,
        points,
        widthM: roadWidthM(tags),
        order: orderOf(tags),
        level: levelOf(tags),
      },
    ];
  });
}

const unitTo = (a: EnuPoint, b: EnuPoint): EnuPoint | undefined => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length < 1e-6
    ? undefined
    : { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};

/** The arms at every node more than one street touches. */
function armsOf(
  streets: readonly Street[],
  frame: EnuFrame,
): ReadonlyMap<string, readonly Arm[]> {
  const arms = new Map<string, Arm[]>();
  for (const street of streets) {
    const { geometry } = street.feature;
    const points = geometry.map((p) => frame.toEnu(p));
    geometry.forEach((node, i) => {
      const key = nodeKey(node);
      const list = arms.get(key) ?? [];
      for (const next of [points[i - 1], points[i + 1]]) {
        const d = next && unitTo(points[i]!, next);
        if (d) list.push({ street, d });
      }
      arms.set(key, list);
    });
  }
  return arms;
}

const isRingWay = ({ feature: { tags } }: Street): boolean =>
  ["roundabout", "circular"].includes(tags["junction"] ?? "");

/** The way a street runs through one of its nodes: FORWARD, as it is drawn. */
function headingAt(
  street: Street,
  atM: number,
  own: readonly Arm[],
  isFirst: boolean,
): EnuPoint {
  const [first, second] = own;
  // Of a node inside it that is the second of its two arms, of the first node
  // of a closed ring the first one.
  const { geometry } = street.feature;
  const isClosed = nodeKey(geometry[0]!) === nodeKey(geometry.at(-1)!);
  if (atM === 0 || (second && isClosed && isFirst)) return first!.d;
  return second ? second.d : { x: -first!.d.x, y: -first!.d.y };
}

/** How far the streets that cross reach along a street, from their node. */
function reachOf(
  halfM: number,
  ahead: EnuPoint,
  crossing: readonly Arm[],
): readonly [from: number, to: number] {
  let [from, to] = [0, 0];
  for (const { street, d } of crossing) {
    const cosine = d.x * ahead.x + d.y * ahead.y;
    const sine = Math.max(FLATTEST, Math.sqrt(1 - cosine * cosine));
    const slantM = (halfM * cosine) / sine;
    const reachM = street.widthM / 2 / sine;
    from = Math.min(from, Math.min(0, slantM) - reachM);
    to = Math.max(to, Math.max(0, slantM) + reachM);
  }
  return [from, to];
}

/** The junction a street has at a node; none where it only goes on. */
function junctionAt(
  street: Street,
  { atM }: StreetNode,
  arms: readonly Arm[],
): Junction | undefined {
  const own = arms.filter((arm) => arm.street === street);
  const others = arms.filter((arm) => arm.street !== street);
  if (own.length === 0 || own.length + others.length < 3) return undefined;
  const ahead = headingAt(street, atM, own, own[0] === arms[0]);
  const isOneLine = (arm: Arm): boolean =>
    Math.abs(arm.d.x * ahead.x + arm.d.y * ahead.y) > ONE_LINE;
  const crossing = others.filter((arm) => !isOneLine(arm));
  if (crossing.length === 0) return undefined;
  const [from, to] = reachOf(street.widthM / 2, ahead, crossing);
  const goesOn =
    own.length > 1 ||
    others.some((arm) => isOneLine(arm) && arm.street.order === street.order);
  return {
    atM,
    from: atM + from - CLEAR_M,
    to: atM + to + CLEAR_M,
    isMinor:
      goesOn &&
      street.order >= 2 &&
      crossing.every((arm) => arm.street.order <= 1),
    isRing: !isRingWay(street) && crossing.every((a) => isRingWay(a.street)),
  };
}

const cellsAlong = (
  a: EnuPoint,
  b: EnuPoint,
  marginM: number,
): readonly string[] => {
  const cell = (v: number): number => Math.floor(v / CELL_M);
  const keys: string[] = [];
  const [west, east] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [south, north] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  for (let i = cell(west - marginM); i <= cell(east + marginM); i += 1) {
    for (let j = cell(south - marginM); j <= cell(north + marginM); j += 1) {
      keys.push(`${String(i)},${String(j)}`);
    }
  }
  return keys;
};

const segmentsOf = (street: Street): Segment[] =>
  street.points.slice(1).flatMap((b, i) => {
    const a = street.points[i]!;
    const d = unitTo(a, b);
    return d
      ? [{ street, a, d, length: Math.hypot(b.x - a.x, b.y - a.y) }]
      : [];
  });

/** Whether a point lies beside a segment, no farther than half its width. */
const covers = ({ street, a, d, length }: Segment, p: EnuPoint): boolean => {
  const [x, y] = [p.x - a.x, p.y - a.y];
  const along = x * d.x + y * d.y;
  return (
    along > 0 &&
    along < length &&
    Math.abs(y * d.x - x * d.y) < street.widthM / 2
  );
};

export function roadNetwork(
  features: readonly OsmFeature[],
  frame: EnuFrame,
): RoadNetwork {
  const streets = streetsOf(features, frame);
  const arms = armsOf(streets, frame);
  const index = new Map<string, Segment[]>();
  for (const segment of streets.flatMap(segmentsOf)) {
    const { a, d, length } = segment;
    const b = { x: a.x + d.x * length, y: a.y + d.y * length };
    for (const key of cellsAlong(a, b, segment.street.widthM / 2)) {
      const list = index.get(key);
      if (list) list.push(segment);
      else index.set(key, [segment]);
    }
  }
  return {
    streets,
    planOf(street) {
      let atM = 0;
      const points = street.feature.geometry.map((p) => frame.toEnu(p));
      const nodes = street.feature.geometry.map((node, i): StreetNode => {
        const [a, b] = [points[i - 1], points[i]!];
        if (a) atM += Math.hypot(b.x - a.x, b.y - a.y);
        return { key: nodeKey(node), atM };
      });
      return {
        lengthM: atM,
        nodes,
        junctions: nodes.flatMap(
          (node) => junctionAt(street, node, arms.get(node.key) ?? []) ?? [],
        ),
      };
    },
    coverOf(street) {
      const near = new Set<Segment>();
      for (const { a, d, length } of segmentsOf(street)) {
        const b = { x: a.x + d.x * length, y: a.y + d.y * length };
        for (const key of cellsAlong(a, b, street.widthM / 2)) {
          for (const segment of index.get(key) ?? []) {
            const other = segment.street;
            // EQUAL STREETS take each other's lines where they run into one.
            if (
              other !== street &&
              other.level === street.level &&
              other.order >= street.order
            ) {
              near.add(segment);
            }
          }
        }
      }
      if (near.size === 0) return undefined;
      const all = [...near];
      return (p) => all.some((segment) => covers(segment, p));
    },
  };
}

/** The stretches of a line of `lengthM` that nothing clears. */
export function freeStretches(
  lengthM: number,
  cleared: readonly Stretch[],
): Stretch[] {
  const free: Stretch[] = [];
  let from = 0;
  for (const [a, b] of [...cleared].sort((p, q) => p[0] - q[0])) {
    if (a > from) free.push([from, Math.min(a, lengthM)]);
    from = Math.max(from, b);
    if (from >= lengthM) break;
  }
  if (from < lengthM) free.push([from, lengthM]);
  return free;
}
