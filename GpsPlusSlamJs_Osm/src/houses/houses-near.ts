/**
 * The houses that stand on the ground near a chunk, each with all its parts.
 *
 * @see houses-near.ts.md
 */

import { isBuilding, isBuildingPart } from "../mesh/building-heights.js";
import { solidBuildingFootprints } from "../mesh/buildings.js";
import { isTallStructure } from "../mesh/tall-structures.js";
import {
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
  featureKey,
} from "../model/osm-feature.js";
import {
  type AffordanceIndex,
  roughBounds,
  ownBoxOf,
  tilesTouching,
} from "../score/affordance-index.js";
import type { OsmTileResult } from "../source/osm-data-source.js";
import { type Bbox, bboxesIntersect } from "../spatial/clip.js";
import type { PlanarPolygon } from "../spatial/ring-overlap.js";
import { compareText } from "../utils/compare-text.js";
import { remember } from "./remember.js";

/** One closed piece of ground under a house, `x = lng, y = lat`. */
interface HousePiece {
  readonly rings: PlanarPolygon;
  readonly box: Bbox;
}

/** An outline tagged `building` with all its parts, or a part without one. */
export interface House {
  readonly id: string;
  readonly pieces: readonly HousePiece[];
}

/** What is known, or the tiles that have to come first. */
export type Known<T> = { readonly value: T } | { readonly missing: string[] };

const CHUNKS_KEPT = 1024;
const HOUSES_KEPT = 8192;

export class HousesNear {
  private readonly index: AffordanceIndex;
  private readonly chunks = new Map<string, Known<readonly House[]>>();
  private readonly houses = new Map<string, House>();

  constructor(index: AffordanceIndex) {
    this.index = index;
  }

  /** The houses that touch the box of a chunk, which holds all its cells. */
  near(chunk: string): Known<readonly House[]> {
    const held = this.chunks.get(chunk);
    if (held !== undefined && isStill(held, this.index)) return held;
    const found = this.look(chunk);
    remember(this.chunks, chunk, found, CHUNKS_KEPT);
    return found;
  }

  private look(chunk: string): Known<readonly House[]> {
    const box = ownBoxOf(chunk);
    const around = this.buildingsIn(box);
    if ("missing" in around) return around;

    const missing = new Set<string>();
    const houses: House[] = [];
    for (const owner of this.ownersOf(around.value, missing)) {
      const house = this.houseOf(owner);
      if ("missing" in house) {
        for (const tile of house.missing) missing.add(tile);
      } else if (
        house.value.pieces.some((piece) => bboxesIntersect(piece.box, box))
      ) {
        houses.push(house.value);
      }
    }
    return missing.size > 0 ? { missing: [...missing] } : { value: houses };
  }

  /**
   * What can own a piece of ground here. A part can stick out of its outline,
   * so that only the part is near.
   */
  private ownersOf(
    near: readonly Building[],
    missing: Set<string>,
  ): Iterable<Building> {
    const owners = new Map<OsmFeatureKey, Building>();
    for (const building of near) {
      if (building.kind === "tall") continue;
      owners.set(building.key, building);
      if (building.kind !== "part") continue;
      const beside = this.buildingsIn(building.box);
      if ("missing" in beside) {
        for (const tile of beside.missing) missing.add(tile);
        continue;
      }
      for (const other of beside.value) {
        if (other.kind === "outline" && !owners.has(other.key)) {
          owners.set(other.key, other);
        }
      }
    }
    return owners.values();
  }

  /**
   * The tiles that say what an owner is: those its box touches. A download
   * covers more than its hexagon, so a house can be mapped after they were
   * loaded and be known to the next tile alone, which then counts as well.
   */
  private tilesAbout({ key, box, tile }: Building): readonly string[] {
    const own = tilesTouching(box);
    const isTheirs = own.some((id) => {
      const held = this.index.heldTile(id);
      return held === undefined || shelfOf(held).keys.has(key);
    });
    return isTheirs ? own : [...own, tile].sort(compareText);
  }

  /** What stands on the ground of one outline, or of a part that has none. */
  private houseOf(owner: Building): Known<House> {
    const tiles = this.tilesAbout(owner);
    const id = `${owner.key} in ${tiles.join()}`;
    const held = this.houses.get(id);
    if (held !== undefined) return { value: held };

    const around = this.buildingsIn(owner.box, tiles);
    if ("missing" in around) return around;
    // A tile that only the rest of the house touches can have the last word, and
    // say that it is no building or stands elsewhere.
    const own = around.value.find(({ key }) => key === owner.key)?.feature;
    if (own === undefined) return { value: { id, pieces: [] } };
    const features = around.value
      .filter(({ key }) => key !== owner.key)
      .map(({ feature }) => feature);
    // Under a roof on posts one can stand. What is drawn as a part of it is
    // its posts and arcades, and no house of its own.
    const isRoof = own.tags["building"] === "roof";
    const pieces = solidBuildingFootprints([own, ...features])
      .filter(({ feature, parentFeature }) =>
        parentFeature === undefined
          ? featureKey(feature) === owner.key
          : parentFeature === owner.key && !isRoof,
      )
      .filter(({ feature: { tags } }) => !hasNoWalls(tags))
      .flatMap(({ rings }) => {
        const box = boxOf(rings);
        return box === undefined ? [] : [{ rings, box }];
      });
    const house = { id, pieces };
    remember(this.houses, id, house, HOUSES_KEPT);
    return { value: house };
  }

  /** Every building of the tiles around a box that touches it, by key. */
  private buildingsIn(
    box: Bbox,
    tiles: readonly string[] = tilesTouching(box),
  ): Known<readonly Building[]> {
    const held = tiles.map((tile) => this.index.heldTile(tile));
    const missing = tiles.filter((_, i) => held[i] === undefined);
    if (missing.length > 0) return { missing };
    const shelves = held.flatMap((tile) =>
      tile === undefined ? [] : [shelfOf(tile)],
    );
    const found = new Map<OsmFeatureKey, Building>();
    // Of a building in two states the one in the higher tile id counts, as for
    // the ratings: which one is newer depends on the way someone walked.
    for (const [i, shelf] of shelves.entries()) {
      for (const one of shelf.touching(box)) {
        const newer = shelves
          .slice(i + 1)
          .some(({ keys }) => keys.has(one.key));
        if (!newer) found.set(one.key, one);
      }
    }
    // Which part fills its outline is a sum, and sums hang on the order.
    return {
      value: [...found.values()].sort((a, b) => compareText(a.key, b.key)),
    };
  }
}

/** Whether an answer still holds: a missing tile may have come since. */
export function isStill(
  known: Known<unknown>,
  index: AffordanceIndex,
): boolean {
  return (
    "value" in known ||
    known.missing.every((tile) => index.heldTile(tile) === undefined)
  );
}

interface Building {
  readonly key: OsmFeatureKey;
  readonly feature: OsmFeature;
  readonly box: Bbox;
  /** The id of the map tile this copy came with. */
  readonly tile: string;
  /** A tall structure is no house, but parts can stand on one. */
  readonly kind: "outline" | "part" | "tall";
}

/** The buildings of one tile, by where they are. */
interface Shelf {
  /** Everything the tile has, buildings or not. */
  readonly keys: ReadonlySet<OsmFeatureKey>;
  touching(box: Bbox): Iterable<Building>;
}

/** About 110 m from north to south. */
const PITCH_DEG = 0.001;
/** What is wider than this is looked at every time. */
const WIDE_DEG = 0.05;

const shelves = new WeakMap<OsmTileResult, Shelf>();

function shelfOf(tile: OsmTileResult): Shelf {
  const held = shelves.get(tile);
  if (held !== undefined) return held;
  const made = makeShelf(tile);
  shelves.set(tile, made);
  return made;
}

function makeShelf(tile: OsmTileResult): Shelf {
  const keys = new Set<OsmFeatureKey>();
  const wide: Building[] = [];
  const bySquare = new Map<string, Building[]>();
  for (const feature of tile.features) {
    const key = featureKey(feature);
    // Also of what is no building here: the copy in a lower tile can be one.
    keys.add(key);
    const kind = kindOf(feature);
    const box = kind === undefined ? null : roughBounds(feature);
    if (kind === undefined || box === null) continue;
    const building = { key, feature, box, tile: tile.tile, kind };
    if (isWide(box)) {
      wide.push(building);
      continue;
    }
    for (const square of squaresOf(box)) {
      const list = bySquare.get(square);
      if (list === undefined) bySquare.set(square, [building]);
      else list.push(building);
    }
  }
  return {
    keys,
    touching(box) {
      const lists = isWide(box)
        ? [...bySquare.values()]
        : squaresOf(box).map((square) => bySquare.get(square) ?? []);
      const near = new Set([...wide, ...lists.flat()]);
      return [...near].filter((one) => bboxesIntersect(one.box, box));
    },
  };
}

/** An open market can be an outline whose parts are only roofs on posts. */
const hasNoWalls = (tags: OsmTags): boolean =>
  tags["building:part"] === "roof" || tags["wall"] === "no";

function kindOf(feature: OsmFeature): Building["kind"] | undefined {
  if (isBuildingPart(feature)) return "part";
  if (isBuilding(feature)) return "outline";
  return isTallStructure(feature) ? "tall" : undefined;
}

const isWide = ({ south, west, north, east }: Bbox): boolean =>
  !(north - south <= WIDE_DEG && east - west <= WIDE_DEG);

function squaresOf({ south, west, north, east }: Bbox): string[] {
  const squares: string[] = [];
  const toSquare = (degrees: number) => Math.floor(degrees / PITCH_DEG);
  for (let row = toSquare(south); row <= toSquare(north); row++) {
    for (let column = toSquare(west); column <= toSquare(east); column++) {
      squares.push(`${row} ${column}`);
    }
  }
  return squares;
}

function boxOf(rings: PlanarPolygon): Bbox | undefined {
  const outer = rings[0] ?? [];
  if (outer.length < 3) return undefined;
  const box = {
    south: Infinity,
    west: Infinity,
    north: -Infinity,
    east: -Infinity,
  };
  for (const { x, y } of outer) {
    box.south = Math.min(box.south, y);
    box.north = Math.max(box.north, y);
    box.west = Math.min(box.west, x);
    box.east = Math.max(box.east, x);
  }
  return box;
}
