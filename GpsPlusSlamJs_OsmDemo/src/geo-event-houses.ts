/**
 * What a geo-event search asks about the ground, over the pipeline's index: how
 * warm a cell is, and whether it lies in a house.
 *
 * @see geo-event-houses.ts.md
 */

import {
  AFFORDANCE_RES,
  type AffordanceIndex,
  type EventHouses,
  FIELD_RES,
  type RuleTable,
  SCORE_CHUNK_RES,
  toFetchTile,
} from "osm-h3";
import { createHouseMap } from "osm-h3/houses";
import {
  cellToCenterChild,
  cellToChildren,
  cellToParent,
  gridDisk,
} from "h3-js";

export interface SearchHouses extends EventHouses {
  /**
   * The heat of a cell, which is scored when nobody has yet. `undefined` while
   * its map tile is not here, which is then one of the missing tiles.
   */
  heatAt(cell: string): number | undefined;
  /** Forgets the tiles that were named on the way to an answer. */
  answered(): void;
  /** The tiles that have to come before every place asked for has an answer. */
  takeMissingTiles(): readonly string[];
}

export function searchHousesOf(
  index: AffordanceIndex,
  table: RuleTable,
  category: string,
): SearchHouses {
  const houses = createHouseMap({ index, table });
  const unscored = new Set<string>();
  const takeMissingTiles = () => {
    const tiles = new Set([...houses.takeMissingTiles(), ...unscored]);
    unscored.clear();
    return [...tiles];
  };
  /**
   * Whether the map tile of a cell is here, which is missing otherwise. Asked
   * before its state is read: the picture is drawn over the rim of the map, and
   * the ground there is kept as empty.
   */
  const isHere = (cell: string): boolean => {
    const tile = toFetchTile(cell);
    if (index.heldTile(tile) !== undefined) return true;
    unscored.add(tile);
    return false;
  };
  return {
    heatAt(cell) {
      if (!isHere(cell)) return undefined;
      if (index.cellState(cell).state === "unknown") index.ensureScored([cell]);
      const known = index.cellState(cell);
      if (known.state === "unknown") return undefined;
      // Nothing is mapped there: the heat that changes no product.
      return known.state === "empty" ? 1 : (known.score[category] ?? 1);
    },
    groundAt: (cell) => houses.groundAt(cell, category),
    hexagonOf(cell) {
      const hexagon = cellToParent(cell, FIELD_RES);
      // A cell at its rim needs the heat of the cells beside it as well.
      const chunks = new Set(
        cellToChildren(hexagon, SCORE_CHUNK_RES).flatMap((chunk) =>
          gridDisk(chunk, 1),
        ),
      );
      index.ensureScored(
        [...chunks]
          .map((chunk) => cellToCenterChild(chunk, AFFORDANCE_RES))
          .filter(isHere),
      );
      return cellToChildren(hexagon, AFFORDANCE_RES);
    },
    answered: takeMissingTiles,
    takeMissingTiles,
  };
}
