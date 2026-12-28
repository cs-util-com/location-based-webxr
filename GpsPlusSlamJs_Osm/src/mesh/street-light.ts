/**
 * What is lit at night: how strongly a road glows by its class, and points of
 * light at the mapped lamps and at regular steps where a lit road has none
 * mapped. Most cities map few lamps or none, so the kind of road decides.
 * Pure data; the renderer turns it on after sunset.
 *
 * @see street-light.ts.md
 */
import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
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
/** Values per light: x, y, z in the scene's axes and the strength. */
export const STREET_LIGHT_STRIDE = 4;
/** A road that glows less has no lights of its own. */
const LEAST_GLOW = 0.3;
/** Nothing is invented this close to another light, metres. */
const APART_M = 24;
/** The height of an invented light, metres: an ordinary mast's lamp. */
const LIGHT_HEIGHT_M = 6;
/** A lamp stands this far off the carriageway, metres. */
const KERB_M = 0.5;

export interface BuildStreetLightsOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  readonly heightFor?: GroundHeights["heightFor"];
  /** The fetched data's box; no light stands outside it. */
  readonly window: Bbox;
  /** Names what an earlier cell draws; its lamps still keep others away. */
  readonly skip?: ((key: OsmFeatureKey) => boolean) | undefined;
}

/** The lights placed so far, by squares of `APART_M`. */
function createSpacing() {
  const squares = new Map<string, EnuPoint[]>();
  const square = (v: number) => Math.floor(v / APART_M);
  return {
    add(p: EnuPoint) {
      const key = `${square(p.x)},${square(p.y)}`;
      const list = squares.get(key);
      if (list === undefined) squares.set(key, [p]);
      else list.push(p);
    },
    free(p: EnuPoint): boolean {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const near = squares.get(`${square(p.x) + i},${square(p.y) + j}`);
          if (near?.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < APART_M))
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

/**
 * The lights of `features`, `STREET_LIGHT_STRIDE` values each: the mapped
 * lamps, then the invented ones along every road that is lit, in input order.
 */
export function buildStreetLights(
  features: Iterable<OsmFeature>,
  options: BuildStreetLightsOptions,
): Float32Array {
  const { frame, window, skip } = options;
  const all = [...features];
  const out: number[] = [];
  const spacing = createSpacing();
  for (const lamp of buildStreetFurniture(all, {
    ...options,
    kinds: ["lamp"],
  })) {
    spacing.add(lamp.position);
    if (skip?.(lamp.key) === true) continue;
    const { x, y } = lamp.position;
    out.push(x, lamp.groundHeightM + (lamp.heightM ?? LIGHT_HEIGHT_M), -y, 0.8);
  }
  for (const feature of all) {
    const glow = streetGlow(feature.tags);
    if (glow < LEAST_GLOW || !isRoad(feature) || isBelowSurface(feature))
      continue;
    const { geometry } = feature as { readonly geometry?: readonly LatLng[] };
    if (geometry === undefined) continue;
    const drawn = skip?.(featureKey(feature)) !== true;
    const heightAt = groundFor(feature, options);
    const points = geometry.map((p) => frame.toEnu(p));
    for (const p of besideWay(points, roadWidthM(feature.tags) / 2 + KERB_M)) {
      const place = frame.toLatLng(p);
      if (!within(window, place) || !spacing.free(p)) continue;
      spacing.add(p);
      if (!drawn) continue;
      const ground = heightAt?.(place) ?? 0;
      out.push(
        p.x,
        (Number.isFinite(ground) ? ground : 0) + LIGHT_HEIGHT_M,
        -p.y,
        glow,
      );
    }
  }
  return new Float32Array(out);
}
