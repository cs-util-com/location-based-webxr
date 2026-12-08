/**
 * App-level selectors for CombinedRootState.
 *
 * The plain property-read selectors return whatever reference the immutable
 * state holds (or a module-level empty constant), so they are reference-stable
 * by construction and need no memo. `createSelector` is used only where a
 * selector MAPS (`selectFrameTilesInWebXR`) and would otherwise allocate on
 * every call. Until 2026-09-04 all of them were wrapped, which read as a
 * memoization contract the wrappers did not add anything to (simplify loop).
 * - Consistent select* naming convention matching selectCachedKnownRefPoints
 * - Composition-ready building blocks for derived selectors
 *
 * Used by subscribeToSelector in store-subscribers.ts for change detection.
 */

import { createSelector } from '@reduxjs/toolkit';
import type { CombinedRootState } from './combined-root-state';
import type {
  ArImageCapture,
  GpsPoint,
  LatLong,
  Matrix4,
  Quaternion,
  Vector3,
} from 'gps-plus-slam-js';
import {
  getCorrectedOdometryPositions,
  nueToWebXR,
  nueQuaternionToWebXR,
} from 'gps-plus-slam-js';
import { createLogger } from '../utils/logger';

const log = createLogger('AppSelectors');

// ---------------------------------------------------------------------------
// Stable fallback constants — must be module-level to maintain referential
// stability across calls (same contract as the library's selectors.ts).
// ---------------------------------------------------------------------------

const EMPTY_GPS_POSITIONS: readonly GpsPoint[] = [];
const EMPTY_ODOM_POSITIONS: readonly Vector3[] = [];
const EMPTY_ODOM_ROTATIONS: readonly Quaternion[] = [];
const EMPTY_FRAME_TILES: readonly ArImageCapture[] = [];

/**
 * Minimal root these selectors read (quality-review G-2). Typed as a Pick of
 * the `gpsData` slice ONLY, so ANY consumer store that mounts the library's
 * gpsData reducer is structurally assignable — the former full
 * `CombinedRootState` parameter forced `as unknown as` casts (MinimalExample),
 * a `sel()` helper (AnchorStarter), or a re-declared root type (RecorderApp)
 * in every consumer, and a renamed slice would have compiled and failed at
 * runtime.
 */
type RootWithGpsData = Pick<CombinedRootState, 'gpsData'>;

// ---------------------------------------------------------------------------
// Property-read selectors (reference-stable without a memo)
// ---------------------------------------------------------------------------

/** Alignment matrix (4×4), or null if not yet computed. */
export const selectAlignmentMatrix = (state: RootWithGpsData): Matrix4 | null =>
  state.gpsData?.gpsEvents?.alignmentMatrix ?? null;

/** Recorded GPS positions with metadata. */
export const selectGpsPositions = (
  state: RootWithGpsData
): readonly GpsPoint[] =>
  state.gpsData?.gpsEvents?.gpsPositions ?? EMPTY_GPS_POSITIONS;

/** Whether the fallback below has been logged (once per session). */
let correctionFailureLogged = false;

/**
 * Recorded odometry positions (AR-local space), as the alignment solve
 * reads them: the library's revisit-corrected odometry
 * (`getCorrectedOdometryPositions`), in the current raw frame, which is the
 * stored array itself while the revisit alignment switch is off or no
 * correction applies. The stored array when the library cannot answer
 * (licence not activated), logged once as a warning.
 */
export const selectOdometryPositions = (
  state: RootWithGpsData
): readonly Vector3[] => {
  const raw = state.gpsData?.gpsEvents?.odometryPositions;
  if (raw === undefined) return EMPTY_ODOM_POSITIONS;
  try {
    return getCorrectedOdometryPositions(
      state as Parameters<typeof getCorrectedOdometryPositions>[0]
    );
  } catch (err) {
    if (!correctionFailureLogged) {
      correctionFailureLogged = true;
      log.warn('Odometry read uncorrected, the library threw:', err);
    }
    return raw;
  }
};

/**
 * The recorded odometry positions as stored, without the revisit
 * correction: the frame of `selectOdometryRotations`, for a consumer that
 * pairs a position with its rotation or pins it once where it is added.
 */
export const selectRawOdometryPositions = (
  state: RootWithGpsData
): readonly Vector3[] =>
  state.gpsData?.gpsEvents?.odometryPositions ?? EMPTY_ODOM_POSITIONS;

/** Recorded odometry rotations (AR-local space). */
export const selectOdometryRotations = (
  state: RootWithGpsData
): readonly Quaternion[] =>
  state.gpsData?.gpsEvents?.odometryRotations ?? EMPTY_ODOM_ROTATIONS;

/** GPS zero reference (origin for coordinate conversion), or null. */
export const selectZeroReference = (state: RootWithGpsData): LatLong | null =>
  state.gpsData?.zero ?? null;

/** User-defined reference points for ground truth validation. */
// `selectReferencePoints` was removed: the recorder now owns the flat
// `refPoints` slice as the single source of truth.

/**
 * Captured AR image frames in WebXR coordinate space.
 *
 * Reads `state.gpsData.odometryPath.points` (which the library reducer
 * stores in NUE convention — see `gpsDataSlice.ts` `add2dImage`) and
 * converts each entry back to WebXR so the live AR scene visualizer can
 * apply the pose directly. This is the source of truth for the
 * frame-tile visualizer; the legacy `framesInScene` slice is a dead
 * mirror scheduled for removal (Step 5 of the 2026-05-27
 * slice-collapse plan).
 *
 * Memoized via createSelector keyed on `odometryPath.points` (NOT the whole
 * `gpsData`). The library reducer uses Immer, so unrelated updates (GPS
 * observations, VIO offsets) produce a new `gpsData` reference while
 * `odometryPath.points` keeps its reference via structural sharing. Keying on
 * the points array therefore preserves referential stability of the output
 * across those dispatches — subscribers like `wireFrameTileSubscribers` only
 * re-run when frames actually change.
 */
const selectOdometryPathPoints = (state: RootWithGpsData) =>
  state.gpsData?.odometryPath?.points;

/**
 * The `ArImageCapture` fields the projection below consciously handles:
 * `position`/`rotation` are coordinate-converted (NUE → WebXR), the rest pass
 * through unchanged. Kept as an explicit union so the guard underneath can
 * compare it against the live `keyof ArImageCapture`.
 */
type ProjectedFrameTileKey =
  | 'imageFile'
  | 'position'
  | 'rotation'
  | 'screenRotation'
  | 'capturedAt'
  | 'width'
  | 'height';

/**
 * Compile-time guard (field-drop audit F4): if `ArImageCapture` (a library
 * type) gains a field, `keyof ArImageCapture` stops being assignable to
 * `ProjectedFrameTileKey` and this line fails to compile — forcing a conscious
 * decision in `selectFrameTilesInWebXR` (convert it, or extend the union to
 * pass it through) instead of silently dropping a new per-frame field from the
 * frame-tile visualizer. This is the single gateway between persisted frame
 * records and the AR-space visualizers.
 */
type AssertFrameTileProjectionExhaustive =
  keyof ArImageCapture extends ProjectedFrameTileKey ? true : never;
const _frameTileProjectionIsExhaustive: AssertFrameTileProjectionExhaustive = true;

export const selectFrameTilesInWebXR = createSelector(
  [selectOdometryPathPoints],
  (points): readonly ArImageCapture[] => {
    if (!points || points.length === 0) return EMPTY_FRAME_TILES;
    return points.map((p): ArImageCapture => ({
      imageFile: p.imageFile,
      position: nueToWebXR(p.position),
      rotation: nueQuaternionToWebXR(p.rotation),
      screenRotation: p.screenRotation,
      // OMITTED, not set to `undefined`, when absent: `ArImageCapture` marks
      // these optional for legacy recordings, and under
      // exactOptionalPropertyTypes "absent" and "present but undefined" are
      // different types. Omitting also matches what a JSON round-trip produces.
      ...(p.capturedAt === undefined ? {} : { capturedAt: p.capturedAt }),
      // Pose-invariant pixel dimensions pass straight through (no coordinate
      // conversion) so the frame-tile visualizer can size tiles to the true
      // image aspect ratio.
      ...(p.width === undefined ? {} : { width: p.width }),
      ...(p.height === undefined ? {} : { height: p.height }),
    }));
  }
);
