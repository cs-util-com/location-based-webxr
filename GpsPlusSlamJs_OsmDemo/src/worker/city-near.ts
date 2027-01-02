/**
 * The city's details near the camera, as one build over all of its map cells.
 *
 * @see city-near.ts.md
 */

import {
  buildCityDetails,
  groundTintBox,
  type CityDetails,
  type CityGround,
  type EnuBox,
  type EnuPoint,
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

/**
 * How far from there grass is worked out, metres: a walk of ten minutes, in a
 * megabyte or two.
 */
const GRASS_BUILT_M = 700;

const boxRound = ({ x, y }: EnuPoint, reachM: number): EnuBox => ({
  minX: x - reachM,
  minY: y - reachM,
  maxX: x + reachM,
  maxY: y + reachM,
});

export function buildCityNear(job: CityNearJob): CityDetails {
  const { features, ground, grid, window, scheme, detail } = job;
  const { frame, groundHeightM } = ground;
  const painted = groundTintBox(window, frame);
  const { x, y } = grid?.centreEnu ?? { x: 0, y: 0 };
  return buildCityDetails(features, {
    frame,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
    box: {
      minX: Math.max(painted.minX, x - REACH_M),
      minY: Math.max(painted.minY, y - REACH_M),
      maxX: Math.min(painted.maxX, x + REACH_M),
      maxY: Math.min(painted.maxY, y + REACH_M),
    },
    colours: lookBuildOf(scheme).colours,
    roadLiftM: groundLift("roads"),
    laneLines: detail.laneLines,
    extras: detail.extras,
    ...(detail.grass === undefined
      ? {}
      : { grassBox: boxRound({ x, y }, GRASS_BUILT_M) }),
  });
}
