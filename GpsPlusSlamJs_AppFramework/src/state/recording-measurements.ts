/**
 * The measured lines and areas of a recording as plain data, for a page that
 * shows a recording without the recorder's store.
 *
 * @see recording-measurements.ts.md
 */
import { combineReducers, type UnknownAction } from '@reduxjs/toolkit';
import { nueToWebXR, type Vector3 } from 'gps-plus-slam-js';
import { isRecord } from '../utils/json-guards';
import { arSpaceCorrectionReducer } from './ar-space-correction-slice';
import { measurementsReducer } from './measurements-slice';
import {
  selectMeasurementsView,
  type MeasurementView,
} from './measurements-view';

export interface RecordedPoint {
  readonly id: string;
  /** Metres, in the `frame` of the {@link RecordedMeasurements}. */
  readonly position: Vector3;
  /** The expected error the worst way; about 95 % of points are closer. */
  readonly errorM: number;
  readonly isWeak: boolean;
}

export interface RecordedSegment {
  readonly fromId: string;
  readonly toId: string;
  readonly lengthM: number;
  /** About 95 % of lengths are less wrong. */
  readonly errorM: number;
  /** Only there when true: the tracking moved its frame between the two
   *  points, so the length may be wrong by far more than `errorM`. */
  readonly isUncertain?: true;
}

export interface RecordedMeasurement {
  readonly id: string;
  /** An area: the last point is joined with the first. */
  readonly isClosed: boolean;
  /** At least one. */
  readonly points: readonly RecordedPoint[];
  readonly segments: readonly RecordedSegment[];
  /** The size an area is named by: from above when it is about level, else
   *  that of its surface. Missing for a line and where it means nothing. */
  readonly areaM2?: number;
}

/** `odometry-nue`: the tracking's own origin and heading (not real north),
 *  with the axes in the order north, up, east.
 *  `webxr`: x right, y up, z backwards, as poses are recorded. */
export type MeasurementFrame = 'odometry-nue' | 'webxr';

export interface RecordedMeasurements<
  Frame extends MeasurementFrame = 'odometry-nue',
> {
  readonly frame: Frame;
  readonly measurements: readonly RecordedMeasurement[];
}

/** All that decides where the points are. */
const reduce = combineReducers({
  measurements: measurementsReducer,
  arSpaceCorrection: arSpaceCorrectionReducer,
});

/**
 * What was measured in a recording, as it was when it ended. Never throws:
 * an action that cannot be read is passed over, and a recording without
 * measurements gives an empty list.
 *
 * @param actions all of the recording, in recorded order, untrusted
 */
export function measurementsOfRecording(
  actions: readonly { readonly type: string; readonly payload?: unknown }[]
): RecordedMeasurements {
  const end = actions
    .filter(isAction)
    .reduce(reduce, reduce(undefined, { type: '' }));
  return {
    frame: 'odometry-nue',
    measurements: selectMeasurementsView(end)
      .measurements.filter(hasPlaces)
      .map(plainOf),
  };
}

/**
 * The same measurements where a recording's photos are: in raw WebXR, the
 * frame of the recorded camera poses, of the photo positions calculated from
 * them and of a splat trained on either. Right for photos taken after the last
 * relocalization; one from before it was recorded in a frame of its own.
 */
export const measurementsInPhotoFrame = ({
  measurements,
}: RecordedMeasurements): RecordedMeasurements<'webxr'> => ({
  frame: 'webxr',
  measurements: measurements.map((m) => ({
    ...m,
    points: m.points.map((p) => ({ ...p, position: nueToWebXR(p.position) })),
  })),
});

/** No walk gets this far from its start: only a damaged relocalization takes
 *  a point there, or to no number at all. */
const FARTHEST_M = 1e6;

const hasPlaces = ({ points }: MeasurementView): boolean =>
  points.length > 0 &&
  points.every((p) => p.position.every((v) => Math.abs(v) < FARTHEST_M));

const isAction = (value: unknown): value is UnknownAction =>
  isRecord(value) && typeof value.type === 'string';

function plainOf({
  id,
  isClosed,
  points,
  segments,
  area,
}: MeasurementView): RecordedMeasurement {
  return {
    id,
    isClosed,
    points: points.map(({ id: pointId, position, errorM, isWeak }) => ({
      id: pointId,
      position,
      errorM,
      isWeak,
    })),
    segments: segments.map(
      ({ fromId, toId, lengthM, errorM, isUncertain }) => ({
        fromId,
        toId,
        lengthM,
        errorM,
        ...(isUncertain && { isUncertain }),
      })
    ),
    ...(area &&
      !area.crosses && {
        areaM2: area.headline === 'level' ? area.levelM2 : area.planeM2,
      }),
  };
}
