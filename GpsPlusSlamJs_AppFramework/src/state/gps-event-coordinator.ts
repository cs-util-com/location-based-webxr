/**
 * Recording Coordinator
 *
 * Wires together GPS events, AR poses, and the Redux store.
 *
 * ARCHITECTURE NOTE: See docs/architecture-ar-gps-pose-separation.md
 * and docs/issue-library-integration.md
 *
 * This module implements the CRITICAL data flow:
 * 1. GPS arrives (async event)
 * 2. Read current AR pose from WebXR
 * 3. Build a proper GpsPoint with coordinates relative to zero
 * 4. Dispatch library's recordGpsEvent action
 *
 * The coordinator ensures that AR and GPS data are always paired
 * and formatted correctly for the library's alignment algorithm.
 */

import type { ReducersMapObject } from '@reduxjs/toolkit';
import type { SlamAppStore } from './create-slam-app-store';
import type {
  LatLong,
  RecordGpsEventPayload,
  RawAbsoluteOrientation,
} from 'gps-plus-slam-js';
import { recordGpsEvent, setZeroPos } from 'gps-plus-slam-js';
import type { GpsPosition, RawDeviceOrientation } from '../sensors/gps';
import {
  getLastDeviceOrientation,
  resetDeviceOrientationCache,
} from '../sensors/device-orientation-cache';
import {
  ensureAbsoluteOrientationWatch,
  getLatestAbsoluteOrientation,
  type AbsoluteOrientationReading,
  type AbsoluteOrientationStatus,
} from '../sensors/absolute-orientation';
import { createLogger } from '../utils/logger';

const log = createLogger('RecordingCoordinator');
import type { ARPose } from '../types/ar-types';
import { extractOdomPosition, extractOdomRotation } from '../types/ar-types';
import type { RawGpsPoint } from 'gps-plus-slam-js';
import { getZeroReference, getOdometryPositions } from 'gps-plus-slam-js';

/** Counter for generating unique GPS point IDs */
let gpsEventCounter = 0;

/**
 * Configuration for the recording coordinator
 */
export interface RecordingCoordinatorConfig {
  /** Redux store to dispatch actions to */
  store: SlamAppStore<ReducersMapObject>;
  /** Function to get current AR pose (from WebXR module) */
  getArPose: () => ARPose | null;
  /**
   * Where the built fix goes, instead of
   * `store.dispatch(recordGpsEvent(payload))` (the default). Called once per
   * recorded fix, after the session zero is set, with the payload exactly as
   * the default would dispatch it. For an app that sends other observations
   * WITH the fix in one solve: the Tour Viewer's code keep-alive dispatches the
   * fix and its ring as one `recordGpsEventBatch`. The router owns the
   * dispatch: it must record the fix (alone or in a batch), or the fix is lost.
   */
  recordFix?: (payload: RecordGpsEventPayload) => void;
  /**
   * The compass cold start. `'auto'` (the default) starts the
   * `AbsoluteOrientationSensor` watch at the first fix that arrives while
   * recording, so every fix after it carries `rawAbsoluteOrientation` and the
   * core's cold-start yaw override can act. It never restarts a watch the app
   * started itself, and it is a reported no-op wherever the sensor does not
   * exist (iOS, Safari, Firefox, desktop, headless). `'off'` never starts it; a
   * watch the app starts itself still feeds the fixes.
   */
  absoluteOrientation?: 'auto' | 'off';
  /**
   * Status of the watch the `'auto'` default started (`active`,
   * `unavailable`, `error`). Not called for a watch the app started itself;
   * that start reports to its own callback. Defaults to a log line.
   */
  onAbsoluteOrientationStatus?: (status: AbsoluteOrientationStatus) => void;
}

// Device-orientation cache moved to `sensors/device-orientation-cache.ts`
// (quality-review G-8 — it is a sensor concern; ar/webxr-session consumed it
// through this state module, an ar→state inversion). Re-exported so the
// published API is unchanged.
export {
  updateDeviceOrientation,
  getLastDeviceOrientation,
} from '../sensors/device-orientation-cache';

// eulerToQuaternion imported from library; re-export for backward compatibility
export { eulerToQuaternion } from 'gps-plus-slam-js';

/**
 * Clear cached state (for testing or session reset)
 */
export function resetCoordinatorState(): void {
  resetDeviceOrientationCache();
  gpsEventCounter = 0;
}

// Pure ARPose accessors moved next to the type (`types/ar-types.ts`,
// quality-review G-8). Re-exported so the published API is unchanged.
export { extractOdomPosition, extractOdomRotation } from '../types/ar-types';

/**
 * Build a RawGpsPoint from GPS position data.
 * Returns only raw sensor fields — no derived fields (coordinates, weight,
 * zeroRef). Derived fields are computed by the library reducer when the
 * action is dispatched (raw-storage pattern).
 *
 * @param gpsPosition - GPS position from Geolocation API
 * @param deviceOrientation - Accepted for signature stability; no longer
 *   read (the legacy `compassAbsolute` field it fed is no longer recorded)
 * @returns RawGpsPoint ready for the action payload
 */
export function buildRawGpsPoint(
  gpsPosition: GpsPosition,
  deviceOrientation: RawDeviceOrientation | null
): RawGpsPoint {
  // `deviceOrientation` is still accepted (and consumed by the live
  // odometry-restart snapshot path elsewhere) but the legacy
  // `compassAbsolute` field is no longer populated — it was dead data on
  // recorded GPS events.
  void deviceOrientation;
  return {
    id: `gps-${++gpsEventCounter}`,
    latitude: gpsPosition.lat,
    longitude: gpsPosition.lon,
    // OMITTED, not set to `undefined`, when the fix lacked the field.
    // `RawGpsPoint` marks these optional, and under exactOptionalPropertyTypes
    // an absent key and a present `undefined` are different types - only the
    // former survives a JSON round-trip into a recording.
    ...(gpsPosition.altitude == null ? {} : { altitude: gpsPosition.altitude }),
    latLongAccuracy: gpsPosition.accuracy,
    ...(gpsPosition.altitudeAccuracy == null
      ? {}
      : { altitudeAccuracy: gpsPosition.altitudeAccuracy }),
    ...(gpsPosition.heading == null ? {} : { heading: gpsPosition.heading }),
    ...(gpsPosition.speed == null ? {} : { speed: gpsPosition.speed }),
    timestamp: gpsPosition.timestamp,
  };
}

/**
 * Map a capture-module {@link AbsoluteOrientationReading} to the library's
 * {@link RawAbsoluteOrientation} payload shape (the only difference is the
 * timestamp field name: capture `timestamp` → payload `sampleTimestamp`).
 * Returns `undefined` when the sensor produced no reading (most non-Chrome).
 */
export function toRawAbsoluteOrientation(
  reading: AbsoluteOrientationReading | null
): RawAbsoluteOrientation | undefined {
  if (!reading) return undefined;
  return {
    quaternion: reading.quaternion,
    referenceFrame: reading.referenceFrame,
    screenAngleDeg: reading.screenAngleDeg,
    sampleTimestamp: reading.timestamp,
  };
}

/**
 * Build a RecordGpsEventPayload from GPS position and AR pose.
 * This is a pure function for testability.
 *
 * Stores only raw sensor data in the payload. The library reducer
 * computes derived fields (coordinates, weight) when the action is
 * processed (raw-storage pattern).
 *
 * @param gpsPosition - GPS position from Geolocation API
 * @param arPose - AR pose from WebXR
 * @param deviceOrientation - Optional device orientation from sensors
 * @param absoluteOrientation - Optional AbsoluteOrientationSensor reading
 * @returns RecordGpsEventPayload ready for dispatch
 */
export function buildRecordGpsEventPayload(
  gpsPosition: GpsPosition,
  arPose: ARPose,
  deviceOrientation: RawDeviceOrientation | null,
  absoluteOrientation: AbsoluteOrientationReading | null = null
): RecordGpsEventPayload {
  // The legacy `rawDeviceOrientation` field is no longer populated on
  // recorded GPS events — it was dead data (the library derived
  // `deviceRotation`/`compassAbsolute` from it but nothing consumed them).
  // The live odometry-restart orientation snapshot reads the cached
  // orientation via getLastDeviceOrientation instead.
  const rawAbsoluteOrientation = toRawAbsoluteOrientation(absoluteOrientation);
  const odomCapturedAt = arPose.capturedAt;
  return {
    odomPosition: extractOdomPosition(arPose),
    odomRotation: extractOdomRotation(arPose),
    rawGpsPoint: buildRawGpsPoint(gpsPosition, deviceOrientation),
    // The frame time of the pose read; the revisit correction maps the pose
    // by it. Omitted when unknown: the library then uses the fix time.
    ...(typeof odomCapturedAt === 'number' && Number.isFinite(odomCapturedAt)
      ? { odomCapturedAt }
      : {}),
    // OMITTED when there was no reading, for the same reason as the fields in
    // `buildRawGpsPoint` above.
    ...(rawAbsoluteOrientation === undefined ? {} : { rawAbsoluteOrientation }),
  };
}

/**
 * Create a GPS position handler that dispatches combined GPS+AR events.
 *
 * This is the CRITICAL function that implements the correct architecture:
 * - Called when GPS arrives
 * - Reads current AR pose
 * - Dispatches single combined action
 *
 * @param config - Configuration with store and getArPose function
 * @returns Callback function for GPS watch
 */
export function createGpsPositionHandler(
  config: RecordingCoordinatorConfig
): (position: GpsPosition) => void {
  const { store, getArPose } = config;
  const recordFix =
    config.recordFix ??
    ((payload: RecordGpsEventPayload) => {
      store.dispatch(recordGpsEvent(payload));
    });
  const onCompassStatus =
    config.onAbsoluteOrientationStatus ??
    ((status: AbsoluteOrientationStatus) => {
      log.info('Absolute orientation (compass cold start):', status);
    });
  const compassMode = config.absoluteOrientation ?? 'auto';
  // Validated, not coerced: a JS caller's typo ('Off', false) must not
  // silently start a sensor the app meant to keep off.
  if (compassMode !== 'auto' && compassMode !== 'off') {
    throw new TypeError(
      `createGpsPositionHandler: absoluteOrientation must be 'auto' or 'off', got ${String(compassMode)}`
    );
  }
  // Once per handler, so an app's teardown stop (the Recorder's, OsmDemo's)
  // is never undone by a late fix of the same handler.
  let compassStartPending = compassMode === 'auto';

  return (position: GpsPosition): void => {
    // Check if we're recording
    const state = store.getState().recording;
    if (!state.isRecording) {
      return; // Don't record if not in recording mode
    }

    // THE COMPASS COLD START: started here, at the first fix of a
    // recording, rather than when the handler is created, because two apps
    // create the handler at page load and fixes flow only inside their AR
    // session. Fire-and-forget: the first fix never waits on a sensor that
    // may never arrive, and the start never throws.
    if (compassStartPending) {
      compassStartPending = false;
      void ensureAbsoluteOrientationWatch(onCompassStatus).catch(
        (err: unknown) => {
          log.error('Absolute orientation start failed:', err);
        }
      );
    }

    // Get current AR pose - this is the CRITICAL step
    const arPose = getArPose();
    if (!arPose) {
      log.warn('GPS arrived but no AR pose available');
      return; // Can't record without AR pose
    }

    // Get full state to check for zero reference
    const fullState = store.getState();

    // Set zero reference on first GPS reading if not already set
    if (!fullState.gpsData) {
      const zeroRef: LatLong = { lat: position.lat, lon: position.lon };
      store.dispatch(setZeroPos(zeroRef));
      log.info(`Set zero reference: ${zeroRef.lat}, ${zeroRef.lon}`);
    }

    // Get the zero reference (either just set or previously set)
    const updatedState = store.getState();
    const zeroRef = getZeroReference(updatedState);
    if (!zeroRef) {
      log.error('Failed to get zero reference');
      return;
    }

    // Build and dispatch the library's recordGpsEvent action. The absolute
    // orientation (if the AbsoluteOrientationSensor is active) is snapshotted
    // here so it pairs exactly with this event's AR pose.
    const payload = buildRecordGpsEventPayload(
      position,
      arPose,
      getLastDeviceOrientation(),
      getLatestAbsoluteOrientation()
    );
    recordFix(payload);

    // Read state AFTER dispatch to get accurate count (Issue 6: was using stale pre-dispatch state)
    const postDispatchState = store.getState();
    const eventCount = getOdometryPositions(postDispatchState).length;
    log.info(`Recorded GPS event #${eventCount}`);
  };
}
