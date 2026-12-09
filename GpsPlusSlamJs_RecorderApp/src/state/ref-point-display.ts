/**
 * Where a reference point is shown: its sphere in the AR scene and its dot
 * on the maps, derived from the store on read.
 *
 * A live mark carries the raw AR pose read when it was made (`position`,
 * raw WebXR) and that read's time (`capturedAt`). Once a revisit
 * correction covers that time it is shown at the current alignment times
 * that pose, corrected by the library's revisit map for its time:
 * `getAlignmentMatrix(state) · webxrToNUE(f.correctPosition(t, p))` with
 * `f` the map the alignment solve applies to a pair at `t`
 * (`selectRevisitCorrectionInRawFrameAt`; a mark recorded without
 * `capturedAt` is mapped by its save time, the closest time it has). So
 * the point stays on the spot the user marked while the alignment and the
 * drift correction change, as the AR content does.
 *
 * A correction covers `t` when the solve maps pairs through one (`f` is
 * not null: the alignment switch is on and a correction is stored) and the
 * live segment that holds `t` has at least two nodes and one after `t`.
 * That segment is the one the library maps `t` by: a new segment can start
 * without a frame move (a node desync, a capture clock restart), and a
 * finished segment keeps its map for the times it holds. Until then
 * the mark is shown at its stored snapshot (`gpsPoint`, the alignment at the mark times its
 * pose): the current alignment has followed GPS along the recent, drifted
 * path, so it would put the old raw pose where the drift since the mark
 * puts it (7 to 17 m off on real walks, against 3 m for the snapshot). The
 * switch to the corrected place is instant, as a live correction's is. A
 * mark without a snapshot (made while there was no alignment or zero) is
 * placed by its uncorrected pose under the current alignment instead: that
 * matches the AR scene, which places content by the same alignment, and it
 * is the same rule that takes over once a correction covers the mark.
 *
 * Everything else is shown where the entry says (`gpsPoint`, the fused
 * snapshot taken at the mark, else `rawGpsPoint`): a mark with a snapshot
 * no correction covers yet (above), an imported point or a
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
import {
  selectRevisitCorrection,
  selectRevisitCorrectionInRawFrameAt,
} from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { CombinedRootState } from './recorder-store';
import { selectRefPointEntries, type RefPointEntry } from './ref-points-slice';

const log = createLogger('RefPointDisplay');

/** One stored revisit correction: a segment's nodes and maps. */
type RevisitCorrection = NonNullable<
  ReturnType<typeof selectRevisitCorrection>
>;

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
): { position: Vector3; t: number } | null {
  const position = entry.position;
  // A mark recorded before `capturedAt` existed has only its save time,
  // seconds after the pose read: the closest time there is. The raw pose
  // would be worse, since the map is the identity only at or after the
  // last correction node, i.e. it maps by the latest time possible.
  const t = entry.capturedAt ?? entry.timestamp;
  if (!isFiniteVec3(position) || !Number.isFinite(t)) return null;
  if ((entry.frame ?? 0) !== frameMoves) return null;
  return { position, t };
}

function segmentStart(correction: RevisitCorrection): number {
  return correction.segmentStartT ?? correction.nodeTimes[0] ?? Infinity;
}

/**
 * The live segment that holds `t`, or null without a correction: the
 * library's lookup for the map it applies at `t`. A segment runs from its
 * start (`segmentStartT`, else its first node time) to the next one's start
 * inclusive, and the first one also holds every time before it. A new
 * segment can start without a frame move (a node desync, a capture clock
 * restart), so a mark's time can lie in a finished segment, which keeps
 * its map.
 */
function segmentHolding(
  state: RootWithRefPointDisplay,
  t: number
): RevisitCorrection | null {
  const open = selectRevisitCorrection(state);
  if (open === null) return null;
  const finished = state.gpsData?.revisitFinishedCorrections?.live ?? [];
  const segments = [...finished, open].sort(
    (a, b) => segmentStart(a) - segmentStart(b)
  );
  let holder = segments[0]!;
  for (const segment of segments) {
    if (segmentStart(segment) < t) holder = segment;
  }
  return holder;
}

/**
 * The pose moved by the revisit map for its time, or null while no
 * correction covers `t`: the alignment switch off, no correction yet, a
 * segment of one node holding `t` (every time clamps to it, so the map is
 * the identity everywhere), or `t` at or after the last node of the
 * segment that holds it (where the map is the identity). See the module
 * comment for what is shown then.
 */
function coveredPose(
  state: RootWithRefPointDisplay,
  position: Vector3,
  t: number
): Vector3 | null {
  const f = selectRevisitCorrectionInRawFrameAt(state, t);
  if (f === null) return null;
  const times = segmentHolding(state, t)?.nodeTimes;
  if (times === undefined || times.length < 2) return null;
  if (!(t < times[times.length - 1]!)) return null;
  return f.correctPosition(t, position);
}

/**
 * The pose a live mark is placed by, or null when it is shown at its
 * snapshot: the covered pose, else for a mark without a snapshot (made
 * while there was no alignment or zero) its uncorrected pose, which
 * matches the AR scene and follows the rule that takes over once covered.
 */
function placedPose(
  entry: RefPointEntry,
  state: RootWithRefPointDisplay,
  position: Vector3,
  t: number
): Vector3 | null {
  const covered = coveredPose(state, position, t);
  if (covered !== null) return covered;
  return entry.gpsPoint === undefined ? position : null;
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
  const corrected = placedPose(entry, state, position, t);
  if (corrected === null) return entry;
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
 * rule for the same library calls). Warned once per entry id (`warned`),
 * since the place is derived again on every alignment change.
 */
function displayedOrRecorded(
  entry: RefPointEntry,
  state: RootWithRefPointDisplay,
  frameMoves: number,
  warned: Set<string>
): RefPointEntry {
  try {
    return displayed(entry, state, frameMoves);
  } catch (error) {
    if (!warned.has(entry.id)) {
      warned.add(entry.id);
      log.warn(`ref point ${entry.id} shown as recorded: ${String(error)}`);
    }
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
  const warned = new Set<string>();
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
      const next = displayedOrRecorded(entry, state, frameMoves, warned);
      if (next !== entry) changed = true;
      return next;
    });
    lastOutput = changed ? shown : entries;
    return lastOutput;
  };
}

/** The live store's entries as shown (one memo for the app's views). */
export const selectRefPointDisplayEntries = createRefPointDisplaySelector();
