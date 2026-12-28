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
import {
  dedupe,
  isRoad,
  pedestrianAreaLiftM,
  roadMarkingLiftM,
} from "./roads.js";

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
/** The gauges believed, metres: from a miniature railway to over any in use. */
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
/** The most a bed may come over the ground of a road, less than its own drop. */
const OVER_CROSSING_M = 0.004;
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

/** One beam, which carries its train and nothing else. */
export function isMonorail({ tags }: OsmFeature): boolean {
  return tags["railway"] === "monorail";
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
    !isMonorail(feature) &&
    (embedded ?? "no") === "no" &&
    !isRoad(feature)
  );
}

export interface BuildRailTracksOptions extends GroundHeights {
  readonly frame: EnuFrame;
  /**
   * The ground of the roads at a point that a track can lie in
   * (`RoadGround.heightsAt`). Absent: no track runs in a road.
   */
  readonly roadHeightsAt?: (
    p: EnuPoint,
    track: OsmFeatureKey,
  ) => readonly number[];
  /** The step between the ranks of the roads (`BuildRoadsOptions`). */
  readonly rankStepM?: number;
}

/** One track's bed, or its rails (a monorail: its beam). */
export interface RailTrackPart {
  readonly feature: OsmFeatureKey;
  readonly part: "bed" | "rails";
  readonly mesh: MeshData;
  /** The strip of ground the whole track takes, without a lift. */
  readonly covers: () => MeshData;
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
    const onBed = hasBed(feature);
    const spotAt = spotsOf(feature, onBed, options);
    const line = divided(
      dedupe(feature.geometry.map((p) => options.frame.toEnu(p))),
      half,
      spotAt,
    );
    if (line.length < 2) continue;
    const key = featureKey(feature);
    const sections = crossSections(line, half, spotAt);
    const bedAt = (liftM: number): MeshData =>
      stripsMesh(sections, [[-1, 1]], (_p, h) => h + liftM);
    const covers = () => bedAt(0);
    if (onBed) {
      parts.push({ feature: key, part: "bed", mesh: bedAt(bedLiftM), covers });
    }
    const rail = (centreM: number, widthM: number): Strip => [
      (centreM - widthM / 2) / half,
      (centreM + widthM / 2) / half,
    ];
    const liftM =
      streetM + (onBed ? RAIL_ON_BED_OVER_STREET_M : RAIL_OVER_STREET_M);
    const mesh = stripsMesh(
      sections,
      isMonorail(feature)
        ? [rail(0, BEAM_WIDTH_M)]
        : [rail(-gauge / 2, RAIL_WIDTH_M), rail(gauge / 2, RAIL_WIDTH_M)],
      (p, h) => {
        const { railM, inRoad } = spotAt(p);
        return (inRoad ? Math.max(h, railM) : h) + liftM;
      },
    );
    parts.push({ feature: key, part: "rails", mesh, covers });
  }
  return parts;
}

/** What a track lies on at a point. */
interface Spot {
  /** The bed's: the ground (or the bridge), and a road where that is lower. */
  readonly bedM: number;
  /** The rails': the ground, and a road where that is higher. */
  readonly railM: number;
  /** The most a straight piece of bed may have here. */
  readonly mostM: number;
  readonly inRoad: boolean;
}

type SpotAt = (p: EnuPoint) => Spot;

function spotsOf(
  feature: Way,
  onBed: boolean,
  options: BuildRailTracksOptions,
): SpotAt {
  const sample = groundFor(feature, options);
  const key = featureKey(feature);
  return (p) => {
    const sampled = sample?.(options.frame.toLatLng(p)) ?? 0;
    const groundM = Number.isFinite(sampled) ? sampled : 0;
    let [bedM, railM, mostM, inRoad] = [groundM, groundM, Infinity, false];
    for (const roadM of options.roadHeightsAt?.(p, key) ?? []) {
      if (Math.abs(roadM - groundM) > SAME_LEVEL_M) continue;
      inRoad = true;
      railM = Math.max(railM, roadM);
      if (!onBed) continue;
      bedM = Math.min(bedM, roadM);
      mostM = Math.min(mostM, roadM + OVER_CROSSING_M);
    }
    return { bedM, railM, mostM: Math.min(mostM, bedM + FLOATING_M), inRoad };
  };
}

const between = (a: EnuPoint, b: EnuPoint, t: number): EnuPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/**
 * The line with a point wherever a straight piece would leave the ground, on
 * its middle or on either edge of the bed.
 */
function divided(
  line: readonly EnuPoint[],
  half: number,
  spotAt: SpotAt,
): EnuPoint[] {
  const out: EnuPoint[] = line.slice(0, 1);
  const add = (a: EnuPoint, b: EnuPoint): void => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length >= 2 * MIN_PIECE_M && !liesOnGround(a, b, half, spotAt)) {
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
  spotAt: SpotAt,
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
    const [start, end] = [spotAt(from), spotAt(to)];
    twist += Math.sign(side) * (end.bedM - start.bedM);
    for (let k = 1; k < probes; k += 1) {
      const t = k / probes;
      const spot = spotAt(between(from, to, t));
      const bedM = start.bedM + (end.bedM - start.bedM) * t;
      const railM = start.railM + (end.railM - start.railM) * t;
      if (
        spot.bedM - bedM > BURIED_M ||
        spot.railM - railM > BURIED_M ||
        railM - spot.railM > FLOATING_M ||
        bedM > spot.mostM
      ) {
        return false;
      }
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
  spotAt: SpotAt,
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
    const [l, r] = [spotAt(left), spotAt(right)];
    // A ridge along the track would run through the bed: it lies on that, but
    // never over a road.
    const ridgeM = Math.max(0, spotAt(p).bedM - (l.bedM + r.bedM) / 2);
    const [leftM, rightM] = [l, r].map(({ bedM, inRoad }) =>
      inRoad ? bedM : bedM + ridgeM,
    ) as [number, number];
    return { left, right, leftM, rightM };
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
