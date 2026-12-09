/**
 * The GPS EXTENT of a session so far: the largest horizontal distance
 * between two of its device fixes, kept up to date as the store's GPS list
 * grows. Given the odometry of the same fixes, it is bounded by how far the
 * device itself moved: the smaller of that and the odometry extent.
 *
 * WHY IT EXISTS. An alignment's yaw is unobservable until the GPS fixes it
 * rests on span a baseline, and its fix COUNT says nothing about that: a
 * phone standing still for a minute has sixty fixes and a yaw that is GPS
 * noise. The extent is the number that does say it. The QR mint reads it
 * twice: as the maturity floor of the alignment a code is composed through
 * (`qr-mint-alignment-tracker.ts`) and as the uncertain-heading marker of a
 * minted level (`qr-mint-level.ts`). Measured on the start-at-code sweep
 * (`ar/qr/qr-anchor-mint.start-at-code.test.ts`, `extent`): heading 41
 * degrees p50 below 5 m of extent, 7.3 at 5-10 m, 3.5 at 10-15 m.
 *
 * WHY THE ODOMETRY BOUNDS IT. One far-off fix inflates the GPS extent on
 * its own: a cold-start fix is often 20 m off at 30 m reported accuracy, so
 * the GPS fixes can span 40 m while the device has moved under 10 m, and an
 * alignment counted mature then freezes anchors at the cold-start error.
 * The yaw needs both a GPS baseline and the device to have walked it, so
 * the bound is the smaller of the two extents. The extent, not the path
 * length: pacing back and forth grows a path without a baseline.
 *
 * Noise is included on purpose (the measurement bins by it): at 5 m GPS
 * accuracy a phone standing still already spans 3-5 m.
 */

import { GPS_POINT_SOURCE_DEVICE, gpsPointSourceOf } from 'gps-plus-slam-js';
import {
  selectGpsPositions,
  selectRawOdometryPositions,
} from './app-selectors';
import {
  selectOdometryFrameMoves,
  type RootWithOdometryFrame,
} from './odometry-frame-slice';

/** The store state `updateFromState` reads. */
type GpsExtentState = Parameters<typeof selectGpsPositions>[0] &
  RootWithOdometryFrame;

/** The fields of a store `GpsPoint` the extent reads. */
export interface GpsExtentPoint {
  readonly id: string;
  readonly timestamp: number;
  /** NUE metres from the session zero (x north, y up, z east). */
  readonly coordinates: readonly [number, number, number];
  readonly source?: string;
}

/** An odometry position, NUE metres in the odometry frame (x north, z east). */
type GpsExtentOdometry = ArrayLike<number>;

export interface GpsExtentTracker {
  /**
   * The extent (m) of `points`, folding only the fixes added since the last
   * call. With `odometry` (the store's stored odometry positions,
   * index-parallel to `points`), the smaller of that and the extent of the
   * same device fixes' odometry. A list that is shorter than the last one,
   * or starts with another fix, is a new list (a store swap or a tracking
   * restart) and is folded from scratch. Pass `odometry` on every call of
   * one tracker or on none: a fix folded without it never gets its odometry
   * folded later.
   *
   * `odometryFrame` is the store's frame-move count
   * (`selectOdometryFrameMoves`). The stored odometry is not moved when
   * the frame moves, so a distance across a move is no walk: on a change
   * the odometry extent starts over for the new frame, and the result
   * keeps the largest extent within one frame.
   */
  update(
    points: readonly GpsExtentPoint[],
    odometry?: readonly GpsExtentOdometry[],
    odometryFrame?: number
  ): number;
  /**
   * `update` with the store's device fixes, their raw stored odometry and
   * the frame-move count: the maturity extent every app reads. Raw, not
   * revisit-corrected: the fold is incremental, and a correction rewrites
   * past corrected poses, which a fold never revisits; the raw array only
   * grows within a frame.
   */
  updateFromState(state: GpsExtentState): number;
}

/** The horizontal (north, east) of a fix that counts, or `null`: device
 *  fixes only (a synthetic QR vote is a re-projection of an older code's
 *  anchor, not a place anybody walked, and an unrecognised stamp is never
 *  rounded to device), with finite coordinates. A fix without coordinates
 *  (external data: an older stored shape, a partial record) is skipped. */
function horizontalOf(p: GpsExtentPoint): [number, number] | null {
  if (gpsPointSourceOf(p) !== GPS_POINT_SOURCE_DEVICE) return null;
  const coordinates = p.coordinates as
    GpsExtentPoint['coordinates'] | undefined;
  return horizontalOfVector(coordinates);
}

/** The finite (north, east) of an NUE vector, or `null`. */
function horizontalOfVector(
  v: GpsExtentOdometry | undefined
): [number, number] | null {
  if (v === undefined || v === null || typeof v.length !== 'number') {
    return null;
  }
  const n = v[0];
  const e = v[2];
  return Number.isFinite(n) && Number.isFinite(e)
    ? [n as number, e as number]
    : null;
}

/** The largest distance between two of a growing set of points. */
function createSpan(): {
  add(ne: [number, number]): void;
  readonly value: number;
} {
  const seen: [number, number][] = [];
  let value = 0;
  return {
    add(ne) {
      for (const [sn, se] of seen) {
        const d = Math.hypot(ne[0] - sn, ne[1] - se);
        if (d > value) value = d;
      }
      seen.push(ne);
    },
    get value() {
      return value;
    },
  };
}

export function createGpsExtentTracker(): GpsExtentTracker {
  /** Device fixes folded so far, and their odometry. */
  let gps = createSpan();
  /** The odometry span of the current frame, and the largest one of the
   *  frames before it. */
  let odom = createSpan();
  let odomEarlierFrames = 0;
  let frame: number | undefined;
  let folded = 0;
  let first: { id: string; timestamp: number } | null = null;

  /** Is `points` the list folded so far, grown or not? */
  function sameList(points: readonly GpsExtentPoint[]): boolean {
    if (points.length < folded) return false;
    if (first === null) return true;
    const head = points[0];
    return head?.id === first.id && head.timestamp === first.timestamp;
  }

  function fold(p: GpsExtentPoint, o: GpsExtentOdometry | undefined): void {
    const ne = horizontalOf(p);
    if (ne === null) return;
    gps.add(ne);
    const one = horizontalOfVector(o);
    if (one !== null) odom.add(one);
  }

  function update(
    points: readonly GpsExtentPoint[],
    odometry?: readonly GpsExtentOdometry[],
    odometryFrame?: number
  ): number {
    if (!sameList(points)) {
      gps = createSpan();
      odom = createSpan();
      odomEarlierFrames = 0;
      folded = 0;
      first = null;
    }
    if (odometryFrame !== frame) {
      // The fixes folded from here on are in the new frame (fixes stored
      // before the move and not yet folded are counted with it: one call
      // per store change keeps that to none).
      if (frame !== undefined) {
        odomEarlierFrames = Math.max(odomEarlierFrames, odom.value);
        odom = createSpan();
      }
      frame = odometryFrame;
    }
    const head = points[0];
    if (first === null && head !== undefined) {
      first = { id: head.id, timestamp: head.timestamp };
    }
    for (let i = folded; i < points.length; i += 1) {
      const p = points[i];
      if (p !== undefined) fold(p, odometry?.[i]);
    }
    folded = points.length;
    return odometry === undefined
      ? gps.value
      : Math.min(gps.value, Math.max(odomEarlierFrames, odom.value));
  }

  return {
    update,
    updateFromState(state) {
      return update(
        selectGpsPositions(state),
        selectRawOdometryPositions(state),
        selectOdometryFrameMoves(state)
      );
    },
  };
}
