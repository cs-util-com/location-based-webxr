/**
 * What kind of water an area is: how long its waves are, how much foam lies at
 * its banks, and whether it flows.
 *
 * @see water-kinds.ts.md
 */

import { containsPoint } from "../spatial/point-in-ring.js";
import { isBelowSurface } from "../model/below-surface.js";
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { polygonAreaM2 } from "./ground-tint.js";

/**
 * How long the waves of each size of water are, as a share of the open sea's.
 * THREE STEPS, not a slope: a river is mapped in pieces of different width,
 * and the waves break off where two pieces with other values meet.
 */
export const WATER_WAVES = Object.freeze({ sea: 1, river: 0.45, pond: 0.16 });

/** Water at least this wide has the waves of a river, or of the sea, metres. */
const RIVER_WIDTH_M = 18;
const SEA_WIDTH_M = 160;

export interface WaterKind {
  /** A value of {@link WATER_WAVES}. */
  readonly waves: number;
  /** How much foam lies at the bank, 0 to 1. */
  readonly surf: number;
  /** Whether the nearest river line moves it. */
  readonly flows: boolean;
}

const { sea, river, pond } = WATER_WAVES;
const kind = (waves: number, surf: number, flows = false): WaterKind =>
  Object.freeze({ waves, surf, flows });

/**
 * By rank: where two areas overlap the higher one is drawn. The first is no
 * water at all, so a rank is also the answer to "is it wet".
 */
export const WATER_KINDS = Object.freeze([
  kind(0, 0),
  kind(pond, 0.12), // a pond, a narrow canal
  kind(pond, 0.25, true), // a stream
  kind(river, 0.12), // a wide canal
  kind(river, 0.4), // a lake, a harbour
  kind(river, 0.55, true), // a river
  kind(sea, 0.6), // a large lake
  kind(sea, 1), // the sea
]);

const [, POND, STREAM, CANAL, LAKE, RIVER, LARGE_LAKE, SEA] =
  WATER_KINDS.keys() as Iterable<number> as unknown as number[];
export const SEA_RANK = SEA!;
export const POND_RANK = POND!;

/** A mapped middle line, in the direction the water flows. */
export interface WaterLine {
  readonly points: readonly EnuPoint[];
  /** Metres a second; 0 for a canal. */
  readonly speed: number;
}

/** What flows, by its `waterway`, metres a second. */
const SPEEDS = new Map([
  ["river", 1],
  ["stream", 0.6],
  ["canal", 0],
]);

/** The rivers, streams and canals mapped as lines on the surface. */
export function waterLines(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): WaterLine[] {
  const lines: WaterLine[] = [];
  for (const feature of features) {
    if (feature.type !== "way") continue;
    const speed = SPEEDS.get(feature.tags["waterway"] ?? "");
    if (speed === undefined || feature.geometry.length < 2) continue;
    if (isBelowSurface(feature)) continue;
    lines.push({ speed, points: feature.geometry.map((p) => frame.toEnu(p)) });
  }
  return lines;
}

const FLOWING = new Set(["river", "stream", "rapids", "riverbank"]);
const DUG = new Set(["canal", "lock", "moat", "ditch", "drain", "dock"]);

/** Areas that are a part of the sea. */
const SALT = new Set(["lagoon", "harbour", "bay", "strait", "fjord"]);

type Movement = "flows" | "dug" | "still";

function movementBy(tags: OsmTags): Movement | undefined {
  const values = [tags["water"], tags["waterway"]];
  if (values.some((value) => DUG.has(value ?? ""))) return "dug";
  if (values.some((value) => FLOWING.has(value ?? ""))) return "flows";
  return tags["water"] === undefined ? undefined : "still";
}

/** The lines tell for an area that says no more than "water". */
function movementOf(
  tags: OsmTags,
  rings: readonly (readonly EnuPoint[])[],
  lines: readonly WaterLine[],
): Movement {
  const said = movementBy(tags);
  if (said !== undefined) return said;
  const outer = rings[0]!;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of outer) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  const inside = lines.filter(({ points }) =>
    points.some(
      (p) =>
        // THE BOX FIRST: a city has hundreds of ponds and of streams.
        p.x > west &&
        p.x < east &&
        p.y > south &&
        p.y < north &&
        containsPoint(outer, p),
    ),
  );
  if (inside.some(({ speed }) => speed > 0)) return "flows";
  return inside.length > 0 ? "dug" : "still";
}

/** The width of a long river, and half the width of a round pond, metres. */
function widthOf(rings: readonly (readonly EnuPoint[])[]): number {
  let shoreM = 0;
  for (const ring of rings) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      shoreM += Math.hypot(q.x - p.x, q.y - p.y);
    });
  }
  return (2 * polygonAreaM2(rings)) / shoreM;
}

/** The rank in {@link WATER_KINDS} of one mapped area. */
export function waterRankOf(
  tags: OsmTags,
  rings: readonly (readonly EnuPoint[])[],
  lines: readonly WaterLine[],
): number {
  const widthM = widthOf(rings);
  const isWide = widthM >= RIVER_WIDTH_M;
  const movement = movementOf(tags, rings, lines);
  if (movement === "flows") return isWide ? RIVER! : STREAM!;
  if (movement === "dug") return isWide ? CANAL! : POND!;
  if (widthM >= SEA_WIDTH_M) {
    return SALT.has(tags["water"] ?? tags["natural"] ?? "")
      ? SEA!
      : LARGE_LAKE!;
  }
  return isWide ? LAKE! : POND!;
}
