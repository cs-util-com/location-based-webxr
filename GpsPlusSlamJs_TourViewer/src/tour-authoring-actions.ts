/**
 * `tourAuthoring/*` - actions the creator setup dispatches to be RECORDED,
 * and for nothing else (authoring recording plan 2026-09-28-0953, M1a).
 *
 * The creator's work (placed objects, the measured code, the finish) lives
 * in the page's session object, not in Redux, so a troubleshooting recording
 * could not see it. These actions put each of those moments into the action
 * stream WITH the raw inputs it was computed from - the reticle in odometry,
 * the alignment used, the code's fused pose - so a recording can answer "why
 * did this note end up there?" afterwards.
 *
 * NO REDUCER, on purpose, like the framework's `diagnostics/note`: no slice
 * reads them, so dispatching one changes no state, and the recording is the
 * only place they exist. A reducer added later would make them ambiguous (is
 * the recording the record, or is the state?).
 *
 * Built without RTK's `createAction` only because this package does not
 * depend on `@reduxjs/toolkit` directly; the creators carry `type` the same
 * way, so the persisted prefix is derived from them (`slicePrefixOf`), never
 * typed a second time.
 *
 * @see tour-authoring-actions.ts.md
 */

import type { selectAlignmentMatrix } from "gps-plus-slam-app-framework/state";
import type { MintAlignmentInfo } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { LatLong } from "gps-plus-slam-app-framework/core";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourLocalPose } from "gps-plus-slam-app-framework/ar/tour-items";
import type {
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import type {
  CodePositionDecision,
  PositionQuality,
} from "./code-position-rule.js";
import type { CodeSpotDecision } from "./code-spots.js";
import type { FingerEdit } from "./creator-selection-slice.js";
import type { StationEdit } from "./tour-document.js";
import type { CorrectionRefusal, SettleBasis } from "./visit-settle.js";

/** The store's alignment matrix (the library's tuple), or null. */
export type AlignmentMatrix = ReturnType<typeof selectAlignmentMatrix>;

/** An action creator that also names its type, as RTK's do. */
export interface LogActionCreator<T extends string, P> {
  (payload: P): { type: T; payload: P };
  readonly type: T;
}

export function logAction<P>() {
  return <T extends string>(type: T): LogActionCreator<T, P> =>
    Object.assign((payload: P) => ({ type, payload }), { type });
}

/** The code the camera saw last, as its fused pose evaluation stood. */
interface CodeInViewLog {
  readonly text: string;
  readonly status: "unknown" | "measuring" | "stable";
  /** Raw WebXR odometry; null until the evaluation produced one. */
  readonly pose: Pose | null;
}

interface ObjectPlacedLog {
  /** The record exactly as the manifest will carry it. */
  readonly object: TourObject;
  /** AR sessions ended before this one (0 = the page's first AR visit). */
  readonly arVisitIndex: number;
  /** Epoch ms of the tap that placed it. */
  readonly atMs: number;
  /** A pin: the reticle in the world group's local frame (NUE odometry). */
  readonly reticleOdomNue: readonly [number, number, number] | null;
  /** A photo: the pose the frame was captured at (raw WebXR odometry). */
  readonly cameraOdomPose: Pose | null;
  /** The store's alignment at the tap (the solve's target). */
  readonly alignmentMatrix: AlignmentMatrix;
  /** A pin: the world group's matrix its world position was actually read
   *  through - the lerped one, which can trail the target. */
  readonly arWorldGroupMatrix: readonly number[] | null;
  readonly code: CodeInViewLog | null;
  /** The anchor code's printed size (m) the setup worked with - what a
   *  code's solved pose, and so any anchoring to it, scales with. Known
   *  even when no code is in view. */
  readonly codeSizeM: number;
}

interface CodeMeasuredLog {
  readonly levelId: string;
  readonly text: string;
  /** The stable fused pose the level was minted from (raw WebXR odometry). */
  readonly fusedOdomPose: Pose;
  readonly sizeM: number;
  readonly alignmentMatrix: AlignmentMatrix;
  readonly alignment: MintAlignmentInfo;
  /** The level as it will be written into the zip. */
  readonly levelJson: string;
  readonly arVisitIndex: number;
  readonly atMs: number;
  /** What the measurement became (D10b, `measurementRole`): the code's
   *  reference (`measurement`), or a sighting that kept the stored pose in
   *  hand (`level-in-hand`) or the hosted zip's (`hosted-level`). The
   *  setup always sets it; absent in recordings made before it existed. */
  readonly kept?: "measurement" | "level-in-hand" | "hosted-level";
  /** The stored pose this measurement deliberately REPLACED, when the
   *  creator confirmed "Replace the code's saved position"
   *  (authoring plan 2026-09-28-0953 §3.4, M4; M2c review #5). In
   *  recordings from before UI round 1 U3 only: since U3 the settle
   *  decides (`tourAuthoring/settled` `codePosition`). */
  readonly replaced?: { readonly id: string; readonly json: string };
}

/** Where an edit came from: the list on the page, or in AR (a tapped
 *  selection or the overlay's list). */
type EditSurface = "page" | "ar";

/** An object's text changed (plan §3.4, M4). */
interface ObjectEditedLog {
  readonly before: TourObject;
  readonly after: TourObject;
  /** `arSessionGeneration` at the tap (AR visits ended before it). */
  readonly arVisitIndex: number;
  readonly atMs: number;
  readonly surface: EditSurface;
}

/** A station's own fields changed, or a text of its story: `edit` holds
 *  the fields written and nothing else. */
interface StationEditedLog {
  readonly stationId: string;
  readonly edit: StationEdit;
  /** `arSessionGeneration` at the edit (AR visits ended before it). */
  readonly arVisitIndex: number;
  readonly atMs: number;
  readonly surface: EditSurface;
}

/**
 * An item moved in AR (to the ring, or by a finger), or one placed in the
 * visit turned or lifted by a finger, with the raw inputs its new
 * geo was computed from - the same set a settle records - so a replay can
 * recompute it: the reticle in odometry, the visit's alignment, the
 * alignment actually used (corrected through the code when the visit saw
 * it, D10b) and the sighting behind a correction.
 */
interface ObjectMovedLog {
  readonly before: TourObject;
  readonly after: TourObject;
  /** What changed of the pose; absent: where it stands. */
  readonly edit?: "turn" | "lift";
  /** A turn of an item that stands at its geo: `after`'s place is
   *  `before`'s, and only its heading went through the alignment. */
  readonly keptPlace?: true;
  readonly arVisitIndex: number;
  readonly atMs: number;
  /** Where the item stands from now on in the world group's local frame
   *  (odometry-NUE): the ring's place, or where a finger let go. */
  readonly reticleOdomNue: readonly [number, number, number];
  readonly basis: SettleBasis;
  readonly visitAlignment: AlignmentMatrix;
  readonly usedAlignment: readonly number[];
  readonly sighting: {
    readonly text: string;
    readonly levelId: string;
    readonly odomPose: Pose;
  } | null;
  readonly refusedCorrection: CorrectionRefusal | null;
  readonly zero: LatLong;
}

/** An object deleted (plan §3.4, M4). */
interface ObjectDeletedLog {
  readonly object: TourObject;
  /** The open tour's zip (or the last Finish) carried it, so the delete is
   *  a tombstone the Finish applies; otherwise it was only on this device. */
  readonly hosted: boolean;
  readonly arVisitIndex: number;
  readonly atMs: number;
  readonly surface: EditSurface;
}

/**
 * An AR visit's settle (authoring plan 2026-09-28-0953 §3.2, M2c): the geo
 * its objects and its code were recomputed to, and the alignment used. The
 * tap-time geo of `objectPlaced`/`codeMeasured` is what a killed tab keeps;
 * THIS is what the zip carries.
 */
interface VisitSettledLog {
  /** The visit settled (`arSessionGeneration`). */
  readonly arVisitIndex: number;
  readonly atMs: number;
  /** At the session's end, at a Finish while the visit still ran, or an
   *  item of an already settled visit that landed afterwards. */
  readonly trigger: "visit-end" | "finish" | "late-arrival";
  /** The settle waits for the draft question: nothing of it is in the tour.
   *  Logged again, without this, once it lands; never when it is dropped. */
  readonly waits?: true;
  readonly basis: SettleBasis;
  /** The store's alignment when the settle ran - before the teardown. */
  readonly visitAlignment: AlignmentMatrix;
  /** The choice for an object placed at the visit's END (what a late
   *  arrival uses): `visitAlignment`, or it corrected through the code
   *  (`basis: "code-corrected"`). Each object's own is in `objects`. */
  readonly usedAlignment: readonly number[];
  /** The LATEST stable sighting of the code the end choice went through -
   *  the code seen last since M5a - (raw WebXR odometry) when that choice
   *  was code-corrected; null otherwise. Since D33 each
   *  object is corrected through the sighting nearest it, whose pose is not
   *  logged: only `objects[].usedAlignment` records that choice. */
  readonly sighting: {
    readonly text: string;
    readonly levelId: string;
    readonly odomPose: Pose;
  } | null;
  /** Each settled object's new geo, and (since D33, absent in older
   *  recordings) its own choice: each object goes through the first mature
   *  alignment after its own moment, so `usedAlignment` above is only the
   *  choice for an object placed at the visit's end. */
  readonly objects: readonly {
    readonly id: string;
    readonly geo: QrGeoPose;
    /** What it keeps in its station's frame, as the settle left it: its
     *  viewpoint or the point it points to. Absent: it has none (or an
     *  older recording). */
    readonly viewpoint?: TourLocalPose;
    readonly pointsTo?: TourLocalPose["position"];
    readonly basis?: SettleBasis;
    readonly usedAlignment?: readonly number[];
    readonly refusedCorrection?: CorrectionRefusal | null;
  }[];
  /** The alignment `level` was re-minted through (the measurement's own,
   *  D33); null without a level. Absent in older recordings. */
  readonly levelAlignment?: readonly number[] | null;
  /** The code re-minted through `levelAlignment` when this visit measured
   *  it; null otherwise. */
  readonly level: { readonly id: string; readonly json: string } | null;
  /** Every level this settle re-minted, each with the alignment it went
   *  through (code book plan M5a); `level` is one of them. Absent in
   *  older recordings, on a late arrival, and when nothing was
   *  re-minted. */
  readonly levels?: readonly {
    readonly id: string;
    readonly json: string;
    readonly alignment: readonly number[];
  }[];
  /** The code the end choice went through (the code seen last since M5a),
   *  before any re-mint: the stored pose a code correction mapped this
   *  visit onto. With `zero`,
   *  `visitAlignment` and `sighting` a replay recomputes the END choice's
   *  corrected `usedAlignment` (`correctedAlignment`, `visit-anchoring.ts`)
   *  - not the per-object choices of D33: their picks and sightings are not
   *  logged, so a replay reads them from `objects` instead. */
  readonly referenceLevel: {
    readonly id: string;
    readonly json: string;
  } | null;
  /** The zero the geo was minted against. */
  readonly zero: LatLong;
  /** A code correction this visit had that the plausibility bound refused
   *  (its size and the bounds; M2c review #2) - the visit then settled
   *  through its plain alignment. Null otherwise. */
  readonly refusedCorrection: CorrectionRefusal | null;
  /** The FIRST code-position decision of this settle (UI round 1, U3;
   *  since M5c the code in hand's when it had one, else another stored
   *  code's - `codePositions` lists all;
   *  `code-position-settle.ts`): kept, replaced by a better walk, moved
   *  on the creator's answer, or a move waiting for more walking - with
   *  the qualities compared and the objects moved with an improved code.
   *  Absent when there was nothing to decide (and in older recordings). */
  readonly codePosition?: {
    readonly levelId: string;
    readonly decision: CodePositionDecision;
    readonly offsetM: number;
    readonly candidate: PositionQuality;
    readonly stored: PositionQuality;
    /** Applied: the re-mint succeeded (`level` above is the new spot). */
    readonly applied: boolean;
    /** The earlier objects that moved with an improved code (their new geo
     *  in `objects` is not logged; the draft and the zip carry it). */
    readonly movedWithCode: readonly {
      readonly id: string;
      readonly before: QrGeoPose;
      readonly after: QrGeoPose;
    }[];
  };
  /** Every automatic code-spot decision of this settle (code book plan
   *  M6 v5.1, `code-spots.ts`): a move, an undo, a second print seen, a
   *  confirmation, or nothing and why. */
  readonly codeSpots?: readonly {
    readonly levelId: string;
    readonly decision: CodeSpotDecision;
  }[];
  /** Every code-position decision of this settle, one per stored code the
   *  visit saw (code book plan M5c); `codePosition` is the first. Absent
   *  in older recordings. */
  readonly codePositions?: readonly NonNullable<
    VisitSettledLog["codePosition"]
  >[];
}

interface FinishedLog {
  /** The code in hand; null for a desk edit with none (M4d). */
  readonly levelId: string | null;
  /** Every level the Finish wrote, in the book's order (M4 milestone
   *  review #6); empty when it wrote none. */
  readonly levelIds: readonly string[];
  /** The manifest the rebuilt zip carries. */
  readonly manifest: TourManifest;
  readonly atMs: number;
}

export const objectPlaced = logAction<ObjectPlacedLog>()(
  "tourAuthoring/objectPlaced",
);
export const codeMeasured = logAction<CodeMeasuredLog>()(
  "tourAuthoring/codeMeasured",
);
export const visitSettled = logAction<VisitSettledLog>()(
  "tourAuthoring/settled",
);
export const authoringFinished = logAction<FinishedLog>()(
  "tourAuthoring/finished",
);
export const objectEdited = logAction<ObjectEditedLog>()(
  "tourAuthoring/objectEdited",
);
export const stationEdited = logAction<StationEditedLog>()(
  "tourAuthoring/stationEdited",
);
/** How fast the frames of the AR session came while a finger changed an item:
 *  the times between two frames, over the whole gesture. */
interface GestureTimedLog {
  readonly kind: FingerEdit;
  readonly frames: number;
  readonly medianMs: number;
  /** 19 of 20 frames came within this. */
  readonly p95Ms: number;
  readonly longestMs: number;
  readonly arVisitIndex: number;
  readonly atMs: number;
}
export const gestureTimed = logAction<GestureTimedLog>()(
  "tourAuthoring/gestureTimed",
);
export const objectMoved = logAction<ObjectMovedLog>()(
  "tourAuthoring/objectMoved",
);
/** An edit of an item's pose in AR undone (a move, or a finger's turn or
 *  lift): the object as the edit left it (`before`) and
 *  as the undo put it back (`after`). */
interface ObjectMoveUndoneLog {
  readonly before: TourObject;
  readonly after: TourObject;
  /** The visit the tap was made in. */
  readonly arVisitIndex: number;
  readonly atMs: number;
}
export const objectMoveUndone = logAction<ObjectMoveUndoneLog>()(
  "tourAuthoring/objectMoveUndone",
);
export const objectDeleted = logAction<ObjectDeletedLog>()(
  "tourAuthoring/objectDeleted",
);
/** A delete undone (M4 review #5): the same payload as the delete it
 *  undoes, so a replay pairs the two by the object's id. */
export const objectDeleteUndone = logAction<ObjectDeletedLog>()(
  "tourAuthoring/objectDeleteUndone",
);

export interface SettleUndoneLog {
  /** The visit the tap was made in (not the settle's own). */
  readonly arVisitIndex: number;
  /** The visit whose settle took the step: its `settled` action's
   *  `arVisitIndex`, which a replay pairs the undo with. */
  readonly settledVisitIndex: number;
  readonly atMs: number;
  /** What the strip's Undo named ("the code's improvement"). */
  readonly what: string;
  /** The codes whose saved text went back. */
  readonly levelIds: readonly string[];
  /** The station frames that went back, at their geo after the undo. */
  readonly stations: readonly {
    readonly id: string;
    readonly geo: QrGeoPose;
  }[];
  /** The objects that went back, at their geo after the undo. */
  readonly objects: readonly {
    readonly id: string;
    readonly geo: TourObject["geo"];
  }[];
}

/** A settle's step undone from the AR strip (the persistent Undo): what went back, so a replay that applied the `settled`
 *  action can take it back too. */
export const settleUndone = logAction<SettleUndoneLog>()(
  "tourAuthoring/settleUndone",
);
