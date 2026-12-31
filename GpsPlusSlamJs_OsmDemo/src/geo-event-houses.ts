/**
 * Which cells of a geo-event search lie in a house, over the pipeline's index.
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
} from "osm-h3";
import { createHouseMap } from "osm-h3/houses";
import {
  cellToCenterChild,
  cellToChildren,
  cellToParent,
  gridDisk,
} from "h3-js";

export interface SearchHouses extends EventHouses {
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
  return {
    groundAt: (cell) => houses.groundAt(cell, category),
    hexagonOf(cell) {
      const hexagon = cellToParent(cell, FIELD_RES);
      // A cell at its rim needs the heat of the cells beside it as well.
      const chunks = new Set(
        cellToChildren(hexagon, SCORE_CHUNK_RES).flatMap((chunk) =>
          gridDisk(chunk, 1),
        ),
      );
      const { missingTiles } = index.ensureScored(
        [...chunks].map((chunk) => cellToCenterChild(chunk, AFFORDANCE_RES)),
      );
      for (const tile of missingTiles) unscored.add(tile);
      return cellToChildren(hexagon, AFFORDANCE_RES);
    },
    answered: takeMissingTiles,
    takeMissingTiles,
  };
}
