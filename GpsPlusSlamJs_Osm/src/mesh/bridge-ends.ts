/**
 * The ends of one bridge, level from side to side.
 *
 * A map draws a carriageway, the tram in it and the pavements as separate
 * ways, and each finds its own height where it meets the land: the tram a
 * high one, for it comes down slowly, the pavement that of the bank. Side by
 * side these are one surface, and one height is right. Else the tram ends in
 * the air over the road it lies in, and the bridge's surface, which follows
 * the nearest way, stands up there as a spike.
 *
 * @see bridge-ends.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { LevelEnds } from "./bridge-ramps.js";
import {
  AHEAD,
  ALONG,
  halfWidthM,
  isOfOther,
  levelOf,
  outlinesAt,
  type Outline,
} from "./bridge-surfaces.js";
import type { EnuPoint } from "./enu.js";
import { isRoad } from "./roads.js";

/**
 * The widest gap between the edges of two ways whose ends are level, metres: a
 * kerb or a railing between a carriageway and its pavement.
 */
const END_GAP_M = 3;

/** A way of a bridge, and which of its points meet the land. */
export interface BridgeLine {
  readonly way: OsmFeature;
  readonly line: readonly {
    readonly p: EnuPoint;
    /** The position, where the way meets the land here. */
    readonly joint: LatLng | undefined;
  }[];
}

interface End {
  readonly way: OsmFeature;
  readonly position: LatLng;
  readonly p: EnuPoint;
  /** The way's direction, of length 1. */
  readonly u: EnuPoint;
  readonly half: number;
  readonly layer: number;
  readonly isRoad: boolean;
}

function endsOf({ way, line }: BridgeLine): End[] {
  return line.flatMap(({ p, joint }, i): End[] => {
    if (joint === undefined) return [];
    const a = line[Math.max(0, i - 1)]!.p;
    const b = line[Math.min(line.length - 1, i + 1)]!.p;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [
      {
        way,
        position: joint,
        p,
        u: { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
        half: halfWidthM(way),
        layer: levelOf(way),
        isRoad: isRoad(way),
      },
    ];
  });
}

/** Whether two ends lie side by side in one surface, a road in one of them. */
function isLevelWith(one: End, other: End): boolean {
  // NOT ONE WAY that turns back on itself: it climbs from the one to the other.
  if (one.way === other.way) return false;
  // NOT TWO TRACKS: each has its own bed, and they may lie apart.
  if (one.layer !== other.layer || !(one.isRoad || other.isRoad)) return false;
  const v = { x: other.p.x - one.p.x, y: other.p.y - one.p.y };
  const away = Math.hypot(v.x, v.y);
  return (
    away > 0 &&
    away <= one.half + other.half + END_GAP_M &&
    // SEEN FROM EITHER: a pavement's last piece is often short and bent, and
    // its road lies ahead of it. Asking one of them only, the order decided.
    [one, other].some(
      ({ u }) => Math.abs(v.x * u.x + v.y * u.y) <= AHEAD * away,
    ) &&
    Math.abs(one.u.x * other.u.x + one.u.y * other.u.y) >= ALONG
  );
}

/**
 * The pairs of nodes at which ways of one bridge meet the land side by side.
 * `outlines` tell bridges apart that stand close.
 */
export function levelEnds(
  lines: readonly BridgeLine[],
  outlines: readonly Outline[] = [],
): LevelEnds[] {
  const ends = lines.flatMap(endsOf).sort((a, b) => a.p.x - b.p.x);
  const widest = ends.reduce((most, { half }) => Math.max(most, half), 0);
  const reach = 2 * widest + END_GAP_M;
  return ends.flatMap((one, i) => {
    const found: LevelEnds[] = [];
    for (let k = i + 1; k < ends.length; k += 1) {
      const other = ends[k]!;
      if (other.p.x - one.p.x > reach) break;
      if (
        isLevelWith(one, other) &&
        !isOfOther(one.p, outlinesAt(one.p, outlines), other.p, outlines)
      ) {
        found.push([one.position, other.position]);
      }
    }
    return found;
  });
}
