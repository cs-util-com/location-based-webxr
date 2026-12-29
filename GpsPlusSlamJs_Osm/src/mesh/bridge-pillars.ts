/**
 * The pillars under high bridges.
 *
 * INVENTED: the map names one in a few hundred. A plain one stands every 30 m
 * where there is air enough, and never on a street, a track, a lower bridge or
 * in a house; there it steps aside along the bridge, or is left out. In open
 * water one stands only on evidence (`waterRule`).
 *
 * @see bridge-pillars.ts.md
 */

import { featureKey, type OsmFeature } from "../model/osm-feature.js";
import { piecesOf, squaresOf, type Piece } from "./bridge-clearance.js";
import { isBridgeOutline, isBridgeWay } from "./bridge-decks.js";
import { wallMesh } from "./bridge-ramps.js";
import {
  BRIDGE_REACH_M,
  boxOf,
  isInside,
  SURFACE_DROP_M,
  TRACK_WIDTH_M,
  type BridgeSurface,
} from "./bridge-surfaces.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { DeckCorner, GroundHeights, HeightAt } from "./ground-for.js";
import { enuPolygons } from "./ground-tint.js";
import { isRailTrack } from "./rail-tracks.js";
import { isRoad, roadWidthM } from "./roads.js";
import { waterCrossings, type Crossing } from "./water-crossings.js";

type Way = Extract<OsmFeature, { type: "way" }>;

/** The least air under a bridge that gets pillars, metres. */
const LEAST_AIR_M = 4;
/** From one to the next, metres; under a high bridge twice its height. */
const SPACING_M = 30;
/** How far one steps aside along the bridge, metres, the nearest first. */
const ASIDE_M = [0, 4, -4, 8, -8, 12, -12];
/** Along the bridge, metres. */
const THICK_M = 1.2;
/** Between a pillar and the edge of what it must not stand on, metres. */
const FREE_M = 0.5;
/** How far it goes into the ground, whose mesh is coarser, metres. */
const SINK_M = 0.5;

/**
 * The longest way over water with invented pillars in it, metres
 * (`bridge-pillars.ts.md` has the sweep).
 */
const SHORT_CROSSING_M = 60;

/** Bridges that stand on many supports, in the water too. */
const ON_POSTS = new Set(["beam", "viaduct", "trestle"]);
/** `bridge:support` values that stand under the deck. */
const SUPPORTS = new Set(["pier", "pylon", "lift_pier", "yes"]);

/** What holds a deck from above or in one span from bank to bank. */
const NO_PILLARS = new Set([
  "suspension",
  "simple-suspension",
  "cable-stayed",
  "arch",
]);

/** Whether something is in the way of a pillar under a deck of this height. */
type Taken = (p: EnuPoint, deckHeight: number) => boolean;
/** The two ends of a piece, or two corners of a box. */
type Extent = Pick<Piece, "a" | "b">;

interface Ground extends GroundHeights {
  readonly frame: EnuFrame;
  readonly groundHeightM: HeightAt;
}

const widthOf = (way: Way): number =>
  isRoad(way) ? roadWidthM(way.tags) : TRACK_WIDTH_M;

/** A pillar's size across its deck, metres. */
const acrossOf = (deck: Way): number => Math.max(THICK_M, widthOf(deck) / 2);

/** The box round a piece, `by` metres larger on every side. */
function grown({ a, b }: Extent, by: number): Extent {
  const [min, max] = boxOf([a, b]);
  return {
    a: { x: min.x - by, y: min.y - by },
    b: { x: max.x + by, y: max.y + by },
  };
}

function distanceTo({ a, b }: Piece, p: EnuPoint): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const along = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(a.x + x * t - p.x, a.y + y * t - p.y);
}

/** Where a road or track keeps pillars away, piece by piece. */
function wayTaken(
  way: Way,
  { frame, groundHeightM, heightFor }: Ground,
): (readonly [Extent, Taken])[] {
  const reach = widthOf(way) / 2 + FREE_M;
  const heightAt = heightFor?.(way) ?? groundHeightM;
  return [...piecesOf(way, frame)].map((piece) => [
    grown(piece, reach),
    (p, deckHeight) =>
      distanceTo(piece, p) < reach &&
      // NOT WHAT RUNS BESIDE IT on the same bridge, nor the deck itself.
      heightAt(frame.toLatLng(p)) < deckHeight - LEAST_AIR_M / 2,
  ]);
}

/**
 * What stands or runs under the decks, by square. A deck's squares are those a
 * pillar's edges can lie in, a street's those it keeps pillars away from: by
 * their middle lines alone one just across a square's edge would be missed.
 */
function takenGround(
  features: Iterable<OsmFeature>,
  decks: readonly Way[],
  ground: Ground,
): Taken {
  const { frame } = ground;
  const squares = new Map<string, Taken[]>(
    decks
      .flatMap((deck) =>
        [...piecesOf(deck, frame)].map((piece) =>
          grown(piece, (acrossOf(deck) + THICK_M) / 2),
        ),
      )
      .flatMap((extent) => [...squaresOf(extent)].map((key) => [key, []])),
  );
  const takenBy = (feature: OsmFeature): (readonly [Extent, Taken])[] => {
    if (feature.type === "way" && (isRoad(feature) || isRailTrack(feature))) {
      return wayTaken(feature, ground);
    }
    if (!isBuilding(feature) && !isBuildingPart(feature)) return [];
    return enuPolygons(feature, frame).map((rings) => {
      const [a, b] = boxOf(rings[0]!);
      return [{ a, b }, (p) => isInside(rings, p)];
    });
  };
  for (const feature of features) {
    for (const [extent, taken] of takenBy(feature)) {
      for (const key of squaresOf(extent)) squares.get(key)?.push(taken);
    }
  }
  return (p, deckHeight) => {
    const [key] = squaresOf({ a: p, b: p });
    return squares.get(key!)?.some((is) => is(p, deckHeight)) ?? false;
  };
}

/** A place on a deck: where, along which way, and how high the deck is. */
interface Spot {
  readonly p: EnuPoint;
  readonly along: EnuPoint;
  readonly deckHeight: number;
  readonly air: number;
}

interface Spots {
  readonly length: number;
  readonly at: (metres: number) => Spot;
}

/** The spots of a deck by metres from its start. */
function spotsOn(
  deck: Way,
  { frame, groundHeightM, heightFor }: Ground,
): Spots {
  const pieces = [...piecesOf(deck, frame)].map((piece) => {
    const { a, b } = piece;
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const heightAt = heightFor?.(deck) ?? groundHeightM;
  return {
    length: pieces.reduce((sum, { length }) => sum + length, 0),
    at(metres) {
      let left = metres;
      let i = 0;
      while (i < pieces.length - 1 && left > pieces[i]!.length) {
        left -= pieces[i]!.length;
        i += 1;
      }
      const { a, b, length } = pieces[i]!;
      // THE SUM OF THE PIECES can come out a little longer than they are.
      left = Math.min(left, length);
      const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const p = { x: a.x + along.x * left, y: a.y + along.y * left };
      const position = frame.toLatLng(p);
      const deckHeight = heightAt(position);
      return {
        p,
        along,
        deckHeight,
        air: deckHeight - groundHeightM(position),
      };
    },
  };
}

/** What the map says about pillars in the water under one deck. */
interface WaterRule {
  /** Where the mapped supports in open water stand, metres along the deck. */
  readonly mapped: readonly number[];
  /** Whether an invented one may stand at a spot; always on land. */
  readonly mayStand: (spot: Spot) => boolean;
}

/** The middle of what a feature covers; undefined without a place. */
function middleOf(feature: OsmFeature, frame: EnuFrame): EnuPoint | undefined {
  if (feature.type === "node") return frame.toEnu(feature.position);
  // NOT `enuPolygons`: the outline of a pier has no tag that makes it an area.
  const line =
    feature.type === "way"
      ? feature.geometry
      : feature.members.flatMap(({ geometry }) => geometry ?? []);
  if (line.length === 0) return undefined;
  const [a, b] = boxOf(line.map((position) => frame.toEnu(position)));
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * PIERS IN A RIVER ARE FEW AND LARGE, and none is known from the heights. So one
 * stands in open water only where the map has it, under a bridge mapped as one
 * on many posts, or where the way over the water is short.
 */
function waterRule(
  all: readonly OsmFeature[],
  { frame }: Ground,
): (deck: Way, spots: Spots) => WaterRule {
  const crossingAt = waterCrossings(all, frame);
  const supports = all
    .filter(({ tags }) => SUPPORTS.has(tags["bridge:support"] ?? ""))
    .flatMap((feature) => middleOf(feature, frame) ?? []);
  const outlines = all.filter(isBridgeOutline).map((feature) => ({
    kinds: kindsOf(feature),
    polygons: enuPolygons(feature, frame),
  }));
  return (deck, spots) => {
    const middle = spots.at(spots.length / 2).p;
    const kinds = [
      ...kindsOf(deck),
      ...outlines
        .filter(({ polygons }) => polygons.some((r) => isInside(r, middle)))
        .flatMap((outline) => outline.kinds),
    ];
    const inWater = (spot: Spot): Crossing | undefined =>
      crossingAt(spot.p, spot.along);
    const mapped = supports
      .flatMap((p) => metresBeside(deck, p, widthOf(deck), frame) ?? [])
      .filter((metres) => inWater(spots.at(metres)) !== undefined)
      .sort((a, b) => a - b);
    const mappedSpots = mapped.map(spots.at);
    const isMappedAcross = ({ p, along }: Spot, [from, to]: Crossing) =>
      mappedSpots.some(({ p: q }) => {
        const ahead = (q.x - p.x) * along.x + (q.y - p.y) * along.y;
        return ahead >= from && ahead <= to;
      });
    return {
      mapped,
      mayStand(spot) {
        const crossing = inWater(spot);
        if (crossing === undefined) return true;
        if (isMappedAcross(spot, crossing)) return false;
        if (kinds.some((kind) => NO_PILLARS.has(kind))) return false;
        return (
          kinds.some((kind) => ON_POSTS.has(kind)) ||
          crossing[1] - crossing[0] <= SHORT_CROSSING_M
        );
      },
    };
  };
}

/** How the map says that a bridge is built. */
const kindsOf = ({ tags }: OsmFeature): string[] =>
  [tags["bridge:structure"], tags["bridge"]]
    .flatMap((value) => value?.split(";") ?? [])
    .map((value) => value.trim());

/** How far along a deck a place beside it lies; undefined beyond `reach`. */
function metresBeside(
  deck: Way,
  p: EnuPoint,
  reach: number,
  frame: EnuFrame,
): number | undefined {
  let [start, best, found] = [0, reach, undefined as number | undefined];
  for (const piece of piecesOf(deck, frame)) {
    const { a, b } = piece;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const away = distanceTo(piece, p);
    if (away < best) {
      best = away;
      const ahead =
        ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
      found = start + Math.min(length, Math.max(0, ahead));
    }
    start += length;
  }
  return found;
}

/** A pillar's four corners seen from its middle, in halves of its size. */
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/**
 * Where what stands in a pillar's way is asked for: all round it and in its
 * middle. A house's corner can poke into a side between two of its corners.
 */
const ASKED = [...CORNERS, [-1, 0], [1, 0], [0, -1], [0, 0], [0, 1]] as const;

/** A place in a pillar, `u` along its deck and `v` across. */
const placeIn = (
  { p, along }: Spot,
  across: number,
  [u, v]: readonly [number, number],
): EnuPoint => {
  const [s, t] = [(u * THICK_M) / 2, (v * across) / 2];
  return {
    x: p.x + along.x * s - along.y * t,
    y: p.y + along.y * s + along.x * t,
  };
};

/** The four corners of a pillar's foot, each on its ground. */
const footOf = (
  spot: Spot,
  across: number,
  { frame, groundHeightM }: Ground,
): DeckCorner[] =>
  CORNERS.map((corner) => {
    const at = placeIn(spot, across, corner);
    return { ...at, height: groundHeightM(frame.toLatLng(at)) };
  });

/** The four sides of a pillar at a spot. */
function pillarAt(spot: Spot, across: number, ground: Ground): DeckCorner[][] {
  const { deckHeight } = spot;
  const corners = footOf(spot, across, ground);
  const foot = Math.min(...corners.map(({ height }) => height)) - SINK_M;
  const head = deckHeight - SURFACE_DROP_M;
  return corners.map((a, i) => {
    const b = corners[(i + 1) % 4]!;
    return [
      { ...a, height: head },
      { ...b, height: head },
      { ...b, height: foot },
      { ...a, height: foot },
    ];
  });
}

/**
 * The pillars under the bridges among `features`, one mesh per way, sides only.
 * None on flat ground without heights. `beyond`: what else runs under them.
 */
export function buildBridgePillars(
  features: Iterable<OsmFeature>,
  ground: GroundHeights & { readonly frame: EnuFrame },
  beyond: Iterable<OsmFeature> = [],
): BridgeSurface[] {
  const { groundHeightM } = ground;
  if (groundHeightM === undefined) return [];
  const land: Ground = { ...ground, groundHeightM };
  const all = [...features];
  const decks = all
    .filter(isBridgeWay)
    .filter(({ tags }) => !NO_PILLARS.has(tags["bridge:structure"] ?? ""))
    // BY KEY: of two rows in each other's way the first one stands.
    .sort((a, b) => (featureKey(a) < featureKey(b) ? -1 : 1));
  if (decks.length === 0) return [];
  const isTaken = takenGround([...all, ...beyond], decks, land);
  const ruleFor = waterRule(all, land);
  /**
   * LEFT OUT ONES TOO: the rows on land must not move because one in the
   * river is gone.
   */
  const standing: {
    readonly p: EnuPoint;
    readonly across: number;
    readonly isBuilt: boolean;
  }[] = [];
  return decks.flatMap((deck): BridgeSurface[] => {
    const across = acrossOf(deck);
    const spots = spotsOn(deck, land);
    const { length, at } = spots;
    const { mapped, mayStand } = ruleFor(deck, spots);
    const spacing = Math.max(SPACING_M, 2 * at(length / 2).air);
    const count = Math.round(length / spacing);
    const walls: DeckCorner[][] = [];
    /** NOWHERE BESIDE UNKNOWN GROUND either: one such corner breaks the mesh. */
    const isKnown = (spot: Spot): boolean =>
      Number.isFinite(spot.air) &&
      footOf(spot, across, land).every(({ height }) => Number.isFinite(height));
    const isFree = (spot: Spot): boolean =>
      spot.air >= LEAST_AIR_M &&
      isKnown(spot) &&
      !ASKED.some((place) =>
        isTaken(placeIn(spot, across, place), spot.deckHeight),
      );
    /** The pillars that stand near a spot: how far along the way and beside. */
    const near = ({ p, along }: Spot) =>
      standing
        .map((one) => {
          const [x, y] = [one.p.x - p.x, one.p.y - p.y];
          return {
            ahead: x * along.x + y * along.y,
            beside: Math.abs(y * along.x - x * along.y),
            reach: (one.across + across) / 2 + FREE_M,
            isBuilt: one.isBuilt,
          };
        })
        .filter(({ ahead }) => Math.abs(ahead) < spacing / 2);
    /** Metres to the row of a way beside this one: ONE ROW FOR A BRIDGE. */
    const toRow = (spot: Spot): number =>
      near(spot)
        .filter(({ beside }) => beside < BRIDGE_REACH_M)
        .sort((one, two) => Math.abs(one.ahead) - Math.abs(two.ahead))[0]
        ?.ahead ?? 0;
    const isHeld = (spot: Spot, byBuilt: boolean): boolean =>
      near(spot).some(
        ({ beside, reach, isBuilt }) => beside < reach && (isBuilt || !byBuilt),
      );
    const stand = (spot: Spot, isBuilt: boolean): void => {
      standing.push({ p: spot.p, across, isBuilt });
      if (isBuilt) walls.push(...pillarAt(spot, across, land));
    };
    for (const spot of mapped.map(at)) {
      if (isFree(spot) && !isHeld(spot, true)) stand(spot, true);
    }
    for (let i = 0; i < count; i += 1) {
      const own = ((i + 0.5) * length) / count;
      const middle = own + toRow(at(own));
      const spot = ASIDE_M.map((aside) => middle + aside)
        .filter((metres) => metres >= 0 && metres <= length)
        .map(at)
        .find(isFree);
      if (spot === undefined || isHeld(spot, false)) continue;
      stand(spot, mayStand(spot));
    }
    return walls.length === 0
      ? []
      : [{ feature: featureKey(deck), mesh: wallMesh(walls) }];
  });
}
