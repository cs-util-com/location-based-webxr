/**
 * Everything that is shown of the measurements, worked out from the stored
 * rays: where the points are, lengths, areas and how far they can be trusted.
 *
 * Places are in the odometry frame of the AR world group (NUE, metres, y up)
 * as it is NOW: a point from before a relocalization is carried over by the
 * store's own correction, so the marks in the room and the numbers agree.
 *
 * @see measurements-view.ts.md
 */
import { createSelector } from '@reduxjs/toolkit';
import {
  composeRigid,
  epochAt,
} from 'gps-plus-slam-app-framework/ar/ar-space-correction';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  selectArSpaceObservations,
  selectCorrectionTrack,
  type ArSpaceCorrectionState,
} from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import {
  errorAlongM,
  measurePoint,
  type MeasuredPoint,
  type PointQuality,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import {
  heightDifferenceM,
  levelDistanceM,
  neighbourPairs,
  outlineArea,
  outlineCrossesItself,
  type OutlineArea,
} from 'gps-plus-slam-app-framework/utils/measured-shape';
import { distance } from 'gps-plus-slam-app-framework/utils/spacing';
import { addScaled, dot, sub } from 'gps-plus-slam-app-framework/utils/vector3';
import { MAX_RAYS } from '../measuring/point-end';
import {
  selectMeasurements,
  type MeasuredPointRays,
  type MeasuredRay,
  type Measurement,
  type MeasurementsState,
  type OpenPoint,
} from './measurements-slice';

export interface PointView {
  readonly id: string;
  readonly position: Vector3;
  /** The expected error the worst way; about 95 % of points are closer. */
  readonly errorM: number;
  readonly isWeak: boolean;
  /** The tracking frame of its rays. */
  readonly frame: number;
  /** It is being measured again; this is its old place. */
  readonly isRetaken: boolean;
}

export interface SegmentView {
  readonly fromId: string;
  readonly toId: string;
  readonly from: Vector3;
  readonly to: Vector3;
  readonly lengthM: number;
  readonly levelM: number;
  /** Positive when it goes up. */
  readonly heightM: number;
  /** About 95 % of lengths are less wrong: that of both points along the
   *  line between them. Drift over a long way is not in it. */
  readonly errorM: number;
  /** The tracking moved its frame between the two points. */
  readonly isUncertain: boolean;
}

export interface MeasurementView {
  readonly id: string;
  readonly isActive: boolean;
  readonly isClosed: boolean;
  readonly points: readonly PointView[];
  readonly segments: readonly SegmentView[];
  readonly totalM: number;
  /** Null for a line. */
  readonly area: OutlineArea | null;
  readonly isUncertain: boolean;
}

export interface OpenPointView {
  readonly id: string;
  readonly measurementId: string;
  readonly isRetake: boolean;
  /** Raw WebXR, all in the current tracking frame. */
  readonly rays: readonly MeasuredRay[];
  /** Its `point` is raw WebXR as well. */
  readonly quality: PointQuality;
}

export interface MeasurementsView {
  readonly measurements: readonly MeasurementView[];
  /** The line that new points go to. */
  readonly active: MeasurementView | null;
  readonly open: OpenPointView | null;
  readonly canAddRay: boolean;
  readonly canUndo: boolean;
  /** Why the active line cannot become an area, or null when it can. */
  readonly closeProblem: 'few-points' | 'open-point' | 'crosses' | null;
}

const qualities = new WeakMap<readonly MeasuredRay[], PointQuality>();

/** `measurePoint`, once per list of rays: the lists never change. */
function qualityOf(rays: readonly MeasuredRay[]): PointQuality {
  const known = qualities.get(rays);
  if (known) return known;
  const quality = measurePoint(rays);
  qualities.set(rays, quality);
  return quality;
}

/** Where a place of an earlier moment is in the frame of now. */
type CarryOver = (place: Vector3, capturedAt: number) => Vector3;

const selectCarryOver = createSelector(
  [selectArSpaceObservations, selectCorrectionTrack],
  (observations, track): CarryOver => {
    const times = observations.map((o) => o.t);
    return (position, capturedAt) => {
      const correction = track[epochAt(times, capturedAt)];
      return correction && times.length > 0
        ? composeRigid(correction, { position, rotation: [0, 0, 0, 1] })
            .position
        : position;
    };
  }
);

export const selectMeasurementsView: (state: {
  readonly measurements: MeasurementsState;
  readonly arSpaceCorrection?: ArSpaceCorrectionState;
}) => MeasurementsView = createSelector(
  [selectMeasurements, selectCarryOver],
  (state, carryOver): MeasurementsView => {
    const measurements = state.measurements.map((m) =>
      viewOfOne(m, state, carryOver)
    );
    const active = measurements.find((m) => m.isActive) ?? null;
    return {
      measurements,
      active,
      open: state.open && openView(state.open),
      canAddRay: (state.open?.rays.length ?? 0) < MAX_RAYS,
      canUndo: state.past.length > 0,
      closeProblem: closeProblemOf(active, state.open !== null),
    };
  }
);

const openView = (open: OpenPoint): OpenPointView => ({
  id: open.id,
  measurementId: open.measurementId,
  isRetake: open.isRetake,
  rays: open.rays,
  quality: qualityOf(open.rays),
});

function closeProblemOf(
  active: MeasurementView | null,
  isOpen: boolean
): MeasurementsView['closeProblem'] {
  if (!active || active.points.length < 3) return 'few-points';
  if (isOpen) return 'open-point';
  return outlineCrossesItself(active.points.map((p) => p.position))
    ? 'crosses'
    : null;
}

function viewOfOne(
  { id, points: stored, isClosed }: Measurement,
  { activeId, open }: MeasurementsState,
  carryOver: CarryOver
): MeasurementView {
  const placed = stored.flatMap((p) =>
    placePoint(p, open?.isRetake === true && open.id === p.id, carryOver)
  );
  const points = placed.map((p) => p.view);
  const segments = neighbourPairs(placed, isClosed).map(segmentView);
  return {
    id,
    isActive: id === activeId,
    isClosed,
    points,
    segments,
    totalM: segments.reduce((sum, s) => sum + s.lengthM, 0),
    area: isClosed ? outlineArea(points.map((p) => p.position)) : null,
    isUncertain: points.some((p) => p.frame !== points[0]?.frame),
  };
}

interface PlacedPoint {
  readonly view: PointView;
  /** Its expected error in one direction of the frame of now. */
  readonly errorAlongM: (direction: Vector3) => number;
}

/** A list, because rays without a meeting point (an edited recording) make
 *  no point. */
function placePoint(
  { id, rays }: MeasuredPointRays,
  isRetaken: boolean,
  carryOver: CarryOver
): PlacedPoint[] {
  const quality = qualityOf(rays);
  const last = rays.at(-1);
  if (quality.state === 'none' || !last) return [];
  const toNow = (place: Vector3): Vector3 =>
    carryOver(webxrToNUE(place), last.capturedAt);
  return [
    {
      view: {
        id,
        position: toNow(quality.point),
        errorM: quality.errorM,
        isWeak: quality.state !== 'good',
        frame: last.frame,
        isRetaken,
      },
      errorAlongM: errorAlongIn(quality, toNow),
    },
  ];
}

const RAW_AXES: readonly [Vector3, Vector3, Vector3] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** The error in a direction of the frame of now, while the point knows it in
 *  that of its rays. `toNow` only turns and moves, so where it takes the raw
 *  axes says how to turn a direction back. */
function errorAlongIn(
  quality: MeasuredPoint,
  toNow: (place: Vector3) => Vector3
): PlacedPoint['errorAlongM'] {
  const { point } = quality;
  const start = toNow(point);
  const [x, y, z] = RAW_AXES.map((axis) =>
    sub(toNow(addScaled(point, axis)), start)
  ) as [Vector3, Vector3, Vector3];
  return (d) => errorAlongM(quality, [dot(x, d), dot(y, d), dot(z, d)]);
}

const segmentView = ([one, other]: readonly [
  PlacedPoint,
  PlacedPoint,
]): SegmentView => {
  const [a, b] = [one.view, other.view];
  const along = sub(b.position, a.position);
  return {
    fromId: a.id,
    toId: b.id,
    from: a.position,
    to: b.position,
    lengthM: distance(a.position, b.position),
    levelM: levelDistanceM(a.position, b.position),
    heightM: heightDifferenceM(a.position, b.position),
    // The two points miss independently of each other.
    errorM: Math.hypot(one.errorAlongM(along), other.errorAlongM(along)),
    isUncertain: a.frame !== b.frame,
  };
};
