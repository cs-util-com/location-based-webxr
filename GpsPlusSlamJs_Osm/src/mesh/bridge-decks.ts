/**
 * The height of every bridge deck: straight from bank to bank.
 *
 * A road is draped on the ground. Under a bridge that ground is the valley or
 * the river, so a draped bridge runs down the bank, lies on the water and
 * climbs up again. This is the ONE place that decides otherwise: the ways of
 * a bridge keep the ground's height where they leave the land, and run
 * straight between those points, level or evenly rising.
 *
 * NOTHING IS INVENTED: no pier, no arch, no clearance per `layer`. Only
 * heights the ground has at a bridge's own ends are used.
 *
 * @see bridge-decks.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { toGeometry } from "../model/osm-geometry.js";
import {
  bboxesIntersect,
  boundsOf,
  metresToDegrees,
  type Bbox,
} from "../spatial/clip.js";
import { containsPoint, type PlanarPoint } from "../spatial/point-in-ring.js";
import {
  ALONG,
  BRIDGE_REACH_M,
  boxOf,
  heightOn,
  isNear,
  levelDecks,
  nearestOn,
  segmentsOf,
  stripsOf,
  type Deck,
  type DeckLine,
  type DeckPoint,
} from "./bridge-surfaces.js";
import {
  inShortPieces,
  ringToEnu,
  type EnuFrame,
  type EnuPoint,
} from "./enu.js";
import type { GroundHeights, HeightAt } from "./ground-for.js";
import { isPedestrianArea } from "./ground-tint.js";
import { isMonorail, isTrackKind } from "./rail-tracks.js";
import { isRoad } from "./roads.js";
import { waterBankLines } from "./water.js";

/**
 * How far from the middle of a bridge's nearest way something on that bridge
 * may lie, metres. Measured in nine cities: what it covers is flat from 10
 * to 40 m (`bridge-decks.ts.md`).
 */
const DECK_REACH_M = 15;

/** The least share of an untagged barrier that runs along a deck. */
const ALONG_SHARE = 0.1;

/** The solver stops once no node moves more than this in a round, metres. */
const SETTLED_M = 1e-5;
/** Enough for two thousand nodes in a row (`bridge-decks.ts.md`). */
const MAX_ROUNDS = 50_000;
/** Over-relaxation of the solver, between 1 and 2; 1.9 to 1.98 cost the same. */
const RELAXATION = 1.95;

type Way = Extract<OsmFeature, { type: "way" }>;

const isBridgeTag = (value: string | undefined): boolean =>
  value !== undefined && value !== "no";

const isRaised = (tags: OsmFeature["tags"]): boolean =>
  Number.parseInt(tags["layer"] ?? "", 10) > 0;

/**
 * A road or track at or above the surface: what a deck consists of or meets.
 * NO STAIRS, whatever their tags: they climb to a deck from the quay and say
 * nothing of its height.
 */
function isTravelled(feature: OsmFeature): feature is Way {
  return (
    feature.type === "way" &&
    feature.geometry.length >= 2 &&
    feature.tags["highway"] !== "steps" &&
    (isRoad(feature) || isTrackKind(feature.tags)) &&
    !isBelowSurface(feature)
  );
}

/** Whether the way itself is tagged as (part of) a bridge. */
export function isBridgeWay(feature: OsmFeature): feature is Way {
  return isTravelled(feature) && isBridgeTag(feature.tags["bridge"]);
}

/**
 * An open square at ground level. It holds a bridge that ends on it as a road
 * does, and is never a deck itself.
 */
function isSquare(feature: OsmFeature): feature is Way {
  const { type, tags } = feature;
  return (
    type === "way" &&
    isPedestrianArea(tags) &&
    !isBridgeTag(tags["bridge"]) &&
    !isRaised(tags) &&
    !isBelowSurface(feature)
  );
}

const nodeKey = (p: LatLng): string => `${p.lat},${p.lng}`;

/** A way that can carry others over the ground: a bridge, or a raised piece. */
const carries = (way: Way): boolean => isRaised(way.tags) || isBridgeWay(way);

interface DeckNode {
  readonly p: EnuPoint;
  /** Minus infinity where it is not known: it holds and pushes nothing. */
  readonly ground: number;
  readonly next: { readonly node: DeckNode; readonly weight: number }[];
  /** Held at the ground: here the bridge meets the land. */
  held: boolean;
  height: number;
}

/** A ground to settle bridges on. */
type Ground = GroundHeights & { readonly frame: EnuFrame };

/**
 * `ground` with the decks of the bridges among `features`, for every builder
 * that asks `groundFor`. The same ground where its bridges are settled
 * already, or where it is flat.
 *
 * The far bank of a bridge can be among the features of another download:
 * hand in `waysAtBridges` of the others too.
 */
export function withBridgeDecks<T extends Ground>(
  ground: T,
  features: Iterable<OsmFeature>,
): T & Pick<GroundHeights, "heightFor" | "surfaceFor"> {
  const { frame, groundHeightM } = ground;
  if (groundHeightM === undefined || ground.heightFor !== undefined) {
    return ground;
  }
  const all = [...features];
  const lines = deckLines(all, frame, groundHeightM);
  if (lines.size === 0) return ground;
  // NOT A MONORAIL'S: nothing lies on a beam.
  const beams = new Set(all.filter(isMonorail).map(featureKey));
  const decks = [...lines].flatMap(([key, deck]) =>
    beams.has(key) ? [] : [deck],
  );
  const inWater = waterAmong(all);

  /**
   * Whether a barrier is the wall or railing of a bridge. A raised one is, where
   * it is near a deck. Many carry no such tag: there more than a kink of it,
   * and a tenth of it, has to run along a deck over mapped water. A quay wall
   * passes under the bridge crosswise, the wall of a ramp stays on land, a
   * retaining wall holds earth.
   */
  const isBridgeWall = (feature: OsmFeature): boolean => {
    const barrier = feature.tags["barrier"];
    if (
      feature.type !== "way" ||
      barrier === undefined ||
      barrier === "retaining_wall" ||
      isBelowSurface(feature)
    ) {
      return false;
    }
    let [along, total] = [0, 0];
    // IN PIECES: a railing of two points can end far beyond the bridge.
    const line = inShortPieces(feature.geometry, frame);
    for (const [i, b] of line.slice(1).entries()) {
      const a = line[i] as LatLng;
      const middle = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
      const [from, to] = [frame.toEnu(a), frame.toEnu(b)];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      total += length;
      const near = nearestOn(decks, frame.toEnu(middle), DECK_REACH_M);
      if (near === undefined) continue;
      if (isRaised(feature.tags)) return true;
      const [c, d] = near.segment;
      const [x, y] = [to.x - from.x, to.y - from.y];
      const [u, v] = [d.p.x - c.p.x, d.p.y - c.p.y];
      const isAlong =
        Math.abs(x * u + y * v) > ALONG * length * Math.hypot(u, v);
      if (isAlong && inWater(middle)) along += length;
    }
    return along > Math.max(DECK_REACH_M, ALONG_SHARE * total);
  };

  /** The deck pieces a feature lies on, when only certain ones carry it. */
  const ownLines = (feature: OsmFeature): readonly DeckLine[] | undefined => {
    if (isBridgeOutline(feature)) {
      return linesWithin(feature, [...lines.values()], frame);
    }
    const deck = lines.get(featureKey(feature));
    return deck && [deck];
  };

  const heightFor = (feature: OsmFeature): HeightAt | undefined => {
    const own = ownLines(feature);
    if (
      own?.length === 0 ||
      (own === undefined && !mayLieOnBridge(feature) && !isBridgeWall(feature))
    ) {
      return undefined;
    }
    const on = own ?? decks;
    const reach = own === undefined ? DECK_REACH_M : Infinity;
    return (position) => {
      const height = groundHeightM(position);
      const near = nearestOn(on, frame.toEnu(position), reach);
      const deck = near && heightOn(near);
      // NEVER UNDER THE GROUND: beside its middle a deck may meet a bank.
      if (!Number.isFinite(deck) || height >= deck!) return height;
      return feature.type !== "node" ||
        isRaised(feature.tags) ||
        inWater(position)
        ? deck!
        : height;
    };
  };
  const surfaceFor = (feature: OsmFeature) => {
    const deck = lines.get(featureKey(feature));
    return deck === undefined ? [] : stripsOf(deck);
  };
  return { ...ground, heightFor, surfaceFor };
}

/**
 * A bridge mapped by its outline. One that is also a building is drawn as
 * that.
 */
export function isBridgeOutline(feature: OsmFeature): boolean {
  const { type, tags } = feature;
  return (
    type !== "node" &&
    tags["man_made"] === "bridge" &&
    tags["highway"] === undefined &&
    tags["building"] === undefined &&
    tags["building:part"] === undefined &&
    !isBelowSurface(feature)
  );
}

/**
 * The pieces of the decks inside a bridge's outline, on the layer that most of
 * them have: another bridge can pass under it.
 */
function linesWithin(
  outline: OsmFeature,
  decks: readonly Deck[],
  frame: EnuFrame,
): DeckLine[] {
  const result = toGeometry(outline);
  if (result.ok !== true) return [];
  const area = result.geometry;
  const polygons =
    area.kind === "polygon"
      ? [area.rings]
      : area.kind === "multipolygon"
        ? area.polygons
        : [];
  const rings = polygons.flat().map((ring) => ringToEnu(ring, frame));
  const outer = { box: boxOf(rings.flat()) };
  const byLayer = new Map<number, DeckLine[]>();
  for (const { layer, segments, box: around } of decks) {
    const inside = segments.filter(([{ p: a }, { p: b }]) => {
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return [middle, a, b].some(
        (p) => isNear(outer, p, 0) && isInside(rings, p),
      );
    });
    if (inside.length === 0) continue;
    const there = byLayer.get(layer);
    const line = { segments: inside, box: around };
    if (there === undefined) byLayer.set(layer, [line]);
    else there.push(line);
  }
  const count = (lines: readonly DeckLine[]) =>
    lines.reduce((sum, { segments }) => sum + segments.length, 0);
  const [most] = [...byLayer.entries()].sort(
    ([a, one], [b, two]) => count(two) - count(one) || a - b,
  );
  return most?.[1] ?? [];
}

/** BY PARITY: a point in the hole of an island is in two rings. */
const isInside = (rings: readonly PlanarPoint[][], at: PlanarPoint): boolean =>
  rings.filter((ring) => containsPoint(ring, at)).length % 2 === 1;

/** The nodes of decks by position, each made on first use, at the ground. */
function deckNodes(frame: EnuFrame, groundHeightM: HeightAt) {
  const nodes = new Map<string, DeckNode>();
  const nodeAt = (position: LatLng): DeckNode => {
    const key = nodeKey(position);
    let node = nodes.get(key);
    if (node === undefined) {
      const sampled = groundHeightM(position);
      const ground = Number.isFinite(sampled) ? sampled : -Infinity;
      const p = frame.toEnu(position);
      node = { p, ground, next: [], held: false, height: ground };
      nodes.set(key, node);
    }
    return node;
  };
  return { nodes, nodeAt };
}

const pointOf = ({ p, height, held }: DeckNode): DeckPoint => ({
  p,
  height,
  isJoint: held,
});

/** Joins the nodes of one deck way, each to the next. */
function joinAlong(line: readonly DeckNode[]): void {
  for (const [a, b] of segmentsOf(line)) {
    const length = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y);
    if (length < 1e-6) continue;
    a.next.push({ node: b, weight: 1 / length });
    b.next.push({ node: a, weight: 1 / length });
  }
}

/** Every deck way, settled and level with those beside it, by feature key. */
function deckLines(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
  groundHeightM: HeightAt,
): Map<OsmFeatureKey, Deck> {
  const ways = waysAtBridges(features);
  const joining = raisedPieces(ways);
  const { nodes, nodeAt } = deckNodes(frame, groundHeightM);
  const lines: { way: Way; line: readonly DeckNode[] }[] = [];
  const others: Way[] = [];
  for (const way of ways) {
    if (!isBridgeWay(way) && !joining.has(way)) {
      others.push(way);
      continue;
    }
    const line = way.geometry.map(nodeAt);
    lines.push({ way, line });
    joinAlong(line);
  }
  for (const way of others) {
    for (const position of way.geometry) {
      const node = nodes.get(nodeKey(position));
      if (node !== undefined) node.held = Number.isFinite(node.ground);
    }
  }
  for (const deck of connected(nodes.values())) settle(deck);
  const settled = lines.map(({ way, line }) => ({
    way,
    points: line.map(pointOf),
  }));
  // A MONORAIL IS NO PART of the bridge beside it: each beam by itself.
  const groups = [
    settled.filter(({ way }) => !isMonorail(way)),
    ...settled.filter(({ way }) => isMonorail(way)).map((beam) => [beam]),
  ];
  return new Map(
    groups.flatMap((group) => {
      const level = levelDecks(group);
      return group.map(({ way }, i) => [featureKey(way), level[i]!] as const);
    }),
  );
}

const nodesOf = (ways: readonly Way[]): Set<string> =>
  new Set(ways.flatMap((way) => way.geometry.map(nodeKey)));

/**
 * The bridge ways and raised ways among `features`, each once, and every way that shares
 * a node with one: all that decides how their decks lie.
 */
export function waysAtBridges(features: Iterable<OsmFeature>): Way[] {
  // EACH ONCE: two downloads can both hold a way.
  const once = new Map<OsmFeatureKey, Way>();
  for (const feature of features) {
    if (!isTravelled(feature) && !isSquare(feature)) continue;
    const key = featureKey(feature);
    if (!once.has(key)) once.set(key, feature);
  }
  const ways = [...once.values()];
  const carried = nodesOf(ways.filter(carries));
  return ways.filter((way) =>
    way.geometry.some((position) => carried.has(nodeKey(position))),
  );
}

/**
 * Finds, for the ways one cell has at its bridges, those that only other cells
 * have, also through one another: the far bank decides how a deck lies on this
 * side. `cells` holds every cell's, each as `waysAtBridges` gives them. They
 * are read once here, so asking for every cell costs little.
 */
export function bridgeWaysBeyond(
  cells: Iterable<readonly Way[]>,
): (own: readonly Way[]) => Way[] {
  const ways = new Map<OsmFeatureKey, Way>();
  for (const cell of cells) {
    for (const way of cell) {
      const key = featureKey(way);
      if (!ways.has(key)) ways.set(key, way);
    }
  }
  const at = new Map<string, Way[]>();
  const nodes = new Map<Way, string[]>();
  for (const way of ways.values()) {
    const keys = way.geometry.map(nodeKey);
    nodes.set(way, keys);
    for (const key of keys) {
      const there = at.get(key);
      if (there === undefined) at.set(key, [way]);
      else there.push(way);
    }
  }
  const bridges = [...ways.values()].filter(carries).map(boxed);
  return (own) => {
    const known = new Set(own.map(featureKey));
    const beyond: Way[] = [];
    const queue = own.filter(carries);
    // ALSO THOSE BESIDE IT, whose surface joins it (`bridge-surfaces.ts`).
    const near = own.filter(carries).map(boxed);
    const beside = bridges.filter(({ box }) =>
      near.some((one) => bboxesIntersect(one.box, box)),
    );
    for (const { way } of beside) {
      if (known.has(featureKey(way))) continue;
      known.add(featureKey(way));
      beyond.push(way);
      queue.push(way);
    }
    // A `for ... of` over an array also visits what is pushed on the way.
    for (const way of queue) {
      for (const key of nodes.get(way) ?? way.geometry.map(nodeKey)) {
        for (const other of at.get(key) ?? []) {
          if (known.has(featureKey(other))) continue;
          known.add(featureKey(other));
          beyond.push(other);
          if (carries(other)) queue.push(other);
        }
      }
    }
    return beyond;
  };
}

/** A bridge way with its box, wide enough to meet that of each way beside it. */
function boxed(way: Way): { readonly way: Way; readonly box: Bbox } {
  const bounds = boundsOf(way.geometry) as Bbox;
  const { south, west, north, east } = bounds;
  // WIDENED BY ONE REACH EACH: the way beside one takes its height from those
  // beside itself, so two reaches decide.
  const { lat, lng } = metresToDegrees(south, BRIDGE_REACH_M);
  return {
    way,
    box: {
      south: south - lat,
      west: west - lng,
      north: north + lat,
      east: east + lng,
    },
  };
}

/**
 * The raised ways that continue one bridge into another without the tag of
 * their own: the roadway through the towers of a bascule bridge. One piece, or
 * two that meet; a piece that leads nowhere is a ramp and stays on the ground.
 */
function raisedPieces(ways: readonly Way[]): Set<Way> {
  const onBridge = nodesOf(ways.filter(isBridgeWay));
  const endsOf = (way: Way): string[] =>
    [way.geometry[0]!, way.geometry.at(-1)!].map(nodeKey);
  const raised = ways.filter(
    (way) =>
      isRaised(way.tags) &&
      isTravelled(way) &&
      !isBridgeWay(way) &&
      endsOf(way).some((end) => onBridge.has(end)),
  );
  const uses = new Map<string, number>();
  for (const end of raised.flatMap(endsOf)) {
    uses.set(end, (uses.get(end) ?? 0) + 1);
  }
  return new Set(
    raised.filter((way) =>
      endsOf(way).every((end) => onBridge.has(end) || uses.get(end)! > 1),
    ),
  );
}

/**
 * What a map says lies on a bridge without being one of its ways. A NODE is
 * only asked for: most say nothing, and one may stand under the bridge.
 */
function mayLieOnBridge(feature: OsmFeature): boolean {
  const { type, tags } = feature;
  return (
    !isBelowSurface(feature) &&
    tags["highway"] !== "steps" &&
    (type === "node" ||
      tags["location"] === "bridge" ||
      isBridgeTag(tags["bridge"]))
  );
}

/** Whether a position is in mapped water, where only a bridge carries. */
function waterAmong(
  features: readonly OsmFeature[],
): (position: LatLng) => boolean {
  let waters: PlanarPoint[][][] | undefined;
  return ({ lat, lng }) => {
    waters ??= features
      .map((feature) => waterBankLines(feature))
      .filter((rings) => rings.length > 0);
    const at = { x: lng, y: lat };
    return waters.some((rings) => isInside(rings, at));
  };
}

/** The groups of nodes joined by deck ways. */
function connected(nodes: Iterable<DeckNode>): DeckNode[][] {
  const seen = new Set<DeckNode>();
  const groups: DeckNode[][] = [];
  for (const start of nodes) {
    if (seen.has(start)) continue;
    seen.add(start);
    const group = [start];
    for (const node of group) {
      for (const { node: other } of node.next) {
        if (seen.has(other)) continue;
        seen.add(other);
        group.push(other);
      }
    }
    groups.push(group);
  }
  return groups;
}

/**
 * Pulls one deck tight between its held nodes: every other node takes the
 * height a straight line between its neighbours has there, or the ground's
 * where that is higher. A free end stays level.
 */
function settle(deck: readonly DeckNode[]): void {
  if (!deck.some((node) => node.held)) {
    // NOTHING LEADS TO IT (yet): its own ends are all that is known.
    for (const node of deck) {
      node.held = node.next.length < 2 && Number.isFinite(node.ground);
    }
  }
  const held = deck.filter((node) => node.held);
  if (held.length === 0) return;
  const free = deck.filter((node) => !node.held && node.next.length > 0);
  const start = Math.max(...held.map((node) => node.height));
  for (const node of free) node.height = Math.max(start, node.ground);
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    let moved = 0;
    for (const node of free) {
      let sum = 0;
      let weights = 0;
      for (const { node: other, weight } of node.next) {
        sum += other.height * weight;
        weights += weight;
      }
      const aim = node.height + RELAXATION * (sum / weights - node.height);
      const height = Math.max(node.ground, aim);
      moved = Math.max(moved, Math.abs(height - node.height));
      node.height = height;
    }
    if (moved < SETTLED_M) return;
  }
}
