/**
 * What is lit at night: how strongly a road glows by its class, and points of
 * light at the mapped lamps and at regular steps where a lit road has none
 * mapped. Most cities map few lamps or none, so the kind of road decides.
 * Pure data; the renderer turns it on after sunset.
 *
 * @see street-light.ts.md
 */
import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { Bbox } from "../spatial/clip.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { groundFor, type GroundHeights } from "./ground-for.js";
import { isRoad, roadWidthM } from "./roads.js";
import { buildStreetFurniture } from "./street-furniture.js";

/** The glow of a lit road by class, 0 to 1; a `Map`: `highway` is free text. */
const GLOW: ReadonlyMap<string, number> = new Map([
  ["motorway", 0.8],
  ["trunk", 0.9],
  ["primary", 1],
  ["secondary", 0.85],
  ["tertiary", 0.65],
  ["motorway_link", 0.7],
  ["trunk_link", 0.8],
  ["primary_link", 0.8],
  ["secondary_link", 0.7],
  ["tertiary_link", 0.55],
  ["unclassified", 0.4],
  ["residential", 0.4],
  ["living_street", 0.4],
  ["pedestrian", 0.5],
  ["busway", 0.4],
  ["service", 0.15],
]);
/** A path or track that the map says is lit. */
const LIT_PATH_GLOW = 0.25;

/** How strongly a road glows at night, 0 (dark) to 1 (a main road). */
export function streetGlow(tags: OsmTags): number {
  const { highway, lit } = tags as Record<string, string | undefined>;
  if (highway === undefined || lit === "no") return 0;
  return GLOW.get(highway) ?? (lit === undefined ? 0 : LIT_PATH_GLOW);
}

/** Metres between two lights along a road without mapped lamps. */
export const STREET_LIGHT_STEP_M = 35;
/**
 * Values per light: x, y, z in the scene's axes, the strength, and 1 for a
 * mapped lamp or 0 for an invented one.
 */
export const STREET_LIGHT_STRIDE = 5;
/** A road that glows less has no lights of its own. */
const LEAST_GLOW = 0.3;
/** Nothing is invented this close to another light, metres. */
const APART_M = 24;
/** What rounding to Float32 may take of a distance, metres. */
const ROUNDING_M = 0.01;
/**
 * Mapped lamps of two cells this close are one lamp, metres: cells built in
 * two frames place it a little apart, and two masts stand further from each
 * other.
 */
const SAME_LAMP_M = 2;
/** The height of an invented light, metres: an ordinary mast's lamp. */
const LIGHT_HEIGHT_M = 6;
/** How strong a mapped lamp is, beside the glow of an invented one's road. */
const LAMP_STRENGTH = 0.8;
/** A lamp stands this far off the carriageway, metres. */
const KERB_M = 0.5;

export interface BuildStreetLightsOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  readonly heightFor?: GroundHeights["heightFor"];
  /** The fetched data's box; no light stands outside it. */
  readonly window: Bbox;
}

/** The lights placed so far, by squares of `APART_M`. */
function createSpacing() {
  const squares = new Map<number, EnuPoint[]>();
  const square = (v: number) => Math.floor(v / APART_M);
  // A number, not a text: a city has tens of thousands of lights.
  const keyOf = (column: number, row: number) => column * 2 ** 26 + row;
  return {
    add(p: EnuPoint) {
      const key = keyOf(square(p.x), square(p.y));
      const list = squares.get(key);
      if (list === undefined) squares.set(key, [p]);
      else list.push(p);
    },
    /** Whether none is closer than `apartM`, which is at most `APART_M`. */
    free(p: EnuPoint, apartM = APART_M): boolean {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const near = squares.get(keyOf(square(p.x) + i, square(p.y) + j));
          if (near?.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < apartM))
            return false;
        }
      }
      return true;
    },
  };
}

/** Points every step along a way, alternately left and right of it. */
function besideWay(points: readonly EnuPoint[], offsetM: number): EnuPoint[] {
  const out: EnuPoint[] = [];
  let next = STREET_LIGHT_STEP_M / 2;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (; next < length; next += STREET_LIGHT_STEP_M) {
      const side = (out.length % 2 === 0 ? offsetM : -offsetM) / length;
      const t = next / length;
      out.push({
        x: a.x + (b.x - a.x) * t - (b.y - a.y) * side,
        y: a.y + (b.y - a.y) * t + (b.x - a.x) * side,
      });
    }
    next -= length;
  }
  return out;
}

const within = ({ south, west, north, east }: Bbox, p: LatLng): boolean =>
  p.lat >= south && p.lat <= north && p.lng >= west && p.lng <= east;

/** A road with lights of its own, as a line of points; undefined for others. */
function litRoad(
  feature: OsmFeature,
  frame: EnuFrame,
): { readonly glow: number; readonly line: readonly EnuPoint[] } | undefined {
  const glow = streetGlow(feature.tags);
  if (glow < LEAST_GLOW || !isRoad(feature) || isBelowSurface(feature)) {
    return undefined;
  }
  const { geometry } = feature as { readonly geometry?: readonly LatLng[] };
  return geometry && { glow, line: geometry.map((p) => frame.toEnu(p)) };
}

/** What places lights: where they may stand and where they go. */
interface Placing extends BuildStreetLightsOptions {
  readonly spacing: ReturnType<typeof createSpacing>;
  readonly out: number[];
}

/** The lights along one road that stand free of all earlier ones. */
function lightRoad(feature: OsmFeature, placing: Placing): void {
  const { frame, window, spacing, out } = placing;
  const road = litRoad(feature, frame);
  if (road === undefined) return;
  const heightAt = groundFor(feature, placing);
  const offsetM = roadWidthM(feature.tags) / 2 + KERB_M;
  for (const p of besideWay(road.line, offsetM)) {
    const place = frame.toLatLng(p);
    if (!within(window, place) || !spacing.free(p)) continue;
    spacing.add(p);
    // As the lamps' ground: a height that is missing or no number is 0.
    const upM = (heightAt?.(place) || 0) + LIGHT_HEIGHT_M;
    out.push(p.x, upM, -p.y, road.glow, 0);
  }
}

/**
 * The lights of `features`, `STREET_LIGHT_STRIDE` values each: the mapped
 * lamps, then the invented ones along every road that is lit, in input order.
 * Cells whose data overlap share lights; `joinStreetLights` draws each once.
 */
export function buildStreetLights(
  features: Iterable<OsmFeature>,
  options: BuildStreetLightsOptions,
): Float32Array {
  const all = [...features];
  const out: number[] = [];
  const spacing = createSpacing();
  const lamps = buildStreetFurniture(all, { ...options, kinds: ["lamp"] });
  for (const { position, groundHeightM, heightM } of lamps) {
    spacing.add(position);
    const upM = groundHeightM + (heightM ?? LIGHT_HEIGHT_M);
    out.push(position.x, upM, -position.y, LAMP_STRENGTH, 1);
  }
  for (const feature of all) lightRoad(feature, { ...options, spacing, out });
  return new Float32Array(out);
}

/** One cell's lights, and how far they are moved to where they are drawn. */
export interface StreetLightPart {
  /** What `buildStreetLights` returned. */
  readonly lights: Float32Array;
  /** Metres to the east, to the north and up. */
  readonly shift: {
    readonly x: number;
    readonly y: number;
    readonly up: number;
  };
}

/** The lights of several cells, moved, one row each. */
function rowsOf(parts: Iterable<StreetLightPart>): number[][] {
  const rows: number[][] = [];
  for (const { lights, shift } of parts) {
    if (lights.length % STREET_LIGHT_STRIDE !== 0) {
      throw new RangeError(
        `joinStreetLights: ${lights.length} values are no whole number of lights of ${STREET_LIGHT_STRIDE}`,
      );
    }
    for (let i = 0; i < lights.length; i += STREET_LIGHT_STRIDE) {
      const [x, y, z, strength, mapped] = lights.subarray(i);
      rows.push([
        x! + shift.x,
        y! + shift.up,
        z! - shift.y,
        strength!,
        mapped!,
      ]);
    }
  }
  return rows;
}

/**
 * The lights of cells whose data overlap, as they are drawn together: a mapped
 * lamp of any cell keeps the invented ones of all cells away, and a light in
 * two cells is there once. The cells' order changes nothing: mapped lamps go
 * first, then the brighter ones, then by place. Same layout as the input.
 * RangeError for a buffer that is no whole number of lights.
 */
export function joinStreetLights(
  parts: Iterable<StreetLightPart>,
): Float32Array {
  const rows = rowsOf(parts).sort(
    (a, b) =>
      b[4]! - a[4]! ||
      b[3]! - a[3]! ||
      a[0]! - b[0]! ||
      a[2]! - b[2]! ||
      a[1]! - b[1]!,
  );
  const spacing = createSpacing();
  const kept = rows.filter(([x, , z, , mapped]) => {
    const p = { x: x!, y: -z! };
    const apartM = mapped === 1 ? SAME_LAMP_M : APART_M - ROUNDING_M;
    if (!spacing.free(p, apartM)) return false;
    spacing.add(p);
    return true;
  });
  return new Float32Array(kept.flat());
}
