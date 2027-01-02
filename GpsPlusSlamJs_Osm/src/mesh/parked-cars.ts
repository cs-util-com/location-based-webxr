/**
 * Cars that stand along the kerb: where the map names parking beside a street,
 * and by a guess in the streets of a dense town. They keep clear of junctions,
 * crossings, stops, drives, houses, trees and lamps.
 *
 * THE SAME AT EVERY VISIT: each place is drawn from its street's number.
 *
 * @see parked-cars.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { builtShareAt, type BuiltShares } from "./built-up-ground.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { enuPolygons, footprintShares, type EnuBox } from "./ground-tint.js";
import { freeStretches } from "./lane-lines.js";
import { isInBox } from "./near-details.js";
import { mixedUnit } from "./stable-jitter.js";
import { walkLine } from "./stair-steps.js";
import type { ParkingStrip, StreetLayout } from "./street-layout.js";
import type { TrafficRoad } from "./traffic-network.js";
import {
  VEHICLE_SIZE_M,
  vehicleFor,
  vehicleNumber,
  type VehicleArea,
} from "./vehicle-kinds.js";

/**
 * Per car: east, up, minus north, the heading (radians from north to the east),
 * the slopes ahead and to the right, its kind and a seed from 0 to 1.
 */
export const PARKED_FIELDS = 8;

export interface ParkedCarsOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  readonly box: EnuBox;
  /** Whether traffic keeps left. */
  readonly left: boolean;
  readonly area: VehicleArea;
}

/** From one car to the next, along and across the kerb, metres. */
const PITCH_M = { along: 5.9, across: 2.65 } as const;
/** Kept free beside a junction, a crossing and the mouth of a drive, metres. */
const JUNCTION_CLEAR_M = 6;
const CROSSING_CLEAR_M = 5.5;
const DRIVE_CLEAR_M = 2.6;
/** Kept free round the sign of a bus stop, metres. */
const BUS_STOP_CLEAR_M = 11;
/** Kept free round a tree, a lamp or a bollard, metres. */
const POST_CLEAR_M = 1.25;
/** From the middle of a tram's track to that of a car, metres. */
const TRACK_CLEAR_M = 2.5;
/** A dense town has its cars in the street; a village in its yards. */
const TOWN_SHARE = { from: 0.14, full: 0.34 } as const;
/** Places in a row that stay empty together: a gate, a site, a loading bay. */
const GROUP = 5;
const EMPTY_GROUPS = 0.15;

const nodeKey = ({ lat, lng }: LatLng): string =>
  `${lat.toFixed(7)},${lng.toFixed(7)}`;

/** Points and polygons filed by squares of ground. */
class Ground {
  private readonly posts = new Map<string, EnuPoint[]>();
  private readonly houses = new Map<string, EnuPoint[][][]>();

  private static file<T>(into: Map<string, T[]>, key: string, item: T): void {
    const list = into.get(key);
    if (list) list.push(item);
    else into.set(key, [item]);
  }

  addPost(p: EnuPoint): void {
    Ground.file(this.posts, `${Math.floor(p.x / 4)},${Math.floor(p.y / 4)}`, p);
  }

  addHouse(rings: EnuPoint[][]): void {
    const outer = rings[0]!;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { x, y } of outer) {
      [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
      [y0, y1] = [Math.min(y0, y), Math.max(y1, y)];
    }
    for (let i = Math.floor(x0 / 24); i <= x1 / 24; i += 1) {
      for (let j = Math.floor(y0 / 24); j <= y1 / 24; j += 1) {
        Ground.file(this.houses, `${i},${j}`, rings);
      }
    }
  }

  isInHouse(p: EnuPoint): boolean {
    const near = this.houses.get(
      `${Math.floor(p.x / 24)},${Math.floor(p.y / 24)}`,
    );
    return (near ?? []).some(
      ([outer, ...holes]) =>
        containsPoint(outer!, p) && !holes.some((h) => containsPoint(h, p)),
    );
  }

  hasPost({ x, y }: EnuPoint, withinM: number): boolean {
    const [i, j] = [Math.floor(x / 4), Math.floor(y / 4)];
    for (const di of [-1, 0, 1]) {
      for (const dj of [-1, 0, 1]) {
        const near = this.posts.get(`${i + di},${j + dj}`) ?? [];
        if (near.some((q) => Math.hypot(q.x - x, q.y - y) < withinM))
          return true;
      }
    }
    return false;
  }
}

const isPost = (tags: OsmTags): boolean =>
  tags["natural"] === "tree" ||
  tags["highway"] === "street_lamp" ||
  tags["barrier"] !== undefined ||
  tags["amenity"] === "bicycle_parking" ||
  tags["emergency"] === "fire_hydrant";

const isStop = (tags: OsmTags): boolean =>
  tags["highway"] === "bus_stop" ||
  (tags["public_transport"] === "platform" && tags["bus"] === "yes");

/** What the cars of the kerb have to keep clear of. */
interface Obstacles {
  readonly ground: Ground;
  readonly stops: readonly EnuPoint[];
  readonly tracks: readonly (readonly EnuPoint[])[];
  /** Kept free on a street on both sides of a node, metres. */
  readonly clearAt: ReadonlyMap<string, number>;
}

const isHouse = (tags: OsmTags): boolean =>
  (tags["building"] !== undefined && tags["building"] !== "no") ||
  tags["building:part"] !== undefined;

const HOLDS_CARS = new Set(["crossing", "traffic_signals", "stop"]);

function obstaclesOf(
  features: readonly OsmFeature[],
  roads: readonly TrafficRoad[],
  { frame, box }: ParkedCarsOptions,
): Obstacles {
  const ground = new Ground();
  const stops: EnuPoint[] = [];
  const tracks: EnuPoint[][] = [];
  const clearAt = junctionsOf(roads);
  const clear = (place: LatLng, metres: number): void => {
    const key = nodeKey(place);
    clearAt.set(key, Math.max(metres, clearAt.get(key) ?? 0));
  };
  const addNode = (position: LatLng, tags: OsmTags): void => {
    const p = frame.toEnu(position);
    if (!isInBox(box, p)) return;
    if (isPost(tags)) ground.addPost(p);
    if (isStop(tags)) stops.push(p);
    if (HOLDS_CARS.has(tags["highway"] ?? "")) {
      clear(position, CROSSING_CLEAR_M);
    }
  };
  const driven = new Set<OsmFeature>(roads.map(({ way }) => way));
  const addWay = (way: OsmFeature & { type: "way" }): void => {
    if (way.tags["railway"] === "tram") {
      tracks.push(way.geometry.map((p) => frame.toEnu(p)));
    } else if (way.tags["highway"] !== undefined && !driven.has(way)) {
      for (const place of way.geometry) clear(place, DRIVE_CLEAR_M);
    }
  };
  for (const feature of features) {
    if (feature.type === "node") addNode(feature.position, feature.tags);
    else if (isHouse(feature.tags)) {
      if (isBelowSurface(feature)) continue;
      for (const rings of enuPolygons(feature, frame)) ground.addHouse(rings);
    } else if (feature.type === "way") addWay(feature);
  }
  return { ground, stops, tracks, clearAt };
}

/** The nodes where streets meet, with the metres to keep free there. */
function junctionsOf(roads: readonly TrafficRoad[]): Map<string, number> {
  const arms = new Map<string, { arms: number; halfM: number }>();
  for (const { way, widthM } of roads) {
    const last = way.geometry.length - 1;
    way.geometry.forEach((place, i) => {
      const key = nodeKey(place);
      const known = arms.get(key) ?? { arms: 0, halfM: 0 };
      arms.set(key, {
        arms: known.arms + (i === 0 || i === last ? 1 : 2),
        halfM: Math.max(known.halfM, widthM / 2),
      });
    });
  }
  return new Map(
    [...arms]
      .filter(([, { arms: count }]) => count >= 3)
      .map(([key, { halfM }]) => [key, halfM + JUNCTION_CLEAR_M]),
  );
}

/** The cars along the streets of `roads`, {@link PARKED_FIELDS} numbers each. */
export function buildParkedCars(
  features: readonly OsmFeature[],
  roads: readonly TrafficRoad[],
  options: ParkedCarsOptions,
): Float32Array {
  const { frame, box } = options;
  const streets = roads.filter(({ layout }) => layout !== undefined);
  const obstacles = obstaclesOf(features, roads, options);
  const shares = footprintShares(box, features, frame);
  const taken = new CarGrid(streets);
  const out: number[] = [];
  for (const road of streets) {
    for (const strip of road.layout!.parking) {
      fillStrip(out, road, strip, { ...options, obstacles, shares, taken });
    }
  }
  return Float32Array.from(out);
}

/** Where cars stand already, and where other streets run. */
class CarGrid {
  private readonly cars = new Map<string, EnuPoint[]>();
  private readonly lines = new Map<
    string,
    { a: EnuPoint; b: EnuPoint; road: TrafficRoad }[]
  >();

  constructor(roads: readonly TrafficRoad[]) {
    for (const road of roads) {
      for (let i = 1; i < road.points.length; i += 1) {
        const [a, b] = [road.points[i - 1]!, road.points[i]!];
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12);
        const filed = new Set<string>();
        for (let k = 0; k <= steps; k += 1) {
          filed.add(
            CarGrid.key(
              a.x + ((b.x - a.x) * k) / steps,
              a.y + ((b.y - a.y) * k) / steps,
            ),
          );
        }
        for (const key of filed) {
          const list = this.lines.get(key);
          if (list) list.push({ a, b, road });
          else this.lines.set(key, [{ a, b, road }]);
        }
      }
    }
  }

  private static readonly key = (x: number, y: number): string =>
    `${Math.floor(x / 16)},${Math.floor(y / 16)}`;

  private static around<T>(of: Map<string, T[]>, { x, y }: EnuPoint): T[] {
    return [-16, 0, 16].flatMap((dx) =>
      [-16, 0, 16].flatMap((dy) => of.get(CarGrid.key(x + dx, y + dy)) ?? []),
    );
  }

  /** Whether the lanes of a street other than `own` reach within `byM`. */
  isOnOther(p: EnuPoint, own: TrafficRoad, byM: number): boolean {
    return CarGrid.around(this.lines, p).some(({ a, b, road }) => {
      if (road === own) return false;
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t =
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const c = Math.min(1, Math.max(0, t));
      const away = Math.hypot(a.x + dx * c - p.x, a.y + dy * c - p.y);
      return away < road.widthM / 2 + byM;
    });
  }

  /** Takes the place unless a car stands within `byM` of it. */
  claim(p: EnuPoint, byM: number): boolean {
    const near = CarGrid.around(this.cars, p);
    if (near.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < byM)) return false;
    const key = CarGrid.key(p.x, p.y);
    const list = this.cars.get(key);
    if (list) list.push(p);
    else this.cars.set(key, [p]);
    return true;
  }
}

interface StripContext extends ParkedCarsOptions {
  readonly obstacles: Obstacles;
  readonly shares: BuiltShares;
  readonly taken: CarGrid;
}

/** The parts of a street where no junction, crossing or drive is. */
function openStretches(
  { way, points }: TrafficRoad,
  lengthM: number,
  { frame, obstacles }: StripContext,
): (readonly [number, number])[] {
  let atM = 0;
  const cleared = way.geometry.flatMap((place, i) => {
    const before = way.geometry[i - 1];
    if (before !== undefined) {
      const [a, b] = [frame.toEnu(before), frame.toEnu(place)];
      atM += Math.hypot(b.x - a.x, b.y - a.y);
    }
    const metres = obstacles.clearAt.get(nodeKey(place));
    return metres === undefined ? [] : [[atM - metres, atM + metres] as const];
  });
  return points.length < 2 ? [] : freeStretches(lengthM, cleared);
}

const distanceToLine = (p: EnuPoint, line: readonly EnuPoint[]): number => {
  let least = Infinity;
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const c = Math.min(1, Math.max(0, t));
    least = Math.min(least, Math.hypot(a.x + dx * c - p.x, a.y + dy * c - p.y));
  }
  return least;
};

/** One place of a row: where along the street, and what its draws hang on. */
interface Place {
  readonly p: EnuPoint;
  /** The direction the street is drawn in. */
  readonly d: EnuPoint;
  readonly key: string;
}

/** Fills one side of a street. */
function fillStrip(
  out: number[],
  road: TrafficRoad,
  strip: ParkingStrip,
  context: StripContext,
): void {
  const { way, points, widthM } = road;
  const walk = walkLine(points);
  const side = `${way.id},${Math.sign(strip.rightM)}`;
  const pitchM = PITCH_M[strip.row];
  const tracks = context.obstacles.tracks.filter((line) =>
    line.some((p) => distanceToLine(p, points) < widthM / 2 + 3),
  );
  for (const [from, to] of openStretches(road, walk.lengthM, context)) {
    const count = Math.floor((to - from) / pitchM);
    const start = from + (to - from - count * pitchM) / 2;
    const row = `${side},${Math.round(from)}`;
    for (let k = 0; k < count; k += 1) {
      const group = `${row},g${Math.floor(k / GROUP)}`;
      if (mixedUnit(group, "empty") < EMPTY_GROUPS) continue;
      const key = `${row},${k}`;
      const jitter = mixedUnit(key, "along") - 0.5;
      const atM =
        start +
        (k + 0.5 + jitter * (strip.row === "along" ? 0.13 : 0.06)) * pitchM;
      const place = { ...walk.at(atM), key };
      if (!isInBox(context.box, place.p)) continue;
      if (mixedUnit(key, "there") >= fillAt(place.p, way.id, strip, context)) {
        continue;
      }
      park(out, place, road, strip, tracks, context);
    }
  }
}

/** The share of places taken at a point: fewer where a town is less dense. */
function fillAt(
  p: EnuPoint,
  way: number,
  strip: ParkingStrip,
  { shares, box }: StripContext,
): number {
  // ONE CHARACTER PER STREET: a full one, and one with many gaps.
  const fill = strip.fill * (0.82 + 0.3 * mixedUnit(String(way), "full"));
  if (!strip.isGuess) return fill;
  const built = builtShareAt(shares, p.x - box.minX, p.y - box.minY);
  const { from, full } = TOWN_SHARE;
  return fill * Math.min(1, Math.max(0, (built - from) / (full - from)));
}

/** Where the nose of a car at the kerb looks. */
function facing(
  { d, key }: Place,
  { lanes }: StreetLayout,
  { rightM, row }: ParkingStrip,
  left: boolean,
): EnuPoint {
  const sign = Math.sign(rightM);
  const isOneWay = lanes.every(({ forward }) => forward === lanes[0]!.forward);
  // THE WAY ITS SIDE GOES, but for a few that came from the other one.
  const withWay = isOneWay ? lanes[0]?.forward !== false : sign > 0 !== left;
  const isTurned = !isOneWay && mixedUnit(key, "turned") < 0.12;
  let f = withWay !== isTurned ? d : { x: -d.x, y: -d.y };
  if (row === "across") {
    const inwards = mixedUnit(key, "nose") < 0.8 ? sign : -sign;
    f = { x: d.y * inwards, y: -d.x * inwards };
  }
  const skew = (mixedUnit(key, "skew") - 0.5) * 0.05;
  return { x: f.x - f.y * skew, y: f.y + f.x * skew };
}

/** Puts a car at a place, if nothing else is there. */
function park(
  out: number[],
  at: Place,
  road: TrafficRoad,
  strip: ParkingStrip,
  tracks: readonly (readonly EnuPoint[])[],
  context: StripContext,
): void {
  const { p, d, key } = at;
  const kind = vehicleFor(context.area, mixedUnit(key, "kind"));
  const [lengthM, wideM] = VEHICLE_SIZE_M[kind];
  const beside = strip.rightM + (mixedUnit(key, "side") - 0.5) * 0.16;
  const q = { x: p.x + d.y * beside, y: p.y - d.x * beside };
  const f = facing(at, road.layout!, strip, context.left);
  if (!isFree(q, f, [lengthM, wideM], road, tracks, context)) return;
  if (!context.taken.claim(q, strip.row === "along" ? 5 : 2.3)) return;
  const place = standing(q, p, f, lengthM, road, context);
  if (place === undefined) return;
  out.push(
    q.x,
    place.up,
    -q.y,
    Math.atan2(f.x, f.y),
    place.ahead,
    place.right,
    vehicleNumber(kind),
    mixedUnit(key, "look"),
  );
}

/** Whether nothing else is where a car would stand. */
function isFree(
  q: EnuPoint,
  f: EnuPoint,
  [lengthM, wideM]: readonly [number, number],
  road: TrafficRoad,
  tracks: readonly (readonly EnuPoint[])[],
  { obstacles: { ground, stops }, taken }: StripContext,
): boolean {
  const at = (along: number, across: number): EnuPoint => ({
    x: q.x + f.x * along * lengthM + f.y * across * wideM,
    y: q.y + f.y * along * lengthM - f.x * across * wideM,
  });
  return (
    !stops.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < BUS_STOP_CLEAR_M) &&
    !tracks.some((line) => distanceToLine(q, line) < TRACK_CLEAR_M) &&
    !taken.isOnOther(q, road, wideM / 2) &&
    [-0.3, 0, 0.3].every((k) => !ground.hasPost(at(k, 0), POST_CLEAR_M)) &&
    [-0.5, 0, 0.5].every((k) =>
      [-0.5, 0.5].every((side) => !ground.isInHouse(at(k, side))),
    )
  );
}

/**
 * The height and slopes under a car: of the drawn road where it stands on that,
 * else of the ground beside, whichever is higher.
 */
function standing(
  q: EnuPoint,
  onRoad: EnuPoint,
  f: EnuPoint,
  lengthM: number,
  road: TrafficRoad,
  { frame, groundHeightM }: StripContext,
): { up: number; ahead: number; right: number } | undefined {
  const level = road.heightAt(onRoad);
  if (level === undefined) return undefined;
  const half = lengthM * 0.3;
  const heightAt = (x: number, y: number): number => {
    const drawn = road.heightAt({ x, y });
    if (drawn !== undefined) return drawn;
    const ground = groundHeightM?.(frame.toLatLng({ x, y }));
    // THE PAVEMENT lies as high over the ground as the road does.
    return ground === undefined || !Number.isFinite(ground)
      ? level
      : Math.max(ground + PAVED_M, level - 1.2);
  };
  const front = heightAt(q.x + f.x * half, q.y + f.y * half);
  const back = heightAt(q.x - f.x * half, q.y - f.y * half);
  const right = heightAt(q.x + f.y * 0.75, q.y - f.x * 0.75);
  const left = heightAt(q.x - f.y * 0.75, q.y + f.x * 0.75);
  return {
    up: Math.max((front + back) / 2, (left + right) / 2),
    ahead: (front - back) / (2 * half),
    right: (right - left) / 1.5,
  };
}

/** How high a page draws its pavements over the ground, about, metres. */
const PAVED_M = 0.07;
