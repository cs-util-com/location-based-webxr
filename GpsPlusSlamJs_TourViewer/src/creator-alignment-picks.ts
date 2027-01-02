/**
 * The running AR visit's per-moment alignments for the creator (code book
 * refactor plan M2, split out of `creator-setup.ts` unchanged; owner
 * decision D33): the picks tracker fed with the store's alignment whenever
 * it changed, with each placed object, the code's sightings and its
 * measurement noted at their own moment, plus the session's GPS extent and
 * walked distance that stamp them.
 *
 * @see creator-alignment-picks.ts.md
 */

import type { MintAlignmentInfo } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { createGpsExtentTracker } from "gps-plus-slam-app-framework/state/gps-extent-tracker";
import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectOdometryPositions,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";
import { selectOdometryFrameMoves } from "gps-plus-slam-app-framework/state/odometry-frame-slice";
import type { TourViewerStore } from "./tour-viewer-session.js";
import type { CreatorCodes } from "./creator-codes.js";
import {
  createVisitAlignmentTracker,
  type ParkedPick,
} from "./visit-alignment-picks.js";
import type { CodeSighting } from "./visit-settle.js";
import { createWalkedDistanceTracker } from "./walked-distance-tracker.js";

type VisitAlignmentTracker = ReturnType<typeof createVisitAlignmentTracker>;

export interface CreatorAlignmentPicks {
  /** Hand the picks the alignment as it stands now, when it changed. */
  sync(): void;
  /** An object placed in the running visit, now. */
  notePlaced(id: string): void;
  /** An object moved in the running visit, now: the pick it had is parked
   *  for an undo of the move. */
  noteMoved(id: string): ParkedPick;
  /** Station `stationId` was anchored at item `itemId`, just placed: it
   *  settles at the item's moment, wherever the item goes later. */
  noteStation(stationId: string, itemId: string): void;
  /** The visit's sighting of the code in hand changed (also kept by
   *  `creator-codes.ts`). */
  setSighting(sighting: CodeSighting): void;
  /** A code measured in this visit, at the tap's moment (its own pick,
   *  M4c-2). */
  noteMeasurement(atMs: number, levelId: string): void;
  /** A stable sighting of a code that is NOT in hand - one measured in this
   *  visit, or a stored one (M4c-2): a code event for the settle, never the
   *  code in hand's sighting. */
  noteSighting(sighting: CodeSighting): void;
  /** The picks so far (`visit-alignment-picks.ts`). */
  picks(): ReturnType<VisitAlignmentTracker["picks"]>;
  /** The session's GPS extent now, bounded by the device's odometry
   *  extent like the picks' maturity: a re-minted code stores it with its
   *  alignment, so a later visit can tell how settled that alignment was. */
  gpsExtent(): number;
  /** A new visit's picks start empty. */
  reset(): void;
  /** A code's sightings and measurement pick of this visit are void. */
  forgetCode(levelId: string): void;
}

export function wireCreatorAlignmentPicks(deps: {
  arStore: Pick<TourViewerStore, "getState">;
  /** Where the visit's sighting of the code in hand is kept. */
  codes: Pick<CreatorCodes, "setSighting">;
  /** The mint gate's view of the alignment (`authorAlignmentInfo`). */
  alignmentInfo: () => MintAlignmentInfo;
}): CreatorAlignmentPicks {
  const { arStore } = deps;
  /**
   * The running visit's per-moment alignments (owner decision D33): each
   * object placed or moved, the code measured and each sighting of the code
   * in hand is settled through the first mature alignment after its own
   * moment (`visit-alignment-picks.ts`), not the drifted end one. Fed on
   * every store change and before every noted moment; emptied per visit.
   * Nothing visible depends on it: the previews stay rigid as placed.
   */
  const alignmentPicks = createVisitAlignmentTracker();
  /** The session's GPS extent, the picks' maturity (40 m, D34). */
  const gpsExtent = createGpsExtentTracker();
  /** How far the author has walked, each event's stamp (R1, R3 of D33). */
  const walkedDistance = createWalkedDistanceTracker();
  /** What the picks last saw: the alignment and zero references, the fix
   *  count and the odometry frame. */
  let pickedFrom: readonly [unknown, unknown, number, number] | null = null;

  /** Hand the picks the alignment as it stands now, when it changed. */
  function syncAlignmentPicks(): void {
    const state = arStore.getState();
    const alignmentMatrix = selectAlignmentMatrix(state);
    const zero = selectZeroReference(state);
    const positions = selectGpsPositions(state);
    const odometryFrame = selectOdometryFrameMoves(state);
    if (
      pickedFrom !== null &&
      pickedFrom[0] === alignmentMatrix &&
      pickedFrom[1] === zero &&
      pickedFrom[2] === positions.length &&
      pickedFrom[3] === odometryFrame
    ) {
      return;
    }
    pickedFrom = [alignmentMatrix, zero, positions.length, odometryFrame];
    alignmentPicks.noteAlignment({
      odometryFrame,
      alignmentMatrix,
      zero,
      gpsExtentM: gpsExtent.updateFromState(state),
      walkedM: walkedDistance.update({
        gpsPositions: positions,
        odometryPositions: selectOdometryPositions(state),
      }),
      alignmentInfo: deps.alignmentInfo(),
    });
  }

  /** An object placed in the running visit, now. */
  function notePlaced(id: string): void {
    syncAlignmentPicks();
    alignmentPicks.notePlacement(id, Date.now());
  }

  /** An object moved in the running visit, now. */
  function noteMoved(id: string): ParkedPick {
    syncAlignmentPicks();
    return alignmentPicks.noteMove(id, Date.now());
  }

  /** The visit's sighting of the code in hand changed. */
  function setVisitSighting(sighting: CodeSighting): void {
    deps.codes.setSighting(sighting);
    syncAlignmentPicks();
    alignmentPicks.noteSighting(sighting, Date.now());
  }

  /** A new visit's picks start empty. */
  function resetAlignmentPicks(): void {
    alignmentPicks.reset();
    pickedFrom = null;
  }

  return {
    sync: syncAlignmentPicks,
    notePlaced,
    noteMoved,
    noteStation: (stationId, itemId) => {
      alignmentPicks.noteStation(stationId, itemId);
    },
    setSighting: setVisitSighting,
    noteMeasurement: (atMs, levelId) => {
      alignmentPicks.noteMeasurement(atMs, levelId);
    },
    noteSighting: (sighting) => {
      syncAlignmentPicks();
      alignmentPicks.noteSighting(sighting, Date.now());
    },
    picks: () => alignmentPicks.picks(),
    gpsExtent: () => gpsExtent.updateFromState(arStore.getState()),
    reset: resetAlignmentPicks,
    forgetCode: (levelId) => {
      alignmentPicks.forgetCode(levelId);
    },
  };
}
