/**
 * Where the roads and tracks of a bridge run through the bridge's towers.
 *
 * WHY A RULE AND NOT A TAG. The map draws the tower of a suspension bridge as
 * one outline with a height and has no tag for its openings; drawn as it is
 * mapped it is a slab across the road. But the road is mapped too, and it goes
 * through: so a tower is open over the deck for what runs on it, and the
 * masonry that no road needs stays.
 *
 * @see tower-passages.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { isBridgeWay } from "./bridge-decks.js";
import { halfWidthM } from "./bridge-surfaces.js";
import { ringToEnu, type EnuFrame, type EnuPoint } from "./enu.js";
import type { GroundHeights, HeightAt } from "./ground-for.js";
import {
  aheadOf,
  leftOf,
  type Passage,
  type PassageStrip,
} from "./passage-walls.js";

/**
 * `bridge:support` values of what can rise over the deck. An abutment holds
 * the bridge's end from behind.
 */
const TOWERS: ReadonlySet<string> = new Set([
  "pylon",
  "pier",
  "lift_pier",
  "yes",
]);

/** A tower rises this far over the deck: a lorry, and masonry over it. */
const LEAST_RISE_M = 7;

/** The part of the height over the deck that is open, and the least head. */
const OPEN_SHARE = 0.8;
const LEAST_HEAD_M = 2;

/** Room beside a road or track, and the least leg beside that. */
const ROOM_M = 0.5;
const LEAST_LEG_M = 1.5;

/** Roads with less masonry than this between them share an opening. */
const LEAST_BETWEEN_M = 2;

/** An opening narrower than this is none. */
const LEAST_OPEN_M = 2;

/** The floor lies under the deck, which is drawn on its own. */
const UNDER_DECK_M = 0.5;

/** A volume that starts higher than this over the deck hangs over the road. */
const MOST_BASE_M = 3;

/** A way at more than 30 degrees to the others crosses the bridge. */
const SAME_WAY = Math.cos(Math.PI / 6);

/** Where the volume's walls start and end, metres in the ground's frame. */
export interface WallHeights {
  readonly baseM: number;
  readonly eaveM: number;
  /** How much of that is only the relief under the volume. */
  readonly reliefM: number;
}

/** What is open in one polygon of a feature; undefined when it is solid. */
export type PassageOf = (
  feature: OsmFeature,
  rings: readonly (readonly EnuPoint[])[],
  walls: WallHeights,
) => Passage | undefined;

interface BridgeWay {
  readonly line: readonly EnuPoint[];
  readonly half: number;
  readonly heightAt: HeightAt;
}

/** A way's course through a tower, from face to face. */
interface Course {
  readonly from: EnuPoint;
  readonly to: EnuPoint;
  readonly half: number;
  readonly deckM: number;
}

const isTower = ({ tags }: OsmFeature): boolean =>
  TOWERS.has(tags["bridge:support"] ?? "");

/**
 * The passages through the towers of the bridges in `features`. All are solid
 * without `heightFor`, which knows how high a deck lies.
 */
export function towerPassages(
  features: readonly OsmFeature[],
  ground: GroundHeights & { readonly frame: EnuFrame },
): PassageOf {
  const { frame, heightFor } = ground;
  // READ ONCE, and only where a tower asks: most cells have none.
  let ways: readonly BridgeWay[] | undefined;
  const bridgeWays = (): readonly BridgeWay[] =>
    features.filter(isBridgeWay).flatMap((way) => {
      const heightAt = heightFor?.(way);
      if (heightAt === undefined) return [];
      const line = ringToEnu(way.geometry, frame);
      return [{ line, half: halfWidthM(way), heightAt }];
    });
  return (feature, rings, walls) => {
    const outer = rings[0];
    if (!isTower(feature) || outer === undefined) return undefined;
    ways ??= bridgeWays();
    const courses = coursesThrough(outer, ways, (p) => frame.toLatLng(p));
    return passageFor(outer, courses, walls);
  };
}

/** Where `line` meets `ring`, in the line's order. */
function meetings(
  line: readonly EnuPoint[],
  ring: readonly EnuPoint[],
): EnuPoint[] {
  const met: EnuPoint[] = [];
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [p, q] = [line[i]!, line[i + 1]!];
    const d = { x: q.x - p.x, y: q.y - p.y };
    const offset = leftOf(d, p);
    const on = ring.flatMap((a, k) => {
      const b = ring[(k + 1) % ring.length]!;
      const [la, lb] = [leftOf(d, a) - offset, leftOf(d, b) - offset];
      if (la < 0 === lb < 0) return [];
      const s = la / (la - lb);
      const at = { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s };
      const t = aheadOf(d, { x: at.x - p.x, y: at.y - p.y }) / aheadOf(d, d);
      return t >= 0 && t < 1 ? [{ t, at }] : [];
    });
    met.push(...on.sort((a, b) => a.t - b.t).map(({ at }) => at));
  }
  return met;
}

/** Every way, or two that meet inside, that goes in and comes out again. */
function coursesThrough(
  ring: readonly EnuPoint[],
  ways: readonly BridgeWay[],
  toLatLng: (p: EnuPoint) => LatLng,
): Course[] {
  const courses: Course[] = [];
  const ending = new Map<string, { way: BridgeWay; face: EnuPoint }[]>();
  const add = (
    a: { way: BridgeWay; face: EnuPoint },
    b: { way: BridgeWay; face: EnuPoint },
  ): void => {
    const deckM = Math.min(
      a.way.heightAt(toLatLng(a.face)),
      b.way.heightAt(toLatLng(b.face)),
    );
    if (!Number.isFinite(deckM)) return;
    const half = Math.max(a.way.half, b.way.half);
    courses.push({ from: a.face, to: b.face, half, deckM });
  };
  for (const way of ways) {
    const met = meetings(way.line, ring);
    const [first, last] = [met[0], met[met.length - 1]];
    if (first === undefined || last === undefined) continue;
    if (met.length % 2 === 0) {
      add({ way, face: first }, { way, face: last });
      continue;
    }
    // An odd number: one end lies inside, where another way may go on.
    const starts = containsPoint(ring, way.line[0]!);
    const end = starts ? way.line[0]! : way.line[way.line.length - 1]!;
    const key = `${end.x},${end.y}`;
    const here = { way, face: starts ? last : first };
    const others = ending.get(key) ?? [];
    for (const other of others) add(other, here);
    ending.set(key, [...others, here]);
  }
  return courses;
}

/** The mean direction of the courses, whichever way each is drawn. */
function directionOf(courses: readonly Course[]): EnuPoint {
  // Doubled angles: a line and its reverse count as one direction.
  const [x, y] = courses.reduce(
    ([sx, sy], { from, to, half }) => {
      const angle = 2 * Math.atan2(to.y - from.y, to.x - from.x);
      return [sx + half * Math.cos(angle), sy + half * Math.sin(angle)];
    },
    [0, 0],
  );
  const angle = Math.atan2(y, x) / 2;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function passageFor(
  outer: readonly EnuPoint[],
  courses: readonly Course[],
  { baseM, eaveM, reliefM }: WallHeights,
): Passage | undefined {
  const high = courses.filter(
    ({ deckM }) =>
      eaveM - reliefM - deckM >= LEAST_RISE_M && baseM - deckM <= MOST_BASE_M,
  );
  if (high.length === 0) return undefined;
  const along = directionOf(high);
  const through = high.filter(({ from, to }) => {
    const d = { x: to.x - from.x, y: to.y - from.y };
    return Math.abs(aheadOf(along, d)) >= SAME_WAY * Math.hypot(d.x, d.y);
  });
  const sides = outer.map((p) => leftOf(along, p));
  const strips = mergedStrips(
    through.map(({ from, to, half }) => {
      const at = [leftOf(along, from), leftOf(along, to)];
      return {
        from: Math.max(
          Math.min(...at) - half - ROOM_M,
          Math.min(...sides) + LEAST_LEG_M,
        ),
        to: Math.min(
          Math.max(...at) + half + ROOM_M,
          Math.max(...sides) - LEAST_LEG_M,
        ),
      };
    }),
  );
  if (strips.length === 0) return undefined;
  // ONE FLOOR for all, under the lowest deck: a tower with two decks is open
  // from the lower one up.
  const deckM = Math.min(...through.map((c) => c.deckM));
  const floorM = Math.max(baseM, deckM - UNDER_DECK_M);
  const topM = Math.min(
    deckM + OPEN_SHARE * (eaveM - deckM),
    eaveM - LEAST_HEAD_M,
  );
  return { along, strips, floorM, topM };
}

/** In rising order, those with hardly a gap between them as one. */
function mergedStrips(strips: readonly PassageStrip[]): PassageStrip[] {
  const merged: PassageStrip[] = [];
  const wide = strips
    .filter(({ from, to }) => to - from >= LEAST_OPEN_M)
    .sort((a, b) => a.from - b.from);
  for (const strip of wide) {
    const last = merged[merged.length - 1];
    if (last === undefined || strip.from - last.to >= LEAST_BETWEEN_M) {
      merged.push(strip);
    } else {
      merged[merged.length - 1] = {
        from: last.from,
        to: Math.max(last.to, strip.to),
      };
    }
  }
  return merged;
}
