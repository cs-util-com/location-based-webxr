/**
 * The land at the ends of a bridge, where the ground's heights cannot be true:
 * a track or road drops behind the bridge faster than such a way can.
 *
 * A terrain model smooths the embankment and the quay wall away, so a bridge
 * starts too low, or its way falls into a hollow behind it. A train climbs
 * 4 %, so a track 20 m before the bridge says how high the bridge must be at
 * least. Here every way near a bridge's end holds the ways it leads to up by
 * its own slope; where that is over the ground, the way stands on walls.
 *
 * @see bridge-ramps.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
} from "../model/osm-feature.js";
import { metresToDegrees } from "../spatial/clip.js";
import {
  directionAt,
  heightOn,
  nearestOn,
  type BridgeSurface,
  type Deck,
  type DeckPoint,
} from "./bridge-surfaces.js";
import {
  BRIDGE_PIECE_M,
  enuFrameAt,
  type EnuFrame,
  type EnuPoint,
} from "./enu.js";
import type { DeckCorner, GroundHeights, HeightAt } from "./ground-for.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { isMonorail } from "./rail-tracks.js";

type Way = Extract<OsmFeature, { type: "way" }>;

/**
 * How far along the ways from a bridge's end the ground is asked what the end
 * must be at least, metres (`bridge-ramps.ts.md`).
 */
const SOURCE_REACH_M = 20;

/**
 * How far along the ways a bridge can raise one, for what other cells have to
 * hand over, metres: a track comes down 4.5 m over a street in 113 m.
 */
const RAMP_REACH_M = 120;

/** Less than this over the ground is no ramp, metres. */
const LEAST_RISE_M = 0.05;

/** How far a wall goes into the ground, whose mesh is coarser, metres. */
const WALL_SINK_M = 0.5;

/** The ways that people walk or ride: they may be as steep as a hill. */
const PATHS = new Set(["footway", "path", "cycleway", "bridleway"]);

/** Whether only people on foot or a cycle use the way. */
export const isPath = ({ tags }: Way): boolean =>
  PATHS.has(tags["highway"] ?? "");

/**
 * The most a way loses per metre: sources and the sweep behind each number
 * are in `bridge-ramps.ts.md`. Undefined for a way that says nothing: a
 * funicular and a rack railway climb like stairs, and a monorail's beam is no
 * ground.
 */
function slopeOf(way: Way): number | undefined {
  const { railway, highway, rack = "no" } = way.tags;
  if (isMonorail(way) || railway === "funicular" || rack !== "no") {
    return undefined;
  }
  if (railway === "tram") return 0.08;
  if (highway === undefined) return 0.04;
  return PATHS.has(highway) ? 0.25 : 0.15;
}

export const nodeKey = (p: LatLng): string => `${p.lat},${p.lng}`;

/** A point of the ways round a bridge. */
interface Place {
  readonly p: EnuPoint;
  /** Minus infinity where it is not known. */
  readonly ground: number;
  /** The least height the ways near it allow. */
  least: number;
  readonly next: Step[];
}

interface Step {
  readonly to: Place;
  readonly length: number;
  readonly slope: number;
  readonly isDeck: boolean;
}

/** A node of a deck, and how high it must lie to leave the way under it free. */
export interface Clearance {
  readonly at: LatLng;
  readonly height: number;
}

/** Two nodes where one bridge meets the land, level with each other. */
export type LevelEnds = readonly [LatLng, LatLng];

export interface Ramp {
  readonly way: Way;
  readonly points: readonly DeckPoint[];
}

/** The ways by the nodes they pass, each with the index of the node in it. */
type WaysAtNodes = ReadonlyMap<
  string,
  readonly (readonly [way: Way, index: number])[]
>;

/** For the nodes that `isNear` lets pass. */
export function waysByNode(
  ways: readonly Way[],
  isNear: (p: LatLng) => boolean = () => true,
): WaysAtNodes {
  const at = new Map<string, [Way, number][]>();
  for (const way of ways) {
    way.geometry.forEach((position, i) => {
      if (!isNear(position)) return;
      const key = nodeKey(position);
      const there = at.get(key);
      if (there === undefined) at.set(key, [[way, i]]);
      else there.push([way, i]);
    });
  }
  return at;
}

/**
 * Whether a node can be within `reachM` of one of the `joints`: a key for
 * every node of a city would cost more than all the rest here.
 */
export function nearTo(
  joints: readonly LatLng[],
  reachM = RAMP_REACH_M,
): (p: LatLng) => boolean {
  const [first] = joints;
  if (first === undefined) return () => false;
  const { lat, lng } = metresToDegrees(first.lat, reachM);
  const near = new Set<number>();
  const squareOf = (p: LatLng, down = 0, left = 0): number =>
    (Math.floor(p.lat / lat) + down) * 1e7 + Math.floor(p.lng / lng) + left;
  // A square as wide as the reach, and those round it, hold all in reach.
  for (const joint of joints) {
    for (const down of [-1, 0, 1]) {
      for (const left of [-1, 0, 1]) near.add(squareOf(joint, down, left));
    }
  }
  return (p) => near.has(squareOf(p));
}

/** The places on land within `SOURCE_REACH_M` along the ways, and `ends`. */
function placesNear(
  ends: readonly Place[],
  nextOf: (place: Place) => readonly Step[],
): Place[] {
  const away = new Map(ends.map((end) => [end, 0]));
  // A `for ... of` over an array also visits what is pushed on the way.
  const near = [...away.keys()];
  for (const from of near) {
    for (const { to, length, isDeck } of nextOf(from)) {
      const reach = away.get(from)! + length;
      if (isDeck || reach > SOURCE_REACH_M) continue;
      if (reach >= (away.get(to) ?? Infinity)) continue;
      away.set(to, reach);
      near.push(to);
    }
  }
  return [...away.keys()];
}

/**
 * The least height at the nodes of the ways round the `joints`, where bridges
 * meet the land, and the ways on land that it lifts over the ground.
 *
 * ONLY THE GROUND NEAR A JOINT is a reason: farther off a steep street is a
 * steep street. A ramp ends where it meets the ground.
 */
export function rampsAt(
  joints: readonly LatLng[],
  ways: readonly Way[],
  isDeck: (way: Way) => boolean,
  { frame, groundHeightM }: { frame: EnuFrame; groundHeightM: HeightAt },
  clear: readonly Clearance[] = [],
  level: readonly LevelEnds[] = [],
): { readonly leastAt: (p: LatLng) => number; readonly ramps: Ramp[] } {
  const seeds = [...joints, ...clear.map(({ at }) => at)];
  const at = waysByNode(ways, nearTo(seeds));
  const nodes = new Map<string, Place>();
  /** The nodes whose ways are not read yet. */
  const closed = new Map<Place, string>();
  const lines = new Map<Way, Place[]>();

  const placeAt = (p: EnuPoint, position: LatLng): Place => {
    const height = groundHeightM(position);
    const ground = Number.isFinite(height) ? height : -Infinity;
    return { p, ground, least: -Infinity, next: [] };
  };
  const nodeAt = (position: LatLng): Place => {
    const key = nodeKey(position);
    let node = nodes.get(key);
    if (node === undefined) {
      node = placeAt(frame.toEnu(position), position);
      nodes.set(key, node);
      closed.set(node, key);
    }
    return node;
  };
  const readWay = (way: Way): void => {
    const slope = slopeOf(way);
    if (slope === undefined || lines.has(way)) return;
    const deck = isDeck(way);
    const line: Place[] = [];
    const add = (to: Place, length: number) => {
      const from = line.at(-1);
      line.push(to);
      if (from === undefined || length < 1e-6) return;
      from.next.push({ to, length, slope, isDeck: deck });
      to.next.push({ to: from, length, slope, isDeck: deck });
    };
    way.geometry.forEach((position, i) => {
      const b = nodeAt(position);
      if (i === 0) return add(b, 0);
      const a = nodeAt(way.geometry[i - 1]!);
      const length = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y);
      // A DECK needs none between: the ground under it says nothing.
      const pieces = deck ? 1 : Math.max(1, Math.ceil(length / BRIDGE_PIECE_M));
      for (let k = 1; k < pieces; k += 1) {
        const t = k / pieces;
        const p = {
          x: a.p.x + (b.p.x - a.p.x) * t,
          y: a.p.y + (b.p.y - a.p.y) * t,
        };
        add(placeAt(p, frame.toLatLng(p)), length / pieces);
      }
      return add(b, length / pieces);
    });
    lines.set(way, line);
  };
  /** Where one can go from here; the ways are read as they are reached. */
  const nextOf = (place: Place): readonly Step[] => {
    const key = closed.get(place);
    if (key !== undefined) {
      closed.delete(place);
      at.get(key)?.forEach(([way]) => readWay(way));
    }
    return place.next;
  };

  for (const [one, other] of level) {
    const [a, b] = [nodeAt(one), nodeAt(other)];
    // AS A PIECE OF DECK: the ground behind the one is no reason of the other.
    a.next.push({ to: b, length: 0, slope: 0, isDeck: true });
    b.next.push({ to: a, length: 0, slope: 0, isDeck: true });
  }

  const lifted = placesNear(joints.map(nodeAt), nextOf);
  for (const place of lifted) place.least = place.ground;
  for (const { at: position, height } of clear) {
    const node = nodeAt(position);
    if (height <= node.least) continue;
    node.least = height;
    lifted.push(node);
  }
  for (const from of lifted) {
    for (const { to, length, slope } of nextOf(from)) {
      const height = from.least - slope * length;
      // WHERE IT MEETS THE GROUND it ends, and what is not known has no ramp.
      if (
        !(height > Math.max(to.least, to.ground)) ||
        to.ground === -Infinity
      ) {
        continue;
      }
      to.least = height;
      lifted.push(to);
    }
  }
  const ramps = [...lines].flatMap(([way, line]): Ramp[] =>
    isDeck(way) ||
    !line.some(({ least, ground }) => least > ground + LEAST_RISE_M)
      ? []
      : [
          {
            way,
            points: line.map(({ p, least, ground }) => ({
              p,
              height: Math.max(least, ground),
              isJoint: false,
            })),
          },
        ],
  );
  return {
    leastAt: (position) => nodes.get(nodeKey(position))?.least ?? -Infinity,
    ramps,
  };
}

/**
 * The ways within `RAMP_REACH_M` along the ways from the `joints`, among those
 * `at` holds, at least at the nodes that `nearTo` lets pass.
 */
export function waysToward(joints: readonly LatLng[], at: WaysAtNodes): Way[] {
  const [first] = joints;
  if (first === undefined) return [];
  const frame = enuFrameAt(first);
  const found = new Set<Way>();
  const away = new Map(joints.map((joint) => [nodeKey(joint), 0]));
  const queue = [...away.keys()];
  /** From node `start` of a way on, `reach` metres from the nearest joint. */
  const walk = (way: Way, start: number, step: number, reach: number) => {
    let last = frame.toEnu(way.geometry[start]!);
    for (let i = start + step; way.geometry[i] !== undefined; i += step) {
      const p = frame.toEnu(way.geometry[i]!);
      reach += Math.hypot(p.x - last.x, p.y - last.y);
      last = p;
      const key = nodeKey(way.geometry[i]!);
      // FROM A NEARER JOINT the rest was walked already.
      if (reach > RAMP_REACH_M || reach >= (away.get(key) ?? Infinity)) return;
      away.set(key, reach);
      // A node of this way alone leads nowhere else.
      if (at.get(key)!.length > 1) queue.push(key);
    }
  };
  for (const from of queue) {
    for (const [way, start] of at.get(from) ?? []) {
      if (slopeOf(way) === undefined) continue;
      found.add(way);
      for (const step of [1, -1]) walk(way, start, step, away.get(from)!);
    }
  }
  return [...found];
}

/**
 * The height a raised way gives its own things. ONLY WHERE IT RISES: elsewhere
 * its edges follow the ground, as those of every other way on land.
 */
export function heightOnRamp(
  ramp: Deck,
  { frame, groundHeightM }: { frame: EnuFrame; groundHeightM: HeightAt },
): HeightAt {
  const riseAt = ({ p, height }: DeckPoint): number =>
    height - groundHeightM(frame.toLatLng(p));
  return (position) => {
    const ground = groundHeightM(position);
    const near = nearestOn([ramp], frame.toEnu(position), Infinity);
    if (near === undefined) return ground;
    const [a, b] = near.segment.map(riseAt) as [number, number];
    return a + (b - a) * near.t > LEAST_RISE_M
      ? Math.max(ground, heightOn(near))
      : ground;
  };
}

/** The four corners of an upright wall, its outer side to the right of a → b. */
type Wall = readonly [DeckCorner, DeckCorner, DeckCorner, DeckCorner];

/**
 * The walls that carry a ramp: along each side with no way of the same ramp
 * beside it, and across both ends.
 */
export function wallsOf(
  ramp: Deck,
  { frame, groundHeightM }: { frame: EnuFrame; groundHeightM: HeightAt },
): Wall[] {
  const rises = ramp.points.map(
    ({ p, height }) => height > groundHeightM(frame.toLatLng(p)) + LEAST_RISE_M,
  );
  /** The way's edge at a point, and the foot of a wall there. */
  const edgeAt = (
    i: number,
    side: number,
  ): readonly [DeckCorner, DeckCorner] => {
    const { p, height } = ramp.points[i]!;
    const u = directionAt(ramp, i);
    const reach = side * ramp.half;
    const edge = { x: p.x - u.y * reach, y: p.y + u.x * reach };
    const ground = groundHeightM(frame.toLatLng(edge));
    const foot = Math.min(ground, height) - WALL_SINK_M;
    return [
      { ...edge, height: rises[i] ? height : ground },
      { ...edge, height: foot },
    ];
  };
  const walls: Wall[] = [];
  const add = (
    from: readonly [number, number],
    to: readonly [number, number],
  ) => {
    const [[a, d], [b, c]] = [edgeAt(...from), edgeAt(...to)];
    if (Number.isFinite(c.height + d.height)) walls.push([a, b, c, d]);
  };
  const last = ramp.points.length - 1;
  /** A RAMP, or at an end the bridge that one leads to: under a deck is air. */
  const hasBeside = (i: number, side: number): boolean =>
    ramp.beside[i]!.some(
      (one) => one.side === side && (one.deck.isRamp || i === 0 || i === last),
    );
  for (let i = 0; i < last; i += 1) {
    if (!rises[i] && !rises[i + 1]) continue;
    for (const side of [1, -1]) {
      if (hasBeside(i, side) && hasBeside(i + 1, side)) continue;
      const [a, b] = side > 0 ? [i + 1, i] : [i, i + 1];
      add([a, side], [b, side]);
    }
  }
  if (rises[0]) add([0, 1], [0, -1]);
  if (rises[last]) add([last, -1], [last, 1]);
  return walls;
}

/** Upright walls as one mesh, each seen from its outer side. */
export function wallMesh(walls: Iterable<readonly DeckCorner[]>): MeshData {
  const builder = new MeshBuilder();
  for (const wall of walls) {
    const [a, b] = wall as Wall;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [east, north] = [(b.y - a.y) / length, (a.x - b.x) / length];
    const corners = wall.map(({ x, y, height }) =>
      builder.vertex(x, height, y, east, 0, north),
    );
    builder.triangle(corners[0]!, corners[1]!, corners[2]!);
    builder.triangle(corners[0]!, corners[2]!, corners[3]!);
  }
  return builder.build();
}

/** The walls under the ramps among `features`, one mesh per way. */
export function buildRampWalls(
  features: Iterable<OsmFeature>,
  { wallsFor }: Pick<GroundHeights, "wallsFor">,
): BridgeSurface[] {
  return [...features].flatMap((feature): BridgeSurface[] => {
    const walls = wallsFor?.(feature) ?? [];
    return walls.length === 0
      ? []
      : [{ feature: featureKey(feature), mesh: wallMesh(walls) }];
  });
}
