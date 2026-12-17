/**
 * The ground one build covers: a box around the user, and how far the user
 * may walk before it moves.
 *
 * @see build-window.ts.md
 */

import { metresToDegrees, TERRAIN_EXTENT_M, type LatLng } from "osm-h3";

import type { Bounds } from "../fetch-extent.js";

/**
 * Over-keeping of the box around the drawn ground. Without it the box ends
 * exactly where the ground plane does, and an area would be cut at the edge
 * the camera can see.
 */
const CLIP_SLACK = 1.05;

/**
 * Degrees between the places a build window is centred on: 111 m of latitude.
 *
 * A BUCKET AND NOT THE POSITION, or every step would rebuild the whole city.
 * The user is then at most 79 m from the box's centre, which `CLIP_SLACK`
 * covers (120 m on the near ground, 278 m on the far one, whose centre may lie
 * 34 m from the user's).
 */
const POSITION_BUCKET_DEG = 0.001;

/** The centre of the bucket `position` lies in. */
export function buildCentre(position: LatLng): LatLng {
  const toBucket = (value: number): number =>
    Math.round(value / POSITION_BUCKET_DEG) * POSITION_BUCKET_DEG;
  return { lat: toBucket(position.lat), lng: toBucket(position.lng) };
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
    clip: clipBoxAround(buildCentre(position), groundReachM),
    holdsRing: groundReachM > TERRAIN_EXTENT_M,
  };
}
