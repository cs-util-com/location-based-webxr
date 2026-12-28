/**
 * The pillars under high bridges.
 *
 * INVENTED: the map names one in a few hundred. A plain one stands every 30 m
 * where there is air enough, and never on a street, a track, a lower bridge or
 * in a house; there it steps aside along the bridge, or is left out.
 *
 * @see bridge-pillars.ts.md
 */

import { featureKey, type OsmFeature } from "../model/osm-feature.js";
import { piecesOf, squaresOf, type Piece } from "./bridge-clearance.js";
import { isBridgeWay } from "./bridge-decks.js";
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
  const reach = widthOf(way) / 2 + THICK_M / 2 + FREE_M;
  const heightAt = heightFor?.(way) ?? groundHeightM;
  return [...piecesOf(way, frame)].map((piece) => [
    piece,
    (p, deckHeight) =>
      distanceTo(piece, p) < reach &&
      // NOT WHAT RUNS BESIDE IT on the same bridge, nor the deck itself.
      heightAt(frame.toLatLng(p)) < deckHeight - LEAST_AIR_M / 2,
  ]);
}

/** What stands or runs under the decks, by square. */
function takenGround(
  features: Iterable<OsmFeature>,
  decks: readonly Way[],
  ground: Ground,
): Taken {
  const { frame } = ground;
  const squares = new Map<string, Taken[]>(
    decks
      .flatMap((deck) => [...piecesOf(deck, frame)])
      .flatMap((piece) => [...squaresOf(piece)].map((key) => [key, []])),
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

/** The spots of a deck by metres from its start. */
function spotsOn(
  deck: Way,
  { frame, groundHeightM, heightFor }: Ground,
): { readonly length: number; readonly at: (metres: number) => Spot } {
  const pieces = [...piecesOf(deck, frame)].map((piece) => {
    const { a, b } = piece;
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const heightAt = heightFor?.(deck) ?? groundHeightM;
  return {
    length: pieces.reduce((sum, { length }) => sum + length, 0),
    at(metres) {
      let left = metres;
      let piece = pieces[0]!;
      for (piece of pieces) {
        if (left <= piece.length) break;
        left -= piece.length;
      }
      const { a, b, length } = piece;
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

/** The four sides of a pillar at a spot. */
function pillarAt(
  { p, along, deckHeight }: Spot,
  across: number,
  { frame, groundHeightM }: Ground,
): DeckCorner[][] {
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) => {
    const [s, t] = [(u! * THICK_M) / 2, (v! * across) / 2];
    return {
      x: p.x + along.x * s - along.y * t,
      y: p.y + along.y * s + along.x * t,
    };
  });
  const foot =
    Math.min(...corners.map((c) => groundHeightM(frame.toLatLng(c)))) - SINK_M;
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
  const standing: { readonly p: EnuPoint; readonly across: number }[] = [];
  return decks.flatMap((deck): BridgeSurface[] => {
    const across = Math.max(THICK_M, widthOf(deck) / 2);
    const { length, at } = spotsOn(deck, land);
    const spacing = Math.max(SPACING_M, 2 * at(length / 2).air);
    const count = Math.round(length / spacing);
    const walls: DeckCorner[][] = [];
    const isFree = ({ p, along, deckHeight, air }: Spot): boolean =>
      air >= LEAST_AIR_M &&
      Number.isFinite(air) &&
      ![-1, 0, 1].some((side) => {
        const reach = (side * across) / 2;
        const q = { x: p.x - along.y * reach, y: p.y + along.x * reach };
        return isTaken(q, deckHeight);
      });
    /** The pillars that stand near a spot: how far along the way and beside. */
    const near = ({ p, along }: Spot) =>
      standing
        .map((one) => {
          const [x, y] = [one.p.x - p.x, one.p.y - p.y];
          return {
            ahead: x * along.x + y * along.y,
            beside: Math.abs(y * along.x - x * along.y),
            reach: (one.across + across) / 2 + FREE_M,
          };
        })
        .filter(({ ahead }) => Math.abs(ahead) < spacing / 2);
    /** Metres to the row of a way beside this one: ONE ROW FOR A BRIDGE. */
    const toRow = (spot: Spot): number =>
      near(spot)
        .filter(({ beside }) => beside < BRIDGE_REACH_M)
        .sort((one, two) => Math.abs(one.ahead) - Math.abs(two.ahead))[0]
        ?.ahead ?? 0;
    const isHeld = (spot: Spot): boolean =>
      near(spot).some(({ beside, reach }) => beside < reach);
    for (let i = 0; i < count; i += 1) {
      const own = ((i + 0.5) * length) / count;
      const middle = own + toRow(at(own));
      const spot = ASIDE_M.map((aside) => middle + aside)
        .filter((metres) => metres >= 0 && metres <= length)
        .map(at)
        .find(isFree);
      if (spot === undefined || isHeld(spot)) continue;
      standing.push({ p: spot.p, across });
      walls.push(...pillarAt(spot, across, land));
    }
    return walls.length === 0
      ? []
      : [{ feature: featureKey(deck), mesh: wallMesh(walls) }];
  });
}
