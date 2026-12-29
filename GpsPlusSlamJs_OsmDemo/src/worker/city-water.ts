/**
 * The exact water of the city, as one mesh over all of its map cells, and the
 * jets of its fountains.
 *
 * @see city-water.ts.md
 */

import {
  buildWaterSurface,
  fountainJets,
  groundTintBox,
  type CityGround,
  type FountainJet,
  type HeightfieldData,
  type OsmFeature,
  type WaterSurfaceMesh,
} from "osm-h3";

import type { Bounds } from "../fetch-extent.js";

/** What one build reads. */
export interface CityWaterJob {
  /** Every feature once, of all cells. */
  readonly features: readonly OsmFeature[];
  /** The frame, and the ground the fountains stand on. */
  readonly ground: CityGround;
  /** The levelled heights the ground is drawn from. */
  readonly grid: HeightfieldData | undefined;
  /** The painted ground: beyond it no map is held. */
  readonly window: Bounds;
}

/** What `OpenWater.built` carries. */
export interface CityWater {
  readonly surface: WaterSurfaceMesh;
  readonly jets: readonly FountainJet[];
}

/**
 * How far from the middle of the ground the water is drawn, metres: the reach
 * of the fine heights. The camera starts there, and farther out the paint is
 * all one sees.
 */
const REACH_M = 2400;

export function buildCityWater({
  features,
  ground,
  grid,
  window,
}: CityWaterJob): CityWater {
  const { frame, groundHeightM } = ground;
  const painted = groundTintBox(window, frame);
  const { x, y } = grid?.centreEnu ?? { x: 0, y: 0 };
  const box = {
    minX: Math.max(painted.minX, x - REACH_M),
    minY: Math.max(painted.minY, y - REACH_M),
    maxX: Math.min(painted.maxX, x + REACH_M),
    maxY: Math.min(painted.maxY, y + REACH_M),
  };
  const jets = fountainJets(features, {
    frame,
    groundHeightM: groundHeightM ?? (() => 0),
  }).filter(
    (jet) =>
      jet.x >= box.minX &&
      jet.x <= box.maxX &&
      jet.y >= box.minY &&
      jet.y <= box.maxY,
  );
  return { surface: buildWaterSurface(features, { frame, grid, box }), jets };
}
