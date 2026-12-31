/**
 * Where the objects at mapped nodes stand and which way they face, together:
 * first every object gets its direction (the mapped one, else `facing.ts`,
 * else one from its id), then a bin that would stand in front of a bench or
 * behind it goes to the bench's side.
 *
 * WHY A MAPPED PLACE IS CHANGED AT ALL. A bin stands beside its bench: of
 * those within 3 m of a bench with a mapped direction, 96 % do. One before it
 * is a metre of mapping noise, or the bench's direction is a wrong guess.
 *
 * THE SAME FOR EVERYONE. Everything is decided from what the map says within
 * {@link LAYOUT_REACH_M} of the object, never from where another bin was moved
 * to, so neither the order of the features nor what lies further off matters.
 *
 * @see furniture-layout.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { isSolidBarrier } from "./barriers.js";
import { isBuilding } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  BENCH_KIND,
  BESIDE_REACH_M,
  BIN_KIND,
  facingYaws,
  isHidden,
  isPath,
  isWaterOrFountain,
  linesOf,
  nearSegments,
  normalYaw,
  vectorToSegment,
} from "./facing.js";
import { stableRotationY } from "./stable-jitter.js";

/**
 * How far around an object the map can change its place or direction, metres:
 * a bin asks for a rival bin (up to 6.6 m), that one for its bench (3 m), and
 * that for a fountain (12 m). With room to spare.
 */
export const LAYOUT_REACH_M = 25;

/** How far from the middle of a bench a bin beside it stands, metres. */
const BESIDE_M = 1.2;
/** How far before or behind that line it may stand, metres. */
const BENCH_DEPTH_M = 0.35;
/** What a bin keeps clear of a wall, of a path's middle and of an object. */
const WALL_CLEAR_M = 0.5;
const PATH_CLEAR_M = 0.75;
const OBJECT_CLEAR_M = 0.6;

export interface LayoutItem {
  readonly feature: OsmFeature & { readonly type: "node" };
  /** `key=value`, as `poiKind` returns. */
  readonly kind: string;
  readonly position: EnuPoint;
  /** The mapped direction as a yaw, which nothing overrules. */
  readonly mappedYaw?: number | undefined;
}

export interface Placed {
  readonly position: EnuPoint;
  /** The same place on the earth, for the height of the ground there. */
  readonly at: LatLng;
  readonly isMoved: boolean;
  /** Radians in `[0, 2 pi)`. A model's front is its local north at yaw 0. */
  readonly yaw: number;
}

interface Bench {
  readonly position: EnuPoint;
  /** The unit vectors to its right and to its front. */
  readonly right: EnuPoint;
  readonly front: EnuPoint;
}

/**
 * The place and yaw of each item. `items` has to hold EVERY bench and bin
 * among the features: they decide about each other.
 */
export function layoutFurniture(
  items: readonly LayoutItem[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
): Placed[] {
  const facing = facingYaws(items, features, frame);
  const placed = items.map((item, i): Placed => {
    const { feature, position, mappedYaw } = item;
    const yaw =
      mappedYaw === undefined
        ? (facing[i] ?? stableRotationY(featureKey(feature)))
        : normalYaw(mappedYaw);
    return { position, at: feature.position, isMoved: false, yaw };
  });
  const benches = placed.flatMap(({ position, yaw }, i): Bench[] =>
    items[i]!.kind !== BENCH_KIND
      ? []
      : [
          {
            position,
            right: { x: Math.cos(yaw), y: Math.sin(yaw) },
            front: { x: -Math.sin(yaw), y: Math.cos(yaw) },
          },
        ],
  );
  const moves = binMoves(items, benches, features, frame);
  return placed.map((item, i) => {
    const position = moves.get(items[i]!);
    if (position === undefined) return item;
    const at = frame.toLatLng(position);
    return { ...item, position, at, isMoved: true };
  });
}

/** The bins that move, and where to. */
function binMoves(
  items: readonly LayoutItem[],
  benches: readonly Bench[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
): Map<LayoutItem, EnuPoint> {
  const bins = items.filter(({ kind }) => kind === BIN_KIND);
  const near = nearSegments(bins)(benches.map((b) => [b.position, b.position]));
  const benchAt = new Map(benches.map((bench) => [bench.position, bench]));
  const wrong = bins.flatMap((bin, i) => {
    const around = near[i]!.sort(
      (p, q) => p.d - q.d || p.x - q.x || p.y - q.y,
    ).map(({ a }) => benchAt.get(a)!);
    const bench = around.find((b) => isBeforeOrBehind(b, bin.position));
    return bench === undefined ? [] : [{ bin, bench, around }];
  });
  if (wrong.length === 0) return new Map();

  const isFree = freePlaces(
    wrong.map(({ bin }) => bin),
    features,
    frame,
  );
  const wanted = wrong.flatMap(({ bin, bench, around }, i) => {
    const place = besidePlaces(bench, bin.position).find(
      (p) => !around.some((b) => isBeforeOrBehind(b, p)) && isFree(i, p),
    );
    return place === undefined ? [] : [{ bin, place }];
  });
  // TWO BINS FOR ONE PLACE: the lower id has it, whether or not a third bin
  // keeps it from there. Asking further would tie far bins to one another.
  return new Map(
    wanted
      .filter(
        ({ bin, place }) =>
          !wanted.some(
            (rival) =>
              rival.bin.feature.id < bin.feature.id &&
              distance(rival.place, place) < OBJECT_CLEAR_M,
          ),
      )
      .map(({ bin, place }) => [bin, place]),
  );
}

const distance = (p: EnuPoint, q: EnuPoint) => Math.hypot(p.x - q.x, p.y - q.y);

/** `p` as metres to the right of a bench and to its front. */
function seenFrom({ position, right, front }: Bench, p: EnuPoint) {
  const [x, y] = [p.x - position.x, p.y - position.y];
  return {
    aside: x * right.x + y * right.y,
    ahead: x * front.x + y * front.y,
  };
}

function isBeforeOrBehind(bench: Bench, p: EnuPoint): boolean {
  const { aside, ahead } = seenFrom(bench, p);
  // A place right beside the bench is beside it, whatever the last bit says.
  return Math.abs(aside) < BESIDE_M - 1e-6 && Math.abs(ahead) <= BESIDE_REACH_M;
}

/** The nearest place at each side of the bench, the nearer side first. */
function besidePlaces(bench: Bench, from: EnuPoint): EnuPoint[] {
  const { aside, ahead } = seenFrom(bench, from);
  const nearer = aside >= 0 ? BESIDE_M : -BESIDE_M;
  const along = Math.max(-BENCH_DEPTH_M, Math.min(BENCH_DEPTH_M, ahead));
  return [nearer, -nearer]
    .map((side) => ({
      x: bench.position.x + side * bench.right.x + along * bench.front.x,
      y: bench.position.y + side * bench.right.y + along * bench.front.y,
    }))
    .filter((place) => distance(place, from) <= BESIDE_REACH_M);
}

/**
 * Whether bin `i` can go straight to a place and stand there: no wall, house,
 * water or path in between or too close, and nothing else on the spot.
 */
function freePlaces(
  bins: readonly LayoutItem[],
  features: readonly OsmFeature[],
  frame: EnuFrame,
) {
  const near = nearSegments(bins);
  const isInTheWay = (f: OsmFeature) =>
    f.type !== "node" &&
    (isSolidBarrier(f) || isBuilding(f) || isWaterOrFountain(f));
  const isObject = (f: OsmFeature) =>
    f.type === "node" && Object.keys(f.tags).length > 0 && !isBelowSurface(f);
  const walls = near(linesOf(features, isInTheWay, frame));
  const paths = near(linesOf(features, isPath, frame));
  const objects = near(linesOf(features, isObject, frame));
  return (i: number, place: EnuPoint): boolean => {
    const from = bins[i]!.position;
    const [x, y] = [place.x - from.x, place.y - from.y];
    const way = { x, y, d: Math.hypot(x, y) };
    const clears = (segments: (typeof walls)[number], metres: number) =>
      !segments.some(({ a, b }) => vectorToSegment(place, a, b).d < metres);
    return (
      !isHidden(from, way, [...walls[i]!, ...paths[i]!]) &&
      clears(walls[i]!, WALL_CLEAR_M) &&
      clears(paths[i]!, PATH_CLEAR_M) &&
      // Its own node is the one it leaves.
      clears(
        objects[i]!.filter(({ d }) => d > 0),
        OBJECT_CLEAR_M,
      )
    );
  };
}
