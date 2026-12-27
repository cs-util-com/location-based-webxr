/**
 * Railway tracks as a ballast bed with two rails, tram tracks as two rails in
 * the street.
 *
 * @see rail-tracks.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { groundFor, type GroundHeights } from "./ground-for.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { isRoad, pedestrianAreaLiftM, roadMarkingLiftM } from "./roads.js";

type Way = Extract<OsmFeature, { type: "way" }>;

/**
 * The `railway` values of a track trains run on. NOT `disused`, `abandoned`,
 * `razed`, `proposed` or `construction`, which are values of the same key.
 */
const TRACKS_IN_USE: ReadonlySet<string> = new Set([
  "rail",
  "light_rail",
  "subway",
  "tram",
  "narrow_gauge",
  "funicular",
  "monorail",
  "preserved",
]);

/** Metres between the rails where the map does not say (standard gauge). */
const STANDARD_GAUGE_M = 1.435;
/** The gauges believed, metres: a miniature railway to twice the widest. */
const MIN_GAUGE_M = 0.3;
const MAX_GAUGE_M = 3;

/** How much wider than its gauge a ballast bed is, metres. */
const BED_MARGIN_M = 1.6;
/** A drawn rail's width, metres: over twice a real head, to be seen at all. */
const RAIL_WIDTH_M = 0.18;
/** The width of a monorail's one beam, metres. */
const BEAM_WIDTH_M = 0.8;

/**
 * The bed this far UNDER the squares, and they under every road, so a level
 * crossing stays a street. The surface under a bridge's ways is lower still.
 */
const BED_UNDER_SQUARES_M = 0.01;
/**
 * The rails this far OVER the paint of the roads, and that over every road.
 * Over a bed higher: where two tracks meet, each follows the ground in its own
 * pieces, and the bed of the one would cover the rails of the other.
 */
const RAIL_OVER_STREET_M = 0.01;
const RAIL_ON_BED_OVER_STREET_M = 0.055;

/**
 * The most the ground may rise over a straight piece of track, and fall under
 * it, metres: a bed under the ground is gone, one over it is not seen to be.
 */
const BURIED_M = 0.05;
const FLOATING_M = 0.12;
/**
 * The most a straight piece may twist from edge to edge, metres: a twisted bed
 * is two flat triangles, and one of them comes up between the rails.
 */
const TWIST_M = 0.3;
/** The ground is looked at this often along a piece, metres. */
const PROBE_M = 4;
/** A track is not divided below this length, metres. */
const MIN_PIECE_M = 1.5;
/** A road this far over the track is another level, not one it runs in. */
const SAME_LEVEL_M = 0.5;
/** The most a corner reaches out, in widths: a track does not turn sharply. */
const MAX_MITRE = 2;

/**
 * Whether trains run or ran here. A bridge still stands when its track is
 * marked `disused=yes`, so the bridges ask this and the drawing `isRailTrack`.
 */
export function isTrackKind(tags: OsmTags): boolean {
  return TRACKS_IN_USE.has(tags["railway"] ?? "");
}

/** Whether this is a track in use, at or above the surface. */
export function isRailTrack(feature: OsmFeature): feature is Way {
  const { type, tags } = feature;
  return (
    type === "way" &&
    isTrackKind(tags) &&
    tags["disused"] !== "yes" &&
    tags["abandoned"] !== "yes" &&
    tags["area"] !== "yes" &&
    !isBelowSurface(feature)
  );
}

/** Metres between the rails; the first of several gauges. */
export function railGaugeM(tags: OsmTags): number {
  const mapped = Number.parseFloat(tags["gauge"] ?? "") / 1000;
  return mapped >= MIN_GAUGE_M && mapped <= MAX_GAUGE_M
    ? mapped
    : STANDARD_GAUGE_M;
}

/** A track in a street has no bed: its rails lie in the paving. */
function hasBed(feature: Way): boolean {
  const { railway, embedded } = feature.tags;
  return (
    railway !== "tram" &&
    railway !== "monorail" &&
    (embedded ?? "no") === "no" &&
    !isRoad(feature)
  );
}

export interface BuildRailTracksOptions extends GroundHeights {
  readonly frame: EnuFrame;
  /**
   * The highest road ground at a point that is not over `maxM`
   * (`RoadGround.highestAt`). Absent: no track runs in a road.
   */
  readonly roadHeightAt?: (p: EnuPoint, maxM: number) => number | undefined;
  /** The step between the ranks of the roads (`BuildRoadsOptions`). */
  readonly rankStepM?: number;
}

/** One track's bed, or its rails (a monorail: its beam). */
export interface RailTrackPart {
  readonly feature: OsmFeatureKey;
  readonly part: "bed" | "rails";
  readonly mesh: MeshData;
}

/**
 * The tracks in `features`, in input order: a bed where there is one, then
 * the rails. Both take their heights from the same cross-sections, so the
 * rails never sink into their own bed. A way without two different points
 * brings nothing; a height that is not a number reads as 0.
 */
export function buildRailTracks(
  features: Iterable<OsmFeature>,
  options: BuildRailTracksOptions,
): RailTrackPart[] {
  const parts: RailTrackPart[] = [];
  const bedLiftM = pedestrianAreaLiftM(options.rankStepM) - BED_UNDER_SQUARES_M;
  const streetM = roadMarkingLiftM(options.rankStepM);
  for (const feature of features) {
    if (!isRailTrack(feature)) continue;
    const gauge = railGaugeM(feature.tags);
    const half = (gauge + BED_MARGIN_M) / 2;
    const heights = trackHeights(feature, options);
    const line = divided(
      withoutRepeats(feature.geometry.map((p) => options.frame.toEnu(p))),
      half,
      heights.rail,
    );
    if (line.length < 2) continue;
    const key = featureKey(feature);
    const sections = crossSections(line, half, heights.ground);
    const onBed = hasBed(feature);
    if (onBed) {
      const mesh = stripsMesh(sections, [[-1, 1]], (_p, h) => h + bedLiftM);
      parts.push({ feature: key, part: "bed", mesh });
    }
    const rail = (centreM: number, widthM: number): Strip => [
      (centreM - widthM / 2) / half,
      (centreM + widthM / 2) / half,
    ];
    const liftM =
      streetM + (onBed ? RAIL_ON_BED_OVER_STREET_M : RAIL_OVER_STREET_M);
    const mesh = stripsMesh(
      sections,
      feature.tags["railway"] === "monorail"
        ? [rail(0, BEAM_WIDTH_M)]
        : [rail(-gauge / 2, RAIL_WIDTH_M), rail(gauge / 2, RAIL_WIDTH_M)],
      (p, h) => heights.onRoad(p, h) + liftM,
    );
    parts.push({ feature: key, part: "rails", mesh });
  }
  return parts;
}

type HeightAtPoint = (p: EnuPoint) => number;

/** What a track lies on: the ground (or its bridge), and a road over that. */
function trackHeights(
  feature: Way,
  options: BuildRailTracksOptions,
): {
  readonly ground: HeightAtPoint;
  readonly onRoad: (p: EnuPoint, groundM: number) => number;
  readonly rail: HeightAtPoint;
} {
  const sample = groundFor(feature, options);
  const ground = (p: EnuPoint): number => {
    const height = sample?.(options.frame.toLatLng(p)) ?? 0;
    return Number.isFinite(height) ? height : 0;
  };
  const onRoad = (p: EnuPoint, groundM: number): number =>
    Math.max(
      groundM,
      options.roadHeightAt?.(p, groundM + SAME_LEVEL_M) ?? groundM,
    );
  return { ground, onRoad, rail: (p) => onRoad(p, ground(p)) };
}

const between = (a: EnuPoint, b: EnuPoint, t: number): EnuPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function withoutRepeats(points: readonly EnuPoint[]): EnuPoint[] {
  return points.filter((p, i) => {
    const before = points[i - 1];
    return (
      before === undefined || Math.hypot(p.x - before.x, p.y - before.y) > 1e-6
    );
  });
}

/**
 * The line with a point wherever a straight piece would leave the ground, on
 * its middle or on either edge of the bed.
 */
function divided(
  line: readonly EnuPoint[],
  half: number,
  heightAt: HeightAtPoint,
): EnuPoint[] {
  const out: EnuPoint[] = line.slice(0, 1);
  const add = (a: EnuPoint, b: EnuPoint): void => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length >= 2 * MIN_PIECE_M && !liesOnGround(a, b, half, heightAt)) {
      const middle = between(a, b, 0.5);
      add(a, middle);
      add(middle, b);
    } else {
      out.push(b);
    }
  };
  for (let i = 1; i < line.length; i += 1) add(line[i - 1]!, line[i]!);
  return out;
}

/** Whether one straight piece, `half` wide to each side, follows the ground. */
function liesOnGround(
  a: EnuPoint,
  b: EnuPoint,
  half: number,
  heightAt: HeightAtPoint,
): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const probes = Math.max(4, Math.ceil(length / PROBE_M));
  let twist = 0;
  for (const side of [0, half, -half]) {
    const aside = (p: EnuPoint): EnuPoint => ({
      x: p.x - ((b.y - a.y) / length) * side,
      y: p.y + ((b.x - a.x) / length) * side,
    });
    const [from, to] = [aside(a), aside(b)];
    const [start, end] = [heightAt(from), heightAt(to)];
    twist += Math.sign(side) * (end - start);
    for (let k = 1; k < probes; k += 1) {
      const t = k / probes;
      const over = heightAt(between(from, to, t)) - (start + (end - start) * t);
      if (over > BURIED_M || over < -FLOATING_M) return false;
    }
  }
  return Math.abs(twist) <= TWIST_M;
}

/** A track's two edges at one point of its line, with the ground there. */
interface Section {
  readonly left: EnuPoint;
  readonly right: EnuPoint;
  readonly leftM: number;
  readonly rightM: number;
}

/** One section per point, across the bisector of the turn there. */
function crossSections(
  line: readonly EnuPoint[],
  half: number,
  ground: HeightAtPoint,
): Section[] {
  const normals = line.slice(1).map((b, i) => {
    const a = line[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  });
  return line.map((p, i) => {
    const before = normals[i - 1] ?? normals[i]!;
    const after = normals[i] ?? before;
    const sum = { x: before.x + after.x, y: before.y + after.y };
    // The square of the bisector's length is 2 + 2 cos(turn): 0 where the
    // line turns back on itself, and then the first normal serves.
    const square = sum.x * sum.x + sum.y * sum.y;
    const scale = Math.min(2 / square, MAX_MITRE / Math.sqrt(square)) * half;
    const across =
      square > 1e-6
        ? { x: sum.x * scale, y: sum.y * scale }
        : { x: before.x * half, y: before.y * half };
    const left = { x: p.x + across.x, y: p.y + across.y };
    const right = { x: p.x - across.x, y: p.y - across.y };
    const [leftM, rightM] = [ground(left), ground(right)];
    // A ridge along the track would run through the bed: it lies on that.
    const ridgeM = Math.max(0, ground(p) - (leftM + rightM) / 2);
    return { left, right, leftM: leftM + ridgeM, rightM: rightM + ridgeM };
  });
}

/** A strip's two edges, from -1 (right edge of the bed) to 1 (left). */
type Strip = readonly [number, number];

/** Strips along the sections; `heightOf` gets a point and its ground. */
function stripsMesh(
  sections: readonly Section[],
  strips: readonly Strip[],
  heightOf: (p: EnuPoint, groundM: number) => number,
): MeshData {
  const builder = new MeshBuilder();
  for (const strip of strips) {
    let before: readonly [number, number] | undefined;
    for (const { left, right, leftM, rightM } of sections) {
      const [r, l] = strip.map((side) => {
        const t = (side + 1) / 2;
        const p = between(right, left, t);
        const height = heightOf(p, rightM + (leftM - rightM) * t);
        return builder.vertex(p.x, height, p.y, 0, 1, 0);
      }) as [number, number];
      if (before !== undefined) {
        // Clockwise in plan: `MeshBuilder` turns north round (`roads.ts`).
        builder.triangle(before[0], l, r);
        builder.triangle(before[0], before[1], l);
      }
      before = [r, l];
    }
  }
  return builder.build();
}
