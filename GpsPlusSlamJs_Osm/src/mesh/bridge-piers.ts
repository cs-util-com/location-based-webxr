/**
 * The piers that a bridge's mapped outline shows.
 *
 * A mapper who draws a bridge as seen from above draws the noses of its piers
 * too: short bumps on both sides, one facing the other. So the map says where
 * the bridge stands in the river, without a word in its tags.
 *
 * @see bridge-piers.ts.md
 */

import type { EnuPoint } from "./enu.js";
import { isCounterClockwise } from "./enu.js";
import { dropClosingPoint } from "./triangulate.js";

/** A pier as its bridge's outline shows it. */
export interface OutlinePier {
  /** Its plan, counter-clockwise: one nose, then the one facing it. */
  readonly corners: readonly EnuPoint[];
  readonly middle: EnuPoint;
  /** The unit vector along the bridge. */
  readonly along: EnuPoint;
  /** Its size along the bridge and across it, from tip to tip, metres. */
  readonly alongM: number;
  readonly acrossM: number;
}

/** How far a nose stands out at least, metres. */
const LEAST_NOSE_M = 0.8;
/** How far at most, metres: what goes on beyond is another bridge. */
const MOST_NOSE_M = 15;
/** The longest nose along the bridge, metres: a longer one is a widening. */
const MOST_ALONG_M = 20;
/** Nearer to the edge of the bridge than this a corner is on it, metres. */
const ON_EDGE_M = 0.3;
/** That much more per metre along it: a bridge bends, and is drawn by hand. */
const BENDS = 0.08;
/** The edge goes on behind a nose: the cosine of 20 degrees. */
const GOES_ON = Math.cos(Math.PI / 9);
/**
 * How far along the bridge two facing noses can be apart, metres: a bridge that
 * crosses at an angle has them so (4 m on two in Paris).
 */
const MOST_SKEW_M = 6;
/** The widest bridge whose noses are paired, metres. */
const MOST_ACROSS_M = 60;

/** A bump on one side of a bridge. */
interface Nose {
  /** From where it leaves the edge to where it is back on it. */
  readonly corners: readonly EnuPoint[];
  readonly middle: EnuPoint;
  /** The unit vector along the edge; the bridge is on its left. */
  readonly along: EnuPoint;
  readonly lengthM: number;
  readonly depthM: number;
}

const ahead = (from: EnuPoint, along: EnuPoint, to: EnuPoint): number =>
  (to.x - from.x) * along.x + (to.y - from.y) * along.y;
/** How far `to` lies right of the line: outside of a counter-clockwise ring. */
const outside = (from: EnuPoint, along: EnuPoint, to: EnuPoint): number =>
  (to.x - from.x) * along.y - (to.y - from.y) * along.x;

const unit = (a: EnuPoint, b: EnuPoint): EnuPoint => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};
const midway = (a: EnuPoint, b: EnuPoint): EnuPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** Whether a corner lies where none of a nose can: too far, or under the edge. */
const isNoNose = (out: number, along: number, slack: number): boolean =>
  out > MOST_NOSE_M || out < -slack || Math.abs(along) > 2 * MOST_ALONG_M;

/** The nose that leaves the ring at corner `i`, if one does. */
function noseAt(ring: readonly EnuPoint[], i: number): Nose | undefined {
  const at = (k: number): EnuPoint =>
    ring[(i + k + ring.length) % ring.length]!;
  const start = at(0);
  const edge = unit(at(-1), start);
  // IT TURNS OFF RIGHT HERE, or the nose begins at a later corner.
  const first = unit(start, at(1));
  if (first.x * edge.x + first.y * edge.y >= GOES_ON) return undefined;
  let depthM = 0;
  for (let k = 1; k < ring.length - 2; k += 1) {
    const corner = at(k);
    const out = outside(start, edge, corner);
    const along = ahead(start, edge, corner);
    const slack = ON_EDGE_M + BENDS * Math.max(0, along);
    if (isNoNose(out, along, slack)) return undefined;
    depthM = Math.max(depthM, out);
    const chord = unit(start, corner);
    const isAlong = (from: EnuPoint, to: EnuPoint): boolean =>
      ahead(from, chord, to) >=
      GOES_ON * Math.hypot(to.x - from.x, to.y - from.y);
    // A SHOULDER of a nose can be as near to the edge, but turns off again.
    if (out > slack || !isAlong(corner, at(k + 1))) continue;
    const lengthM = Math.hypot(corner.x - start.x, corner.y - start.y);
    const isNose =
      depthM >= LEAST_NOSE_M &&
      lengthM <= MOST_ALONG_M &&
      isAlong(at(-1), start);
    if (!isNose) return undefined;
    return {
      corners: Array.from({ length: k + 1 }, (_, j) => at(j)),
      middle: midway(start, corner),
      along: chord,
      lengthM,
      depthM,
    };
  }
  return undefined;
}

/**
 * The piers of a bridge with this outer ring: every two noses that face each
 * other across it. ONE ALONE is a stair, a bay or a landing stage.
 */
export function piersOf(outline: readonly EnuPoint[]): OutlinePier[] {
  const open = dropClosingPoint(outline).filter((p, i, all) => {
    const before = all[(i + all.length - 1) % all.length]!;
    return p.x !== before.x || p.y !== before.y;
  });
  if (open.length < 8) return [];
  const ring = isCounterClockwise(open) ? open : [...open].reverse();
  const noses = ring.flatMap((_, i) => noseAt(ring, i) ?? []);
  const taken = new Set<Nose>();
  return noses.flatMap((nose): OutlinePier[] => {
    if (taken.has(nose)) return [];
    const { middle, along } = nose;
    const facing = noses
      .filter(
        (o) =>
          !taken.has(o) && o.along.x * along.x + o.along.y * along.y < -GOES_ON,
      )
      .map((other) => ({
        other,
        aside: Math.abs(ahead(middle, along, other.middle)),
        apart: -outside(middle, along, other.middle),
      }))
      .filter(
        ({ aside, apart }) =>
          aside < MOST_SKEW_M && apart > 0 && apart < MOST_ACROSS_M,
      )
      .sort((a, b) => a.aside - b.aside)[0];
    if (facing === undefined) return [];
    const { other, apart } = facing;
    taken.add(nose).add(other);
    return [
      {
        corners: [...nose.corners, ...other.corners],
        middle: midway(middle, other.middle),
        along,
        alongM: Math.max(nose.lengthM, other.lengthM),
        acrossM: apart + nose.depthM + other.depthM,
      },
    ];
  });
}
