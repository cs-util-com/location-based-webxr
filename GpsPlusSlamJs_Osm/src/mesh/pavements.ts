/**
 * A paved band along both sides of a city street: from the carriageway to the
 * mapped footpath beside it, or a usual pavement's width where none is mapped.
 * Without it the bare ground shows between a street and its houses.
 *
 * THE MAP WINS over the guess: `sidewalk=no` draws none, a side it names alone
 * gets the only band, and grass, water or a field beside the street stays.
 * Where the map says nothing, only the streets of a dense town have one
 * (`DENSE_TOWN_MIN_SHARE`).
 *
 * @see pavements.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import type { Bbox } from "../spatial/clip.js";
import { minMaxOf } from "../utils/min-max.js";
import { builtShareAt, DENSE_TOWN_MIN_SHARE } from "./built-up-ground.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  paintedPolygons,
  footprintShares,
  groundClassOf,
  groundTintBox,
  type GroundClass,
  type EnuBox,
} from "./ground-tint.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { splitOnRises, type Triangle } from "./on-rises.js";
import {
  dedupe,
  isPedestrianPath,
  isRoad,
  ROAD_RANK_STEP_M,
  roadWidthM,
} from "./roads.js";

/** The width of a pavement where no footpath is mapped, metres. */
export const PAVEMENT_WIDTH_M = 3;

/** A footpath farther from the carriageway than this is another path, metres. */
export const PAVEMENT_GAP_M = 7;

/** The streets that have a pavement in a town. */
const STREETS: ReadonlySet<string> = new Set([
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "unclassified",
  "residential",
  "living_street",
  "busway",
]);

/** The longest piece of a band on even ground, metres: the grid's spacing. */
const PIECE_M = 12;

/**
 * The most the ground may rise over a band before it gets more points, metres.
 * A page draws its bands about 7 cm over the ground, so what is left of the
 * ground is specks. Streets allow half as much, which costs a third of the
 * triangles more (`pavements.ts.md` has the sweep).
 */
const BAND_RISE_M = 0.09;

/** The band starts this far under the carriageway, so no seam shows, metres. */
const UNDER_ROAD_M = 0.15;

/** cos of the largest angle between a street and the footpath beside it. */
const PARALLEL_COS = Math.cos((25 * Math.PI) / 180);

/** What stays as it is beside a street, though the town is dense. */
const KEPT_GROUND: ReadonlySet<GroundClass> = new Set<GroundClass>([
  "meadow",
  "grass",
  "park",
  "orchard",
  "allotments",
  "cemetery",
  "farmland",
  "wood",
  "scrub",
  "wetland",
  "sand",
  "water",
  "pitch",
  "court",
  "clay",
  "playground",
]);

export interface BuildPavementsOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** The fetched bbox: how dense a town is, is asked inside it. */
  readonly window: Bbox;
  /** Whether a bridge or its ramp carries the way: it has its own surface. */
  readonly isCarried?: (feature: OsmFeature) => boolean;
  /** Metres over the ground. Default `pavementLiftM()`. */
  readonly liftM?: number;
}

/** One street's bands as a mesh. */
export interface Pavement {
  readonly feature: OsmFeatureKey;
  readonly mesh: MeshData;
}

/** Two steps under the lowest path, so every street and square covers it. */
export function pavementLiftM(rankStepM = ROAD_RANK_STEP_M): number {
  return -2 * rankStepM;
}

/** What the tags say of one side: a band, none, or nothing. */
type SideRule = "yes" | "no" | undefined;

/** The rule of the left and the right side (`sidewalk`, `sidewalk:left`...). */
export function pavementSides(tags: OsmTags): readonly [SideRule, SideRule] {
  const read = (value: string | undefined): SideRule =>
    value === undefined
      ? undefined
      : value === "no" || value === "none"
        ? "no"
        : "yes";
  const all = tags["sidewalk"] ?? tags["sidewalk:both"];
  const [left, right] = (["left", "right"] as const).map((side): SideRule => {
    const own = read(tags[`sidewalk:${side}`]);
    if (own !== undefined) return own;
    if (all === "left" || all === "right") return all === side ? "yes" : "no";
    return read(all);
  });
  return [left, right];
}

/** Things filed by the grid cells their boxes touch. */
class BoxIndex<T> {
  private readonly cells = new Map<string, T[]>();
  private readonly cellM: number;

  constructor(cellM: number) {
    this.cellM = cellM;
  }

  /** Files `item` where `points` reach, within `limit` when one is given. */
  add(
    points: readonly EnuPoint[],
    reachM: number,
    item: T,
    limit?: EnuBox,
  ): void {
    if (points.length === 0) return;
    let [x0, x1] = minMaxOf(points.map((p) => p.x));
    let [y0, y1] = minMaxOf(points.map((p) => p.y));
    if (limit !== undefined) {
      [x0, x1] = [Math.max(x0, limit.minX), Math.min(x1, limit.maxX)];
      [y0, y1] = [Math.max(y0, limit.minY), Math.min(y1, limit.maxY)];
    }
    const cell = (v: number): number => Math.floor(v / this.cellM);
    for (let i = cell(x0 - reachM); i <= cell(x1 + reachM); i += 1) {
      for (let j = cell(y0 - reachM); j <= cell(y1 + reachM); j += 1) {
        const key = `${i},${j}`;
        const list = this.cells.get(key);
        if (list === undefined) this.cells.set(key, [item]);
        else list.push(item);
      }
    }
  }

  at(p: EnuPoint): readonly T[] {
    const key = `${Math.floor(p.x / this.cellM)},${Math.floor(p.y / this.cellM)}`;
    return this.cells.get(key) ?? [];
  }
}

type Segment = readonly [EnuPoint, EnuPoint];

/** The street's cross-section at one point: where, and the way to its left. */
interface Section {
  readonly p: EnuPoint;
  /** The left normal, longer at a bend so that both edges stay parallel. */
  readonly nx: number;
  readonly ny: number;
  /** The direction of the street. */
  readonly dx: number;
  readonly dy: number;
}

/** The sections of a line, at every point of it and at most `PIECE_M` apart. */
function sectionsOf(points: readonly EnuPoint[]): Section[] {
  const dirs = points.slice(1).map((b, i) => {
    const a = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length, length };
  });
  const out: Section[] = [];
  points.forEach((p, i) => {
    const before = dirs[i - 1] ?? dirs[i]!;
    const after = dirs[i] ?? before;
    const [sx, sy] = [before.x + after.x, before.y + after.y];
    const sum = Math.hypot(sx, sy);
    // A HAIRPIN has no bisector; past the limit a mitre would run away.
    const [dx, dy] = sum < 1e-6 ? [after.x, after.y] : [sx / sum, sy / sum];
    const cos = Math.max(0.6, dx * after.x + dy * after.y);
    out.push({ p, nx: -dy / cos, ny: dx / cos, dx, dy });
    if (i + 1 === points.length) return;
    const pieces = Math.ceil(after.length / PIECE_M);
    for (let k = 1; k < pieces; k += 1) {
      const along = (after.length * k) / pieces;
      out.push({
        p: { x: p.x + after.x * along, y: p.y + after.y * along },
        nx: -after.y,
        ny: after.x,
        dx: after.x,
        dy: after.y,
      });
    }
  });
  return out;
}

/** How far a line along a section's normal is from it, or undefined. */
function pathDistance(
  section: Section,
  side: 1 | -1,
  [a, b]: Segment,
): number | undefined {
  const { p, dx, dy } = section;
  const [ex, ey] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(ex, ey);
  if (length < 0.5) return undefined;
  if (Math.abs(ex * dx + ey * dy) / length < PARALLEL_COS) return undefined;
  // Where the segment crosses the line across the street at this point.
  const along = (q: EnuPoint): number => (q.x - p.x) * dx + (q.y - p.y) * dy;
  const [ta, tb] = [along(a), along(b)];
  if (ta > 0 === tb > 0) return undefined;
  const t = ta / (ta - tb);
  const [x, y] = [a.x + ex * t - p.x, a.y + ey * t - p.y];
  const distance = (-dy * x + dx * y) * side;
  return distance > 0 ? distance : undefined;
}

/** Where a band runs and how it is laid. */
interface BandOptions {
  readonly side: 1 | -1;
  readonly halfM: number;
  readonly liftM: number;
  readonly options: BuildPavementsOptions;
}

/** Which bands a street gets where, from everything around it. */
interface Surroundings {
  /** The band's width at a section, 0 for none. */
  widthAt(
    section: Section,
    side: 1 | -1,
    halfM: number,
    rule: SideRule,
  ): number;
}

type Path = { readonly line: Segment; readonly halfM: number };
type Rings = readonly (readonly EnuPoint[])[];

/** The box around every street with the bands beside it. */
function reachOfStreets(
  features: readonly OsmFeature[],
  frame: EnuFrame,
): EnuBox {
  const box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const feature of features) {
    if (!isStreet(feature)) continue;
    // The middle of the widest band, longer at a bend, is well within it.
    const reachM = roadWidthM(feature.tags) + 2 * (PAVEMENT_GAP_M + 12);
    for (const position of feature.geometry) {
      const { x, y } = frame.toEnu(position);
      box.minX = Math.min(box.minX, x - reachM);
      box.minY = Math.min(box.minY, y - reachM);
      box.maxX = Math.max(box.maxX, x + reachM);
      box.maxY = Math.max(box.maxY, y + reachM);
    }
  }
  return box;
}

/** The footpaths and the ground that stays, each filed by where it lies. */
function indexed(
  features: readonly OsmFeature[],
  frame: EnuFrame,
): { readonly paths: BoxIndex<Path>; readonly kept: BoxIndex<Rings> } {
  const paths = new BoxIndex<Path>(32);
  const kept = new BoxIndex<Rings>(64);
  const addPath = (feature: OsmFeature & { type: "way" }): void => {
    const line = feature.geometry.map((p) => frame.toEnu(p));
    const halfM = roadWidthM(feature.tags) / 2;
    for (let i = 1; i < line.length; i += 1) {
      const segment = [line[i - 1]!, line[i]!] as const;
      paths.add(segment, PAVEMENT_GAP_M + 12, { line: segment, halfM });
    }
  };
  // ONLY WHERE STREETS RUN is anything looked up. A river's mouth or a forest is
  // one area of hundreds of kilometres, more cells than a map can hold.
  const beside = reachOfStreets(features, frame);
  for (const feature of features) {
    if (feature.type === "node" || isBelowSurface(feature)) continue;
    if (feature.type === "way" && isPedestrianPath(feature)) {
      addPath(feature);
      continue;
    }
    const cls = groundClassOf(feature.tags);
    if (cls === undefined || !KEPT_GROUND.has(cls)) continue;
    for (const polygon of paintedPolygons(feature, frame)) {
      kept.add(polygon[0] ?? [], 0, polygon, beside);
    }
  }
  return { paths, kept };
}

function surroundingsOf(
  features: readonly OsmFeature[],
  { frame, window }: BuildPavementsOptions,
): Surroundings {
  const box = groundTintBox(window, frame);
  const built = footprintShares(box, features, frame);
  const { paths, kept } = indexed(features, frame);
  const isKept = (p: EnuPoint): boolean =>
    kept
      .at(p)
      .some(
        ([outer, ...holes]) =>
          containsPoint(outer ?? [], p) &&
          !holes.some((hole) => containsPoint(hole, p)),
      );
  const isTown = (p: EnuPoint): boolean =>
    builtShareAt(built, p.x - box.minX, p.y - box.minY) >= DENSE_TOWN_MIN_SHARE;
  /** To the far edge of the nearest footpath beside: the path lies on the band. */
  const gapAt = (section: Section, side: 1 | -1, halfM: number): number => {
    let widthM = PAVEMENT_WIDTH_M;
    let nearestM = halfM + PAVEMENT_GAP_M;
    for (const { line, halfM: pathHalfM } of paths.at(section.p)) {
      const distance = pathDistance(section, side, line);
      if (distance === undefined || distance >= nearestM) continue;
      nearestM = distance;
      widthM = Math.max(0, distance + pathHalfM - halfM);
    }
    return widthM;
  };
  return {
    widthAt(section, side, halfM, rule) {
      if (rule === "no") return 0;
      if (rule === undefined && !isTown(section.p)) return 0;
      const widthM = gapAt(section, side, halfM);
      const middle = (halfM + widthM / 2) * side;
      const at = {
        x: section.p.x + section.nx * middle,
        y: section.p.y + section.ny * middle,
      };
      return isKept(at) ? 0 : widthM;
    },
  };
}

/** Whether a way is a street that can have a pavement. */
const isStreet = (
  feature: OsmFeature,
): feature is OsmFeature & { type: "way" } =>
  feature.type === "way" &&
  isRoad(feature) &&
  STREETS.has(feature.tags["highway"] ?? "");

/**
 * The bands of the streets in `features`, in input order; a street without one
 * is left out. A ground that is not a number reads as 0.
 */
export function buildPavements(
  features: readonly OsmFeature[],
  options: BuildPavementsOptions,
): Pavement[] {
  const { frame } = options;
  const liftM = options.liftM ?? pavementLiftM();
  const around = surroundingsOf(features, options);
  const out: Pavement[] = [];
  for (const feature of features) {
    if (!isStreet(feature) || options.isCarried?.(feature) === true) continue;
    const points = dedupe(feature.geometry.map((p) => frame.toEnu(p)));
    if (points.length < 2) continue;
    const sections = sectionsOf(points);
    const halfM = roadWidthM(feature.tags) / 2;
    const [left, right] = pavementSides(feature.tags);
    const builder = new MeshBuilder();
    for (const [side, rule] of [
      [1, left],
      [-1, right],
    ] as const) {
      const widths = sections.map((s) => around.widthAt(s, side, halfM, rule));
      addBand(builder, sections, widths, { side, halfM, liftM, options });
    }
    const mesh = builder.build();
    if (mesh.triangleCount > 0) {
      out.push({ feature: featureKey(feature), mesh });
    }
  }
  return out;
}

/** One side's band: a strip where both ends of a piece have a width. */
function addBand(
  builder: MeshBuilder,
  sections: readonly Section[],
  widths: readonly number[],
  { side, halfM, liftM, options }: BandOptions,
): void {
  const corner = ({ p, nx, ny }: Section, outM: number): EnuPoint => ({
    x: p.x + nx * outM * side,
    y: p.y + ny * outM * side,
  });
  const band: Triangle[] = [];
  let last: readonly [EnuPoint, EnuPoint] | undefined;
  sections.forEach((section, i) => {
    const widthM = widths[i]!;
    if (widthM <= 0) {
      last = undefined;
      return;
    }
    const edges = [
      corner(section, halfM - UNDER_ROAD_M),
      corner(section, halfM + widthM),
    ] as const;
    if (last !== undefined) {
      const [a, b] = last;
      const [d, c] = edges;
      band.push([a, b, c], [a, c, d]);
    }
    last = edges;
  });
  const { groundHeightM, frame } = options;
  const vertices = new Map<EnuPoint, number>();
  const vertex = (at: EnuPoint): number => {
    let index = vertices.get(at);
    if (index === undefined) {
      const height = groundHeightM?.(frame.toLatLng(at));
      const onM = height !== undefined && Number.isFinite(height) ? height : 0;
      index = builder.vertex(at.x, onM + liftM, at.y, 0, 1, 0);
      vertices.set(at, index);
    }
    return index;
  };
  const triangles =
    groundHeightM === undefined
      ? band
      : splitOnRises(band, frame, groundHeightM, BAND_RISE_M);
  for (const [a, b, c] of triangles) {
    // UP-FACING on both sides, clockwise in ENU (see `roads.ts`).
    if (side === 1) builder.triangle(vertex(a), vertex(b), vertex(c));
    else builder.triangle(vertex(a), vertex(c), vertex(b));
  }
}
