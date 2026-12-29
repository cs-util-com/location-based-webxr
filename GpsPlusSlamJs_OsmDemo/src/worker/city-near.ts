/**
 * The city's details near the camera, as one build over all of its map cells.
 *
 * @see city-near.ts.md
 */

import {
  buildCityDetails,
  buildCityLife,
  buildWaterSurface,
  groundTintBox,
  lifeBuffers,
  type CityDetails,
  type CityGround,
  type CityLife,
  type HeightfieldData,
  type OsmFeature,
} from "osm-h3";

import type { CityDetail } from "../city-detail.js";
import type { Bounds } from "../fetch-extent.js";
import { groundLift } from "../layer-order.js";
import { lookBuildOf, type LookChoice } from "../look-choice.js";

/** What one build reads. */
export interface CityNearJob {
  /** Every feature once, of all cells. */
  readonly features: readonly OsmFeature[];
  /** The frame, and the ground everything stands on. */
  readonly ground: CityGround;
  /** Where the fine heights lie; undefined for flat ground. */
  readonly grid: HeightfieldData | undefined;
  /** The painted ground: beyond it no map is held. */
  readonly window: Bounds;
  readonly scheme: LookChoice;
  readonly detail: CityDetail;
}

/** How far from the middle of the ground details are built, metres. */
const REACH_M = 2400;

export function buildCityNear(
  job: CityNearJob,
): CityDetails & { readonly life?: CityLife } {
  const { features, ground, grid, window, scheme, detail } = job;
  const { frame, groundHeightM } = ground;
  const painted = groundTintBox(window, frame);
  const { x, y } = grid?.centreEnu ?? { x: 0, y: 0 };
  const box = {
    minX: Math.max(painted.minX, x - REACH_M),
    minY: Math.max(painted.minY, y - REACH_M),
    maxX: Math.min(painted.maxX, x + REACH_M),
    maxY: Math.min(painted.maxY, y + REACH_M),
  };
  const details = buildCityDetails(features, {
    frame,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
    box,
    colours: lookBuildOf(scheme).colours,
    roadLiftM: groundLift("roads"),
    laneLines: detail.laneLines,
    graves: detail.graves,
  });
  if (!detail.life) return details;
  const started = performance.now();
  const life = buildCityLife(features, {
    frame,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
    box,
    roadLiftM: groundLift("roads"),
    water: buildWaterSurface(features, { frame, grid, box }),
  });
  const bytes = lifeBuffers(life).reduce((sum, b) => sum + b.byteLength, 0);
  console.info(
    `life: built in ${(performance.now() - started).toFixed(0)} ms, ${life.routes.length} routes, ${life.parked.length / 6} parked, ${life.moored.length / 6} moored, ${life.sailing.length / 6} sailing, ${life.standing.length / 6} standing, ${life.flocks.length / 6} flocks, ${life.grazing.length / 6} grazing, ${life.flags.length / 6} flags, ${life.turbines.length / 6} turbines, ${life.country}, ${(bytes / 1024).toFixed(0)} KB`,
  );
  return { ...details, life };
}
