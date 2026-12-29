/**
 * The closed surface of a bridge: what joins the ways that run over it.
 *
 * A map draws a bridge as separate lines, a carriageway, a footway, a tram
 * track. A real one is a single deck, and water never shows between them. Here
 * the ways that run side by side take one height, and the ground between them
 * is filled from edge to edge. Two bridges with a real gap stay two.
 *
 * @see bridge-surfaces.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { featureKey, type OsmFeatureKey } from "../model/osm-feature.js";
import { BRIDGE_PIECE_M, type EnuPoint } from "./enu.js";
import type { DeckCorner, GroundHeights } from "./ground-for.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { isRoad, roadWidthM } from "./roads.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { minMaxOf } from "../utils/min-max.js";

/**
 * The widest gap between the edges of two ways that is still one bridge,
 * metres: up to here 98 % of what is filled lies inside the bridges a map
 * outlines (`bridge-surfaces.ts.md`).
 */
const MAX_GAP_M = 6;

/**
 * How far from the middle of a way the other ways of its bridge are sought. On
 * a bridge wider than that the height changes a little from side to side.
 */
export const BRIDGE_REACH_M = 40;

/** From a joint with the land on, a way comes to the common height in this. */
const FADE_M = 30;

/**
 * Two outlines with more than this between them are two bridges, metres: those
 * that touch are parts of one (`bridge-surfaces.ts.md`).
 */
const APART_M = 0.5;

/** A way this far under one of a lower layer denies the layers, metres. */
const DENIED_M = 0.25;

/** Runs along, not across: the cosine of 30 degrees. */
export const ALONG = Math.cos(Math.PI / 6);

/** Lies beside a point, not ahead of it: the cosine of 60 degrees. */
export const AHEAD = 0.5;

/** How far under its ways the surface lies, so that it never covers one. */
export const SURFACE_DROP_M = 0.1;

/** The drawn width of a rail track's part of the deck, metres. */
export const TRACK_WIDTH_M = 3;

/** Half the drawn width of a road or track, metres. */
export const halfWidthM = (way: OsmFeature): number =>
  (isRoad(way) ? roadWidthM(way.tags) : TRACK_WIDTH_M) / 2;

/** A bridge way's layer. WITHOUT THE TAG a bridge is one level up. */
export const levelOf = ({ tags }: OsmFeature): number =>
  Number.parseInt(tags["layer"] ?? "1", 10) || 0;

/** A point of a deck's middle line. */
export interface DeckPoint {
  readonly p: EnuPoint;
  /** Not finite where the ground is not known. `levelDecks` changes it. */
  height: number;
  /** The deck meets the land here, so it keeps its height. */
  readonly isJoint: boolean;
}

type Segment = readonly [DeckPoint, DeckPoint];

/** Pieces of a deck, and a box around them. */
export interface DeckLine {
  readonly segments: readonly Segment[];
  readonly box: readonly [EnuPoint, EnuPoint];
}

/** One way of a bridge. */
export interface Deck extends DeckLine {
  readonly points: readonly DeckPoint[];
  readonly half: number;
  readonly layer: number;
  /** A way on land behind a bridge (`bridge-ramps.ts`): it keeps its heights. */
  readonly isRamp: boolean;
  /** For each point the ways of the same bridge beside it. */
  beside: readonly (readonly Neighbour[])[];
}

/** Where a way beside another one is nearest to a point of that one. */
interface Neighbour extends OnSegment {
  readonly deck: Deck;
  readonly half: number;
  /** Metres from middle to middle; `side` 1 is left of the way, -1 right. */
  readonly away: number;
  readonly side: number;
}

/** A point of a deck's middle line, `t` of the way along a segment. */
interface OnSegment {
  readonly p: EnuPoint;
  readonly segment: Segment;
  readonly t: number;
}

/** A bridge's mapped area: its rings, and a box around them. */
export interface Outline extends Pick<DeckLine, "box"> {
  readonly rings: readonly (readonly EnuPoint[])[];
}

/** BY PARITY: a point in the hole of an island is in two rings. */
export const isInside = (rings: Outline["rings"], at: EnuPoint): boolean =>
  rings.filter((ring) => containsPoint(ring, at)).length % 2 === 1;

const isIn = (outline: Outline, p: EnuPoint): boolean =>
  isNear(outline, p, 0) && isInside(outline.rings, p);

export const segmentsOf = <T>(line: readonly T[]): (readonly [T, T])[] =>
  line.slice(1).map((point, i) => [line[i] as T, point] as const);

function deckOf(
  points: readonly DeckPoint[],
  { half, layer, isRamp }: Pick<Deck, "half" | "layer" | "isRamp">,
): Deck {
  return {
    points,
    segments: segmentsOf(points),
    half,
    layer,
    isRamp,
    beside: [],
    box: boxOf(points.map(({ p }) => p)),
  };
}

export function boxOf(points: readonly EnuPoint[]): DeckLine["box"] {
  const [minX, maxX] = minMaxOf(points.map(({ x }) => x));
  const [minY, maxY] = minMaxOf(points.map(({ y }) => y));
  return [
    { x: minX, y: minY },
    { x: maxX, y: maxY },
  ];
}

/** Whether `p` is within `reach` of the box. */
export const isNear = (
  { box: [min, max] }: Pick<DeckLine, "box">,
  p: EnuPoint,
  reach: number,
) =>
  p.x >= min.x - reach &&
  p.x <= max.x + reach &&
  p.y >= min.y - reach &&
  p.y <= max.y + reach;

const isBeside = (
  { box: [min, max] }: Pick<DeckLine, "box">,
  { box: [low, high] }: Pick<DeckLine, "box">,
) =>
  low.x - max.x < BRIDGE_REACH_M &&
  low.y - max.y < BRIDGE_REACH_M &&
  min.x - high.x < BRIDGE_REACH_M &&
  min.y - high.y < BRIDGE_REACH_M;

/** The line with its long segments divided, for what is not straight. */
function inPieces(points: readonly DeckPoint[]): DeckPoint[] {
  const fine = segmentsOf(points).flatMap(([a, b]) => {
    const length = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y);
    const pieces = Math.max(1, Math.ceil(length / BRIDGE_PIECE_M));
    return Array.from({ length: pieces }, (_, k): DeckPoint => {
      if (k === 0) return a;
      const t = k / pieces;
      return {
        p: { x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t },
        height: a.height + (b.height - a.height) * t,
        isJoint: false,
      };
    });
  });
  return [...fine, points.at(-1)!];
}

/** The way's direction at a point of it, of length 1. */
export function directionAt({ points }: Deck, i: number): EnuPoint {
  const a = points[Math.max(0, i - 1)]!.p;
  const b = points[Math.min(points.length - 1, i + 1)]!.p;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

export const heightOn = ({ segment: [a, b], t }: OnSegment): number =>
  a.height + (b.height - a.height) * t;

/** The outlines `p` lies in. */
export const outlinesAt = (
  p: EnuPoint,
  outlines: readonly Outline[],
): Outline[] => outlines.filter((outline) => isIn(outline, p));

/** Whether `p`, in the outlines `own`, and `q` belong to two bridges. */
export function isOfOther(
  p: EnuPoint,
  own: readonly Outline[],
  q: EnuPoint,
  outlines: readonly Outline[],
): boolean {
  return (
    own.length > 0 &&
    !own.some((outline) => isIn(outline, q)) &&
    outlines.some((outline) => isIn(outline, q)) &&
    isApart(p, q, outlines)
  );
}

/**
 * Whether two ways lie on different levels: by their layers, unless the heights
 * say the opposite. A promenade mapped over the roadway would else lie hidden
 * under it.
 */
function isOtherLevel(
  layer: number,
  height: number,
  otherLayer: number,
  otherHeight: number,
): boolean {
  const levels = Math.sign(otherLayer - layer);
  return levels !== 0 && levels * (otherHeight - height) > -DENIED_M;
}

/** Whether a way `v` away lies to the side of direction `u` and runs along it. */
function isAlongside(
  near: OnSegment,
  v: EnuPoint,
  away: number,
  u: EnuPoint,
): boolean {
  const [a, b] = near.segment;
  const w = { x: b.p.x - a.p.x, y: b.p.y - a.p.y };
  return (
    away >= 0.05 &&
    Math.abs(v.x * u.x + v.y * u.y) <= AHEAD * away &&
    Math.abs(w.x * u.x + w.y * u.y) >= ALONG * Math.hypot(w.x, w.y)
  );
}

/**
 * The ways of the same bridge beside point `i` of `deck`, on each side from
 * the inside out until the first gap that is too wide. Not one in another
 * outline, with ground of neither between the two.
 */
function beside(
  deck: Deck,
  i: number,
  decks: readonly Deck[],
  outlines: readonly Outline[],
): Neighbour[] {
  const { p, height } = deck.points[i]!;
  const own = outlinesAt(p, outlines);
  const u = directionAt(deck, i);
  const found: Neighbour[] = [];
  for (const other of decks) {
    const near = nearestOn([other], p, BRIDGE_REACH_M);
    if (near === undefined || !Number.isFinite(heightOn(near))) continue;
    if (isOtherLevel(deck.layer, height, other.layer, heightOn(near))) continue;
    const v = { x: near.p.x - p.x, y: near.p.y - p.y };
    const away = Math.hypot(v.x, v.y);
    if (!isAlongside(near, v, away, u)) continue;
    if (isOfOther(p, own, near.p, outlines)) continue;
    const side = u.x * v.y - u.y * v.x > 0 ? 1 : -1;
    found.push({ ...near, deck: other, half: other.half, away, side });
  }
  // BY THEIR NEAR EDGES: a wide way can begin before a narrow one nearer by.
  found.sort((a, b) => a.away - a.half - (b.away - b.half) || a.away - b.away);
  return [1, -1].flatMap((side) => {
    let edge = deck.half;
    let isOpen = false;
    return found.filter((one) => {
      if (one.side !== side || isOpen || isContinued(one, found)) return false;
      isOpen = one.away - one.half - edge > MAX_GAP_M;
      edge = Math.max(edge, one.away + one.half);
      return !isOpen;
    });
  });
}

/** Whether more than a joint between two points is in no outline. */
function isApart(
  a: EnuPoint,
  b: EnuPoint,
  outlines: readonly Outline[],
): boolean {
  const steps = Math.ceil((2 * Math.hypot(b.x - a.x, b.y - a.y)) / APART_M);
  let open = 0;
  for (let k = 1; k < steps && open < 3; k += 1) {
    const t = k / steps;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (!outlines.some((outline) => isIn(outline, p))) open += 1;
  }
  return open === 3;
}

/**
 * Whether only the end of this way is beside the point, and one that goes on
 * from there is as near: the map divides a road, and it would count twice.
 */
const isContinued = (one: Neighbour, found: readonly Neighbour[]): boolean =>
  found.some((other) => {
    const isNearer =
      other.away < one.away ||
      (other.away === one.away && found.indexOf(other) < found.indexOf(one));
    return (
      isNearer &&
      [other.deck.points[0]!, other.deck.points.at(-1)!].some(
        ({ p }) => Math.hypot(p.x - one.p.x, p.y - one.p.y) < 1e-6,
      )
    );
  });

/**
 * The ways of all bridges with one height across each bridge: the mean of
 * those beside each other, the wider counting more. Each was settled between
 * its own ends, so they lie apart by up to metres. At a joint a way keeps its
 * height, or it would leave a step to its road. `outlines` tell bridges apart
 * that stand close.
 */
export function levelDecks(
  ways: readonly {
    readonly way: OsmFeature;
    readonly points: readonly DeckPoint[];
    readonly isRamp?: boolean;
  }[],
  outlines: readonly Outline[] = [],
): Deck[] {
  const decks = ways.map(({ way, points, isRamp = false }) =>
    deckOf(inPieces(points), {
      half: halfWidthM(way),
      layer: levelOf(way),
      isRamp,
    }),
  );
  for (const deck of decks) {
    const near = decks.filter(
      (other) => other !== deck && isBeside(deck, other),
    );
    const over = outlines.filter((outline) => isBeside(deck, outline));
    deck.beside = deck.points.map((_, i) => beside(deck, i, near, over));
  }
  const joints = new Map<number, EnuPoint[]>();
  for (const { layer, points, isRamp } of decks) {
    if (isRamp) continue;
    const there = joints.get(layer) ?? [];
    joints.set(layer, there);
    for (const { isJoint, p } of points) if (isJoint) there.push(p);
  }
  // ALL FROM THE OLD HEIGHTS, or the order of the ways would decide.
  const level = decks.map((deck) =>
    levelHeights(deck, joints.get(deck.layer) ?? []),
  );
  // ONE HEIGHT WHERE TWO WAYS MEET, though other ways lie beside each, and that
  // of the deck where a lone way leaves it. By position: ways that only cross
  // have no point in common to the last digit.
  const meeting = new Map<string, { deck: number[]; lone: number[] }>();
  const keyOf = ({ p }: DeckPoint) => `${p.x},${p.y}`;
  decks.forEach(({ points }, d) => {
    points.forEach((point, i) => {
      const key = keyOf(point);
      const there = meeting.get(key) ?? { deck: [], lone: [] };
      meeting.set(key, there);
      const isLone = decks[d]!.beside[i]!.length === 0;
      (isLone ? there.lone : there.deck).push(level[d]![i]!);
    });
  });
  for (const point of decks.flatMap(({ points }) => points)) {
    const { deck, lone } = meeting.get(keyOf(point))!;
    const there = deck.length > 0 ? deck : lone;
    // SORTED: a sum depends on its order in the last digit.
    const sum = there.sort((a, b) => a - b).reduce((a, b) => a + b, 0);
    point.height = sum / there.length;
  }
  return decks;
}

/** The common height at each point of a way, its own where it runs alone. */
function levelHeights(deck: Deck, joints: readonly EnuPoint[]): number[] {
  const near = joints.filter((p) => isNear(deck, p, FADE_M));
  return deck.points.map(({ p, height }, i) => {
    const others = deck.isRamp
      ? []
      : deck.beside[i]!.filter((one) => !one.deck.isRamp);
    if (others.length === 0 || !Number.isFinite(height)) return height;
    const fade = near.reduce(
      (least, q) => Math.min(least, Math.hypot(q.x - p.x, q.y - p.y)),
      FADE_M,
    );
    let [sum, weight] = [height * deck.half, deck.half];
    for (const other of others) {
      sum += heightOn(other) * other.half;
      weight += other.half;
    }
    return height + ((sum / weight - height) * fade) / FADE_M;
  });
}

/**
 * The surface under one way, and from its edges to those of the ways beside
 * it, as triangles. None under a way that runs alone: it is its own surface.
 */
export function stripsOf(deck: Deck): DeckCorner[][] {
  const others = deck.beside;
  if (others.every((run) => run.length === 0)) return [];
  /** From the middle out: the middle, the edge, the edge of the next way. */
  const profile = (i: number, side: number): DeckCorner[] => {
    const { p, height: own } = deck.points[i]!;
    const u = directionAt(deck, i);
    const reach = side * deck.half;
    // UNDER EVERY WAY that is there: near a joint two that meet at a switch
    // can lie apart, and the surface of the one would cover the other.
    const lowest = (from: number, high: number): number =>
      others[i]!.reduce(
        (least, one) =>
          Math.abs(side * one.side * one.away - from) < one.half
            ? Math.min(least, heightOn(one))
            : least,
        high,
      );
    const height = lowest(0, own);
    const edge = {
      x: p.x - u.y * reach,
      y: p.y + u.x * reach,
      height: lowest(deck.half, own),
    };
    const next = others[i]!.find(
      (one) => one.side === side && one.away - one.half > deck.half,
    );
    if (next === undefined) return [{ ...p, height }, edge, edge];
    const t = 1 - next.half / next.away;
    return [
      { ...p, height },
      edge,
      {
        x: p.x + (next.p.x - p.x) * t,
        y: p.y + (next.p.y - p.y) * t,
        height: lowest(next.away - next.half, heightOn(next)),
      },
    ];
  };
  return [1, -1].flatMap((side) =>
    segmentsOf(deck.points.map((_, i) => profile(i, side))).flatMap(
      ([from, to]) =>
        // NOT UNDER A RAMP: nobody sees that, and it can cover a track beside it.
        (deck.isRamp ? [1] : [0, 1]).flatMap((k) => [
          [from[k]!, to[k]!, to[k + 1]!],
          [from[k]!, to[k + 1]!, from[k + 1]!],
        ]),
    ),
  );
}

/** The part of a bridge's surface that belongs to one way. */
export interface BridgeSurface {
  readonly feature: OsmFeatureKey;
  readonly mesh: MeshData;
}

/**
 * The surfaces between the ways of the bridges `ground` has settled, one mesh
 * per way, facing up. Nothing without decks (`withBridgeDecks`).
 */
export function buildBridgeSurfaces(
  features: Iterable<OsmFeature>,
  { surfaceFor }: Pick<GroundHeights, "surfaceFor">,
): BridgeSurface[] {
  const surfaces: BridgeSurface[] = [];
  for (const feature of features) {
    const builder = new MeshBuilder();
    // EACH CORNER ONCE: four and more triangles share it.
    const vertices = new Map<DeckCorner, number>();
    const vertexAt = (corner: DeckCorner): number => {
      const { x, y, height } = corner;
      const there =
        vertices.get(corner) ??
        builder.vertex(x, height - SURFACE_DROP_M, y, 0, 1, 0);
      vertices.set(corner, there);
      return there;
    };
    for (const triangle of surfaceFor?.(feature) ?? []) {
      const [a, b, c] = triangle as [DeckCorner, DeckCorner, DeckCorner];
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      // NOT where the ground under its way is not known.
      const isKnown = Number.isFinite(a.height + b.height + c.height);
      if (!isKnown || Math.abs(area) < 1e-6) continue;
      const [first, second] = area > 0 ? [2, 1] : [1, 2];
      const corners = triangle.map(vertexAt);
      // Handed over clockwise: `MeshBuilder` reflects north onto -z.
      builder.triangle(corners[0]!, corners[first]!, corners[second]!);
    }
    const mesh = builder.build();
    if (mesh.triangleCount > 0) {
      surfaces.push({ feature: featureKey(feature), mesh });
    }
  }
  return surfaces;
}

const isFar = (a: EnuPoint, b: EnuPoint, p: EnuPoint, reach: number) =>
  Math.min(a.x, b.x) - p.x > reach ||
  p.x - Math.max(a.x, b.x) > reach ||
  Math.min(a.y, b.y) - p.y > reach ||
  p.y - Math.max(a.y, b.y) > reach;

/**
 * Two points whose distances differ by less than this are equally near, metres.
 * Far above the rounding of a frame (about 1e-9), and so small that points a
 * few millimetres along a deck, nearly as near as its foot point, do not count.
 */
const EQUALLY_NEAR_M = 1e-6;

interface Candidate {
  readonly away: number;
  readonly on: OnSegment;
}

/** The highest of the points that are as near as the `nearest` one. */
function highestOfNearest(
  close: readonly Candidate[],
  nearest: number,
): OnSegment | undefined {
  let found: OnSegment | undefined;
  for (const { away, on } of close) {
    if (away > nearest + EQUALLY_NEAR_M) continue;
    if (!found || heightOn(on) > heightOn(found)) found = on;
  }
  return found;
}

/**
 * The nearest point of `lines` to `p`; THE HIGHER of those equally near, so
 * neither their order nor the rounding of the frame decides.
 */
export function nearestOn(
  lines: readonly DeckLine[],
  p: EnuPoint,
  reach: number,
): OnSegment | undefined {
  let nearest = Infinity;
  // Every point that was equally near or nearer when its turn came.
  const close: Candidate[] = [];
  for (const line of lines) {
    if (!isNear(line, p, Math.min(reach, nearest + EQUALLY_NEAR_M))) continue;
    for (const segment of line.segments) {
      const a = segment[0].p;
      const b = segment[1].p;
      const limit = Math.min(reach, nearest + EQUALLY_NEAR_M);
      // SEGMENTS TOO FAR FIRST: this runs for every point of every surface.
      if (isFar(a, b, p, limit)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const square = dx * dx + dy * dy || 1;
      const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / square;
      const t = Math.min(1, Math.max(0, along));
      const x = a.x + dx * t;
      const y = a.y + dy * t;
      const away = Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2);
      if (away > limit) continue;
      nearest = Math.min(nearest, away);
      close.push({ away, on: { p: { x, y }, segment, t } });
    }
  }
  return highestOfNearest(close, nearest);
}
