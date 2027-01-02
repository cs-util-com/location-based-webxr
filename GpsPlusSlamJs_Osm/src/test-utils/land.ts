/**
 * A small piece of land for tests of the natural ground: ways given in metres
 * around an origin, and the raster painted from them with its detail.
 */
import { enuFrameAt } from "../mesh/enu.js";
import { naturalGroundDetail } from "../mesh/ground-detail.js";
import {
  buildGroundTint,
  DEFAULT_FIELD_BOUNDARY_RGB,
  DEFAULT_FIELD_TONES_RGB,
  DEFAULT_GROUND_RGB,
  DEFAULT_LAND_USE_RGB,
  DEFAULT_MEADOW_TONES_RGB,
  type BuildGroundTintOptions,
  type GroundTint,
} from "../mesh/ground-tint.js";
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";

type Metres = readonly [east: number, north: number];

const frame = enuFrameAt({ lat: 47, lng: 8 });
const latLng = ([x, y]: Metres) => frame.toLatLng({ x, y, z: 0 });

export const landWay = (
  id: number,
  tags: OsmTags,
  points: readonly Metres[],
): OsmFeature => ({ type: "way", id, tags, geometry: points.map(latLng) });

/** A closed box: west, south, east, north. */
export const landBox = (
  id: number,
  tags: OsmTags,
  [w, s, e, n]: readonly [number, number, number, number],
): OsmFeature =>
  landWay(id, tags, [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ]);

/** The raster of 200 by 200 m around the origin, as the natural ground asks. */
export function paintLand(
  features: readonly OsmFeature[],
  over: Partial<BuildGroundTintOptions> = {},
): GroundTint {
  const { lat: south, lng: west } = latLng([-100, -100]);
  const { lat: north, lng: east } = latLng([100, 100]);
  const tint = buildGroundTint(features, {
    frame,
    window: { south, west, north, east },
    parcels: false,
    ground: DEFAULT_GROUND_RGB,
    landUse: DEFAULT_LAND_USE_RGB,
    fieldTones: DEFAULT_FIELD_TONES_RGB,
    meadowTones: DEFAULT_MEADOW_TONES_RGB,
    fieldBoundary: DEFAULT_FIELD_BOUNDARY_RGB,
    detail: naturalGroundDetail,
    ...over,
  });
  if (tint === undefined) throw new Error("the land painted nothing");
  return tint;
}

/** The place of the texel at these metres in `classes` and `detail`. */
export const landTexel = (tint: GroundTint, x: number, y: number): number =>
  Math.floor((y - tint.originY) / tint.texelM) * tint.width +
  Math.floor((x - tint.originX) / tint.texelM);
