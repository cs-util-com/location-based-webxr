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
 * off, when the raw pose is used). So the point stays on the spot the user
 * marked while the alignment and the drift correction change, as the AR
 * content does.
 *
 * Everything else is shown where the entry says (`gpsPoint`, the fused
 * snapshot taken at the mark, else `rawGpsPoint`): an imported point or a
 * legacy mark without a pose, an entry whose pose belongs to an earlier
 * odometry frame (a frame move since, `RefPointEntry.frame`), and every
 * entry while there is no alignment or zero.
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
import { webxrToNUE } from 'gps-plus-slam-app-framework/core';
import { fusedGpsFromOdom } from 'gps-plus-slam-app-framework/utils/fused-path';
import { selectRevisitCorrectionInRawFrameAt } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import type { CombinedRootState } from './recorder-store';
import { selectRefPointEntries, type RefPointEntry } from './ref-points-slice';

/** The part of the root state a display place is derived from. */
export type RootWithRefPointDisplay = Pick<
  CombinedRootState,
  'refPoints' | 'gpsData'
>;

/** The time a live mark's pose belongs to: its read time, else the mark's. */
function refPointPoseTime(entry: RefPointEntry): number {
  return entry.capturedAt ?? entry.timestamp;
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
  const position = entry.position;
  if (
    alignment === null ||
    zero === null ||
    position === undefined ||
    (entry.frame ?? 0) !== frameMoves
  ) {
    return entry;
  }
  const t = refPointPoseTime(entry);
  const f = selectRevisitCorrectionInRawFrameAt(state, t);
  const corrected = f === null ? position : f.correctPosition(t, position);
  const gps = fusedGpsFromOdom(alignment, webxrToNUE(corrected), zero);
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
      const next = displayed(entry, state, frameMoves);
      if (next !== entry) changed = true;
      return next;
    });
    lastOutput = changed ? shown : entries;
    return lastOutput;
  };
}

/** The live store's entries as shown (one memo for the app's views). */
export const selectRefPointDisplayEntries = createRefPointDisplaySelector();
