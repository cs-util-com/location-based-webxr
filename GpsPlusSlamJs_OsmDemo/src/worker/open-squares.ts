/**
 * The pedestrian squares one map cell cannot place alone, and the roads that
 * decide how they lie.
 *
 * A square lies under the roads that cross it, so its height hangs on them.
 * A cell's data holds every road that enters the cell's box and may lack one
 * beyond it. A square that reaches out of the box is therefore built from the
 * data of all held cells (`city-builder.ts`), or it buries a path that only a
 * neighbour knows.
 *
 * @see open-squares.ts.md
 */

import {
  bboxesIntersect,
  boundsOf,
  isPedestrianArea,
  isRoad,
  metresToDegrees,
  positionsOf,
  roadWidthM,
  toGeometry,
  type OsmFeature,
} from "osm-h3";

import { tileBounds, type Bounds } from "../fetch-extent.js";

/**
 * How far from its centre line a road can still cover a square, metres: more
 * than half of the widest streets.
 */
const ROAD_REACH_M = 15;

function boxOf(feature: OsmFeature): Bounds | undefined {
  // A WAY WITHOUT the detour: every road of the city is asked.
  if (feature.type === "way") return boundsOf(feature.geometry);
  const result = toGeometry(feature);
  return result.ok === true
    ? boundsOf(positionsOf(result.geometry))
    : undefined;
}

/** `box` with `metres` added on every side. */
function widened(box: Bounds, metres: number): Bounds {
  const { lat, lng } = metresToDegrees(box.north, metres);
  return {
    south: box.south - lat,
    north: box.north + lat,
    west: box.west - lng,
    east: box.east + lng,
  };
}

/**
 * Whether the feature is a square and nothing else. One that is also drawn as
 * a building or a barrier stays whole in its cell.
 */
function isPlainSquare({ type, tags }: OsmFeature): boolean {
  return (
    type !== "node" &&
    isPedestrianArea(tags) &&
    tags["building"] === undefined &&
    tags["building:part"] === undefined &&
    tags["barrier"] === undefined
  );
}

/**
 * The squares among `features`, the data of `cell`, that a road outside that
 * data can cross.
 */
export function openSquares(
  cell: string,
  features: Iterable<OsmFeature>,
): OsmFeature[] {
  const known = tileBounds(cell);
  return [...features].filter((feature) => {
    if (!isPlainSquare(feature)) return false;
    const box = boxOf(feature);
    if (box === undefined) return false;
    const reach = widened(box, ROAD_REACH_M);
    return (
      reach.south < known.south ||
      reach.north > known.north ||
      reach.west < known.west ||
      reach.east > known.east
    );
  });
}

/** The roads among `features` that may cover a point of `squares`. */
export function roadsOver(
  squares: readonly OsmFeature[],
  features: Iterable<OsmFeature>,
): OsmFeature[] {
  const boxes = squares.flatMap((square) => boxOf(square) ?? []);
  return [...features].filter((feature) => {
    if (!isRoad(feature)) return false;
    const box = boxOf(feature);
    if (box === undefined) return false;
    // ITS WHOLE WIDTH: twice the half width, as far as a sharp turn's corner
    // reaches.
    const reach = widened(box, roadWidthM(feature.tags));
    return boxes.some((square) => bboxesIntersect(square, reach));
  });
}
