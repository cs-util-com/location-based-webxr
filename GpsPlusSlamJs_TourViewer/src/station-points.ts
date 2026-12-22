/**
 * What an item keeps in its STATION's frame beside its own pose: a
 * picture's or a video's viewpoint, and the point a short text points to.
 * The format puts both there on purpose, so moving the item moves neither.
 * Three changes of place have to rewrite them all the same (pure):
 *
 * - The item gets another station frame while the world stays as it is (a
 *   change of station, or a settle that corrects the station under it):
 *   the numbers change, the spot does not (`withPointsInWorld`).
 * - The item's place is CORRECTED and the point was made from the
 *   uncorrected one: it gets the same rigid correction
 *   (`withPointsAlong`).
 * - The item is put at another station's centre: its old offset is dropped
 *   there, and with it theirs (`withPointsAtCentre`).
 *
 * @see station-points.ts.md
 */
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  composeTourFolderPose,
  decomposeTourFolderPose,
  IDENTITY_QUATERNION,
} from "gps-plus-slam-app-framework/ar/tour-folder-pose";
import {
  TOUR_ITEM_MAX_OFFSET_M,
  type TourLocalPose,
} from "gps-plus-slam-app-framework/ar/tour-items";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { TOUR_SHORT_TEXT_POINT_MAX_M } from "gps-plus-slam-app-framework/ar/tour-short-text";
import { localPoseOf } from "gps-plus-slam-app-framework/ar/tour-station-pose";

import { sameJson } from "./same-json.js";

type Offset = TourLocalPose["position"];

/** What an item may keep in its station's frame. */
interface StationPoints {
  readonly viewpoint?: TourLocalPose;
  readonly pointsTo?: Offset;
}

/** The points `item` has, as fields to put on another record of it. */
export function stationPointsOf(item: TourObject | TourBlock): StationPoints {
  return {
    ...("viewpoint" in item && item.viewpoint !== undefined
      ? { viewpoint: item.viewpoint }
      : {}),
    ...("pointsTo" in item && item.pointsTo !== undefined
      ? { pointsTo: item.pointsTo }
      : {}),
  };
}

/** Whether `object` keeps a point in its station's frame. */
export function hasStationPoints(object: TourObject): boolean {
  const { viewpoint, pointsTo } = stationPointsOf(object);
  return viewpoint !== undefined || pointsTo !== undefined;
}

/** `at` within `max` on each axis (a file past it is refused). */
function bounded([north, up, east]: Offset, max: number): Offset {
  const within = (v: number) => Math.min(max, Math.max(-max, v));
  return [within(north), within(up), within(east)];
}

/** `target` brought within `max` on each axis along the line to it from
 *  `from`, so an arrow at `from` still points the right way. */
function nearerAlong(from: Offset, target: Offset, max: number): Offset {
  let part = 1;
  for (const axis of [0, 1, 2] as const) {
    const way = target[axis] - from[axis];
    if (Math.abs(target[axis]) <= max || way === 0) continue;
    part = Math.min(part, (Math.sign(target[axis]) * max - from[axis]) / way);
  }
  if (part >= 1) return target;
  const at = (axis: 0 | 1 | 2) =>
    from[axis] + Math.max(0, part) * (target[axis] - from[axis]);
  return bounded([at(0), at(1), at(2)], max);
}

/** `object`, standing at `item` in its station's frame, with its points
 *  through `change`. */
function withPoints<T extends TourObject | TourBlock>(
  object: T,
  item: Pick<TourLocalPose, "position">,
  change: (pose: TourLocalPose) => TourLocalPose,
): T {
  const { viewpoint, pointsTo } = stationPointsOf(object);
  if (viewpoint !== undefined) {
    const { position, rotation } = change({
      position: [...viewpoint.position],
      rotation: [...viewpoint.rotation],
    });
    return {
      ...object,
      viewpoint: {
        ...viewpoint,
        position: bounded(position, TOUR_ITEM_MAX_OFFSET_M),
        rotation,
      },
    };
  }
  if (pointsTo !== undefined) {
    const { position } = change({
      position: [...pointsTo],
      rotation: IDENTITY_QUATERNION,
    });
    return {
      ...object,
      pointsTo: nearerAlong(
        item.position,
        position,
        TOUR_SHORT_TEXT_POINT_MAX_M,
      ),
    };
  }
  return object;
}

/**
 * `object` with its points where they are in the world, its station's frame
 * going from `from` to `to`: the same frame in another place, or another
 * station's. The object itself when the frame does not change.
 */
export function withPointsInWorld(
  object: TourObject,
  from: QrGeoPose,
  to: QrGeoPose,
): TourObject {
  if (!hasStationPoints(object) || sameJson(from, to)) return object;
  const pose = localPoseOf(from, to);
  return withPoints(object, localPoseOf(object.geo, to), (point) =>
    composeTourFolderPose({ pose }, point),
  );
}

/**
 * `object`, corrected from `was` to its `geo`, with its points corrected
 * rigidly with it: seen from the object they are where they were. The
 * station's frame is `station` before and after. The object itself when it
 * did not move.
 */
export function withPointsAlong(
  object: TourObject,
  was: QrGeoPose,
  station: QrGeoPose,
): TourObject {
  if (!hasStationPoints(object) || sameJson(was, object.geo)) return object;
  const before = localPoseOf(was, station);
  const after = localPoseOf(object.geo, station);
  return withPoints(object, after, (point) =>
    composeTourFolderPose(
      { pose: after },
      decomposeTourFolderPose({ pose: before }, point),
    ),
  );
}

/**
 * `block`, which stood at `was` in its station's frame and now stands at a
 * station's centre with its turn kept, with its points where they are seen
 * from it.
 */
export function withPointsAtCentre(block: TourBlock, was: Offset): TourBlock {
  return withPoints(block, block.pose, ({ position, rotation }) => ({
    position: [
      position[0] - was[0],
      position[1] - was[1],
      position[2] - was[2],
    ],
    rotation,
  }));
}
