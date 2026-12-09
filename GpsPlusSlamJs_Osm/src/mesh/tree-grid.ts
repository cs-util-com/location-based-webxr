/**
 * Where invented trees may stand: the global wood grid, the orchard grid,
 * the spacing along a tree row, the leaf-type rules and the road and
 * building exclusions.
 *
 * ONE COPY FOR EVERY INVENTED-TREE BUILDER. `cosmetic-trees.ts` places the
 * trees of one build window and `forest-tiles.ts` the trees of one map tile;
 * both must agree on where a wood's tree stands, or a tile would draw a
 * different forest than the window it replaces. Every rule that decides a
 * position or a form lives here once, and both callers read it.
 *
 * THE WOOD GRID IS ANCHORED GLOBALLY, in latitude and longitude, not to any
 * frame: rows of the grid are a fixed number of degrees of latitude tall, and
 * each row's cells a fixed number of degrees of longitude wide for that row's
 * latitude, so a wood gives the same trees in every frame, window and tile.
 * Orchards and rows take their own frame from their own first vertex for the
 * same reason.
 *
 * @see tree-grid.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { toGeometry, type OsmGeometry } from "../model/osm-geometry.js";
import type { Bbox } from "../spatial/clip.js";
import { containsPoint, type PlanarPoint } from "../spatial/point-in-ring.js";
import {
  ENU_METRES_PER_DEG_LAT,
  ENU_METRES_PER_DEG_LNG_EQUATOR,
  enuFrameAt,
  type EnuFrame,
  type EnuPoint,
} from "./enu.js";
import { isRoad, roadWidthM } from "./roads.js";
import { unit } from "./stable-jitter.js";
import type { TreeClass } from "./trees.js";

/** A row tree is dropped this close to a mapped tree, metres. */
export const ROW_MAPPED_TREE_CLEAR_M = 4;

/**
 * True when a mapped tree among `mapped` stands within
 * `ROW_MAPPED_TREE_CLEAR_M` of `at`, measured in a frame anchored at `at`,
 * so no caller's frame decides a row tree right at the clearance (see
 * `treeExclusion`).
 */
export function nearMappedTree(mapped: readonly LatLng[], at: LatLng): boolean {
  const local = enuFrameAt(at);
  return mapped.some((t) => {
    const p = local.toEnu(t);
    return Math.hypot(p.x, p.y) <= ROW_MAPPED_TREE_CLEAR_M;
  });
}

/** Which kind of mapped feature implied an invented tree. */
export type CosmeticTreeSource = "wood" | "orchard" | "tree_row";

/** What implies invented trees in a feature, or undefined. */
export function cosmeticTreeSource(
  feature: OsmFeature,
): CosmeticTreeSource | undefined {
  if (feature.type === "node") return undefined;
  const tags = feature.tags as Record<string, string>;
  if (tags["landuse"] === "forest" || tags["natural"] === "wood") return "wood";
  if (tags["landuse"] === "orchard") return "orchard";
  if (tags["natural"] === "tree_row") return "tree_row";
  return undefined;
}

/** One candidate position of a grid: where, its stable key and its cell. */
export interface TreeSpot {
  readonly at: LatLng;
  /** Stable per tree: the source feature's key plus its grid cell. */
  readonly key: string;
  /** The wood grid's global cell, or the orchard cell. */
  readonly cell: string;
}

/** Rings as planar points, x = longitude, y = latitude. */
export function planarRings(
  rings: readonly (readonly LatLng[])[],
): PlanarPoint[][] {
  return rings.map((ring) => ring.map((p) => ({ x: p.lng, y: p.lat })));
}

/**
 * Inside by crossing parity over every ring, so a hole (an inner ring) is
 * outside. The affine lat/lng-to-ENU map keeps the answer the same in any
 * frame.
 */
export function insideByParity(
  point: PlanarPoint,
  rings: readonly (readonly PlanarPoint[])[],
): boolean {
  let crossings = 0;
  for (const ring of rings) {
    if (ring.length >= 3 && containsPoint(ring, point)) crossings++;
  }
  return crossings % 2 === 1;
}

/** Each polygon of an area geometry as its rings; none for a line. */
export function polygonsOf(
  geometry: OsmGeometry,
): readonly (readonly (readonly LatLng[])[])[] {
  if (geometry.kind === "polygon") return [geometry.rings];
  if (geometry.kind === "multipolygon") return geometry.polygons;
  return [];
}

/** The lat/lng box of some rings, or undefined when they hold no point. */
function boxOf(rings: readonly (readonly LatLng[])[]): Bbox | undefined {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of rings.flat()) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
  }
  return south <= north && west <= east
    ? { south, west, north, east }
    : undefined;
}

/**
 * One candidate per cell of the global grid over the rings' box, jittered
 * inside its cell from the CELL alone (0.15 + 0.7 * hash along each axis), so
 * two overlapping woods agree on where the cell's tree stands and the caller
 * gives it to one of them. `taken` cells are skipped. The grid step is
 * `1 / sqrt(densityPerM2)` metres.
 */
export function* woodGridSpots(
  rings: readonly (readonly LatLng[])[],
  key: string,
  densityPerM2: number,
  taken: ReadonlySet<string>,
): Generator<TreeSpot> {
  const box = boxOf(rings);
  if (box === undefined) return;
  const stepM = 1 / Math.sqrt(densityPerM2);
  const dLat = stepM / ENU_METRES_PER_DEG_LAT;
  for (let j = Math.floor(box.south / dLat); j * dLat <= box.north; j++) {
    const rowLat = (j + 0.5) * dLat;
    const cosLat = Math.cos((rowLat * Math.PI) / 180);
    if (!(cosLat > 1e-9)) continue;
    const dLng = stepM / (ENU_METRES_PER_DEG_LNG_EQUATOR * cosLat);
    for (let i = Math.floor(box.west / dLng); i * dLng <= box.east; i++) {
      const cell = `${i}:${j}`;
      if (taken.has(cell)) continue;
      yield {
        at: {
          lat: (j + 0.15 + 0.7 * unit(`wood ${cell}`, "y")) * dLat,
          lng: (i + 0.15 + 0.7 * unit(`wood ${cell}`, "x")) * dLng,
        },
        key: `${key}#${cell}`,
        cell,
      };
    }
  }
}

/**
 * An orchard's grid of `spacingM`: rows along the longest edge of the
 * UNCLIPPED outer ring, from its first vertex, in a frame anchored there
 * (jitter plus or minus 8 % of the spacing), so neither the caller's frame
 * nor its window moves a tree. The clipped rings only bound the loop.
 */
export function* orchardGridSpots(
  rings: readonly (readonly LatLng[])[],
  clipped: readonly (readonly LatLng[])[],
  key: string,
  spacingM: number,
): Generator<TreeSpot> {
  const outer = rings[0];
  const first = outer?.[0];
  if (outer === undefined || first === undefined || outer.length < 3) return;
  const local = enuFrameAt(first);
  const { cos, sin } = longestEdgeDirection(outer.map((p) => local.toEnu(p)));
  // The clipped rings bound the loop: an orchard is rarely cut by the
  // window, but a box of a cut one would iterate cells nothing can use.
  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  for (const p of clipped.flat()) {
    const q = local.toEnu(p);
    const u = q.x * cos + q.y * sin;
    const v = -q.x * sin + q.y * cos;
    minU = Math.min(minU, u);
    minV = Math.min(minV, v);
    maxU = Math.max(maxU, u);
    maxV = Math.max(maxV, v);
  }
  const s = spacingM;
  for (let i = Math.floor(minU / s); i * s <= maxU; i++) {
    for (let j = Math.floor(minV / s); j * s <= maxV; j++) {
      const cell = `o${i}:${j}`;
      const u = (i + 0.5 + (unit(`${key}|${cell}`, "u") - 0.5) * 0.16) * s;
      const v = (j + 0.5 + (unit(`${key}|${cell}`, "v") - 0.5) * 0.16) * s;
      yield {
        at: local.toLatLng({ x: u * cos - v * sin, y: u * sin + v * cos }),
        key: `${key}#${cell}`,
        cell,
      };
    }
  }
}

/** The unit direction of a ring's longest edge (the first, on a tie). */
function longestEdgeDirection(ring: readonly EnuPoint[]): {
  cos: number;
  sin: number;
} {
  let angle = 0;
  let longest = -1;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k]!;
    const b = ring[(k + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > longest) {
      longest = length;
      angle = Math.atan2(b.y - a.y, b.x - a.x);
    }
  }
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
}

/**
 * Every `spacingM` along each line of a row, half a step in, in a frame
 * anchored at the line's own first vertex. The whole line is walked, so a
 * tree's index (and key) does not depend on what the caller keeps; a closed
 * row (mapped as a ring) is walked along its outer ring.
 */
export function* treeRowSpots(
  geometry: OsmGeometry,
  key: string,
  spacingM: number,
): Generator<{ at: LatLng; key: string }> {
  const lines =
    geometry.kind === "linestring"
      ? [geometry.positions]
      : geometry.kind === "multilinestring"
        ? geometry.lines
        : geometry.kind === "polygon"
          ? geometry.rings.slice(0, 1)
          : [];
  for (const [l, line] of lines.entries()) {
    const first = line[0];
    if (first === undefined) continue;
    const local = enuFrameAt(first);
    const points = line.map((p) => local.toEnu(p));
    let next = spacingM / 2;
    let walked = 0;
    let index = 0;
    for (let s = 0; s + 1 < points.length; s++) {
      const a = points[s]!;
      const b = points[s + 1]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      while (length > 0 && next <= walked + length) {
        const t = (next - walked) / length;
        const at = local.toLatLng({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        });
        yield { at, key: `${key}#r${l}:${index}` };
        index++;
        next += spacingM;
      }
      walked += length;
    }
  }
}

/**
 * A wood's mixed class picks a form per tree (hash of the tree's key below
 * 0.5 is needleleaved); an orchard of unknown type is broadleaved (fruit
 * trees are). Everything else keeps its own class.
 */
export function resolvedLeafClass(
  source: CosmeticTreeSource,
  cls: TreeClass,
  key: string,
): Pick<TreeClass, "leafType" | "leafCycle"> {
  if (source === "wood" && cls.leafType === "mixed") {
    return {
      leafType: unit(key, "mix") < 0.5 ? "needleleaved" : "broadleaved",
      leafCycle: "unknown",
    };
  }
  if (source === "orchard" && cls.leafType === "unknown") {
    return { ...cls, leafType: "broadleaved" };
  }
  return cls;
}

/**
 * A ring's bounds by a loop, not `Math.min(...xs)`: a spread passes every
 * point as an argument, and a long ring exceeds the engine's argument limit.
 */
function ringBounds(ring: readonly EnuPoint[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Options of `treeExclusion` beyond its inputs. */
export interface TreeExclusionOptions {
  /** Clearance beyond a road's half width, metres; zero or more. */
  readonly roadMarginM: number;
  /**
   * The most a road clears around its centre line (half width plus margin),
   * metres. Default unbounded. A caller that must know how far an exclusion
   * can reach (a tile that waits for its neighbours' data) bounds it here.
   */
  readonly maxReachM?: number;
}

/**
 * `(at) => true` where a wood or orchard tree must not stand: inside one of
 * `rings` (the frame's ENU metres), or within a road's half width plus the
 * margin of any `isRoad` way among `features`. Bucketed on 16 m cells of the
 * frame, and only what touches `window` is bucketed.
 *
 * THE ROAD DISTANCE IS MEASURED IN A FRAME ANCHORED AT THE TREE, never in
 * `frame`: an equirectangular frame's east scale is fixed at its origin, so
 * two frames a kilometre apart disagree on a distance by about 0.02 %, and a
 * tree right at the clearance would stand in one tile's build and not in a
 * neighbour's. Ring containment needs no such care: the map from lat/lng to
 * any frame is affine, which keeps inside inside.
 */
export function treeExclusion(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  window: Bbox,
  rings: readonly (readonly EnuPoint[])[] | undefined,
  options: TreeExclusionOptions,
): (at: LatLng) => boolean {
  const cellM = 16;
  // Buckets are in `frame` metres while the test is in the tree's own; the
  // slack covers the difference, so no segment misses a bucket it reaches.
  const slackM = 1;
  const sw = frame.toEnu({ lat: window.south, lng: window.west });
  const ne = frame.toEnu({ lat: window.north, lng: window.east });
  type Item =
    { ring: readonly EnuPoint[] } | { a: LatLng; b: LatLng; half: number };
  const buckets = new Map<string, Item[]>();
  const add = (
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    item: Item,
  ) => {
    if (maxX < sw.x || minX > ne.x || maxY < sw.y || minY > ne.y) return;
    const x0 = Math.floor(Math.max(minX, sw.x) / cellM);
    const x1 = Math.floor(Math.min(maxX, ne.x) / cellM);
    const y0 = Math.floor(Math.max(minY, sw.y) / cellM);
    const y1 = Math.floor(Math.min(maxY, ne.y) / cellM);
    for (let i = x0; i <= x1; i++) {
      for (let j = y0; j <= y1; j++) {
        const id = `${i}:${j}`;
        const list = buckets.get(id);
        if (list === undefined) buckets.set(id, [item]);
        else list.push(item);
      }
    }
  };
  for (const ring of rings ?? []) {
    if (ring.length < 3) continue;
    const b = ringBounds(ring);
    add(b.minX, b.minY, b.maxX, b.maxY, { ring });
  }
  const maxReach = options.maxReachM ?? Infinity;
  for (const feature of features) {
    if (!isRoad(feature)) continue;
    const half = Math.min(
      roadWidthM(feature.tags) / 2 + options.roadMarginM,
      maxReach,
    );
    const reach = half + slackM;
    for (const line of roadLines(feature)) {
      for (let k = 0; k + 1 < line.length; k++) {
        const a = frame.toEnu(line[k]!);
        const b = frame.toEnu(line[k + 1]!);
        add(
          Math.min(a.x, b.x) - reach,
          Math.min(a.y, b.y) - reach,
          Math.max(a.x, b.x) + reach,
          Math.max(a.y, b.y) + reach,
          { a: line[k]!, b: line[k + 1]!, half },
        );
      }
    }
  }
  return (at) => {
    const p = frame.toEnu(at);
    const items = buckets.get(
      `${Math.floor(p.x / cellM)}:${Math.floor(p.y / cellM)}`,
    );
    if (items === undefined) return false;
    let local: EnuFrame | undefined;
    return items.some((item) => {
      if ("ring" in item) return containsPoint(item.ring, p);
      local ??= enuFrameAt(at);
      return toSegment(local.toEnu(item.a), local.toEnu(item.b)) < item.half;
    });
  };
}

/** A road's centre lines; none when its geometry does not resolve. */
function roadLines(feature: OsmFeature): readonly (readonly LatLng[])[] {
  const geometry = toGeometry(feature);
  if (!geometry.ok) return [];
  const g = geometry.geometry;
  if (g.kind === "linestring") return [g.positions];
  if (g.kind === "multilinestring") return g.lines;
  return [];
}

/** The distance from the origin to the segment a-b, metres. */
function toSegment(a: EnuPoint, b: EnuPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, (-a.x * dx - a.y * dy) / lengthSq));
  return Math.hypot(a.x + t * dx, a.y + t * dy);
}
