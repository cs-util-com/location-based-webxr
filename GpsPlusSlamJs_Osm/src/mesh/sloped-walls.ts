/**
 * Walls whose top follows the ground.
 *
 * A wall is as tall as its tag says everywhere along it, so on a hillside its
 * top climbs with the ground. Level from end to end it stands as a cliff at the
 * low end and is buried at the high one: a city wall up a hill was 86 m tall
 * at its foot in place of 10.
 *
 * Two shapes: a line with a thickness (`addBand`), and a wall mapped by its
 * outline (`wallArea`, `addWallArea`).
 *
 * @see sloped-walls.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { isAreaWay, toGeometry } from "../model/osm-geometry.js";
import { barrierFootprints } from "./barrier-shape.js";
import { barrierKind, isSolidBarrier } from "./barriers.js";
import { isBuilding } from "./building-heights.js";
import { drapeArea } from "./draped-area.js";
import { ringToEnu, signedArea2, type EnuFrame, type EnuPoint } from "./enu.js";
import type { MeshBuilder } from "./mesh-data.js";
import { dropClosingPoint } from "./triangulate.js";
import { addWalls } from "./walls.js";

/** The ground under a point of a wall, and its top there, metres. */
export interface WallHeights {
  readonly ground: number;
  readonly top: number;
}

/** `ground` stands in for the ground under the point, where that is unknown. */
export type WallHeightsAt = (point: EnuPoint, ground?: number) => WallHeights;

/** What a wall stands on: the terrain, or a bridge that carries it. */
export type WallFooting = "terrain" | "deck";

/**
 * How far a wall may leave the ground before it is divided, metres. The walls
 * of a flat town stay in one piece.
 */
const STRAIGHT_M = 0.3;

/**
 * How often the ground along a wall is asked for, metres: twice between two
 * heights of the terrain, which has one every 12 m and may bend at each.
 */
const LOOK_STEP_M = 6;

/** How far a wall on a slope goes into the ground, whose mesh has bends. */
const SINK_M = 0.3;

/**
 * An area with a smaller share of the circle of its own outline is a wall and
 * not a tower: a strip 14 times as long as it is wide has 0.2.
 */
const WALL_ROUNDNESS = 0.2;

/** An area that is wider than this is ground with a wall round it, metres. */
const WALL_WIDTH_M = 6;

type Corner = EnuPoint & WallHeights;

/** `addWalls` and `drapeArea` hand back the very corners they are given. */
const topOf = (corner: EnuPoint): number => (corner as Corner).top;
const footOf =
  (sinkM: number) =>
  (corner: EnuPoint): number =>
    (corner as Corner).ground - sinkM;
/** Level ground has no bends; and under a deck a foot would hang out. */
const sinkUnder = (corners: readonly Corner[], footing: WallFooting): number =>
  footing === "deck" ||
  corners.every(({ ground }) => ground === corners[0]!.ground)
    ? 0
    : SINK_M;

const between = (a: EnuPoint, b: EnuPoint, t: number): EnuPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Whether `points` lie on the line between the first and last, in height. */
function isStraight(points: readonly Corner[]): boolean {
  const [a, b] = [points[0]!, points.at(-1)!];
  return points.every(({ ground, top }, i) => {
    const t = i / (points.length - 1);
    return (
      Math.abs(a.ground + (b.ground - a.ground) * t - ground) <= STRAIGHT_M &&
      Math.abs(a.top + (b.top - a.top) * t - top) <= STRAIGHT_M
    );
  });
}

/**
 * The points between `from` and `to`, both included, at which a wall has to
 * bend to follow the ground. An unknown height is that of the nearest known
 * one before it, else after it, else 0.
 */
function bendsOf(
  from: EnuPoint,
  to: EnuPoint,
  heightsAt: WallHeightsAt,
): Corner[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const pieces = Math.max(1, Math.ceil(length / LOOK_STEP_M));
  const sampled = Array.from({ length: pieces + 1 }, (_, k) => {
    const p = k === pieces ? to : between(from, to, k / pieces);
    return { p, heights: heightsAt(p) };
  });
  const isKnown = ({ ground, top }: WallHeights) =>
    Number.isFinite(ground) && Number.isFinite(top);
  let last = sampled.find(({ heights }) => isKnown(heights))?.heights;
  const points = sampled.map(({ p, heights }): Corner => {
    if (isKnown(heights)) last = heights;
    return { ...p, ...(last ?? heightsAt(p, 0)) };
  });
  const bends = [points[0]!];
  let start = 0;
  for (let end = 2; end < points.length; end += 1) {
    if (isStraight(points.slice(start, end + 1))) continue;
    start = end - 1;
    bends.push(points[start]!);
  }
  return [...bends, points.at(-1)!];
}

/**
 * Adds a wall `thicknessM` wide along the line from `from` to `to`, in pieces
 * where the ground bends. Nothing for a line without length.
 */
export function addBand(
  builder: MeshBuilder,
  [from, to]: readonly [EnuPoint, EnuPoint],
  thicknessM: number,
  heightsAt: WallHeightsAt,
  footing: WallFooting,
): void {
  const [quad] = barrierFootprints([from, to], thicknessM);
  if (quad === undefined) return;
  const bends = bendsOf(from, to, heightsAt);
  // ONE BODY, not one per piece: their ends would show as lines across it. The
  // quad starts at the right of `from` and ends at the left of it.
  const [right, left] = [quad[0]!, quad[3]!].map((side) =>
    bends.map((bend): Corner => ({
      ...bend,
      x: bend.x + side.x - from.x,
      y: bend.y + side.y - from.y,
    })),
  ) as [Corner[], Corner[]];
  const ring = [...right, ...left.reverse()];
  addWalls(builder, ring, footOf(sinkUnder(bends, footing)), topOf, true);
  const last = ring.length - 1;
  addTop(
    builder,
    ring,
    bends
      .slice(1)
      .flatMap((_, i) => [i, i + 1, last - i - 1, i, last - i - 1, last - i]),
  );
}

/** Adds the upper side of a wall; `indices` are counter-clockwise. */
function addTop(
  builder: MeshBuilder,
  corners: readonly EnuPoint[],
  indices: readonly number[],
): void {
  const at = corners.map((p) => builder.vertex(p.x, topOf(p), p.y, 0, 1, 0));
  for (let i = 0; i + 2 < indices.length; i += 3) {
    // Handed over clockwise: `MeshBuilder` reflects north onto -z.
    builder.triangle(
      at[indices[i]!]!,
      at[indices[i + 2]!]!,
      at[indices[i + 1]!]!,
    );
  }
}

/** What the tags say: a wall, given by its outline, without a pitched roof. */
function mayBeWallArea(feature: OsmFeature): boolean {
  const { type, tags } = feature;
  const kind = barrierKind(tags);
  // A closed wall or hedge is a line round a yard, unless the map says more.
  const isArea =
    kind === "city_wall" ||
    ((kind === "wall" || kind === "hedge") &&
      (tags["area"] === "yes" || isBuilding(feature)));
  return (
    isArea &&
    isSolidBarrier(feature) &&
    (tags["roof:shape"] ?? "flat") === "flat" &&
    (type !== "way" || isAreaWay(feature))
  );
}

/**
 * The polygons of a wall that the map gives by its outline, in ENU metres:
 * long and thin, and without a pitched roof. Undefined for everything else, a
 * tower of the wall and a walled yard among them.
 */
export function wallArea(
  feature: OsmFeature,
  frame: EnuFrame,
): EnuPoint[][][] | undefined {
  if (!mayBeWallArea(feature)) return undefined;
  const result = toGeometry(feature);
  if (!result.ok) return undefined;
  const { geometry } = result;
  const polygons =
    geometry.kind === "polygon"
      ? [geometry.rings]
      : geometry.kind === "multipolygon"
        ? geometry.polygons
        : [];
  const areas = polygons.map((rings) =>
    rings.map((ring) => dropClosingPoint(ringToEnu(ring, frame))),
  );
  return areas.length > 0 && areas.every(isLongAndThin) ? areas : undefined;
}

function isLongAndThin(rings: readonly (readonly EnuPoint[])[]): boolean {
  let [area, around] = [0, 0];
  rings.forEach((ring, r) => {
    area += (r === 0 ? 0.5 : -0.5) * Math.abs(signedArea2(ring));
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      around += Math.hypot(b.x - a.x, b.y - a.y);
    });
  });
  return (
    area > 0 &&
    (4 * Math.PI * area) / around ** 2 < WALL_ROUNDNESS &&
    (2 * area) / around <= WALL_WIDTH_M
  );
}

/** Adds one polygon of a `wallArea`. Returns the ears `triangulate` forced. */
export function addWallArea(
  builder: MeshBuilder,
  rings: readonly (readonly EnuPoint[])[],
  heightsAt: WallHeightsAt,
  footing: WallFooting,
): number {
  const sides = rings.map((ring) =>
    ring.map((a, i) => bendsOf(a, ring[(i + 1) % ring.length]!, heightsAt)),
  );
  const cap = drapeArea(sides);
  if (cap.indices.length === 0) return cap.forcedEars;
  const bent = sides.map((ring) => ring.flatMap((side) => side.slice(0, -1)));
  const footAt = footOf(sinkUnder(bent.flat(), footing));
  bent.forEach((ring, r) => {
    addWalls(builder, ring, footAt, topOf, r === 0);
  });
  addTop(builder, cap.vertices, cap.indices);
  return cap.forcedEars;
}
