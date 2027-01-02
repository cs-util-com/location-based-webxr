/**
 * The page's mutable session state as ONE explicit object (flows plan M6,
 * DEC-T6 of the simplification plan): every wiring module receives it and
 * mutates the fields it owns, instead of `main.ts` carrying 28 module-scope
 * variables that four concerns wrote to. No behaviour lives here - the
 * fields' invariants are documented where they are used (see each module's
 * sidecar) and summarised in `tour-viewer-session.ts.md`.
 */

import type { createEnableGpsArController } from "gps-plus-slam-app-framework/ar";
import type {
  createQrTrackingController,
  QrTrackingStatus,
} from "gps-plus-slam-app-framework/ar/qr/qr-tracking-controller";
import type { MeshSurface } from "gps-plus-slam-app-framework/ar/mesh-surface";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import type { QrVoteBudget } from "gps-plus-slam-app-framework/ar/qr/qr-vote-budget";
import type { createFusedQrPoseSource } from "gps-plus-slam-app-framework/ar/qr/qr-fused-pose-source";
import { AUTHOR_DEFAULT_SIZE_M } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import {
  createListenerMiddleware,
  type ReducersMapObject,
} from "@reduxjs/toolkit";
import {
  createSlamAppStore,
  qrDetectedReducer,
  recordQrDetection,
  slicePrefixOf,
} from "gps-plus-slam-app-framework/state";
import {
  NullStorageBackend,
  type StorageBackend,
} from "gps-plus-slam-app-framework/storage";

import { objectPlaced } from "./tour-authoring-actions.js";
import type { TourSaves } from "./tour-document-save.js";
import { codeLocked } from "./tour-viewing-actions.js";
import {
  hostedLevels,
  hostedLevelTexts,
  hostedLevelsUnreadable,
  selectTourDocument,
  tourDocumentReducer,
  type TourDocumentState,
} from "./tour-document.js";
import {
  creatorAddReducer,
  type CreatorAddState,
} from "./creator-add-slice.js";
import {
  creatorSelectionReducer,
  type CreatorSelectionState,
} from "./creator-selection-slice.js";
import {
  creatorCodesReducer,
  type CreatorCodesState,
} from "./creator-codes-slice.js";
import { visitorGuideReducer } from "./visitor-guide-slice.js";
import {
  visitorWalkReducer,
  type VisitorWalkState,
} from "./visitor-walk-slice.js";
import { visitorPrefsReducer } from "./visitor-prefs-slice.js";
import { narrationBoxReducer } from "./narration-box-slice.js";
import { startQuestionReducer } from "./start-question-slice.js";
import { tourDraftReducer, type TourDraftState } from "./tour-draft-slice.js";
import {
  viewerSessionReducer,
  type ViewerSessionState,
} from "./viewer-session-slice.js";
import { createDraftEditGate, type DraftEditGate } from "./draft-edit-gate.js";

import type {
  HitTestReticleHandle,
  SelectTargetRay,
} from "gps-plus-slam-app-framework/ar";
import type { CapturedCameraFrame } from "gps-plus-slam-app-framework/ar/captured-camera-frame";

import type { RenderedTourObjects } from "./content-placement.js";
import type { FusedTallies, LastEvaluation } from "./qr-debug-readout.js";
import type { PrintSizeCheck } from "./print-size-check.js";
import type { MovedCodeChecks } from "./moved-code-check.js";
import type { QrVoteKeepAlive } from "./qr-vote-keep-alive.js";
import type { CodeVoteDeps, CodeVoteOptions } from "./qr-viewer-mode.js";
import type { ViewerVoteSink } from "./viewer-vote-sink.js";
import { isLockableLevel, type ScanGate } from "./scan-gate.js";
import type { StationContent } from "./station-content.js";
import type { TourViewerSeams } from "./seams.js";
import type { PlacementState } from "./tour-flow.js";
import type { TourSession } from "./tour-session.js";
import {
  createCreatorDocument,
  type CreatorDocument,
  type CreatorDocumentStore,
} from "./creator-document.js";

// Reached through the session object's fields; standalone exports count as
// dead (knip).
type QrController = ReturnType<typeof createQrTrackingController>;
type FusedPoseSource = ReturnType<typeof createFusedQrPoseSource>;
type QrDebugView = ReturnType<TourViewerSeams["createQrDebugView"]>;

/**
 * The page's store: the framework store with the opt-in `qrDetected` slice
 * both modes need (author: stability gate for minting; viewer: the
 * relocalization votes read the same window). One factory so every module
 * types the store the same way.
 *
 * `recording` is the creator's troubleshooting recording
 * (`authoring-recording.ts`): its backend, and its gate REPLACING the
 * `isRecording` one - this app starts and ends a session on every AR entry
 * and exit, so under the default gate the per-exit reset and everything
 * done on the page outside AR would never be written. The numbering runs
 * across those sessions for the same reason. Without it (tests) the store
 * writes into a `NullStorageBackend` as before.
 *
 * `visitorGuide` is the visitor's present station and its "show all"
 * override (`visitor-guide-slice.ts`, visitor plan 2026-10-18-2349 §3),
 * not written into the recording either; nor is `visitorWalk`, the
 * visitor's walk through the tour (`visitor-walk-slice.ts`), which the guide dispatches from
 * inside the store's subscriber. Nor is `visitorPrefs`, the visitor's
 * view preference (`visitor-prefs-slice.ts`), which no tour change resets.
 *
 * It also holds the tour a creator edits (`tourDocument`,
 * `tour-document.ts`, D29-D31) - not written into the recording - and
 * `listenToDocument`, its own listener middleware's `startListening`: a
 * page's side effects of the document (its draft's writes) run there,
 * after the reducer, never from `store.subscribe`. Its own middleware,
 * not an `addListener` dispatch: that would land in whichever of the
 * framework's listener middlewares comes first.
 *
 * `draftGate` is the draft question's edit gate (`draft-edit-gate.ts`):
 * its middleware runs before that listener, so while a draft of the open
 * tour is undecided an edit waits for the creator's answer (the phone) or
 * is refused (the desktop), and reaches neither the reducer nor the draft.
 *
 * `creatorCodes` is the creator's code in hand and its visit's sightings
 * (`creator-codes-slice.ts`, debug-captures plan M3a), not written into
 * the recording either.
 *
 * `creatorSelection` is the creator's AR selection and its sheet
 * (`creator-selection-slice.ts`): what a tap in AR picked, read by the
 * object list, the previews, the ring and the place buttons. Not recorded
 * either: which object a tap picked is no change of the tour.
 *
 * `creatorAdd` is the list behind "Add" in AR (`creator-add-slice.ts`),
 * not recorded either.
 *
 * `startQuestion` is the setup's start answer (`start-question-slice.ts`),
 * read by step 2 and the host tiles; not recorded either.
 *
 * `tourDraft` is the open tour's draft question (`tour-draft-slice.ts`),
 * shared by the phone page and the desktop editor: both render the offer
 * from it. Not recorded either.
 *
 * `viewerSession` is the open tour's status (`viewer-session-slice.ts`):
 * an open running, a tour open, its manifest read, its label. Written by
 * the open path only; not recorded either.
 *
 * `pageReducers` are one page's own slices beside these (the desktop
 * editor's `editorView`): only the page that passes them has them, so the
 * phone's store never names an editor slice. A key one of the store's own
 * slices has throws (it would silently replace that slice); the
 * framework's own keys are refused by `createSlamAppStore`.
 */
export function createTourViewerStore<
  Page extends ReducersMapObject = Record<never, never>,
>(
  recording?: {
    storageBackend: StorageBackend;
    persistWhile: () => boolean;
  },
  pageReducers?: Page,
) {
  const draftGate = createDraftEditGate();
  const documentListener = createListenerMiddleware<{
    tourDocument: TourDocumentState;
    creatorCodes: CreatorCodesState;
    visitorWalk: VisitorWalkState;
  }>();
  const own = {
    qrDetected: qrDetectedReducer,
    tourDocument: tourDocumentReducer,
    visitorGuide: visitorGuideReducer,
    visitorWalk: visitorWalkReducer,
    creatorCodes: creatorCodesReducer,
    creatorSelection: creatorSelectionReducer,
    creatorAdd: creatorAddReducer,
    visitorPrefs: visitorPrefsReducer,
    narrationBox: narrationBoxReducer,
    startQuestion: startQuestionReducer,
    tourDraft: tourDraftReducer,
    viewerSession: viewerSessionReducer,
  };
  const clash = Object.keys(pageReducers ?? {}).filter((key) => key in own);
  if (clash.length > 0) {
    throw new Error(
      `createTourViewerStore: the page's slices ${clash.join(", ")} would replace the store's own`,
    );
  }
  const store = createSlamAppStore({
    storageBackend: recording?.storageBackend ?? new NullStorageBackend(),
    ...(recording === undefined
      ? {}
      : { persistWhile: recording.persistWhile, continuousActionIndex: true }),
    extraReducers: { ...own, ...pageReducers } as typeof own & Page,
    // The draft's edit gate first: an edit it holds reaches neither the
    // reducer nor the draft's listener.
    extraMiddleware: [draftGate.middleware, documentListener.middleware],
    // Beyond the framework's built-ins (GPS with its paired poses, the
    // recording lifecycle, diagnostics): the QR detections the votes and
    // the mint were computed from, the creator's own log actions, and a
    // debugging visitor's (M1b).
    persistedExtraPrefixes: [
      slicePrefixOf(recordQrDetection.type),
      // Every `tourAuthoring/*` action: placed, measured, settled, finished.
      slicePrefixOf(objectPlaced.type),
      slicePrefixOf(codeLocked.type),
    ],
  });
  return Object.assign(store, {
    listenToDocument: documentListener.startListening,
    draftGate,
  });
}
export type TourViewerStore = ReturnType<
  typeof createTourViewerStore<Record<never, never>>
>;

/** The page's store as the session reaches it: the tour document with its
 *  codes, the creator's code state (`creatorCodes`) and the open tour's
 *  status (`viewerSession`). */
export interface TourViewerPageStore extends CreatorDocumentStore {
  getState(): {
    readonly tourDocument: TourDocumentState;
    readonly creatorCodes: CreatorCodesState;
    readonly creatorSelection: CreatorSelectionState;
    readonly creatorAdd: CreatorAddState;
    readonly tourDraft: TourDraftState;
    readonly viewerSession: ViewerSessionState;
  };
  subscribe(listener: () => void): () => void;
  /** The draft question's edit gate (`draft-edit-gate.ts`). */
  readonly draftGate: DraftEditGate;
}
export type ArController = ReturnType<typeof createEnableGpsArController>;

/**
 * Cross-module calls, late-bound: the modules are wired in an order that
 * cannot satisfy every dependency at construction (the AR entry needs the
 * viewer pipeline, which needs the AR status renderer). `main.ts` creates
 * this object with no-op members and fills each in as its owner module is
 * wired; callers read it at call time. This is what keeps the modules free
 * of import cycles (`check:cycles`). The open path, wired last, takes its
 * calls at construction instead (`ArchiveOpenCalls`, `tour-events.ts`).
 */
export interface TourViewerHooks {
  renderArStatus(): void;
  /** Re-render the AR button (its label depends on the visitor screen's
   *  location gate, which resolves asynchronously). */
  renderArEntry(): void;
  renderAuthorReadout(): void;
  /** A creator's Done in AR (polish round M3, Q-Done): start the finish
   *  if one can start now; false when it cannot (the button then just
   *  leaves). */
  finishFromAr(): boolean;
  tryPlaceTour(): void;
  startAuthorPipeline(): boolean;
  startViewerPipeline(): boolean;
  /** The vote half of a creator's pipeline at a code the tour stores: this
   *  AR entry's vote pieces, the ones the visitor's pipeline votes by
   *  (`viewer-placement.ts`). Null while nothing is wired: no code votes. */
  storedCodeVotes(options: CodeVoteOptions): CodeVoteDeps | null;
  /** The open tour stores a code that can line a creator's visit up
   *  without a GPS fix (its geo and printed size): a refused location may
   *  then start on it (`ar-entry.ts`). */
  creatorCanStartOnCodes(): boolean;
  /** A creator's AR entry asks about the open tour's undecided draft
   *  first, at once: true once it is decided (or there is none); false
   *  says why (a read or a deletion still running, or the question
   *  shown again) and keeps AR unstarted (`creator-draft.ts`'s
   *  `readyForAr`). */
  creatorDraftDecided(): boolean;
  /** A creator's AR visit is running (its world group exists): show the
   *  earlier visits' objects (authoring plan 2026-09-28-0953 §3.2, M2c). */
  beginAuthorVisit(): void;
  /** A creator's AR visit ends: settle it. Called BEFORE the session's
   *  store teardown, which resets the alignment the settle reads. */
  endAuthorVisit(): void;
  /** A creator's tap in AR (an XR select the overlay did not cancel):
   *  select the object under the tap - its target ray from the reticle
   *  driver, or the ring's screen centre when null (authoring plan
   *  2026-09-28-0953 M4; review #4). */
  selectInView(tap: SelectTargetRay | null): void;
  /** A visitor's tap in AR (an XR select the overlay did not cancel):
   *  the pin sheet (station blocks plan B2b, `pin-sheet.ts`). */
  visitorTap(tap: SelectTargetRay | null): void;
  /** A session reached running, or a tour opened into a running session:
   *  derive the scan gate (idle when no session runs). */
  startScanGate(): void;
  /** The visitor's stations (tour kit plan K4): re-judge after a store
   *  change or a camera frame. */
  tickStations(): void;
  /** Every frame of a creator's session, `dtS` seconds after the one before:
   *  the fingers on the selected item (`creator-ar-edit.ts`). */
  tickGestures(dtS: number): void;
  /** One frame of the models' views, their notes and the cutaway chip at
   *  `nowMs` (`model-visitor.ts` `tick`): run again when a station
   *  commits, so they stand against its new pose in that frame. */
  tickModelViews(nowMs: number): void;
  /** A printed code locked in the visitor's AR (its level id). */
  stationCodeLocked(levelId: string): void;
  /** Inside the "Start the tour" tap: unlock the stories' sound. */
  unlockStationAudio(): void;
  /** The AR session ended or the tour closed: the story stops, the HUD
   *  goes; the progress stays with the open tour. */
  stopStations(): void;
}

export function createUnwiredHooks(): TourViewerHooks {
  return {
    renderArStatus: () => undefined,
    renderArEntry: () => undefined,
    renderAuthorReadout: () => undefined,
    tryPlaceTour: () => undefined,
    startAuthorPipeline: () => false,
    startViewerPipeline: () => false,
    storedCodeVotes: () => null,
    creatorCanStartOnCodes: () => false,
    creatorDraftDecided: () => true,
    finishFromAr: () => false,
    beginAuthorVisit: () => undefined,
    endAuthorVisit: () => undefined,
    selectInView: () => undefined,
    visitorTap: () => undefined,
    startScanGate: () => undefined,
    tickStations: () => undefined,
    tickGestures: () => undefined,
    tickModelViews: () => undefined,
    stationCodeLocked: () => undefined,
    unlockStationAudio: () => undefined,
    stopStations: () => undefined,
  };
}

export interface TourViewerSession {
  // --- the open tour (archive-open.ts) ------------------------------------
  session: TourSession | null;
  /** The open tour's authored QR levels — the viewer pipeline's level
   *  source. A view of the store like `currentLevelTexts`: the tour
   *  document's parsed levels (`hostedLevels`, plan M3b), which the
   *  creator's codes read too. Written by `archive-open.ts` only
   *  (`levelsParsed` with its open's generation). */
  readonly currentLevels: ReadonlyMap<string, QrLevel> | null;
  /** The same levels' raw file texts, parseable or not
   *  (`TourSession.levelTexts`): what the hosted zip holds for each code
   *  (code book plan M1). A view of the store: the tour document's hosted
   *  levels (`hostedLevelTexts`, debug-captures plan M3a), which
   *  `archive-open.ts` dispatches with its open's generation. */
  readonly currentLevelTexts: ReadonlyMap<string, string> | null;
  /** The open tour's levels could not be read (their load rejected): they
   *  never come, so the tour has no usable code (`tourCodesUsable`, r857
   *  review #4). Reset when the tour closes. A view of the store like
   *  `currentLevelTexts` (`hostedLevelsUnreadable`). */
  readonly levelsUnreadable: boolean;
  /** The page's store: the tour document's codes and the creator's code
   *  state live there (`creator-codes.ts` reads and writes them). */
  readonly store: TourViewerPageStore;
  /** The tour as the page edits it: the shared `tourDocument` slice
   *  through the page's handle (`creator-document.ts`, D29-D31) - the
   *  open tour's `tour.json` (`manifest()`, null: none, or not loaded
   *  yet), the creator's placed, edited and deleted objects, their pictures
   *  and AR placements. The finish step writes it back, so content already
   *  in the zip survives a re-measure. Not replaced: one per page. */
  readonly tourDocument: CreatorDocument;
  /** The creator's walk in the open tour (scan-pass plan S1,
   *  `tour-read-set.ts`), set when `tour.json` settles: the gallery and
   *  the visitor's download leave it out. Empty with no manifest. */
  scanEntries: ReadonlySet<string>;
  /** Bumped per open; a slower open that finishes after a newer one started
   *  must close itself instead of clobbering the newer session. */
  openGeneration: number;

  // --- shared AR session state (ar-entry.ts) ------------------------------
  qrController: QrController | null;
  /**
   * The session's fused QR pose per code (QR near-frontal pose plan §60):
   * what the viewer votes with and the creator mints from. Created with the
   * controller, dropped at session end.
   */
  fusedPose: FusedPoseSource | null;
  /**
   * Per code, the lock counts of the fused pose (plan §66): the `?debug=1`
   * readout. Replaced at each pipeline start and KEPT at session end, so the
   * last session's counts outlive it until the next one (plan §67 #10).
   */
  fusedTallies: FusedTallies | null;
  /**
   * The creator's print-size check (QR size consensus plan S3a); null for a
   * visitor. Reset at AR session end and at a tour switch.
   */
  printSizeCheck: PrintSizeCheck | null;
  /** Whether the page was opened with `?debug=1` (read once at boot). */
  debug: boolean;
  /** The in-scene glue check (axis+cube on the code) — the one check a human
   *  at the poster can perform; spread alone is precision, not accuracy
   *  (milestone review #8). */
  qrDebugView: QrDebugView | null;
  cameraFrameCount: number;
  /** Levels resolved per decoded text, filled by the viewer pipeline's async
   *  `fetchLevel`. Deriving a code's identity is a hash and therefore async,
   *  while the debug view and the image planes need the answer synchronously —
   *  so the one place that can await it caches it here for both. */
  levelByText: Map<string, QrLevel | null>;
  /** The level id each decoded text resolved to (the open tour's; cleared
   *  with `levelByText`): what the moved-code veto is looked up by. */
  levelIdByText: Map<string, string>;

  // --- the creator setup (creator-setup.ts) --------------------------------
  /** The most recently detected code — the one the stability gate tracks. */
  lastDetectedText: string | null;
  /** The printed size CAPTURED at AR entry — the size the solves actually
   *  used; the input is disabled while running (milestone review #3). */
  activeSizeM: number;
  /** A persistent pipeline error (no detector, controller failure) — shown
   *  with priority so store updates cannot clobber it (milestone review #5). */
  authorErrorText: string | null;
  /** GPS-fix count snapshot taken when THIS session's runtime started: the
   *  gpsData slice has no reset, so the lifetime count would re-open the mint
   *  gate instantly on a re-entry over an alignment blended across two odom
   *  origins (PR #360 review). Only fixes since the snapshot count. */
  gpsSamplesAtSessionStart: number;
  /** The odometry frame's epoch (`qrDetected.frameEpoch`) when THIS
   *  session's runtime started: a visit whose frame changed since (a
   *  tracking restart or loop closure) mixes two frames, so the settle
   *  makes no automatic code-spot decision in it (code book plan M6 v5.1). */
  frameEpochAtSessionStart: number;
  /** Bumped per mint so a stale identity hash cannot install an older
   *  level over a newer one. (The code in hand itself, its measurement and
   *  the visit's sighting of it live in the creator's code module,
   *  `creator-codes.ts`, code book plan M5d-2.) */
  mintGeneration: number;
  /** The open tour's save handle (`tour-document-save.ts`), made at its
   *  first Finish; null before one and once the tour closes. Its newest
   *  bytes are the file the last Finish made, saved at the end of step 4
   *  (and again from its button): their tour.json (what a yes to "did you
   *  upload it?" notes, F19), the `manifest.json` list a second Finish
   *  continues, and whether a save delivered them
   *  (UI round 1, U2: the leave guard). */
  saves: TourSaves | null;
  /** The creator's hit-test reticle for the running session. */
  reticle: HitTestReticleHandle | null;
  /** The scanned mesh of the surroundings under a screen point (x and y from
   *  -1 to 1, y up), in the scene's world: a creator's session with a mesh;
   *  null without one. It reaches 6 m. */
  surfacePick: MeshSurface["pick"] | null;
  /** The visitor's tap listener for the running session (B2b). */
  visitorSelect: { dispose(): void } | null;
  /** The most recent camera frame - what "Capture a photo" encodes, with
   *  the pose it was captured at (the photo is placed with THAT pose). */
  latestFrame: CapturedCameraFrame | null;
  /** The live previews in the running AR visit, one per object id - this
   *  device's and the hosted zip's (rendered as each lands; re-rendering
   *  everything per placement raced itself and re-decoded every photo, M4
   *  review #7). Keyed by id so an edit, a move or a delete finds its
   *  object, and a tap in AR names what it hit. */
  placedPreviews: Map<string, RenderedTourObjects>;
  /** The last placement's outcome (or a draft notice), shown ahead of the
   *  live readout until the next tap; it gates no control (store
   *  dispatches re-render the readout at the frame cadence and erased it
   *  within a frame, M4 review #3). */
  placementNote: string | null;
  /** A frame of the running AR session could not be drawn: the creator's
   *  line says so until the session ends. Its own flag, not a
   *  `placementNote`, which may hold a warning that is said only once. */
  contentNotDrawn: boolean;
  /** Bumped on every AR session end: an async continuation captures it
   *  and must not act on a session it did not start in (M3 review #2). */
  arSessionGeneration: number;

  // --- viewer QR line (viewer-placement.ts) -------------------------------
  viewerQrStatus: QrTrackingStatus | null;
  viewerUnknownCode: string | null;
  viewerUnusableCode: string | null;
  viewerVotedLocks: number;
  viewerLockedText: string | null;
  viewerReprojectionPx: number | null;
  /** The viewer's last NEW fused evaluation - the visitor hint's source
   *  (plan §67 #5: read, never re-evaluated, on render). */
  viewerLastEvaluation: LastEvaluation | null;
  /** Last detection's RMS reprojection error — the on-device quality number. */
  latestReprojectionPx: number | null;
  /** The viewer pipeline's newest decode of any code (epoch ms, the QR
   *  controller's clock), lock or not: the tracker capture gate's burst
   *  opens on it. Null before one and after `endQrPipeline`. */
  qrDecodeAtMs: number | null;
  /** The viewer pipeline's code keep-alive (authoring plan M2b): created
   *  per AR entry with the pipeline, stopped at AR exit (`endQrPipeline`)
   *  and when its tour closes; the status line reads its phase. */
  viewerKeepAlive: QrVoteKeepAlive | null;
  /** The viewer pipeline's per-code vote budget: created per AR entry with
   *  the pipeline, dropped at AR exit, and reset when its tour closes
   *  ({@link endTourCodeVotes}) - the pipeline outlives a tour switch. */
  viewerVoteBudget: QrVoteBudget | null;
  /** This visitor AR entry's vote sink (`viewer-vote-sink.ts`, authoring
   *  plan M2e): created at the entry's start (which clears the solver
   *  overrides), the way every vote and every keep-alive tick reaches the
   *  store, kept across a tour switch and dropped at AR exit (the next
   *  entry's start clears the overrides). Null outside a visitor entry: device fixes then
   *  take the plain `recordGpsEvent`. */
  viewerVoteSink: ViewerVoteSink | null;
  /** This visitor AR entry's moved-code checks (authoring plan
   *  2026-09-28-0953 §3.6, D20, M5c): created with the pipeline, cleared at
   *  a tour switch, dropped at AR exit. */
  movedCodeChecks: MovedCodeChecks | null;
  /** The codes the moved-code check judged moved, by level id, with the
   *  spread the veto was read on: ignored for THIS tour (§7j #13) - kept
   *  across AR entries, cleared at a tour switch ({@link endTourCodeVotes})
   *  and when the check lifts a veto on wider evidence (polish round C5,
   *  `restoreMovedCode`). */
  ignoredCodes: Map<
    string,
    { readonly text: string; readonly vetoSpreadM: number }
  >;
  /** The ignored code the status line names in this AR entry (vetoed, or
   *  seen again); null when none. */
  viewerIgnoredText: string | null;
  /** The code whose voted lock passed the scan gate (`passed` via
   *  `code`); null otherwise. A veto flips the gate to `ignored` only for
   *  THIS code (M5c review M1). */
  scanGateCodeText: string | null;

  // --- placement (viewer-placement.ts) ------------------------------------
  /** Whether the placement still waits for readiness - rendered by
   *  tour-flow. */
  placement: PlacementState;
  /** A failed `tour.json` content render, surfaced in the AR status line
   *  on its own channel (M5 review #5) - `#error` is a sibling of
   *  `#ar-root` and invisible during the session (the milestone-review-#4
   *  trap; PR #366 review). */
  contentError: string | null;
  /** The store subscription while a viewer session runs (flows plan M4). */
  placementUnsubscribe: (() => void) | null;
  /** Whether this session+tour's wait for readiness ended (tracking ready,
   *  or a code lined the tour up): the coaching does not come back. */
  placementAttempted: boolean;

  // --- the scan gate and the placed content (viewer-placement.ts, M5) ------
  /** This AR entry runs without location (QR-first M1b-1): the visitor
   *  declined it, so no GPS fix will come; the gate offers no GPS escape. */
  codesOnly: boolean;
  scanGate: ScanGate;
  /** Cancels the escape clock while the gate scans. */
  cancelEscapeClock: (() => void) | null;
  /** The visitor's content per station (`station-content.ts`): the
   *  tour's items as parts of their stations, drawn only while the store
   *  shows them.
   *  Created with the first part after the gate; disposed at the session's
   *  end and when its tour closes. */
  stationContent: StationContent | null;
  /** Whether this session already attempted the content placement. */
  contentAttempted: boolean;
}

/**
 * End the session's QR pipeline (QR near-frontal pose plan §61): dispose the
 * controller, so a decode or level fetch still in flight reaches no callback
 * - no detection into the next session's window, no status line, no vote -
 * and forget it. Nulling it alone only stopped NEW frames.
 */
export function endQrPipeline(ctx: TourViewerSession): void {
  ctx.qrController?.dispose();
  ctx.qrController = null;
  ctx.fusedPose = null;
  ctx.qrDecodeAtMs = null;
  // The code's keep-alive ends with the AR entry (authoring plan M2b): its
  // pose is in this session's odometry frame, which the next entry resets.
  ctx.viewerKeepAlive?.stop();
  ctx.viewerKeepAlive = null;
  ctx.viewerVoteBudget = null;
  ctx.viewerVoteSink = null;
  // The checks' pins are in this entry's odometry frame; the veto memory
  // (`ignoredCodes`) outlives the entry, the line naming it does not.
  ctx.movedCodeChecks = null;
  ctx.viewerIgnoredText = null;
}

/**
 * A tour closed while the AR entry goes on (`archive-open.ts`): its codes'
 * votes end with it. The keep-alive stops holding the closing tour's code,
 * and every code's vote budget starts again - the budget lives in the
 * pipeline, which outlives the switch, and a reopened tour used to find its
 * code already "voted": its gate passed on a lock that cast nothing, and a
 * spent code never voted again (authoring plan 2026-09-28-0953, M2b
 * review #6). The soft trimming stays on (M2e milestone review #1; the seam
 * contract, rule 3): the closed tour's votes stay in the GPS history until
 * AR exit, and the hard trim back on them would jump the alignment. The
 * moved-code checks and the veto memory are the closing tour's too (D20,
 * M5c; §7j #13: per tour, cleared at a tour switch).
 */
export function endTourCodeVotes(ctx: TourViewerSession): void {
  ctx.viewerKeepAlive?.stop();
  ctx.viewerVoteBudget?.reset();
  ctx.movedCodeChecks?.clear();
  ctx.ignoredCodes.clear();
  ctx.viewerIgnoredText = null;
}

/**
 * Whether the moved-code check made the viewer ignore this decoded text's
 * code: its level id is in the veto memory (`ignoredCodes`, per tour, kept
 * across AR entries). The one reading of that memory: the viewer pipeline's
 * `isIgnored` and the status line's hint guard both use it, never
 * `viewerIgnoredText`, which names only the latest veto of this AR entry.
 */
export function isCodeIgnored(
  ctx: Pick<TourViewerSession, "levelIdByText" | "ignoredCodes">,
  text: string,
): boolean {
  const id = ctx.levelIdByText.get(text);
  return id !== undefined && ctx.ignoredCodes.has(id);
}

/**
 * Whether a decode or detection of this text opens the tracker capture
 * gate's burst. Not for a code the session already knows it cannot use:
 * one with no level in this tour (`levelByText` null), one whose level
 * cannot lock (`isLockableLevel`: no print size, or never minted so no
 * geo to vote with), or one the moved-code check ignores. A text not
 * resolved yet may be the tour's, so it opens the burst: the decodes its
 * lock needs then run at full cadence.
 */
export function codeOpensBurst(
  ctx: Pick<
    TourViewerSession,
    "levelByText" | "levelIdByText" | "ignoredCodes"
  >,
  text: string,
): boolean {
  if (!ctx.levelByText.has(text)) return true;
  const level = ctx.levelByText.get(text);
  return (
    level !== null &&
    level !== undefined &&
    isLockableLevel(level) &&
    !isCodeIgnored(ctx, text)
  );
}

/** The page's session object; `store` holds its tour document (the
 *  page's store; a fresh one in tests that need no other). */
export function createTourViewerSession(
  store: TourViewerPageStore = createTourViewerStore(),
): TourViewerSession {
  const document = () => selectTourDocument(store.getState());
  const ctx: TourViewerSession = {
    session: null,
    get currentLevels() {
      return hostedLevels(document());
    },
    get currentLevelTexts() {
      return hostedLevelTexts(document());
    },
    get levelsUnreadable() {
      return hostedLevelsUnreadable(document());
    },
    store,
    tourDocument: createCreatorDocument(store),
    scanEntries: new Set(),
    openGeneration: 0,
    qrController: null,
    fusedPose: null,
    fusedTallies: null,
    printSizeCheck: null,
    debug: false,
    qrDebugView: null,
    cameraFrameCount: 0,
    levelByText: new Map(),
    levelIdByText: new Map(),
    lastDetectedText: null,
    activeSizeM: AUTHOR_DEFAULT_SIZE_M,
    authorErrorText: null,
    gpsSamplesAtSessionStart: 0,
    frameEpochAtSessionStart: 0,
    mintGeneration: 0,
    saves: null,
    arSessionGeneration: 0,
    reticle: null,
    surfacePick: null,
    visitorSelect: null,
    latestFrame: null,
    placedPreviews: new Map(),
    placementNote: null,
    contentNotDrawn: false,
    viewerQrStatus: null,
    viewerUnknownCode: null,
    viewerUnusableCode: null,
    viewerVotedLocks: 0,
    viewerLockedText: null,
    viewerReprojectionPx: null,
    viewerLastEvaluation: null,
    latestReprojectionPx: null,
    qrDecodeAtMs: null,
    viewerKeepAlive: null,
    viewerVoteBudget: null,
    viewerVoteSink: null,
    movedCodeChecks: null,
    ignoredCodes: new Map(),
    viewerIgnoredText: null,
    scanGateCodeText: null,
    placement: { kind: "idle" },
    contentError: null,
    placementUnsubscribe: null,
    placementAttempted: false,
    codesOnly: false,
    scanGate: { kind: "idle" },
    cancelEscapeClock: null,
    stationContent: null,
    contentAttempted: false,
  };
  return ctx;
}
