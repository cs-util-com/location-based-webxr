/**
 * Where a reference point is shown: its sphere in the AR scene and its dot
 * on the maps, derived from the store on read.
 *
 * A live mark carries the raw AR pose read when it was made (`position`,
 * raw WebXR) and that read's time (`capturedAt`). It is shown at the
 * current alignment times that pose, corrected by the library's revisit
 * map for its time: `getAlignmentMatrix(state) · webxrToNUE(f.correctPosition(t, p))`
 * with `f` the map the alignment solve applies to a pair at `t`
 * (`selectRevisitCorrectionInRawFrameAt`, null with the alignment switch
 * off, when the raw pose is used; the raw pose too for a mark recorded
 * without `capturedAt`, whose only time is the save after the picker). So the point stays on the spot the user
 * marked while the alignment and the drift correction change, as the AR
 * content does.
 *
 * Everything else is shown where the entry says (`gpsPoint`, the fused
 * snapshot taken at the mark, else `rawGpsPoint`): an imported point or a
 * legacy mark without a pose, an entry whose pose belongs to an earlier
 * odometry frame (a frame move since, `RefPointEntry.frame`), every entry
 * while there is no alignment or zero, and an entry whose pose, time or
 * resulting place is not finite or that throws while placed. A replayed
 * mark is read verbatim from the recording, and the views hand the place
 * to Leaflet, which throws on NaN out of the store notification.
 *
 * Nothing is written to the store: the entry keeps the snapshot as
 * recorded, and reference points never enter the alignment fit (the
 * library's reducers do not read the `refPoints` slice).
 *
 * Sidecar: `ref-point-display.ts.md`.
 */
import type { RawGpsPoint } from 'gps-plus-slam-app-framework/state';
import {
  selectAlignmentMatrix,
  selectZeroReference,
} from 'gps-plus-slam-app-framework/state';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import { fusedGpsFromOdom } from 'gps-plus-slam-app-framework/utils/fused-path';
import { selectRevisitCorrectionInRawFrameAt } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { CombinedRootState } from './recorder-store';
import { selectRefPointEntries, type RefPointEntry } from './ref-points-slice';

const log = createLogger('RefPointDisplay');

/** The part of the root state a display place is derived from. */
export type RootWithRefPointDisplay = Pick<
  CombinedRootState,
  'refPoints' | 'gpsData'
>;

function isFiniteVec3(value: unknown): value is Vector3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => Number.isFinite(v))
  );
}

/**
 * The pose and time a live mark is placed by, or null when the entry is
 * shown as recorded for its own sake: no pose, a pose or time that is not
 * finite, or a pose from an earlier odometry frame.
 */
function livePose(
  entry: RefPointEntry,
  frameMoves: number
): { position: Vector3; t: number | undefined } | null {
  const position = entry.position;
  const t = entry.capturedAt;
  if (!isFiniteVec3(position)) return null;
  if (t !== undefined && !Number.isFinite(t)) return null;
  if ((entry.frame ?? 0) !== frameMoves) return null;
  return { position, t };
}

/**
 * The pose moved by the revisit map for its time, or the raw pose with the
 * alignment switch off. A mark without its pose's read time (recorded
 * before `capturedAt`) only has the time it was saved, after the name
 * picker: correcting by that time could map the pose by a later part of
 * the path, so its raw pose is used.
 */
function correctedPose(
  state: RootWithRefPointDisplay,
  position: Vector3,
  t: number | undefined
): Vector3 {
  if (t === undefined) return position;
  const f = selectRevisitCorrectionInRawFrameAt(state, t);
  return f === null ? position : f.correctPosition(t, position);
}

/**
 * The entry with `gpsPoint` set to where it is shown now, or the entry
 * itself when it is shown as recorded (see the module comment).
 */
function displayed(
  entry: RefPointEntry,
  state: RootWithRefPointDisplay,
  frameMoves: number
): RefPointEntry {
  const alignment = selectAlignmentMatrix(state);
  const zero = selectZeroReference(state);
  const pose = livePose(entry, frameMoves);
  if (alignment === null || zero === null || pose === null) return entry;
  const { position, t } = pose;
  const corrected = correctedPose(state, position, t);
  const gps = fusedGpsFromOdom(alignment, webxrToNUE(corrected), zero);
  if (!Number.isFinite(gps.lat) || !Number.isFinite(gps.lon)) return entry;
  const base: RawGpsPoint = entry.gpsPoint ?? entry.rawGpsPoint;
  return {
    ...entry,
    gpsPoint: {
      ...base,
      latitude: gps.lat,
      longitude: gps.lon,
      altitude: gps.altitude ?? base.altitude,
    },
  };
}

/**
 * `displayed`, isolated per entry: an entry that throws while placed is
 * shown as recorded, so it cannot take the others, or the store
 * notification that reads them, down with it (the revisit registry's own
 * rule for the same library calls).
 */
function displayedOrRecorded(
  entry: RefPointEntry,
  state: RootWithRefPointDisplay,
  frameMoves: number
): RefPointEntry {
  try {
    return displayed(entry, state, frameMoves);
  } catch (error) {
    log.warn(`ref point ${entry.id} shown as recorded: ${String(error)}`);
    return entry;
  }
}

/** The references a display place depends on, compared to reuse the last. */
type Inputs = readonly unknown[];

function inputsOf(state: RootWithRefPointDisplay): Inputs {
  const gps = state.gpsData;
  return [
    state.refPoints.entries,
    state.refPoints.frameMoves,
    selectAlignmentMatrix(state),
    selectZeroReference(state),
    gps?.revisitCorrections,
    gps?.revisitFinishedCorrections,
    gps?.revisitAlignmentEnabled,
  ];
}

/**
 * A selector of the entries as shown, memoised on the entries, the frame
 * count, the alignment, the zero and the stored revisit corrections: the
 * same array while none changed (every recorded pose dispatches), and the
 * slice's own array when no entry is placed by its pose.
 */
export function createRefPointDisplaySelector(): (
  state: RootWithRefPointDisplay
) => readonly RefPointEntry[] {
  let lastInputs: Inputs | null = null;
  let lastOutput: readonly RefPointEntry[] = [];
  return (state) => {
    const inputs = inputsOf(state);
    if (
      lastInputs !== null &&
      inputs.every((value, i) => value === lastInputs![i])
    ) {
      return lastOutput;
    }
    lastInputs = inputs;
    const entries = selectRefPointEntries(state.refPoints);
    const frameMoves = state.refPoints.frameMoves ?? 0;
    let changed = false;
    const shown = entries.map((entry) => {
      const next = displayedOrRecorded(entry, state, frameMoves);
      if (next !== entry) changed = true;
      return next;
    });
    lastOutput = changed ? shown : entries;
    return lastOutput;
  };
}

/** The live store's entries as shown (one memo for the app's views). */
export const selectRefPointDisplayEntries = createRefPointDisplaySelector();
