/**
 * Whether a piece of ground lies in a house, and whether its area may be used
 * all the same.
 *
 * @see house-map.ts.md
 */

import {
  cellToBoundary,
  cellToChildren,
  cellToParent,
  getResolution,
  gridDisk,
  latLngToCell,
} from "h3-js";

import type { GroundAnswer, HouseFacts } from "../allocate/spot.js";
import { type RuleTable, thresholdFor } from "../rules/rule-table.js";
import type {
  AffordanceIndex,
  SettledRatings,
} from "../score/affordance-index.js";
import { cellCentre, coverCells } from "../spatial/cell-coverage.js";
import { type PlanarPoint, containsPoint } from "../spatial/point-in-ring.js";
import { AFFORDANCE_RES, SCORE_CHUNK_RES } from "../spatial/resolutions.js";
import type { PlanarPolygon } from "../spatial/ring-overlap.js";
import { type House, HousesNear, isStill } from "./houses-near.js";
import { remember } from "./remember.js";

export interface HouseMapOptions {
  /** Holds the map tiles and rates the cells. */
  readonly index: AffordanceIndex;
  /** The table the index rates by: its threshold says where an area ends. */
  readonly table: RuleTable;
}

/** The houses of the map tiles an index holds. */
export interface HouseMap extends HouseFacts {
  /**
   * The map tiles that answers of `undefined` waited for since this was asked
   * last. Bring them to the index and ask again.
   */
  takeMissingTiles(): readonly string[];
}

/** So many tenths of the ground of an area have to lie in one house. */
const TENTHS_IN_HOUSE = 7;
/** Ratings are asked for by the hexagon of about 130 m, 7 chunks at once. */
const GROUP_RES = 10;
const GROUPS_KEPT = 256;
const HITS_KEPT = 65536;
const USABLE_KEPT = 65536;

export function createHouseMap({ index, table }: HouseMapOptions): HouseMap {
  const near = new HousesNear(index);
  let missing: ReadonlySet<string> = new Set();
  const groups = new Map<string, SettledRatings>();
  const hits = new Map<string, number>();
  const largest = new Map<string, number>();
  const usable = new Map<string, boolean>();

  const isMissing = (tiles: readonly string[]): undefined => {
    missing = new Set([...missing, ...tiles]);
    return undefined;
  };

  /** Drops the tiles named on the way to an answer that came without them. */
  const namingIfOpen = <T>(ask: () => T | undefined): T | undefined => {
    const before = missing;
    const answer = ask();
    if (answer !== undefined) missing = before;
    return answer;
  };

  const housesAt = (chunk: string): readonly House[] | undefined => {
    const known = near.near(chunk);
    return "missing" in known ? isMissing(known.missing) : known.value;
  };

  const ratingOf = (cell: string, purpose: string): number | undefined => {
    const group = cellToParent(cell, GROUP_RES);
    let ratings = groups.get(group);
    const old = ratings?.missingTiles ?? [];
    if (ratings === undefined || !isStill({ missing: [...old] }, index)) {
      ratings = index.settledRatings(
        cellToChildren(group, SCORE_CHUNK_RES).flatMap((chunk) =>
          cellToChildren(chunk, AFFORDANCE_RES).slice(0, 1),
        ),
      );
      remember(groups, group, ratings, GROUPS_KEPT);
    }
    const rating = ratings.ratingOf(cell, purpose);
    return rating ?? isMissing(index.settledRatings([cell]).missingTiles);
  };

  const hitsIn = (house: House, cell: string): number => {
    const key = `${cell} ${house.id}`;
    const held = hits.get(key);
    if (held !== undefined) return held;
    const count = pointsOf(cell).filter((point) => isIn(house, point)).length;
    remember(hits, key, count, HITS_KEPT);
    return count;
  };

  /** What `hitsIn` gives for all the ground of a house together. */
  const mostHits = (house: House): number => {
    const held = largest.get(house.id);
    if (held !== undefined) return held;
    const cells = new Set(house.pieces.flatMap(({ rings }) => cellsOf(rings)));
    let sum = 0;
    for (const cell of cells) sum += hitsIn(house, cell);
    remember(largest, house.id, sum, HITS_KEPT);
    return sum;
  };

  /**
   * Whether the area around a cell lies in the house far enough. An area can
   * reach over the whole town, but no more of it can lie in the house than the
   * house has ground. So it is followed only until it is too large for that.
   */
  const isUsable = (
    house: House,
    start: string,
    purpose: string,
  ): boolean | undefined => {
    const keyOf = (cell: string) => `${cell} ${purpose} ${house.id}`;
    const held = usable.get(keyOf(start));
    if (held !== undefined) return held;

    const threshold = thresholdFor(table, purpose);
    const rating = ratingOf(start, purpose);
    if (rating === undefined) return undefined;
    // One cell alone is no area, and neither is a cell at the threshold.
    if (!(rating > threshold)) return false;
    const { area, answer } = walk(house, start, (cell) => {
      const beside = ratingOf(cell, purpose);
      return beside === undefined ? undefined : beside > threshold;
    });
    if (answer !== undefined) {
      for (const cell of area) {
        remember(usable, keyOf(cell), answer, USABLE_KEPT);
      }
    }
    return answer;
  };

  /** Walks over an area from one of its cells until the answer is certain. */
  const walk = (
    house: House,
    start: string,
    isGood: (cell: string) => boolean | undefined,
  ): {
    readonly area: ReadonlySet<string>;
    readonly answer: boolean | undefined;
  } => {
    const most = mostHits(house);
    const area = new Set([start]);
    let inside = 0;
    let points = 0;
    let isOpen = false;
    // The set grows while it is walked, and the walk goes on over what is new.
    for (const cell of area) {
      inside += hitsIn(house, cell);
      points += pointsOf(cell).length;
      if (TENTHS_IN_HOUSE * points > 10 * most) {
        return { area, answer: false };
      }
      for (const next of gridDisk(cell, 1)) {
        if (area.has(next)) continue;
        const isPart = isGood(next);
        if (isPart === undefined) isOpen = true;
        else if (isPart) area.add(next);
      }
    }
    if (isOpen) return { area, answer: undefined };
    const isInside = 10 * inside >= TENTHS_IN_HOUSE * points;
    return { area, answer: area.size > 1 && isInside };
  };

  /** What a point in a small cell is. */
  const groundOf = (
    point: PlanarPoint,
    cell: string,
    purpose: string | undefined,
  ): GroundAnswer | undefined => {
    const houses = housesAt(cellToParent(cell, SCORE_CHUNK_RES));
    if (houses === undefined) return undefined;
    const over = houses.filter((house) => isIn(house, point));
    if (over.length === 0) return "outside";
    if (purpose === undefined) return "house";
    return namingIfOpen(() => {
      const answers = over.map((house) =>
        namingIfOpen(() => isUsable(house, cell, purpose)),
      );
      if (answers.includes(true)) return "usableHouse";
      return answers.includes(undefined) ? undefined : "house";
    });
  };

  return {
    groundAt(cell, purpose) {
      if (getResolution(cell) !== AFFORDANCE_RES) {
        throw new RangeError(
          `${cell} is no cell of level ${AFFORDANCE_RES}, the only one that is rated`,
        );
      }
      const { lat, lng } = cellCentre(cell);
      return groundOf({ x: lng, y: lat }, cell, purpose);
    },

    isInHouse({ lat, lng }, purpose) {
      const cell = latLngToCell(lat, lng, AFFORDANCE_RES);
      const ground = groundOf({ x: lng, y: lat }, cell, purpose);
      return ground === undefined ? undefined : ground === "house";
    },

    takeMissingTiles() {
      const tiles = [...missing].filter(
        (tile) => index.heldTile(tile) === undefined,
      );
      missing = new Set();
      return tiles.sort();
    },
  };
}

const isInRings = (rings: PlanarPolygon, point: PlanarPoint): boolean =>
  containsPoint(rings[0] ?? [], point) &&
  !rings.slice(1).some((hole) => containsPoint(hole, point));

const isIn = ({ pieces }: House, point: PlanarPoint): boolean =>
  pieces.some(
    ({ rings, box }) =>
      point.x >= box.west &&
      point.x <= box.east &&
      point.y >= box.south &&
      point.y <= box.north &&
      isInRings(rings, point),
  );

const cellsOf = (rings: PlanarPolygon): string[] =>
  coverCells({
    kind: "polygon",
    rings: rings.map((ring) => ring.map(({ x, y }) => ({ lat: y, lng: x }))),
  }).map(({ cell }) => cell);

/** Each side of a triangle is cut into so many pieces. */
const CUTS = 4;

/**
 * Points spread evenly over a cell: the middles of 16 equal triangles in each
 * of its corners' triangles. Counting them needs no sum of areas, which could
 * come out differently in its last bit when the cells come in another order.
 */
function pointsOf(cell: string): readonly PlanarPoint[] {
  const { lat, lng } = cellCentre(cell);
  const corners = cellToBoundary(cell).map(([y, x]) => ({ x, y }));
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length] ?? a;
    return WEIGHTS.map(([u, v]) => ({
      x: lng + u * (a.x - lng) + v * (b.x - lng),
      y: lat + u * (a.y - lat) + v * (b.y - lat),
    }));
  });
}

const WEIGHTS: readonly (readonly [number, number])[] = Array.from(
  { length: CUTS * CUTS },
  (_, i): [number, number, boolean] => [
    Math.floor(i / CUTS),
    i % CUTS,
    Math.floor(i / CUTS) + (i % CUTS) < CUTS,
  ],
).map(([row, column, isUpright]) =>
  // The other half of the square is folded back: its triangles point down.
  isUpright
    ? [(row + 1 / 3) / CUTS, (column + 1 / 3) / CUTS]
    : [(CUTS - row - 1 + 2 / 3) / CUTS, (CUTS - column - 1 + 2 / 3) / CUTS],
);
