/**
 * The exact water of the city, as one mesh over all of its map cells, and the
 * jets of its fountains: the building half of the water that every app with a
 * city draws.
 *
 * @see city-water.ts.md
 */

import type { HeightfieldData } from "../elevation/heightfield.js";
import type { CityGround } from "../mesh/city.js";
import { fountainJets, type FountainJet } from "../mesh/fountain-jets.js";
import { groundTintBox, type EnuBox } from "../mesh/ground-tint.js";
import {
  buildWaterSurface,
  type WaterSurfaceMesh,
} from "../mesh/water-surface.js";
import type { WaterPillar } from "../mesh/water-wakes.js";
import type { OsmFeature } from "../model/osm-feature.js";
import type { Bbox } from "../spatial/clip.js";

/** What one build reads. */
export interface CityWaterJob {
  /** Every feature once, of all cells. */
  readonly features: readonly OsmFeature[];
  /** The frame, and the ground the fountains stand on. */
  readonly ground: CityGround;
  /** The levelled heights the ground is drawn from. */
  readonly grid: HeightfieldData | undefined;
  /** The ground the map data covers: beyond it no map is held. */
  readonly window: Bbox;
  /** Those that are drawn in the water, for the wakes behind them. */
  readonly pillars?: readonly WaterPillar[];
}

/** Plain buffers and numbers: it crosses a worker boundary. */
export interface CityWater {
  readonly surface: WaterSurfaceMesh;
  readonly jets: readonly FountainJet[];
  /**
   * What the water was built for, east and north metres in the frame: the
   * surface is cut off there. Often less than the reach, on the side where the
   * map data ends sooner.
   */
  readonly box: EnuBox;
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
  pillars = [],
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
  const surface = buildWaterSurface(features, { frame, grid, box, pillars });
  return { surface, jets, box };
}
