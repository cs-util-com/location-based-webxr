/**
 * Which way an object at a mapped node faces when the map does not say.
 *
 * WHY A RULE. A yaw drawn from the node's id turns a row of benches every way
 * at once, with half of them facing a wall. Benches, boards and statues are
 * put up for people who come along a path, so the path is the first guess. A
 * bench is also put up for what there is to look at, and against what is there
 * to lean on, so it has a few rules more.
 *
 * MEASURED against nodes that carry a `direction`: `facing.ts.md` has the
 * share of benches each rule gets right, and how far each one reaches.
 *
 * @see facing.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { isFountainArea, isSolidBarrier, resolveBarrier } from "./barriers.js";
import { isBuilding } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { isOpenRoof } from "./open-roofs.js";
import { isRoad } from "./roads.js";

/** What is further than this from an item says nothing, metres. */
export const FACING_REACH_M = 10;
/** But a fountain this close still draws the look of a bench, metres. */
export const FOUNTAIN_REACH_M = 12;
/** A machine or board this close to a house stands against it, metres. */
export const FACING_WALL_M = 1;
/** A bench this close to a wall, hedge, fence or house has it at its back. */
const BENCH_WALL_M = 1.5;
/** A bench does not turn its back on a statue this close, metres. */
const STATUE_REACH_M = 5;
/** A bin this close to a bench stands at its side, metres. */
export const BESIDE_REACH_M = 3;
/** Who sits on a bench looks over a barrier up to this height, metres. */
const SEATED_EYE_M = 1.2;
/** Closer to a line than this, the side it lies on is mapping noise, metres. */
const ON_LINE_M = 0.3;
const ON_WALL_M = 0.02;

export const BENCH_KIND = "amenity=bench";
export const BIN_KIND = "amenity=waste_basket";

/** Kinds put up against a wall, which try it before the path. */
const WALL_FIRST_KINDS: ReadonlySet<string> = new Set([
  "amenity=atm",
  "amenity=parcel_locker",
  "amenity=ticket_validator",
  "amenity=vending_machine",
  "tourism=information",
]);

export interface FacingItem {
  readonly position: EnuPoint;
  /** `key=value`, as `poiKind` returns. */
  readonly kind: string;
}

/** The vector from an item to the nearest point of a line, and its length. */
export interface Nearest {
  readonly d: number;
  readonly x: number;
  readonly y: number;
}

/** A segment near an item. */
interface NearSegment extends Nearest {
  readonly line: readonly EnuPoint[];
  readonly a: EnuPoint;
  readonly b: EnuPoint;
}

/**
 * The yaw of each item, radians in `[0, 2 pi)`, or undefined where nothing is
 * near enough to tell. A model's front is its local north at yaw 0. The bins
 * among the items tell where the sides of the benches are.
 */
export function facingYaws(
  items: readonly FacingItem[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
): (number | undefined)[] {
  if (items.length === 0) return [];
  const near = nearSegments(items);
  const paths = near(linesOf(features, isPath, frame));
  // AS FAR AS A FOUNTAIN IS SEEN: a house may stand right before it.
  const nearHouse = nearSegments(items, FOUNTAIN_REACH_M);
  const closed = nearHouse(linesOf(features, isClosedHouse, frame));
  const roofs = nearHouse(linesOf(features, isCanopy, frame));
  const benches = items.filter(({ kind }) => kind === BENCH_KIND);
  const benchFronts = frontsOfBenches(benches, items, features, frame);
  let bench = 0;
  return items.map((item, i) => {
    if (item.kind === BENCH_KIND) {
      return yawOf(benchFronts(bench++, paths[i]!, closed[i]!, roofs[i]!));
    }
    const path = nearestLines(paths[i]!)[0];
    const house = nearestOf([...closed[i]!, ...roofs[i]!], ON_WALL_M);
    const isAgainst =
      house !== undefined &&
      house.d <= FACING_WALL_M &&
      WALL_FIRST_KINDS.has(item.kind);
    if (path !== undefined && !isAgainst) return yawOf(path);
    return yawOf(awayFrom(house));
  });
}

/**
 * The direction of the front of each bench. The first of these that applies:
 * away from what it stands against, towards water, along the nearest path in
 * sight unless that turns its back on a statue, away from the nearest wall.
 */
function frontsOfBenches(
  benches: readonly FacingItem[],
  items: readonly FacingItem[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
) {
  const near = nearSegments(benches);
  const nearFountain = nearSegments(benches, FOUNTAIN_REACH_M);
  const low = nearFountain(linesOf(features, isLowBarrier, frame));
  const high = nearFountain(linesOf(features, isHighBarrier, frame));
  const fountains = nearFountain(linesOf(features, isFountainToSee, frame));
  const waters = near(linesOf(features, isWaterToSee, frame));
  const statues = near(linesOf(features, isStatue, frame));
  const bins = near(
    items.flatMap(({ kind, position }) =>
      kind === BIN_KIND ? [[position, position]] : [],
    ),
  );
  return (
    i: number,
    paths: readonly NearSegment[],
    houses: readonly NearSegment[],
    roofs: readonly NearSegment[],
  ): EnuPoint | undefined => {
    const { position } = benches[i]!;
    // WHAT IT LEANS ON DOES NOT ALWAYS HIDE: an open roof has air under it, and
    // water is seen over a low barrier.
    const tall = [...high[i]!, ...houses];
    const walls = [...low[i]!, ...tall];
    const wall = nearestOf([...walls, ...roofs], ON_WALL_M);
    if (wall !== undefined && wall.d <= BENCH_WALL_M) return awayFrom(wall);
    const seen = (
      segments: readonly NearSegment[],
      screens: readonly NearSegment[] = walls,
    ) => nearestLines(segments).find((to) => !isHidden(position, to, screens));
    const water = seen([...waters[i]!, ...fountains[i]!], tall);
    if (water !== undefined) return water;
    const path = seen(paths);
    const nearStatue = seen(statues[i]!);
    const statue =
      nearStatue && nearStatue.d <= STATUE_REACH_M ? nearStatue : undefined;
    if (
      statue !== undefined &&
      (path === undefined || isBehind(path, statue))
    ) {
      return statue;
    }
    const bin = nearestOf(bins[i]!, ON_WALL_M);
    return besideBin(path ?? awayFrom(wall), bin, statue);
  };
}

/** Whether `to` lies in the back quarter of who looks towards `front`. */
const isBehind = (front: EnuPoint, to: Nearest) =>
  front.x * to.x + front.y * to.y <
  -Math.SQRT1_2 * to.d * Math.hypot(front.x, front.y);

/**
 * `front`, or square to the bin when that stands before it or behind it: the
 * way nearer to `front`, unless that one has the statue behind it.
 */
function besideBin(
  front: EnuPoint | undefined,
  bin: Nearest | undefined,
  statue: Nearest | undefined,
): EnuPoint | undefined {
  if (front === undefined || bin === undefined || bin.d > BESIDE_REACH_M) {
    return front;
  }
  const isBefore = isBehind({ x: -front.x, y: -front.y }, bin);
  if (!isBefore && !isBehind(front, bin)) return front;
  const isLeft = bin.x * front.y - bin.y * front.x >= 0;
  const left = { x: -bin.y, y: bin.x };
  const right = { x: bin.y, y: -bin.x };
  const [nearer, other] = isLeft ? [left, right] : [right, left];
  return statue !== undefined && isBehind(nearer, statue) ? other : nearer;
}

/** Whether a wall stands between `from` and the point `to` leads to. */
export function isHidden(
  from: EnuPoint,
  to: Nearest,
  walls: readonly { readonly a: EnuPoint; readonly b: EnuPoint }[],
): boolean {
  // NOT FROM THE VERY POINTS: a wall the item is mapped on hides nothing, nor
  // does the outline that is looked at.
  const at = (metres: number): EnuPoint => ({
    x: from.x + (to.x / to.d) * metres,
    y: from.y + (to.y / to.d) * metres,
  });
  const [start, end] = [at(ON_WALL_M), at(to.d - ON_WALL_M)];
  return walls.some(
    ({ a, b }) =>
      isLeftOf(start, end, a) !== isLeftOf(start, end, b) &&
      isLeftOf(a, b, start) !== isLeftOf(a, b, end),
  );
}

const isLeftOf = (a: EnuPoint, b: EnuPoint, p: EnuPoint) =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0;

/**
 * A way people go along. A relation is the outline of a square, which they
 * cross; `isRoad` leaves out a square mapped as a way.
 */
export const isPath = (feature: OsmFeature): boolean =>
  feature.type === "way" && isRoad(feature);

/** A building with an outline: a point has none to lean on or to hide behind. */
const isHouse = (feature: OsmFeature) =>
  feature.type !== "node" && isBuilding(feature);

const isCanopy = (f: OsmFeature) => isHouse(f) && isOpenRoof(f.tags);
const isClosedHouse = (f: OsmFeature) => isHouse(f) && !isOpenRoof(f.tags);

/**
 * By the height that navigation uses. An untagged retaining wall can be drawn
 * taller, where the ground rises behind it. The rim of a fountain is no wall to a
 * bench.
 */
const isBarrierWhere =
  (isIt: (heightM: number) => boolean) => (f: OsmFeature) =>
    isSolidBarrier(f) &&
    !isFountainArea(f) &&
    isIt(resolveBarrier(f.tags).heightM);
const isLowBarrier = isBarrierWhere((heightM) => heightM <= SEATED_EYE_M);
const isHighBarrier = isBarrierWhere((heightM) => heightM > SEATED_EYE_M);

const WIDE_WATERWAYS = new Set(["river", "canal"]);

const isFountainToSee = ({ tags }: OsmFeature) =>
  tags["amenity"] === "fountain";

/** Open water one sits down to look at: no stream, no ditch, no pool. */
function isWaterToSee({ type, tags }: OsmFeature): boolean {
  if (type === "node") return false;
  return (
    tags["natural"] === "water" ||
    tags["natural"] === "coastline" ||
    WIDE_WATERWAYS.has(tags["waterway"] ?? "")
  );
}

/** What nobody puts a bin into. */
export const isWaterOrFountain = (feature: OsmFeature): boolean =>
  isFountainToSee(feature) || isWaterToSee(feature);

/** Values of `memorial` and `artwork_type` that lie flat on a wall or street. */
const FLAT = new Set([
  "plaque",
  "blue_plaque",
  "stolperstein",
  "mural",
  "graffiti",
  "mosaic",
  "relief",
  "painting",
]);

/** A statue, a sculpture, a monument: what stands free and has a front. */
function isStatue(feature: OsmFeature): boolean {
  const tags: OsmTags = feature.tags;
  const isOne =
    tags["tourism"] === "artwork" ||
    ["monument", "memorial", "statue"].includes(tags["historic"] ?? "");
  if (!isOne || isBuilding(feature)) return false;
  return !FLAT.has(tags["memorial"] ?? tags["artwork_type"] ?? "");
}

const awayFrom = (wall: Nearest | undefined): EnuPoint | undefined =>
  wall && { x: -wall.x, y: -wall.y };

const yawOf = (front: EnuPoint | undefined) =>
  front && normalYaw(-Math.atan2(front.x, front.y));

/** Any yaw in radians as the same one in `[0, 2 pi)`. */
export function normalYaw(yaw: number): number {
  const turn = 2 * Math.PI;
  // The outer remainder: adding a turn to a tiny negative rounds to a turn.
  return ((yaw % turn) + turn) % turn;
}

/**
 * The surface lines of the features `owns` takes, in ENU metres; a node is a
 * line from itself to itself.
 */
export function* linesOf(
  features: readonly OsmFeature[],
  owns: (feature: OsmFeature) => boolean,
  frame: EnuFrame,
): Generator<EnuPoint[]> {
  for (const feature of features) {
    if (!owns(feature) || isBelowSurface(feature)) continue;
    for (const line of geometryOf(feature)) {
      yield line.map((p) => frame.toEnu(p));
    }
  }
}

function geometryOf(feature: OsmFeature): readonly (readonly LatLng[])[] {
  if (feature.type === "node") return [[feature.position, feature.position]];
  if (feature.type === "way") return [feature.geometry];
  return feature.members.flatMap((m) =>
    m.type === "way" && m.geometry !== undefined ? [m.geometry] : [],
  );
}

/**
 * BY PLACE WHERE TWO ARE EQUALLY FAR, or the answer would hang on the order in
 * which the map lists them.
 */
const byDistance = (p: Nearest, q: Nearest) =>
  p.d - q.d || p.x - q.x || p.y - q.y;

/** The nearest of the segments, when it is at least `minM` away and in reach. */
function nearestOf(
  segments: readonly NearSegment[],
  minM: number,
): Nearest | undefined {
  let best: Nearest | undefined;
  for (const to of segments) {
    if (best === undefined || byDistance(to, best) < 0) best = to;
  }
  return best !== undefined && best.d >= minM && best.d <= FACING_REACH_M
    ? best
    : undefined;
}

/**
 * The nearest point of each line, the nearest line first. NOT A LINE THE ITEM
 * STANDS ON: its next segment leads along it, not to it.
 */
function nearestLines(segments: readonly NearSegment[]): Nearest[] {
  const best = new Map<unknown, Nearest>();
  for (const to of segments) {
    const known = best.get(to.line);
    if (known === undefined || byDistance(to, known) < 0) best.set(to.line, to);
  }
  const lines = [...best.values()].sort(byDistance);
  return (lines[0]?.d ?? 0) < ON_LINE_M ? [] : lines;
}

/**
 * For a set of lines, their segments within reach of each item.
 *
 * Each ITEM is hashed into its cell and the eight around it, so a segment looks
 * up only the cells it runs through: there are far fewer items than segments,
 * and most segments have none beside them.
 */
export function nearSegments(
  items: readonly { readonly position: EnuPoint }[],
  reachM = FACING_REACH_M,
): (lines: Iterable<readonly EnuPoint[]>) => NearSegment[][] {
  const cellOf = (metres: number) => Math.floor(metres / reachM);
  // A number as the key: a string built per looked-up cell is most of the cost.
  const keyOf = (x: number, y: number) => x * 2 ** 26 + y;
  const cells = new Map<number, number[]>();
  items.forEach(({ position }, i) => {
    for (const x of [-1, 0, 1]) {
      for (const y of [-1, 0, 1]) {
        const key = keyOf(cellOf(position.x) + x, cellOf(position.y) + y);
        const cell = cells.get(key);
        if (cell === undefined) cells.set(key, [i]);
        else cell.push(i);
      }
    }
  });

  return (lines) => {
    const found = items.map((): NearSegment[] => []);
    const offer = (line: readonly EnuPoint[], s: number, i: number) => {
      const [a, b] = [line[s - 1]!, line[s]!];
      const to = vectorToSegment(items[i]!.position, a, b);
      if (to.d > reachM) return;
      // ONCE, though a long segment runs through several cells of an item.
      const last = found[i]!.at(-1);
      if (last?.a === a && last.b === b) return;
      found[i]!.push({ ...to, line, a, b });
    };
    const visit = (line: readonly EnuPoint[], s: number) => {
      const [a, b] = [line[s - 1]!, line[s]!];
      const x1 = cellOf(Math.max(a.x, b.x));
      const y1 = cellOf(Math.max(a.y, b.y));
      for (let x = cellOf(Math.min(a.x, b.x)); x <= x1; x++) {
        for (let y = cellOf(Math.min(a.y, b.y)); y <= y1; y++) {
          for (const i of cells.get(keyOf(x, y)) ?? []) offer(line, s, i);
        }
      }
    };
    for (const line of lines) {
      for (let s = 1; s < line.length; s++) visit(line, s);
    }
    return found;
  };
}

/** From `p` to the nearest point of the segment. */
export function vectorToSegment(
  p: EnuPoint,
  a: EnuPoint,
  b: EnuPoint,
): Nearest {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const along =
    length2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
  const t = Math.max(0, Math.min(1, along));
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return { d: Math.hypot(x, y), x, y };
}
