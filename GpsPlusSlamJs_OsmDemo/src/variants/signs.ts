/**
 * Four ways to show shops and restaurants, `signs=1` to `4`:
 *
 * 1. quiet: a small lit board at the door
 * 2. clear: the board and the kind's symbol over the door
 * 3. as 2, but only within 80 m of the camera
 * 4. none
 *
 * A place inside a larger house gets only the sign. A house that is the place
 * itself (the building carries the tag) gets a simple front: an entrance and
 * an awning, in 2 and 3 with shop windows, a wide lit sign and the symbol.
 *
 * @see signs.ts.md
 */

import type { EnuPoint, PoiMarker } from "osm-h3";

import {
  placeOn,
  yawOf,
  type HouseWalls,
  type Wall,
  type WallPlace,
} from "./house-walls.js";
import { pieceModel } from "./piece-models.js";
import type { LookMarker, Piece } from "./pieces.js";

/** What the signs need to know of the town around them. */
export interface SignTown {
  readonly walls: HouseWalls;
  /** The mapped doors that lead in from the street. */
  readonly doors: readonly EnuPoint[];
  /** The way from a place to the nearest street, or undefined without one. */
  street(p: EnuPoint): EnuPoint | undefined;
  groundAt(p: EnuPoint): number;
}

/** Signs are drawn up to here from the camera in looks 1 and 2, metres. */
export const SIGN_REACH_M = 350;
const NEAR_REACH_M = 80;
/** The look without signs. */
const NO_SIGNS = 4;

/** Two signs on one wall keep this far apart, metres. */
const SPACING_M = 1.9;
/** A sign's middle stays this far from the wall's corner, metres. */
const CORNER_M = 0.8;
/** A wall without a street before it counts as this much farther away. */
const NO_STREET_M = 20;
/** A door may be this much farther away than the best wall, metres. */
const DOOR_BONUS_M = 8;
/** A point outside every house looks for a wall this far, metres. */
const OUTSIDE_M = 4;

const FOOD = 0xc2503c;
const DRINK = 0x7a4fa0;
const SHOP = 0x2f7f9f;
const HEALTH = 0x2f9a5c;
const MONEY = 0x3f5f95;
const STAY = 0xa03f6a;
const OTHER = 0x74797f;

/** The `amenity` values that are places one enters to buy or eat. */
const AMENITIES: Readonly<Record<string, number>> = {
  restaurant: FOOD,
  fast_food: FOOD,
  food_court: FOOD,
  cafe: 0xa9713f,
  ice_cream: 0xa9713f,
  bar: DRINK,
  pub: DRINK,
  biergarten: DRINK,
  nightclub: DRINK,
  pharmacy: HEALTH,
  bank: MONEY,
  post_office: MONEY,
};

const [KEY, VALUE] = [0, 1];

function colourOf(kind: string): number {
  const parts = kind.split("=");
  if (parts[KEY] === "shop") return SHOP;
  if (parts[KEY] === "tourism") return STAY;
  if (parts[KEY] === "healthcare") return HEALTH;
  return AMENITIES[parts[VALUE] ?? ""] ?? OTHER;
}

/** The same colour as a lit sign shows it: halfway to white. */
function lit(colour: number): number {
  const half = (shift: number) => (((colour >> shift) & 255) + 255) >> 1;
  return (half(16) << 16) | (half(8) << 8) | half(0);
}

/** The house a marker stands in. */
const hostOf = (marker: PoiMarker): string | undefined =>
  marker.hosts?.find((host) => host.layer === "buildings")?.feature;

/** Whether the building itself carries the tag. */
const isWholeHouse = (marker: PoiMarker): boolean =>
  hostOf(marker) === marker.feature;

/**
 * Whether a marker is such a place: a shop, a place to eat, or whatever has a
 * symbol that would float over the roof of its house today.
 */
export function isPlace(marker: PoiMarker): boolean {
  const [key, value] = marker.kind.split("=");
  if (key === "shop") return true;
  if (key === "amenity" && Object.hasOwn(AMENITIES, value ?? "")) return true;
  return (
    hostOf(marker) !== undefined &&
    pieceModel(`symbol:${marker.kind}`) !== undefined
  );
}

/** Whether a street runs before the wall here. */
function facesStreet({ wall, at }: WallPlace, town: SignTown): boolean {
  const way = town.street(at);
  if (way === undefined) return false;
  const metres = Math.hypot(way.x, way.y);
  return way.x * wall.out.x + way.y * wall.out.y > 0.35 * metres;
}

/** The best place on the walls of the marker's house, and its cost. */
function bestWall(
  marker: PoiMarker,
  walls: readonly Wall[],
  town: SignTown,
): WallPlace | undefined {
  let best: { place: WallPlace; cost: number } | undefined;
  for (const wall of walls) {
    if (wall.lengthM < 2 * CORNER_M) continue;
    const place = placeOn(wall, marker.position, CORNER_M);
    // A LONG WALL FIRST for a house that is the place: its point is its middle,
    // which says nothing about the side its door is on.
    const nearness = isWholeHouse(marker) ? -wall.lengthM : place.distanceM;
    const cost = nearness + (facesStreet(place, town) ? 0 : NO_STREET_M);
    if (cost < (best?.cost ?? Infinity)) best = { place, cost };
  }
  return best?.place;
}

/** The marker's nearest door in its house, when it is about as near. */
function nearestDoor(
  marker: PoiMarker,
  doors: readonly WallPlace[],
  wall: WallPlace | undefined,
): WallPlace | undefined {
  let best: WallPlace | undefined;
  let bestM = isWholeHouse(marker)
    ? Infinity
    : (wall?.distanceM ?? 0) + DOOR_BONUS_M;
  for (const door of doors) {
    const metres = Math.hypot(
      door.at.x - marker.position.x,
      door.at.y - marker.position.y,
    );
    if (metres < bestM) [best, bestM] = [door, metres];
  }
  return best;
}

/** `place`, or the nearest free one beside it on the same wall. */
function freePlace(
  place: WallPlace,
  taken: Map<Wall, number[]>,
): WallPlace | undefined {
  const { wall, alongM } = place;
  const held = taken.get(wall) ?? [];
  for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const along = alongM + step * SPACING_M;
    if (along < CORNER_M / 2 || along > wall.lengthM - CORNER_M / 2) continue;
    // A hair less, or a neighbour at the full distance fails by rounding.
    if (held.some((other) => Math.abs(other - along) < SPACING_M - 1e-6)) {
      continue;
    }
    taken.set(wall, [...held, along]);
    const t = along / wall.lengthM;
    const at = {
      x: wall.a.x + (wall.b.x - wall.a.x) * t,
      y: wall.a.y + (wall.b.y - wall.a.y) * t,
    };
    return { ...place, at, alongM: along };
  }
  return undefined;
}

/** Puts pieces on a wall: `side` metres to the right seen from inside. */
type Hang = (
  model: string,
  at: { side?: number; up: number; out?: number },
  size: readonly [number, number, number],
  colour?: number,
) => Piece;

function hangerAt(place: WallPlace, marker: PoiMarker, groundM: number): Hang {
  const { out } = place.wall;
  return (model, { side = 0, up, out: outM = 0 }, size, colour) => ({
    model,
    x: place.at.x + out.y * side + out.x * outM - marker.position.x,
    y: place.at.y - out.x * side + out.y * outM - marker.position.y,
    up: groundM + up - marker.groundHeightM,
    yaw: yawOf(out),
    size,
    ...(colour === undefined ? {} : { colour }),
  });
}

/** A sign for a place inside a larger house. */
function sign(kind: string, hang: Hang, quiet: boolean): Piece[] {
  const colour = colourOf(kind);
  if (quiet)
    return [hang("light", { up: 2.5 }, [1.1, 0.32, 0.08], lit(colour))];
  const symbol = `symbol:${kind}`;
  return [
    hang("light", { up: 2.45 }, [1.6, 0.42, 0.1], lit(colour)),
    ...(pieceModel(symbol) === undefined
      ? []
      : [
          hang("bar", { up: 3 }, [1, 1, 0.95]),
          hang(symbol, { up: 3.06, out: 0.6 }, [0.85, 0.85, 0.85]),
        ]),
  ];
}

const GLASS = 0x2b3a44;
const DOOR = 0x8a6b4a;

/** The front of a house that is the place. */
function front(
  kind: string,
  hang: Hang,
  place: WallPlace,
  quiet: boolean,
): Piece[] {
  const colour = colourOf(kind);
  const door = hang("panel", { up: 0 }, [1.3, 2.2, 0.08], DOOR);
  if (quiet) {
    return [
      door,
      hang("awning", { up: 2.7 }, [2.4, 1, 1], colour),
      hang("light", { up: 2.85 }, [1.8, 0.4, 0.1], lit(colour)),
    ];
  }
  // AS WIDE AS THE WALL ALLOWS on both sides of the door, at most 8 m.
  const { wall, alongM } = place;
  const half = Math.min(4, alongM - 0.2, wall.lengthM - alongM - 0.2);
  const paneM = half - 0.8;
  const panes =
    paneM < 0.5
      ? []
      : [-1, 1].map((side) =>
          hang(
            "panel",
            { side: side * (0.8 + paneM / 2), up: 0.55 },
            [paneM, 1.75, 0.06],
            GLASS,
          ),
        );
  const symbol = `symbol:${kind}`;
  return [
    door,
    ...panes,
    hang("awning", { up: 2.85 }, [Math.max(1.6, half * 2), 1, 1.3], colour),
    hang(
      "light",
      { up: 3 },
      [Math.max(1.5, half * 1.3), 0.55, 0.14],
      lit(colour),
    ),
    ...(pieceModel(symbol) === undefined
      ? []
      : [hang(symbol, { up: 3.6, out: 0.65 }, [1.35, 1.35, 1.35])]),
  ];
}

/**
 * The markers with their signs in look `look`, in the same order. What is no
 * such place is the same object; a kiosk away from every wall keeps its own
 * marker; a sign that finds its wall full is left out.
 */
export function placeSigns(
  look: number,
  markers: readonly LookMarker[],
  town: SignTown,
): LookMarker[] {
  const doorsOf = new Map<string, WallPlace[]>();
  for (const door of town.doors) {
    const place = town.walls.nearest(door, 0.7);
    if (place === undefined) continue;
    const { house } = place.wall;
    doorsOf.set(house, [...(doorsOf.get(house) ?? []), place]);
  }
  const taken = new Map<Wall, number[]>();
  const quiet = look === 1;
  const cutM = look === 3 ? NEAR_REACH_M : SIGN_REACH_M;
  return markers.map((marker) => {
    if (marker.pieces !== undefined || !isPlace(marker)) return marker;
    if (look === NO_SIGNS) return { ...marker, pieces: [] };
    const near = town.walls.nearest(marker.position, OUTSIDE_M);
    const house = hostOf(marker) ?? near?.wall.house;
    if (house === undefined) return marker;
    const wall = bestWall(marker, town.walls.of(house), town);
    const door = nearestDoor(marker, doorsOf.get(house) ?? [], wall);
    const wanted = door ?? wall;
    const place = wanted && freePlace(wanted, taken);
    if (place === undefined) return { ...marker, pieces: [] };
    const hang = hangerAt(place, marker, town.groundAt(place.at));
    const pieces = isWholeHouse(marker)
      ? front(marker.kind, hang, place, quiet)
      : sign(marker.kind, hang, quiet);
    return { ...marker, pieces, cutM };
  });
}
