/**
 * The height of every bridge deck: straight from bank to bank.
 *
 * A road is draped on the ground. Under a bridge that ground is the valley or
 * the river, so a draped bridge runs down the bank, lies on the water and
 * climbs up again. This is the ONE place that decides otherwise: the ways of
 * a bridge keep the ground's height where they leave the land, and run
 * straight between those points, level or evenly rising.
 *
 * Only heights the ground has are used: at the bridge's own ends, and under it
 * where it needs room over a street (`bridge-clearance.ts`).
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
import type { PlanarPoint } from "../spatial/point-in-ring.js";
import { clearancesOf } from "./bridge-clearance.js";
import { levelEnds } from "./bridge-ends.js";
import {
  heightOnRamp,
  isPath,
  nearTo,
  nodeKey,
  rampsAt,
  slopeOf,
  wallsOf,
  waysByNode,
  waysToward,
} from "./bridge-ramps.js";
import {
  ALONG,
  BRIDGE_REACH_M,
  boxOf,
  heightOn,
  isInside,
  isNear,
  levelDecks,
  nearestOn,
  segmentsOf,
  stripsOf,
  type Deck,
  type DeckLine,
  type DeckPoint,
  type Outline,
} from "./bridge-surfaces.js";
import {
  inShortPieces,
  ringToEnu,
  type EnuFrame,
  type EnuPoint,
} from "./enu.js";
import type { GroundHeights, HeightAt } from "./ground-for.js";
import { isPedestrianArea } from "./ground-tint.js";
import { isMonorail, isRailTrack, isTrackKind } from "./rail-tracks.js";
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

/** Whether a way lies over others by its `layer`. */
export const isRaised = (tags: OsmFeature["tags"]): boolean =>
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

/** A way that can carry others over the ground: a bridge, or a raised piece. */
const carries = (way: Way): boolean => isRaised(way.tags) || isBridgeWay(way);

interface DeckNode {
  readonly p: EnuPoint;
  /** Minus infinity where it is not known: it holds and pushes nothing. */
  readonly ground: number;
  /** The lowest it may lie: the ground, or what keeps a street under it free. */
  floor: number;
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
): T & Pick<GroundHeights, "heightFor" | "surfaceFor" | "wallsFor"> {
  const { frame, groundHeightM } = ground;
  if (groundHeightM === undefined || ground.heightFor !== undefined) {
    return ground;
  }
  const all = [...features];
  const areas = new Map<OsmFeatureKey, Outline>();
  for (const feature of all.filter(isBridgeOutline)) {
    const area = outlineOf(feature, frame);
    if (area) areas.set(featureKey(feature), area);
  }
  const { lines, ramps } = deckLines(all, ground as Required<Ground>, [
    ...areas.values(),
  ]);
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

  /** NOT A MONORAIL'S LINE, unless it is alone in the outline. */
  const linesIn = (area: Outline, named: number): readonly DeckLine[] => {
    const own = linesWithin(area, named, decks);
    return own.length > 0 ? own : linesWithin(area, named, [...lines.values()]);
  };

  /** Kept: several builders ask for each outline. */
  const within = new Map<OsmFeatureKey, readonly DeckLine[]>();
  const linesOf = (feature: OsmFeature): readonly DeckLine[] => {
    const key = featureKey(feature);
    const area = areas.get(key);
    const found =
      within.get(key) ?? (area ? linesIn(area, layerOf(feature)) : []);
    within.set(key, found);
    return found;
  };

  /** The deck pieces a feature lies on, when only certain ones carry it. */
  const ownLines = (feature: OsmFeature): readonly DeckLine[] | undefined => {
    if (isBridgeOutline(feature)) return linesOf(feature);
    const deck = lines.get(featureKey(feature));
    return deck && [deck];
  };

  const heightFor = (feature: OsmFeature): HeightAt | undefined => {
    const ramp = ramps.get(featureKey(feature));
    if (ramp !== undefined) return heightOnRamp(ramp, { frame, groundHeightM });
    const own = ownLines(feature);
    if (
      own?.length === 0 ||
      (own === undefined && !mayLieOnBridge(feature) && !isBridgeWall(feature))
    ) {
      return undefined;
    }
    const on = own ?? decks;
    return (position) => {
      const height = groundHeightM(position);
      const p = frame.toEnu(position);
      const near =
        own === undefined
          ? nearestOn(on, p, DECK_REACH_M)
          : // NEAR ONES FIRST: a wide outline has many, and each is far quicker.
            (nearestOn(on, p, DECK_REACH_M) ?? nearestOn(on, p, Infinity));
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
    const key = featureKey(feature);
    const deck = lines.get(key);
    if (deck !== undefined) return stripsOf(deck);
    const ramp = ramps.get(key);
    if (ramp === undefined) return [];
    // ONLY WHERE IT RISES: the rest of the way lies on the ground.
    const heightAt = heightOnRamp(ramp, { frame, groundHeightM });
    return stripsOf(ramp).flatMap((corners) => {
      let rises = false;
      const on = corners.map((corner) => {
        const position = frame.toLatLng(corner);
        const land = groundHeightM(position);
        if (heightAt(position) <= land) {
          return { ...corner, height: Math.min(land, corner.height) };
        }
        rises ||= corner.height > land + 0.1;
        return corner;
      });
      return rises ? [on] : [];
    });
  };
  const wallsFor = (feature: OsmFeature) => {
    const ramp = ramps.get(featureKey(feature));
    return ramp && wallsOf(ramp, { frame, groundHeightM });
  };
  return { ...ground, heightFor, surfaceFor, wallsFor };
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

const layerOf = ({ tags }: OsmFeature): number =>
  Number.parseInt(tags["layer"] ?? "", 10);

/** The rings of a bridge's outline, or undefined when it has no area. */
function outlineOf(outline: OsmFeature, frame: EnuFrame): Outline | undefined {
  const result = toGeometry(outline);
  if (result.ok !== true) return undefined;
  const area = result.geometry;
  const polygons =
    area.kind === "polygon"
      ? [area.rings]
      : area.kind === "multipolygon"
        ? area.polygons
        : [];
  const rings = polygons.flat().map((ring) => ringToEnu(ring, frame));
  return rings.length === 0 ? undefined : { rings, box: boxOf(rings.flat()) };
}

type Box = Outline["box"];

function isOverlapping([a, b]: Box, [c, d]: Box): boolean {
  return a.x <= d.x && b.x >= c.x && a.y <= d.y && b.y >= c.y;
}

/**
 * The pieces of the decks inside a bridge's outline, on the layer it names, or
 * where that has none, on the layer most of them have: another bridge can pass
 * under it.
 */
function linesWithin(
  outer: Outline,
  named: number,
  decks: readonly Deck[],
): DeckLine[] {
  const { rings } = outer;
  const byLayer = new Map<number, DeckLine[]>();
  for (const { layer, segments, box: around } of decks) {
    if (!isOverlapping(around, outer.box)) continue;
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
  const own = byLayer.get(named);
  if (own !== undefined) return own;
  const count = (lines: readonly DeckLine[]) =>
    lines.reduce((sum, { segments }) => sum + segments.length, 0);
  const [most] = [...byLayer.entries()].sort(
    ([a, one], [b, two]) => count(two) - count(one) || a - b,
  );
  return most?.[1] ?? [];
}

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
      node = {
        p,
        ground,
        floor: ground,
        next: [],
        held: false,
        height: ground,
      };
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

interface DeckLines {
  readonly lines: Map<OsmFeatureKey, Deck>;
  /** The ways on land that the decks' ends hold over the ground. */
  readonly ramps: Map<OsmFeatureKey, Deck>;
}

/** Every deck way, settled and level with those beside it, by feature key. */
function deckLines(
  features: Iterable<OsmFeature>,
  { frame, groundHeightM }: Required<Pick<Ground, "frame" | "groundHeightM">>,
  outlines: readonly Outline[],
): DeckLines {
  const travelled = travelledAmong(features);
  const ways = atBridges(travelled);
  const joining = raisedPieces(ways);
  const { nodes, nodeAt } = deckNodes(frame, groundHeightM);
  const lines: { way: Way; line: readonly DeckNode[] }[] = [];
  const others: Way[] = [];
  const joints = new Map<DeckNode, LatLng>();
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
      if (node === undefined || !Number.isFinite(node.ground)) continue;
      node.held = true;
      joints.set(node, position);
    }
  }
  const { leastAt, ramps } = rampsAt(
    [...joints.values()],
    travelled.filter(isTravelled),
    (way) => isBridgeWay(way) || joining.has(way),
    { frame, groundHeightM },
    clearancesOf(
      lines.map(({ way }) => way).filter((way) => !isMonorail(way)),
      travelled.filter((way) => isOnLand(way) && !carries(way) && !isPath(way)),
      { frame, groundHeightM },
    ),
    // NOT A FUNICULAR: nothing would bring it down behind a raised end.
    levelEnds(
      lines
        .filter(({ way }) => slopeOf(way) !== undefined)
        .map(({ way, line }) => ({
          way,
          line: line.map((node) => ({ p: node.p, joint: joints.get(node) })),
        })),
      outlines,
    ),
  );
  for (const { way, line } of lines) {
    line.forEach((node, i) => {
      node.floor = Math.max(node.ground, leastAt(way.geometry[i]!));
      node.height = node.floor;
    });
  }
  for (const deck of connected(nodes.values())) settle(deck);
  const settled = lines.map(({ way, line }) => ({
    way,
    points: line.map(pointOf),
  }));
  // A MONORAIL IS NO PART of the bridge beside it: each beam by itself.
  const groups = [
    [
      ...settled.filter(({ way }) => !isMonorail(way)),
      ...ramps.map((ramp) => ({ ...ramp, isRamp: true })),
    ],
    ...settled.filter(({ way }) => isMonorail(way)).map((beam) => [beam]),
  ];
  const level = groups.flatMap((group) => {
    const decks = levelDecks(group, outlines);
    return group.map(({ way }, i) => [featureKey(way), decks[i]!] as const);
  });
  return {
    lines: new Map(level.filter(([, deck]) => !deck.isRamp)),
    ramps: new Map(level.filter(([, deck]) => deck.isRamp)),
  };
}

const nodesOf = (ways: readonly Way[]): Set<string> =>
  new Set(ways.flatMap((way) => way.geometry.map(nodeKey)));

/** Whether a position is a node of one of these ways. */
export function nodesAmong(ways: readonly Way[]): (p: LatLng) => boolean {
  const nodes = nodesOf(ways);
  // BY LATITUDE FIRST: nearly every node of a city is ruled out without a key.
  const lats = new Set(ways.flatMap((way) => way.geometry.map((p) => p.lat)));
  return (p) => lats.has(p.lat) && nodes.has(nodeKey(p));
}

/**
 * The bridge ways and raised ways among `features`, each once, every way that
 * shares a node with one, and the bridges' outlines: all that decides how
 * their decks lie.
 */
export function waysAtBridges(features: Iterable<OsmFeature>): OsmFeature[] {
  const all = [...features];
  const outlines = new Map(
    all.filter(isBridgeOutline).map((one) => [featureKey(one), one]),
  );
  const travelled = travelledAmong(all);
  const at = new Set(atBridges(travelled));
  // ALSO WHAT CAN BE RAISED BEHIND ITS ENDS (`bridge-ramps.ts`).
  const isCarried = nodesAmong([...at].filter(carries));
  const ends = [...at]
    .filter((way) => !carries(way))
    .flatMap(({ geometry }) => geometry.filter(isCarried));
  const near = waysByNode(travelled.filter(isTravelled), nearTo(ends));
  for (const way of waysToward(ends, near)) at.add(way);
  return [...at, ...outlines.values()];
}

function travelledAmong(features: Iterable<OsmFeature>): Way[] {
  // EACH ONCE: two downloads can both hold a way.
  const once = new Map<OsmFeatureKey, Way>();
  for (const feature of features) {
    if (!isTravelled(feature) && !isSquare(feature)) continue;
    const key = featureKey(feature);
    if (!once.has(key)) once.set(key, feature);
  }
  return [...once.values()];
}

/** The ways that carry others, and those that share a node with one. */
function atBridges(ways: readonly Way[]): Way[] {
  const isCarried = nodesAmong(ways.filter(carries));
  return ways.filter((way) => way.geometry.some(isCarried));
}

/** What has a bridge's surface: a way that carries others, or an outline. */
const isBridgePart = (feature: OsmFeature): boolean =>
  isBridgeOutline(feature) || (feature.type === "way" && carries(feature));

/**
 * Finds, for what one cell has at its bridges, that which only other cells
 * have, also through one another: the far bank decides how a deck lies on this
 * side. `cells` holds every cell's, each as `waysAtBridges` gives them. They
 * are read once here, so asking for every cell costs little. `isKnown` says
 * what else the cell has: a way on land there can be raised by a bridge that
 * only another cell knows.
 */
export function bridgeWaysBeyond(
  cells: Iterable<readonly OsmFeature[]>,
): (
  own: readonly OsmFeature[],
  isKnown?: (key: OsmFeatureKey) => boolean,
) => OsmFeature[] {
  const once = new Map<OsmFeatureKey, OsmFeature>();
  for (const feature of [...cells].flat()) {
    const key = featureKey(feature);
    if (!once.has(key)) once.set(key, feature);
  }
  const at = new Map<string, OsmFeature[]>();
  for (const feature of once.values()) {
    for (const key of jointsOf(feature)) {
      const there = at.get(key);
      if (there === undefined) at.set(key, [feature]);
      else there.push(feature);
    }
  }
  const bridges = [...once.values()].filter(isBridgePart).map(boxed);
  const ways = [...once.values()].filter(isTravelled);
  const onLand = ways.filter((way) => !carries(way));
  const byNode = waysByNode(ways);
  return (atOwn, isKnown = () => false) => {
    const known = new Set(atOwn.map(featureKey));
    const beyond: OsmFeature[] = [];
    const queue = atOwn.filter(isBridgePart);
    const add = (feature: OsmFeature) => {
      const key = featureKey(feature);
      if (known.has(key)) return;
      known.add(key);
      // NOT WHAT THE CELL HAS itself, on land away from its own bridges.
      if (!isKnown(key)) beyond.push(feature);
      if (isBridgePart(feature)) queue.push(feature);
    };
    // AND THOSE THAT RAISE A WAY OF THE CELL behind their ends, from here on.
    const own = onLand.filter((way) => {
      const key = featureKey(way);
      return known.has(key) || isKnown(key);
    });
    waysToward(nodesAt(own), byNode).filter(carries).forEach(add);
    // ALSO THOSE BESIDE THESE, whose surface joins theirs
    // (`bridge-surfaces.ts`) and whose ends hold theirs (`bridge-ends.ts`).
    const near = queue.map(boxed);
    for (const { feature, box } of bridges) {
      if (near.some((one) => bboxesIntersect(one.box, box))) add(feature);
    }
    // AND WHAT RISES BEHIND THEM (`bridge-ramps.ts`), which can lead to
    // another bridge.
    for (let read = 0; read < queue.length;) {
      const more = queue.slice(read);
      read = queue.length;
      for (const key of more.flatMap(jointsOf)) at.get(key)?.forEach(add);
      waysToward(nodesAt(more), byNode).forEach(add);
    }
    return beyond;
  };
}

/** The nodes by which a way holds another; an outline holds none. */
const jointsOf = (feature: OsmFeature): string[] =>
  feature.type === "way" && !isBridgeOutline(feature)
    ? feature.geometry.map(nodeKey)
    : [];

const nodesAt = (features: readonly OsmFeature[]): LatLng[] =>
  features.flatMap((one) =>
    one.type === "way" && !isBridgeOutline(one) ? one.geometry : [],
  );

/** The outer reach of a feature of a bridge, as positions. */
const cornersOf = (feature: OsmFeature): readonly LatLng[] =>
  feature.type === "way"
    ? feature.geometry
    : feature.type === "node"
      ? [feature.position]
      : feature.members.flatMap(({ geometry }) => geometry ?? []);

interface Boxed<T extends OsmFeature = OsmFeature> {
  readonly feature: T;
  readonly box: Bbox;
}

/** A part of a bridge with its box, wide enough to meet that of each beside it. */
function boxed(feature: OsmFeature): Boxed {
  const { south, west, north, east } = boundsOf(cornersOf(feature)) ?? NOWHERE;
  // WIDENED BY ONE REACH EACH: the way beside one takes its height from those
  // beside itself, so two reaches decide.
  const { lat, lng } = metresToDegrees(south, BRIDGE_REACH_M);
  return {
    feature,
    box: {
      south: south - lat,
      west: west - lng,
      north: north + lat,
      east: east + lng,
    },
  };
}

/** The box of a relation without geometry: it meets no other. */
const NOWHERE: Bbox = { south: 90, west: 180, north: -90, east: -180 };

/** A road or track that the drawing builds, and that is on no bridge. */
function isOnLand(feature: OsmFeature): feature is Way {
  return (
    feature.type === "way" &&
    feature.geometry.length >= 2 &&
    (isRoad(feature) || isRailTrack(feature)) &&
    !isBridgeWay(feature)
  );
}

/** The roads and tracks on land among `features`, for `streetsBeyond`. */
export function streetsOf(features: Iterable<OsmFeature>): Boxed<Way>[] {
  return [...features]
    .filter(isOnLand)
    .map((feature) => ({ feature, box: boundsOf(feature.geometry) as Bbox }));
}

/**
 * Finds the streets and tracks that pass under a cell's bridges and only other cells have:
 * a low bridge leaves them free (`CityOptions.streets`). `cells` holds every
 * cell's `streetsOf`; `own` is the cell's `waysAtBridges`, `isKnown` says what
 * else it has.
 */
export function streetsBeyond(
  cells: readonly (readonly Boxed<Way>[])[],
): (
  own: readonly OsmFeature[],
  isKnown: (key: OsmFeatureKey) => boolean,
) => Way[] {
  const lists = cells.map((streets) => ({
    streets,
    box: around(streets.map(({ box }) => box)),
  }));
  return (own, isKnown) => {
    const bridges = own.filter(isBridgePart).map(boxed);
    const all = around(bridges.map(({ box }) => box));
    const found = new Map<OsmFeatureKey, Way>();
    for (const { streets, box } of lists) {
      if (!bboxesIntersect(all, box)) continue;
      for (const { feature, box: street } of streets) {
        if (
          !bboxesIntersect(all, street) ||
          !bridges.some((bridge) => bboxesIntersect(bridge.box, street))
        ) {
          continue;
        }
        const key = featureKey(feature);
        if (!isKnown(key) && !found.has(key)) found.set(key, feature);
      }
    }
    return [...found.values()];
  };
}

/** The box around some boxes. */
const around = (boxes: readonly Bbox[]): Bbox =>
  boxes.reduce(
    (a, b) => ({
      south: Math.min(a.south, b.south),
      west: Math.min(a.west, b.west),
      north: Math.max(a.north, b.north),
      east: Math.max(a.east, b.east),
    }),
    NOWHERE,
  );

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
  for (const node of free) node.height = Math.max(start, node.floor);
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
      const height = Math.max(node.floor, aim);
      moved = Math.max(moved, Math.abs(height - node.height));
      node.height = height;
    }
    if (moved < SETTLED_M) return;
  }
}
