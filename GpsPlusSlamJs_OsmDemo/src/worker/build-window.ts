/**
 * The ground one build covers: a box around the user's map cell, which stays
 * while the user is in that cell.
 *
 * @see build-window.ts.md
 */

import { cellToLatLng } from "h3-js";
import { metresToDegrees, TERRAIN_EXTENT_M, type LatLng } from "osm-h3";

import type { Bounds } from "../fetch-extent.js";
import { cellUnder } from "./cell-order.js";

/**
 * Over-keeping of the box around the drawn ground. Without it the box ends
 * exactly where the ground plane does, and an area would be cut at the edge
 * the camera can see. It also covers the 34 m that the ground's own centre lies
 * beside the box's at most (`terrain-loads.ts`).
 */
const CLIP_SLACK = 1.05;

/**
 * The point the ground around `position` is centred on, and with it the box of
 * every build: the middle of the user's map cell.
 *
 * NOT THE USER. Both are in the key of every drawn cell, so a centre that went
 * with the user would build the whole city again for each walk of 100 m, with
 * the same picture. The user is at most 1.6 km from it, and the seven cells
 * reach 4.1 km from it at most.
 */
export function groundCentre(position: LatLng): LatLng {
  const [lat, lng] = cellToLatLng(cellUnder(position));
  return { lat, lng };
}

/** A box of `halfWidthM`, and a little more, around `centre`. */
export function clipBoxAround(centre: LatLng, halfWidthM: number): Bounds {
  const reach = halfWidthM * CLIP_SLACK;
  const { lat } = metresToDegrees(centre.lat, reach);
  // At the edge farthest from the equator, as `metresToDegrees` asks: a degree
  // of longitude is shortest there.
  const { lng } = metresToDegrees(Math.abs(centre.lat) + lat, reach);
  return {
    south: centre.lat - lat,
    north: centre.lat + lat,
    west: centre.lng - lng,
    east: centre.lng + lng,
  };
}

/** The box of a build, and what it holds. */
export interface BuildArea {
  /** The ground the areas are cut to. */
  readonly clip: Bounds;
  /**
   * Whether the user's cell and its six neighbours lie in it whole. They do on
   * ground that has its outer part. The near square alone ends inside them.
   */
  readonly holdsRing: boolean;
}

/** The area of a build at `position`, on ground measured to `groundReachM`. */
export function buildArea(position: LatLng, groundReachM: number): BuildArea {
  return {
    clip: clipBoxAround(groundCentre(position), groundReachM),
    holdsRing: groundReachM > TERRAIN_EXTENT_M,
  };
}
