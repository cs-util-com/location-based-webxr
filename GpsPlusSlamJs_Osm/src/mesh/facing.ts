/**
 * Which way an object at a mapped node faces when the map does not say.
 *
 * WHY A RULE. A yaw drawn from the node's id turns a row of benches every way
 * at once, with half of them facing a wall. Benches, boards and statues are
 * put up for people who come along a path, so the path is the guess.
 *
 * MEASURED against nodes that carry a `direction`, in ten cities: the nearest
 * path within 10 m is right (within 45 degrees) for about 73 % of the benches,
 * where chance gives 25 %. A machine or board standing against a wall faces
 * away from it, but only when the wall is within about a metre; further out
 * the path is the better guess for those as well.
 *
 * @see facing.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { isBuilding } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { isRoad } from "./roads.js";

/** A path or, failing that, a wall further than this says nothing, metres. */
export const FACING_REACH_M = 10;
/** A machine or board this close to a wall stands against it, metres. */
export const FACING_WALL_M = 1;
/** Closer to a line than this, the side it lies on is mapping noise, metres. */
const ON_LINE_M = 0.3;
const ON_WALL_M = 0.02;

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
interface Nearest {
  readonly d: number;
  readonly x: number;
  readonly y: number;
}

/**
 * The yaw of each item, radians in `[0, 2 pi)`, or undefined where neither a
 * path nor a wall is near enough. A model's front is its local north at yaw 0.
 */
export function facingYaws(
  items: readonly FacingItem[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
): (number | undefined)[] {
  if (items.length === 0) return [];
  const near = nearestTo(items);
  const paths = near(linesOf(features, isPath, frame), ON_LINE_M);
  const walls = near(linesOf(features, isBuilding, frame), ON_WALL_M);
  return items.map((item, i) => {
    const path = paths[i];
    const wall = walls[i];
    const against =
      wall !== undefined &&
      wall.d <= FACING_WALL_M &&
      WALL_FIRST_KINDS.has(item.kind);
    if (path !== undefined && !against) return yawTowards(path.x, path.y);
    return wall === undefined ? undefined : yawTowards(-wall.x, -wall.y);
  });
}

/**
 * A way people go along. A relation is the outline of a square, which they
 * cross; `isRoad` leaves out a square mapped as a way.
 */
const isPath = (feature: OsmFeature) =>
  feature.type === "way" && isRoad(feature);

const yawTowards = (x: number, y: number) => normalYaw(-Math.atan2(x, y));

/** Any yaw in radians as the same one in `[0, 2 pi)`. */
export function normalYaw(yaw: number): number {
  const turn = 2 * Math.PI;
  // The outer remainder: adding a turn to a tiny negative rounds to a turn.
  return ((yaw % turn) + turn) % turn;
}

/** The surface lines of the features `owns` takes, in ENU metres. */
function* linesOf(
  features: readonly OsmFeature[],
  owns: (feature: OsmFeature) => boolean,
  frame: EnuFrame,
): Generator<EnuPoint[]> {
  for (const feature of features) {
    if (feature.type === "node") continue;
    if (!owns(feature) || isBelowSurface(feature)) continue;
    const lines: readonly (readonly LatLng[])[] =
      feature.type === "way"
        ? [feature.geometry]
        : feature.members.flatMap((m) =>
            m.type === "way" && m.geometry !== undefined ? [m.geometry] : [],
          );
    for (const line of lines) yield line.map((p) => frame.toEnu(p));
  }
}

/**
 * For a set of lines, each item's nearest point on them within reach.
 *
 * Each ITEM is hashed into its cell and the eight around it, so a segment looks
 * up only the cells it runs through: there are far fewer items than segments,
 * and most segments have none beside them.
 */
function nearestTo(items: readonly FacingItem[]) {
  const cellOf = (metres: number) => Math.floor(metres / FACING_REACH_M);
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

  return (lines: Iterable<EnuPoint[]>, minM: number) => {
    const best: (Nearest | undefined)[] = items.map(() => undefined);
    const offer = (a: EnuPoint, b: EnuPoint, i: number) => {
      const found = vectorToSegment(items[i]!.position, a, b);
      if (found.d <= (best[i]?.d ?? FACING_REACH_M)) best[i] = found;
    };
    const visit = (a: EnuPoint, b: EnuPoint) => {
      const x1 = cellOf(Math.max(a.x, b.x));
      const y1 = cellOf(Math.max(a.y, b.y));
      for (let x = cellOf(Math.min(a.x, b.x)); x <= x1; x++) {
        for (let y = cellOf(Math.min(a.y, b.y)); y <= y1; y++) {
          for (const i of cells.get(keyOf(x, y)) ?? []) offer(a, b, i);
        }
      }
    };
    for (const line of lines) {
      for (let s = 1; s < line.length; s++) visit(line[s - 1]!, line[s]!);
    }
    return best.map((n) => (n !== undefined && n.d >= minM ? n : undefined));
  };
}

/** From `p` to the nearest point of the segment. */
function vectorToSegment(p: EnuPoint, a: EnuPoint, b: EnuPoint): Nearest {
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
