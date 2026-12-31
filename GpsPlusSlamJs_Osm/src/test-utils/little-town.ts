/**
 * An invented town for tests of what stands on the ground: buildings and
 * lawns drawn in metres around a point, cut into map tiles as a map server
 * does it.
 */

import { cellToBoundary, gridDisk, latLngToCell } from "h3-js";

import { enuFrameAt } from "../mesh/enu.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { parseRuleTable } from "../rules/rule-table.js";
import { AffordanceIndex, roughBounds } from "../score/affordance-index.js";
import type { OsmTileResult } from "../source/osm-data-source.js";
import { OVERPASS_SCHEMA_VERSION } from "../source/overpass-query.js";
import { bboxesIntersect, boundsOf } from "../spatial/clip.js";
import { AFFORDANCE_RES, FETCH_RES } from "../spatial/resolutions.js";

/** A lawn is good ground for a trade, and a house says nothing about it. */
export const TOWN_TABLE = parseRuleTable(
  [
    "id,Key,Value,trade",
    "landuse_grass,landuse,grass,9",
    "natural_water,natural,water,0",
  ].join("\n"),
  { source: "test", fetchedAt: 0 },
);

/** West, south, east and north in metres around the middle of a town. */
export type Metres = readonly [number, number, number, number];

export class LittleTown {
  readonly features: OsmFeature[] = [];
  readonly frame;

  readonly middle: LatLng;

  constructor(middle: LatLng) {
    this.middle = middle;
    this.frame = enuFrameAt(middle);
  }

  /** Draws a rectangle. */
  draw(
    tags: OsmTags,
    [west, south, east, north]: Metres,
    id = this.features.length + 1,
  ): this {
    const corners = [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ].map(([x = 0, y = 0]) => this.frame.toLatLng({ x, y }));
    this.features.push({ type: "way", id, geometry: corners, tags });
    return this;
  }

  cellAt(x: number, y: number): string {
    const { lat, lng } = this.frame.toLatLng({ x, y });
    return latLngToCell(lat, lng, AFFORDANCE_RES);
  }

  /** The map tiles around the town; each has what reaches into its box. */
  tiles(features: readonly OsmFeature[] = this.features): OsmTileResult[] {
    const here = latLngToCell(this.middle.lat, this.middle.lng, FETCH_RES);
    return gridDisk(here, 2).map((tile) => {
      const box = boundsOf(
        cellToBoundary(tile).map(([lat, lng]) => ({ lat, lng })),
      );
      return {
        tile,
        features: features.filter((feature) => {
          const own = roughBounds(feature);
          return box !== undefined && own !== null && bboxesIntersect(own, box);
        }),
        fetchedAt: 0,
        sourceId: "test",
        schemaVersion: OVERPASS_SCHEMA_VERSION,
        skipped: [],
      };
    });
  }

  indexOf(tiles: readonly OsmTileResult[] = this.tiles()): AffordanceIndex {
    const index = new AffordanceIndex({ table: TOWN_TABLE });
    for (const tile of tiles) index.acceptTile(tile);
    return index;
  }
}

const corners = cellToBoundary(latLngToCell(50.1, 8.6, FETCH_RES));
const [a = [0, 0], b = [0, 0]] = corners;
/** On the line between two map tiles. */
export const AT_THE_RIM: LatLng = {
  lat: (a[0] + b[0]) / 2,
  lng: (a[1] + b[1]) / 2,
};
/** Far from the rim of its map tile. */
export const IN_A_TILE: LatLng = {
  lat: corners.reduce((sum, [lat]) => sum + lat, 0) / corners.length,
  lng: corners.reduce((sum, [, lng]) => sum + lng, 0) / corners.length,
};
