/**
 * The creator's AR setup (guided-setup plan M3; the QR-pose plan's "author
 * mode" until 2026-09-08): the panel inside `#ar-root` that guides the
 * creator through measuring the hung code (the mint gate: stable pose plus
 * GPS alignment), keeps the measured level in the session, and on FINISH
 * rebuilds the hosted zip in the browser with `qr/<id>.json` and
 * `tour.json` added (DEC-N6), ends the AR session, and hands the creator
 * the download in step 5 - a fresh tap, because a download needs its own
 * user gesture. The manual "download the JSON and add it to the zip" hand-
 * off of the flows plan is gone: the zip is the artefact.
 *
 * The tracking controller is (re)created per AR entry so the printed-size
 * input is captured once at start; the one mid-session change is adopting
 * the print size the phone measured (QR size consensus plan S3a), which
 * restarts the pipeline at that size and drops the old detections.
 *
 * Since the code book refactor plan's M2 this file is the COMPOSITION ROOT:
 * it wires the `creator-*.ts` modules (draft, previews, alignment picks,
 * move prompt, placement, measuring, settle, finish, hand-off), keeps the
 * readout that joins them, and returns the hooks `main.ts` and
 * `ar-entry.ts` call. Each module owns its state; the hooks fan out to
 * their `endVisit` / `reset`.
 */

import {
  finishErrorLine,
  finishFailed,
  finishProgressLine,
  finishRunning,
  finishWaitsForMeasurement,
} from "./finish-status.js";
import {
  AUTHOR_DEFAULT_SIZE_M,
  type MintAlignmentInfo,
} from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";

import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectQrFusedEntries,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";

import {
  changedSinceFinish,
  finishButtonText,
  hideFinishForResult,
  leaveNeedsConfirm,
  leaveQuestion,
  type FinishGuardInput,
} from "./finish-guard.js";

import { wireCreatorHandoff } from "./creator-handoff.js";
import { wireCreatorDebugSave } from "./creator-debug-save.js";
import type { TourHost } from "./tour-host.js";
import { wireCreatorCodes, type CreatorCodes } from "./creator-codes.js";
import type { LeftOutKind } from "./authoring-draft.js";
import { wireCreatorDraft } from "./creator-draft.js";
import { tourFileKeyOfFile } from "./tour-session.js";
import {
  notShownNote,
  readTourFileBytes,
  wireCreatorPreviews,
  type CreatorPreviewDrawings,
} from "./creator-previews.js";
import { wireCreatorAlignmentPicks } from "./creator-alignment-picks.js";
import {
  wireCreatorPlacement,
  type CreatorPlacementDom,
} from "./creator-placement.js";
import { wireCreatorMeasuring } from "./creator-measuring.js";
import { wireCreatorSettle } from "./creator-settle.js";
import { wireCreatorFinish } from "./creator-finish.js";
import {
  reticleNueOf,
  wireCreatorStations,
  type CreatorStationsDom,
} from "./creator-stations.js";
import { stationKey } from "./station-key.js";
import { undoSettle, wireCreatorUndo } from "./creator-undo.js";
import type { CreatorUndoDom, UndoOffer } from "./creator-undo.js";
import { settleUndone } from "./tour-authoring-actions.js";
import { visitorPosition } from "./visitor-position.js";

import { newObjectId } from "./content-placement.js";

import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import type { SelectTargetRay } from "gps-plus-slam-app-framework/ar";

import { draftObjectWrites } from "./draft-actions.js";
import { refusedByDraft } from "./draft-edit-gate.js";

import type { SummaryPanel } from "./summary-panel.js";
import { createVisitLog } from "./visit-log.js";
import { wireObjectEditing } from "./object-editing.js";
import type { ArAddHost } from "./ar-add-host.js";
import type { ArEditLoader } from "./ar-edit-loader.js";
import type {
  ArGestureLayerHost,
  ArGestureWriteHost,
  SurfaceAt,
} from "./ar-gesture-host.js";
import { wireCreatorArAdd } from "./creator-ar-add.js";
import { wireCreatorArEdit } from "./creator-ar-edit.js";
import {
  selectCreatorFingers,
  selectCreatorSelected,
  selectCreatorStationSheet,
} from "./creator-selection-slice.js";
import { createSelectionMark } from "./selection-mark.js";
import type { ObjectListView } from "./object-list.js";
import type { ViewerMode } from "./mode.js";
import {
  archiveSizeNote,
  authorStatusLine,
  finishBlockedHint,
  finishBlockedLead,
  codeTourLine,
  creatorScanCardShown,
  CREATOR_SCAN_CARD,
  NO_TOUR_PLACING_LOCKED,
  setupHint,
  TOUR_BROKEN_PLACING_LOCKED,
  TOUR_LOADING_PLACING_LOCKED,
} from "./qr-author-mode.js";

import { createPrintSizeCheck } from "./print-size-check.js";
import {
  CONTENT_NOT_DRAWN,
  MOVED_CODE_SENTENCE,
  type CodeVoteDeps,
  type CodeVoteOptions,
} from "./qr-viewer-mode.js";
import { deviceGpsQuality } from "./device-gps-quality.js";
import type { ScanOpen } from "./scan-open.js";
import type { TourViewerSeams } from "./seams.js";

import {
  type ArController,
  type TourViewerSession,
  type TourViewerStore,
} from "./tour-viewer-session.js";
import {
  selectManifestStatus,
  selectTourLabel,
} from "./viewer-session-slice.js";
import type { Wizard } from "./wizard.js";
import { writeSideM } from "./printed-side.js";
import {
  onlyCreatorCodesChanged,
  type CreatorCodesState,
} from "./creator-codes-slice.js";

/** What a Done says while a code is being measured (PR #598 review); the
 *  save then starts by itself (r837 review #2). */
const DONE_WAITS_FOR_MEASURING =
  "A code is being measured - the tour saves as soon as it is measured.";

/** Said when AR ends, or Done is tapped, over a text that was refused. The
 *  item it belongs to may not be the selected one. */
const TYPED_NOT_SAVED =
  "A text you typed is not saved. It is still in its field: in AR, tap Edit on that item or station.";

/**
 * Whether an AR session is live, from the controller's status.
 *
 * `starting` counts: the camera is coming up and the creator is already
 * looking through the overlay. `stopping` counts for the mirror-image
 * reason - the session is still composited while it tears down.
 */
export function arSessionLive(status: string): boolean {
  return status === "starting" || status === "running" || status === "stopping";
}

export interface CreatorSetupDom {
  /** The setup panel inside `#ar-root` (DOM overlay). Shown for a creator
   *  on the whole page, because `status` is where a REFUSED AR entry says
   *  why - and a refused entry never starts a session. */
  panel: HTMLElement;
  /** The AR-only buttons inside the panel. Hidden unless a session is
   *  live: on a desktop they sat greyed out under an "AR not supported"
   *  button, misaligned and meaningless (second testing session, F11). */
  controls: HTMLElement;
  /** Step 4's tail: the rebuilt zip's status and save (F10). Outside
   *  `#ar-root` - the Finish saves the zip once the session has ended. */
  finishBlock: HTMLElement;
  /** The "put it back where the old one is" copy, revealed once the zip
   *  has actually been saved. Was step 6 until the flow rework. */
  replaceHelp: HTMLElement;
  /** The replace instructions for Dropbox, GitHub and OneDrive... */
  replaceHelpGeneric: HTMLElement;
  /** ...and a Drive tour's own numbered steps with the zip's name, written
   *  here (Drive replace plan §2 decision 1). */
  replaceHelpDrive: HTMLElement;
  /** Step 6's Drive address button (`creator-handoff.ts`). */
  replaceDriveCopy: HTMLButtonElement;
  /** Step 6's "Save the debug data" (`creator-debug-save.ts`): its block,
   *  line, button and status. */
  debugSave: HTMLElement;
  debugSaveText: HTMLElement;
  debugSaveButton: HTMLButtonElement;
  debugSaveStatus: HTMLElement;
  /** The question after a download-only Finish (F19, `creator-handoff.ts`). */
  uploadAsk: HTMLElement;
  uploadAskText: HTMLElement;
  uploadYes: HTMLButtonElement;
  uploadNo: HTMLButtonElement;
  /** The printed side length - lives in the print step (DEC-F2). */
  sizeInput: HTMLInputElement;
  /** The print step's "Settings" block holding that field (r820 R7). */
  printSettings?: { open: boolean };
  /** The print step, opened when the size error points at it. */
  printPanel: HTMLDetailsElement;
  status: HTMLElement;
  finishButton: HTMLButtonElement;
  /** "Keep the debug data in the tour file" (scan-pass plan S1, S-D10):
   *  shown beside Finish only for a tour that carries entries visitors
   *  never read; unticked (the default), the Finish leaves them out. */
  keepScanRow: HTMLElement;
  keepScanInput: HTMLInputElement;
  /** Step 5 on the page (outside the overlay): where the download lands. */
  finishStatus: HTMLElement;
  downloadButton: HTMLButtonElement;
  /** The placement controls (inside the overlay): the list of what can be
   *  added (`creator-ar-add.ts`), a short text's words, a photo of the
   *  current camera frame. */
  addButton: HTMLButtonElement;
  /** Its word. Absent in the node tests that do not need it. */
  addLabel?: Pick<HTMLElement, "textContent">;
  pinLabel: HTMLInputElement;
  /** The pin text's "12 / 40" beside the field (`pin-text.ts`). Absent in
   *  the node tests that do not need it. */
  pinLabelCount?: HTMLElement;
  /** The pin's optional description and its "12 / 160"
   *  (`creator-placement.ts`). Absent in the node tests that do not need
   *  them. */
  pinDescription?: HTMLTextAreaElement;
  pinDescriptionCount?: HTMLElement;
  pinSave: HTMLButtonElement;
  pinCancel: HTMLButtonElement;
  photoButton: HTMLButtonElement;
  /** "New station here" beside the placement chips
   *  (`creator-placement.ts`). Absent in the node tests that do not need
   *  it. */
  newStationButton?: NonNullable<CreatorPlacementDom["newStationButton"]>;
  /** The strip's persistent Undo and its label
   *  (`creator-undo.ts`). Absent in the node tests that do not need it. */
  undoButton?: HTMLButtonElement;
  undoLabel?: Pick<HTMLElement, "textContent">;
  /** The "unsaved work is still on this device" offer (F13). */
  draftOffer: HTMLElement;
  draftOfferText: HTMLElement;
  draftRestore: HTMLButtonElement;
  draftDismiss: HTMLButtonElement;
  draftDiscard: HTMLButtonElement;
  /** The print-size offer inside the panel (QR size consensus plan S3a):
   *  its own element, because `status` is rewritten on every dispatch. */
  sizeOffer: HTMLElement;
  sizeOfferText: HTMLElement;
  sizeOfferUse: HTMLButtonElement;
  sizeOfferKeep: HTMLButtonElement;
  /** The placed objects' list with Edit text, Move and Delete (authoring
   *  plan 2026-09-28-0953 §3.4, M4): `object-list.ts`'s view. */
  objectList: ObjectListView;
  /** The open station's line above the action strip
   *  (`creator-stations.ts`). Absent in the node tests that do not need it:
   *  a detached stand-in. */
  stationLine?: CreatorStationsDom;
  /** The scan card the visitor reads at the gate, in the creator's own
   *  variant (look at the printed code first, with a close button). In a
   *  creator's session this file is its one writer; `ar-entry.ts` writes it
   *  for a visitor. Absent in the node tests that do not need it. */
  scanCard?: {
    root: Pick<HTMLElement, "hidden">;
    title: Pick<HTMLElement, "textContent">;
    line: Pick<HTMLElement, "textContent">;
    close: Pick<HTMLElement, "addEventListener">;
  };
}

/** The creator's page as the gestures' writer and the AR edit commands take
 *  it: handed to both as it is. */
interface CreatorGestures extends ArGestureWriteHost {
  /** The scanned mesh under a screen point, in the gestures' coordinates:
   *  what `ar-edit/ar-ground.ts` asks. Null where there is none. */
  readonly surfaceAt: SurfaceAt;
  /** The tour changed: the previews and the panel follow. */
  readonly changed: () => void;
  /** `ObjectEditing.pictureKept`. */
  readonly pictureKept: (id: string) => Promise<boolean>;
  /** The strip's Undo takes this step back. */
  readonly offerUndo: (offer: UndoOffer) => void;
}

/** What the list behind "Add" does on the page (`creator-ar-add.ts`). */
type CreatorAdds = Pick<ArAddHost, "startText" | "place">;

/** Properties, not methods: they are handed to the hooks object unbound. */
export interface CreatorSetup {
  /** What the list behind "Add" does. */
  readonly adds: CreatorAdds;
  /** The one owner of the codes (`creator-codes.ts`): the code in hand,
   *  its measurement and the book, read and written only through it. */
  readonly codes: CreatorCodes;
  renderAuthorReadout: () => void;
  /** Every code this page measured or took (code book plan M4d): the
   *  print step counts them with the hosted ones. */
  measuredCodeIds: () => string[];
  /** True while leaving (the page, or for another tour) should ask first:
   *  a rebuilt tour file was not saved (UI round 1, U2, `finish-guard`). */
  leaveNeedsConfirm: () => boolean;
  /** The question to ask then (`finish-guard`'s `leaveQuestion`). */
  leaveQuestion: () => string;
  /** Creates the author tracking controller for THIS AR entry; false (with
   *  the reason in the panel) keeps AR unstarted. */
  startAuthorPipeline: () => boolean;
  /** The open tour stores a code that can line a visit up without a GPS
   *  fix: a refused location may start on it (`ar-entry.ts`). */
  creatorCanStartOnCodes: () => boolean;
  /** The AR entry's question about the open tour's draft
   *  (`TourViewerHooks.creatorDraftDecided`). */
  creatorDraftDecided: () => boolean;
  /** A tour closed: step 5's download and status are stale (M3 review #6). */
  resetFinishStep: () => void;
  /** A creator's AR visit runs: show the earlier visits' objects. */
  beginAuthorVisit: () => void;
  /** A creator's AR visit ends: settle it (before the store teardown). */
  endAuthorVisit: () => void;
  /** A tour opened and its manifest settled: load any draft for it, and
   *  either offer what is not already hosted or delete a spent one. */
  presentDraftForTour: (tourUrl: string) => void;
  /** Delete the changes of one kind that the draft keeps without offering them
   *  (`kept-changes-view.ts`); whether that landed. */
  deleteKeptChanges: (kind: LeftOutKind) => Promise<boolean>;
  /** A tour refused as an older format: delete this device's draft for
   *  it (`CreatorDraft.forgetRefused`); true when there was one. */
  forgetRefusedDraft: (tourUrl: string) => Promise<boolean>;
  /** A tap in AR (an XR `select` the overlay did not cancel): select the
   *  object under the tap (its target ray; the screen centre when null),
   *  or clear the selection on a miss. */
  selectInView: (tap: SelectTargetRay | null) => void;
  /** What the fingers' edits in AR read and write
   *  (`ar-edit/ar-gesture-write.ts`, `ar-edit/ar-edit-commands.ts`). */
  readonly gestures: CreatorGestures;
  /** The creator's Done in AR: start a Finish if one can start now
   *  (polish round M3, Q-Done). True when the session stays: a finish
   *  started, or one waits a moment for a code being measured. */
  finishNow: () => boolean;
  /** Every camera frame of a creator's session: the open station's line
   *  and ring (`creator-stations.ts`). */
  tickStations: () => void;
  /** Every frame of a creator's session: the fingers on the selected item
   *  (`creator-ar-edit.ts`). */
  tickGestures: (dtS: number) => void;
  /** The tour's name from step 3's field (plan W2): a change of the tour
   *  document, saved by the next Finish like any other. Null when taken
   *  (or the same name), else why not, in words (over 80 characters). */
  renameTour: (name: string) => string | null;
}

/** The strip's Undo elements, or inert stand-ins for the node tests that
 *  build the setup without them. */
function undoChip(
  dom: Pick<CreatorSetupDom, "undoButton" | "undoLabel">,
): CreatorUndoDom {
  return {
    button: dom.undoButton ?? {
      disabled: true,
      hidden: true,
      addEventListener: () => undefined,
    },
    label: dom.undoLabel ?? { textContent: "" },
  };
}

export function wireCreatorSetup(deps: {
  ctx: TourViewerSession;
  mode: ViewerMode;
  /** The set of codes changed: the print step re-reads them (F16). */
  onCodesChanged?: () => void;
  arStore: TourViewerStore;
  arController: ArController;
  seams: TourViewerSeams;
  wizard: Wizard;
  dom: CreatorSetupDom;
  /** Opens this tour's draft namespace, or resolves undefined where there
   *  is no persistence (no OPFS, blocked site data, a quota wall). */
  openDraftStore?: (key: string) => Promise<DraftFileStore | undefined>;
  /** Step 4's scan-to-open (`scan-open.ts`, owned by `archive-open`):
   *  fed every detection, asked what to say about the code in view. */
  codeTour?: Pick<ScanOpen, "onDetection" | "status" | "relation">;
  /** The summary after Finish (authoring plan 2026-09-28-0953 M3b,
   *  `summary-panel.ts`); none in the node tests that do not need it. */
  summary?: Pick<SummaryPanel, "show" | "hide">;
  /** The vote half of the pipeline at a code the tour stores: the
   *  viewer placement's (`storedCodeVotes`), so a code votes for a
   *  creator by the visitor's path. Absent or null: no code votes, and
   *  only device fixes line the session up. */
  codeVotes?: (options: CodeVoteOptions) => CodeVoteDeps | null;
  /** The host chosen in step 1, for step 6's replace steps (polish round
   *  M2); absent in the node tests that do not need it. */
  host?: () => TourHost | null;
  /** Re-render the AR button: it reads the finish (polish round M3). */
  renderArEntry?: () => void;
  /** Runs first in every Finish's start: the page commits what is still
   *  in a field (the tour's name, whose "change" a tap may not fire). */
  beforeFinish?: () => void;
  /** The previews' world door and stands (`creator-previews.ts`); the
   *  page's own unless a node test injects them (node has no canvas). */
  previewDrawings?: CreatorPreviewDrawings;
  /** The sheet that edits the selection in AR (`creator-ar-edit.ts`):
   *  its code, and where it stands on the page. Absent in the node tests
   *  that do not need it: "Edit" then opens nothing. */
  arEdit?: {
    loader: ArEditLoader;
    root: HTMLElement;
    outcome: readonly HTMLElement[];
    /** The page's address, which may set the gestures' numbers. */
    search: string;
  };
}): CreatorSetup {
  const { ctx, mode, arStore, arController, seams, wizard, dom } = deps;
  /** The creator's AR selection, from the store (`creator-selection-slice.ts`):
   *  the previews, the ring and the place buttons read it there. */
  const selectedInAr = (): string | null =>
    selectCreatorSelected(ctx.store.getState());
  const codeTour: Pick<ScanOpen, "onDetection" | "status" | "relation"> =
    deps.codeTour ?? {
      onDetection: () => undefined,
      status: () => ({ kind: "quiet" }),
      // The node tests' stand-in: every code is the open tour's, so it is
      // measured as soon as the gate opens (`main.ts` always passes the
      // real scan-to-open).
      relation: () => "this-tour",
    };
  const creator = mode === "creator";
  const openDraftStore =
    deps.openDraftStore ?? (() => Promise.resolve(undefined));

  /**
   * The creator's AR visits, page-side (authoring plan 2026-09-28-0953 §3.3
   * and §7 #4, M3b): the store forgets a visit's walk and alignment at its
   * end, and the summary after Finish needs every visit. Filled at each
   * settle, written to the draft one file per visit, restored with a
   * restored draft, emptied when the tour closes.
   */
  const visitLog = createVisitLog();
  /** This page load's id: a visit id is this plus the visit's generation,
   *  which restarts at 0 on every load (`newVisitId`). */
  const pageId = newObjectId();
  /** The one owner of the codes (`creator-codes.ts`, plan M4a). */
  const codes = wireCreatorCodes({
    ctx,
    onIdsChanged: () => deps.onCodesChanged?.(),
  });
  /** The running visit's per-moment alignments (owner decision D33,
   *  `creator-alignment-picks.ts`). */
  const alignmentPicks = wireCreatorAlignmentPicks({
    arStore,
    codes,
    alignmentInfo: () => authorAlignmentInfo(),
  });
  /** The tour's on-device draft (`creator-draft.ts`): the offer, the
   *  ordered writes, the rejections and the move prompt's answers. */
  const draft = wireCreatorDraft({
    ctx,
    dom,
    openDraftStore,
    visitLog,
    codes,
    wizard,
    sessionLive,
    syncPreviews: () => {
      previews.sync();
    },
    render: () => {
      renderAuthorReadout();
    },
  });
  // The draft follows the tour document (`tour-document-draft.ts`): every
  // edit, placement, delete, undo and restore is written by the document's
  // listener, after the reducer - the writes the desktop editor's draft
  // makes for the same changes (`draft-actions.ts`).
  ctx.tourDocument.follow({
    ...draftObjectWrites(draft),
    saveSettings: (settings) => draft.saveSettings(settings),
    settingsUnsaved: () => draft.settingsUnsaved(),
    saveCodes: (record) => draft.saveCodes(record),
    saveFiles: (files) => draft.saveFiles(files),
  });
  /** The placed objects' previews and the earlier visits' frame
   *  (`creator-previews.ts`). */
  const previews = wireCreatorPreviews({
    ctx,
    arStore,
    seams,
    creator,
    objects: () => editing.shownObjects(),
    selected: () => selectedInAr(),
    // Said in the list's note, held as an action's outcome: an item
    // missing from the AR scene with no word sends the creator looking
    // for it. Called after a render settles, never during this wiring;
    // a report, so it never takes a held Undo away (it waits), worded
    // from the items missing when it is said.
    notShown: () => {
      editing.report(() => notShownNote(previews.notShownNow()));
    },
    ...(deps.previewDrawings === undefined
      ? {}
      : { drawings: deps.previewDrawings }),
  });

  dom.panel.hidden = !creator;
  // ONE TAP, ONE EVENT (the PhysicsDemo pattern, `ar-mode.ts`): a tap on
  // the DOM overlay fires a DOM click AND an XR select, and a select picks
  // the object under the ring (M4) - so a tap on Delete would also select
  // whatever stands behind the button. Cancelling `beforexrselect` on the
  // panel suppresses only the XR half, and only for taps on the panel.
  dom.panel.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });
  writeSideM(dom.sizeInput, AUTHOR_DEFAULT_SIZE_M);

  // The print-size check (QR size consensus plan S3a): measures the printed
  // code by parallax while the creator walks; reset per AR session and per
  // tour (ar-entry, archive-open).
  ctx.printSizeCheck = createPrintSizeCheck({
    estimate: (text) =>
      seams.estimateQrPrintSize(selectQrFusedEntries(arStore.getState(), text)),
  });

  /** True while the AR session is up: what gates the controls and the live
   *  measuring readout. Read from the controller rather than tracked, so
   *  it cannot drift out of step with the session it describes. */
  function sessionLive(): boolean {
    return arSessionLive(arController.getState().status);
  }

  /** The settle's inputs beside the alignment: what a move and a new
   *  pin's facing go through, so both take the code correction the visit's
   *  end would. */
  const settleInputs = () => ({
    mintedLevel: codes.inHand(),
    measurement: codes.measurement(),
    sighting: settle.sightingForEdits(),
    gpsAccuracyM: authorAlignmentInfo().gpsAccuracyM,
  });
  /** The object list and its actions (authoring plan 2026-09-28-0953
   *  §3.4, M4): edit, move and delete over the same in-memory state the
   *  placement fills, and the selection a tap in AR makes. */
  const loadPicture = (path: string): Promise<Blob> =>
    readTourFileBytes(ctx, path);
  const editing = wireObjectEditing({
    // Object mode moves the place buttons aside (polish round M3).
    selectionChanged: () => {
      renderAuthorReadout();
    },
    ctx,
    arStore,
    view: dom.objectList,
    getArWorldGroup: () => seams.getArWorldGroup(),
    sessionLive,
    placementAllowed: () => placement.allowed(),
    noteMoved: (id) => alignmentPicks.noteMoved(id),
    settleLate: (visit, id) => {
      settleLate(visit, id);
    },
    settleInputs,
    drawnThrough: (geo) => previews.drawnThrough(geo),
    codes: () => codes.storedPoses(),
    // A deleted photo's picture, from the opened file (an Undo after a
    // Finish wrote the delete needs it).
    loadPicture,
    schedule: (fn, ms) => seams.schedule(fn, ms),
    syncPreviews: () => {
      previews.sync();
    },
    renderAuthorReadout: () => {
      renderAuthorReadout();
    },
    offerUndo: (offer) => {
      undo.offer(offer);
    },
    openSheet,
  });

  /** Opens the sheet about the selection. */
  function openSheet(): void {
    // Back at the text, the next Done tells of it again.
    typedTextSaid = false;
    arEdit?.open();
  }

  /** The tour changed: the previews and the panel follow. */
  function tourEdited(): void {
    previews.sync();
    renderAuthorReadout();
  }

  const gestures: CreatorGestures = {
    drawn: (id) => {
      const entry = editing.shownObjects().find((o) => o.object.id === id);
      if (entry === undefined || !sessionLive()) return null;
      const state = arStore.getState();
      return {
        visit: ctx.arSessionGeneration,
        alignment: selectAlignmentMatrix(state),
        zero: selectZeroReference(state),
        object: entry.object,
        placement: entry.placed?.placement,
        drawnThrough: previews.drawnThrough(entry.object.geo),
      };
    },
    surfaceAt: (ndc) => {
      const hit = ctx.surfacePick?.(ndc) ?? null;
      const group = seams.getArWorldGroup();
      if (hit === null || group === null) return null;
      // The group turns about up only, so what faces up in one frame does
      // in the other.
      const [north, up, east] = group
        .worldToLocal(hit.position.clone())
        .toArray();
      return { x: east, y: up, z: -north, up: hit.normal.y };
    },
    refuses: (id, kind) => editing.refusesGesture(id, kind),
    editPose: (id, change, kind) => editing.editPose(id, change, kind),
    changed: tourEdited,
    pictureKept: (id) => editing.pictureKept(id),
    offerUndo: (offer) => {
      undo.offer(offer);
    },
  };

  /** What a tap in AR hits: each item by what draws it. */
  const pickInAr = (
    tap: Parameters<TourViewerSeams["pickObjectInView"]>[1],
  ): string | null =>
    seams.pickObjectInView(
      new Map(
        [...ctx.placedPreviews].map(([id, preview]) => [id, preview.root]),
      ),
      tap,
    );

  /** A tap in AR picked this item, or nothing. */
  function pickedInAr(id: string | null): void {
    editing.select(id);
    // An "Edit" may be next, and an earlier try may have found no
    // connection.
    if (selectedInAr() !== null) arEdit?.ahead();
  }

  /** What the sheet and the fingers' layer tell the page alike. */
  const arEditSays = {
    ctx,
    log: (action: Parameters<ArGestureLayerHost["log"]>[0]) => {
      arStore.dispatch(action);
    },
    say: (text: string) => {
      editing.announce(text);
    },
    sayWritten: ((writes, outcome) =>
      editing.announceWritten(
        writes,
        outcome,
      )) satisfies ArGestureLayerHost["sayWritten"],
  };

  /** The editing of the selection: its sheet and the fingers' layer
   *  (`creator-ar-edit.ts`). */
  const arEdit =
    deps.arEdit === undefined
      ? null
      : wireCreatorArEdit({
          loader: deps.arEdit.loader,
          host: {
            ...arEditSays,
            root: deps.arEdit.root,
            outcome: deps.arEdit.outcome,
            changed: gestures.changed,
            pictureKept: gestures.pictureKept,
            offerUndo: gestures.offerUndo,
            loadPicture,
            remove: (id) => {
              editing.remove(id);
            },
          },
          fingers: {
            ...gestures,
            ...arEditSays,
            root: deps.arEdit.root,
            search: deps.arEdit.search,
            camera: () => (sessionLive() ? seams.getViewerCamera() : null),
            worldGroup: () => seams.getArWorldGroup(),
            rootOf: (id) => ctx.placedPreviews.get(id)?.root ?? null,
            pick: (ndc) => pickInAr({ ndc }),
            select: pickedInAr,
          },
        });

  /** Whether a Done has told of the refused text in this visit, and the
   *  sheet was not opened since. */
  let typedTextSaid = false;
  /** Whether the sheet, open or closed, keeps a typed text that was
   *  refused. */
  const holdsTypedText = () => arEdit?.holdsText() === true;
  /** Closes the sheet before a Finish, which reads the tour and refuses
   *  every edit. True when a typed text was refused: it is said, and the
   *  creator stays, once. */
  function typedTextWaits(): boolean {
    arEdit?.close();
    if (typedTextSaid || !holdsTypedText()) return false;
    typedTextSaid = true;
    editing.announce(TYPED_NOT_SAVED);
    return true;
  }

  /** The strip's persistent Undo: a delete, a move, an edit of an item
   *  or a station in the sheet, or a settle's automatic code change, while it is the document's
   *  last step. */
  const undo = wireCreatorUndo({
    tour: ctx.tourDocument,
    dom: undoChip(dom),
    locked: () => finishRunning(ctx.tourDocument.state()),
    // Object mode: the selected item's card takes the strip's place. What
    // was just done to the item can still be taken back.
    aside: () => selectedInAr() !== null,
    finishesWritten: () => settle.finishesWritten(),
  });
  /** The last settle's offer, by its visit: a failed Finish that forgets
   *  that settle withdraws it (`withdrawUndo`). */
  let settleOffer: { visit: number; offer: UndoOffer } | null = null;

  if (creator) {
    // Alignment arrives via GPS dispatches, not via controller state - the
    // readout must follow the store, or "waiting for GPS alignment" sticks.
    // So does the zero, which the previews from geo wait for.
    let seen = arStore.getState();
    arStore.subscribe(() => {
      const before = seen;
      seen = arStore.getState();
      // A held code's sightings dispatch about once per stable QR frame.
      // Of the creator's code state the readout reads the hand, its
      // measurement and which code the visit has seen (the entry hint); a
      // dispatch that moved only the rest is shown at the next one, as it
      // was while the codes lived outside the store (r902 review #1).
      if (
        onlyCreatorCodesChanged(before, seen) &&
        sameForTheReadout(before.creatorCodes, seen.creatorCodes)
      ) {
        return;
      }
      alignmentPicks.sync();
      if (
        previews.waitingForZero() &&
        selectZeroReference(arStore.getState()) !== null
      ) {
        previews.sync();
      }
      renderAuthorReadout();
    });
  }

  /** Whether the readout reads the same of the creator's code state in
   *  both (see the subscription above). */
  function sameForTheReadout(
    a: CreatorCodesState,
    b: CreatorCodesState,
  ): boolean {
    return (
      a.hand === b.hand &&
      a.handMeasurement === b.handMeasurement &&
      (a.visitSighting?.levelId ?? null) === (b.visitSighting?.levelId ?? null)
    );
  }

  /** The last quality read, by the history it was read from: the store's
   *  arrays are immutable, so the same array and start read the same - and
   *  the readout asks on every camera frame, while a fix arrives about once
   *  a second. */
  let qualityMemo: {
    positions: readonly unknown[];
    start: number;
    quality: ReturnType<typeof deviceGpsQuality>;
  } | null = null;
  function sessionDeviceQuality(
    positions: ReturnType<typeof selectGpsPositions>,
    start: number,
  ): ReturnType<typeof deviceGpsQuality> {
    if (qualityMemo?.positions !== positions || qualityMemo.start !== start) {
      qualityMemo = {
        positions,
        start,
        quality: deviceGpsQuality(positions.slice(start)),
      };
    }
    return qualityMemo.quality;
  }

  /**
   * The mint gate's view of the alignment: this session's DEVICE fixes and
   * their median accuracy. A code's votes share the GPS history; counted,
   * they would open the mint on votes alone and stamp every code minted
   * after them with fixes and an accuracy no GPS gave (`device-gps-quality.ts`).
   */
  function authorAlignmentInfo(): MintAlignmentInfo {
    const state = arStore.getState();
    const device = sessionDeviceQuality(
      selectGpsPositions(state),
      ctx.gpsSamplesAtSessionStart,
    );
    return {
      hasMatrix: selectAlignmentMatrix(state) !== null,
      sampleCount: device.fixes,
      ...(device.accuracyM === null ? {} : { gpsAccuracyM: device.accuracyM }),
    };
  }

  /** A code the tour stores voted in this visit (its votes stand: a veto
   *  or a new odometry frame sets the count back to 0). */
  function codeVoted(): boolean {
    return ctx.viewerVotedLocks > 0;
  }

  /** The creator closed the scan card in this AR visit. Transient UI
   *  that nothing else reads, so it stays outside the store; each visit
   *  starts with it open again (`endAuthorVisit`). A visitor page's card
   *  is `ar-entry.ts`'s alone: nothing here listens to it or writes it. */
  let scanCardDismissed = false;
  if (creator) {
    dom.scanCard?.close.addEventListener("click", () => {
      scanCardDismissed = true;
      renderScanCard();
    });
    // A tap on the close button is not also an XR select (see the panel).
    dom.scanCard?.close.addEventListener("beforexrselect", (event) => {
      event.preventDefault();
    });
  }

  /** The creator's scan card: look at the tour's printed code first, until
   *  this visit has seen the code in hand (or any code, with none in hand),
   *  only for a tour with a measured code, and closed at once by a tap.
   *  A creator's page only. */
  function renderScanCard(): void {
    const card = dom.scanCard;
    if (!creator || card === undefined) return;
    const sighting = codes.sighting();
    const inHand = codes.inHand();
    const shown = creatorScanCardShown({
      sessionLive: sessionLive(),
      levels: ctx.currentLevels,
      codeSeen:
        sighting !== null &&
        (inHand === null || sighting.levelId === inHand.id),
      dismissed: scanCardDismissed,
    });
    card.root.hidden = !shown;
    if (!shown) return;
    card.title.textContent = CREATOR_SCAN_CARD.title;
    card.line.textContent = CREATOR_SCAN_CARD.line;
  }

  /** Whether the level in hand is a stored pose THIS visit did not measure
   *  (hosted, draft, or an earlier visit's): what a new measurement keeps. */
  function levelInHandIsStored(): boolean {
    const level = codes.inHand();
    const measurement = codes.measurement();
    return (
      level !== null &&
      !(
        measurement?.levelId === level.id &&
        measurement.visit === ctx.arSessionGeneration
      )
    );
  }

  /**
   * The AR status line opened to its full length by a tap (2026-10-01).
   *
   * The live readout joins up to five sentences - the code's status, the
   * measuring readout, the setup hint, the tour and the zip size - and in
   * AR it sits ABOVE the controls: on a 360x640 phone with the code's
   * re-measure offered and an object selected it pushed the last control
   * below the first screen (ar-layout.spec.js). Clamped to two lines
   * (CSS, `data-clamped`) it costs two lines, the text itself unchanged -
   * a screen reader and every check on it read the whole - and a tap on it
   * (inside the panel, so no XR select) shows all of it. Choosing ONE
   * sentence instead would decide what the author does not need to read,
   * and the line's order already leads with what to act on. Each visit
   * starts clamped; the page is never clamped.
   */
  let statusExpanded = false;

  /** A Done tapped while a code was being measured. The readout leads with
   *  `DONE_WAITS_FOR_MEASURING` while the measurement runs - first, so the
   *  two-line clamp in AR shows it, and read by every render, so the one
   *  right after Done keeps it (PR #599 review, F17; r837 review #1). When
   *  the measurement lands the save the creator asked for starts by itself
   *  (`measuringSettled`, r837 review #2): a window of milliseconds left
   *  no time to read a "tap again". */
  const doneWaits = (): boolean =>
    finishWaitsForMeasurement(ctx.tourDocument.state());
  dom.status.addEventListener("click", () => {
    statusExpanded = !statusExpanded;
    renderAuthorReadout();
  });

  /** The ring on the selected object (`selection-mark.ts`). */
  const selectionMark = createSelectionMark();

  /** The selected object wears a ring in the scene (polish round M3, B2);
   *  idempotent, and it follows a preview redrawn by a move. */
  function renderSelectionMark(): void {
    // The fingers' layer draws a ring of its own, with its controls on it.
    const { ready } = selectCreatorFingers(ctx.store.getState());
    const selected = ready ? null : selectedInAr();
    selectionMark.show(
      selected === null
        ? null
        : (ctx.placedPreviews.get(selected)?.root ?? null),
    );
  }

  /** The controls fade while a finger holds the item, so that they cover
   *  nothing of where it goes. */
  function renderHeld(): void {
    const { held } = selectCreatorFingers(ctx.store.getState());
    dom.panel.dataset["held"] = held ? "true" : "false";
  }

  function renderAuthorReadout(): void {
    measuring.renderSizeOffer();
    if (!creator) return;
    renderScanCard();
    // In AR the line is clamped to two lines, the whole of it a tap away
    // (see `statusExpanded`); on the page it is whole.
    dom.status.dataset["clamped"] =
      sessionLive() && !statusExpanded ? "true" : "false";
    placement.renderButtons();
    // A new fix re-judges the refusal line (§7m #8; the line only, never the
    // earlier objects' frame).
    settle.judgeOnNewFix();
    editing.render();
    arEdit?.follow();
    arAdd?.follow();
    renderHeld();
    undo.render();
    renderSelectionMark();
    // F11: the AR controls belong to the AR session. On the setup page they
    // were a row of greyed-out buttons under "AR not supported", which is
    // what the owner reported. The STATUS line stays either way - it is
    // where a refused entry explains itself, and a refusal means no session
    // ever starts (M3 review #4).
    dom.controls.hidden = !sessionLive();
    // Finish is NOT a camera control. It is reachable whenever there is
    // something to finish: a creator who measured, placed content and then
    // left AR could tap it on the page before this milestone, and F11 asked
    // for the greyed-out AR buttons to go, not for the finish to become
    // session-only (M3 milestone review #4). After a failed finish it is
    // the retry, and only while a Finish could start: a failure that came
    // after the zip was written leaves nothing to write, and a retry there
    // would do nothing (the failure line stays either way).
    // In a session the AR button's Done is the one way out (polish round
    // M3, Q-Done): the panel's Finish steps aside, and comes back as the
    // retry after a failed finish.
    const tourState = ctx.tourDocument.state();
    const finishError = finishErrorLine(tourState);
    dom.finishButton.hidden = sessionLive()
      ? finishError === null
      : finish.readiness() !== "ready";
    // The save cannot be forgotten (UI round 1, U2): after AR with changes
    // not finished, Finish says so; while a rebuilt file waits for its
    // save on a phone, Finish steps aside for it.
    const guard = guardInput();
    dom.finishButton.textContent = finishButtonText(guard);
    if (hideFinishForResult(guard)) dom.finishButton.hidden = true;
    finish.renderKeepScan();
    if (ctx.authorErrorText !== null) {
      dom.status.textContent = ctx.authorErrorText;
      return;
    }
    // The finish step owns the line while it runs and after it failed
    // (M3 review #1/#3): store dispatches keep arriving during the rebuild
    // (GPS fixes, detections) and used to overwrite both.
    if (finishRunning(tourState)) {
      dom.status.textContent = finishProgressLine(tourState);
      dom.finishButton.disabled = true;
      return;
    }
    if (finishError !== null) {
      // The newer one first: the AR line shows only its start.
      const note = ctx.placementNote;
      const parts =
        note === finish.noteAtEnd() ? [finishError, note] : [note, finishError];
      dom.status.textContent = parts
        .filter((part) => part !== null && part !== "")
        .join(" · ");
      dom.finishButton.disabled = false;
      return;
    }
    const readiness = finish.readiness();
    // Not while a measurement is in flight: the level it lands may be the
    // one the zip should carry.
    dom.finishButton.disabled = !finish.canStart();
    // Everything above this line is a message about something that
    // happened - an error, a rebuild - and is shown whenever it is true.
    // Below is the LIVE measuring readout, which describes a camera: "hold
    // the phone on the printed code so it fills the screen" on a desktop
    // page with no session running is an instruction for a situation the
    // creator is not in.
    // With no tour open, or its tour.json loading or broken, nothing
    // measured or placed is kept (no draft, and Done cannot save): said
    // FIRST on the clamped AR line, because a swipe-away fires no leave
    // guard. Short there, so the note and the readout still fit; the full
    // hint ends the line. An unclamped line (the page, or AR opened by a
    // tap) shows the full hint whole, so it takes no lead.
    const clamped = dom.status.dataset["clamped"] === "true";
    const shortLead = clamped ? finishBlockedLead(readiness) : "";
    const blockedLead = shortLead === "" ? "" : `${shortLead} · `;
    const blocked = finishBlockedHint(readiness);
    if (!sessionLive()) {
      dom.status.textContent = [
        ctx.placementNote,
        readiness === "no-tour" ? blocked : null,
      ]
        .filter((part) => part !== null && part !== "")
        .join(" · ");
      return;
    }
    // A placement's outcome (or a draft notice) stands until the next tap
    // (M4 review #3) AHEAD of the readout, never instead of it: in its
    // place it also locked Save, and on a device without OPFS the backup
    // notice fires at tour open, before any measuring - so Save never
    // unlocked (scan-to-open plan §5 #13).
    const lead =
      blockedLead +
      (doneWaits() && measuring.inFlight()
        ? `${DONE_WAITS_FOR_MEASURING} · `
        : "") +
      // With no tour open placing is locked: say why and what unlocks it.
      (ctx.session === null ? `${NO_TOUR_PLACING_LOCKED} · ` : "") +
      // Nor while its content list is still loading (`creator-placement.ts`).
      (ctx.session !== null &&
      selectManifestStatus(ctx.store.getState()) === "pending"
        ? `${TOUR_LOADING_PLACING_LOCKED} · `
        : "") +
      // Nor once it did not read: with no work held the finish's lead is
      // silent, so this is the only reason the creator sees.
      (ctx.session !== null &&
      selectManifestStatus(ctx.store.getState()) === "broken"
        ? `${TOUR_BROKEN_PLACING_LOCKED} · `
        : "") +
      // A stored code ignored as moved: its votes are withdrawn, so a visit
      // it lined up waits for GPS again - say why, as the visitor is told.
      (ctx.viewerIgnoredText === null
        ? ""
        : `${MOVED_CODE_SENTENCE} Placing goes by GPS. · `) +
      settle.refusalLead() +
      (ctx.placementNote === null ? "" : `${ctx.placementNote} · `) +
      // After the note, which may be the one warning that nothing is backed
      // up: this sentence stands for the rest of the session and would push
      // it past the two-line clamp.
      (ctx.contentNotDrawn ? `${CONTENT_NOT_DRAWN} · ` : "");
    // evaluate, not last: a cache hit unless the detections changed - and
    // after a tracking restart the old frame's result must not stand
    // (milestone review of b4b #1).
    const fused =
      ctx.lastDetectedText === null
        ? null
        : (ctx.fusedPose?.evaluate(ctx.lastDetectedText) ?? null);
    const view =
      ctx.lastDetectedText === null
        ? null
        : measuring.outcome(ctx.lastDetectedText);
    const readout = authorStatusLine(
      ctx.lastDetectedText,
      fused,
      authorAlignmentInfo(),
      ctx.lastDetectedText !== null &&
        (ctx.printSizeCheck?.pending(ctx.lastDetectedText) ?? false),
      view?.ready ?? "measured",
      codeVoted(),
    );
    // Once measured, the setup hint (what to do next) joins the live
    // measuring readout - the readout's gate wording (the fix count) stays
    // visible on a re-entry.
    const inHandId = codes.inHand()?.id ?? null;
    const hint = setupHint({
      measured: codes.inHand() !== null,
      tourOpen: ctx.session !== null,
      inTour:
        inHandId !== null && ctx.currentLevels?.has(inHandId)
          ? "this-code"
          : (ctx.currentLevels?.size ?? 0) > 0
            ? "other-codes"
            : "none",
      keptStored: levelInHandIsStored(),
      inAr: sessionLive(),
    });
    const count = placement.countLine();
    // What is happening to the tour the code names (plan §9 #9), and which
    // tour is open (§9 #10) - derived each render, never a one-off note.
    const codeStatus = codeTour.status(ctx.lastDetectedText);
    const codeLine = codeTourLine(codeStatus);
    const label = selectTourLabel(ctx.store.getState());
    const tour = label === null ? "" : ` · Tour: ${label}`;
    dom.status.textContent =
      lead +
      (hint === "" ? readout.text : `${readout.text} · ${hint}`) +
      count +
      (codeLine === "" ? "" : ` · ${codeLine}`) +
      tour;
    // Measured on its own once the gate opens (UI round 1, U3).
    measuring.maybeMeasure(readout.canMint, view?.measure === true);
    if (blocked !== "") dom.status.textContent += ` · ${blocked}`;
    if (readiness === "ready" && ctx.session !== null) {
      dom.status.textContent += ` · ${archiveSizeNote(ctx.session.archive.size)}`;
    }
  }

  /** The measuring's render: a Done that waited for this measurement now
   *  starts the save (r837 review #2), which renders itself; otherwise -
   *  nothing to save any more, or the finish blocked - the readout says
   *  why. Consumed here, never in the readout, so an early-returning
   *  render cannot leave it set for a later measurement (review #6). */
  function measuringSettled(): void {
    if (doneWaits() && !measuring.inFlight()) {
      ctx.tourDocument.finishWaits(false);
      if (
        !typedTextWaits() &&
        sessionLive() &&
        changedSinceFinish(guardInput()) &&
        finish.start()
      ) {
        return;
      }
    }
    renderAuthorReadout();
  }

  /** The creator's stations in AR (tour editor plan W3 "AR authoring"):
   *  the open one's line and ring, read from the tour document's stations
   *  as the next write carries them - no state of their own. */
  const stations = wireCreatorStations({
    tour: ctx.tourDocument,
    dom: dom.stationLine ?? {
      line: { hidden: true },
      words: { textContent: "", hidden: true },
      edit: {
        textContent: "",
        hidden: true,
        disabled: false,
        addEventListener: () => undefined,
      },
    },
    // A station has no card: a tap on its line opens the sheet at once.
    edit: (id) => {
      if (arEdit === null) return;
      editing.select(stationKey(id));
      openSheet();
    },
    sheet: () => selectCreatorStationSheet(ctx.store.getState()),
    creatorNue: () =>
      visitorPosition({
        alignment: selectAlignmentMatrix(arStore.getState()),
        arPose: seams.getArPose(),
        gpsPositions: [],
      }).nue,
    reticleNue: () => reticleNueOf(ctx.reticle),
    zero: () => selectZeroReference(arStore.getState()),
    scene: () => (creator && sessionLive() ? seams.getScene() : null),
    // On the creator's own line, which the AR overlay shows.
    reportError: (message) => {
      ctx.placementNote = message;
      renderAuthorReadout();
    },
  });

  /** A station's sheet that is still on its way does not come: something else
   *  was asked for. */
  const giveUpOpeningSheet = () => {
    const about = selectCreatorStationSheet(ctx.store.getState());
    if (about?.sheet === "opening") arEdit?.close();
  };

  /** Placing items and taking photos in AR (`creator-placement.ts`). */
  const placement = wireCreatorPlacement({
    // A station's sheet can be long on its way, with no card to close it
    // by: placing goes on until it is there.
    objectSelected: () =>
      selectedInAr() !== null &&
      selectCreatorStationSheet(ctx.store.getState())?.sheet !== "opening",
    pinFormOpened: giveUpOpeningSheet,
    ctx,
    arStore,
    arController,
    seams,
    dom,
    alignmentPicks,
    draft,
    previews,
    alignmentInfo: () => authorAlignmentInfo(),
    codeVoted,
    sizeOf: (text) => measuring.sizeOf(text),
    settledVisit: (visit) => settle.record(visit),
    lateArrival: (visit, photo) => {
      settle.lateArrival(visit, photo);
    },
    settleLate,
    stationOf: (id) => stations.placedIn(id),
    stationNameOf: (id) => stations.nameOf(id),
    settleInputs,
    placedNow: pickedInAr,
    offerUndo: (offer) => {
      undo.offer(offer);
    },
    sayWritten: (writes, outcome) => editing.announceWritten(writes, outcome),
    render: () => {
      renderAuthorReadout();
    },
  });

  const adds: CreatorAdds = {
    startText: (view) => {
      placement.startText(view);
    },
    place: (item, liftM) => placement.placeNew(item, liftM),
  };

  /** "Add" and its list (`creator-ar-add.ts`). */
  const arAdd =
    deps.arEdit === undefined
      ? null
      : wireCreatorArAdd({
          loader: deps.arEdit.loader,
          host: {
            ...adds,
            ctx,
            root: deps.arEdit.root,
            say: (text) => {
              ctx.placementNote = text;
              renderAuthorReadout();
            },
            inAr: () => arController.getState().status === "running",
            refusesFiles: () =>
              ctx.session === null
                ? NO_TOUR_PLACING_LOCKED
                : refusedByDraft(ctx.store),
            tourBytes: () =>
              ctx.tourDocument
                .state()
                .addedAssets.reduce(
                  (sum, { id }) =>
                    sum + (ctx.tourDocument.pictureOf(id)?.size ?? 0),
                  ctx.session?.archive.size ?? 0,
                ),
            readFile: loadPicture,
            loadModel: (blob) => seams.loadGlbModel(blob),
          },
          button: dom.addButton,
          label: dom.addLabel,
          allowed: () => placement.allowed(),
          pressed: giveUpOpeningSheet,
        });

  /** The code's measuring: the QR pipeline, the size offer, the automatic
   *  measurement and the codes seen (`creator-measuring.ts`). */
  const measuring = wireCreatorMeasuring({
    ctx,
    arStore,
    seams,
    dom,
    codes,
    wizard,
    codeTour,
    alignmentPicks,
    draft,
    sessionLive,
    alignmentInfo: () => authorAlignmentInfo(),
    ...(deps.codeVotes === undefined ? {} : { codeVotes: deps.codeVotes }),
    placeEarlierObjects: () => {
      settle.placeEarlierObjects();
    },
    render: () => {
      measuringSettled();
    },
  });

  /** The visit's settle, the refusal line, the visit log and the summary
   *  (`creator-settle.ts`). */
  const settle = wireCreatorSettle({
    ctx,
    arStore,
    seams,
    previews,
    codes,
    alignmentPicks,
    draft,
    visitLog,
    pageId,
    ...(deps.summary === undefined ? {} : { summary: deps.summary }),
    alignmentInfo: () => authorAlignmentInfo(),
    sizeOf: (text) => measuring.sizeOf(text),
    offerUndo: (target, settledVisit, settledItems) => {
      const offer: UndoOffer = {
        target,
        run: (written) =>
          undoSettle({
            tour: ctx.tourDocument,
            target,
            visit: ctx.arSessionGeneration,
            settledVisit,
            settledItems,
            written,
            log: (payload) => arStore.dispatch(settleUndone(payload)),
            changed: () => {
              // What that settle decided per code goes with it: the
              // Finish's result line must not report it.
              settle.settleUndone(settledVisit);
              previews.sync();
              // The earlier visits' objects are drawn through the codes'
              // stored poses, which the undo changed.
              settle.placeEarlierObjects();
              renderAuthorReadout();
            },
            say: (text) => {
              editing.announce(text);
            },
            sayWritten: (writes, outcome) =>
              editing.announceWritten(writes, outcome),
          }),
      };
      settleOffer = { visit: settledVisit, offer };
      undo.offer(offer);
    },
    withdrawUndo: (visit) => {
      if (settleOffer?.visit !== visit) return;
      undo.withdraw(settleOffer.offer);
      settleOffer = null;
    },
  });

  /** An item landed: settled when its visit is over, a failure shown. */
  function settleLate(visit: number, id: string): void {
    settle.settleLate(visit, id);
    renderAuthorReadout();
  }

  /** What the save guard reads (`finish-guard.ts`). */
  function guardInput(): FinishGuardInput {
    const newest = ctx.saves?.newest() ?? null;
    return {
      sessionLive: sessionLive(),
      arAvailable: arController.getState().status !== "unsupported",
      placedCount: ctx.tourDocument.entries().length,
      deletedCount: ctx.tourDocument.deleted().length,
      tourChanged: ctx.tourDocument.tourChanged(),
      codeCount: codes.toWrite().length,
      rebuilt:
        newest === null ? null : { delivered: newest.delivered === true },
      // The draft's own word (`persists`): false while work waits in
      // memory - no tour open, its manifest not settled (a broken
      // tour.json never opens a draft), its draft still opening, a write
      // still on its way - and once a backup write failed. With no tour open
      // nothing is backed up, whatever a draft continuation reported.
      draftPersists: ctx.session !== null && draft.persists(),
      finishFailed: finishFailed(ctx.tourDocument.state()),
      editWaits: ctx.store.draftGate.waiting(),
      textWaits: holdsTypedText(),
    };
  }

  // The rebuilt zip's hand-off: the Finish's own save, the button's save
  // again, and the replace steps a save earns (`creator-handoff.ts`).
  const handoff = wireCreatorHandoff({
    ctx,
    seams,
    dom,
    render: () => {
      renderAuthorReadout();
    },
    ...(deps.host === undefined ? {} : { host: deps.host }),
    // A yes to "did you upload it?" (F19) is noted in the draft.
    onUploaded: (written) => draft.uploaded(written),
    // A tour opened from a FILE is known by its file's key, and the first
    // save that wrote the tour's own id gives the saved file another one
    // (Q-I): the draft follows the file the creator now has. A link's
    // tour keeps its link's key. The old key's draft stays as it was, so a
    // copy that did not land loses nothing the opened file offers.
    onDelivered: (rebuilt) => {
      const session = ctx.session;
      if (session === null || !session.fromFile) return;
      const saved = new File([rebuilt.blob], rebuilt.filename, {
        type: "application/zip",
      });
      // A move that did not land leaves the saved file without the draft
      // it should offer: said as "no backup" (r901 review #7), for this
      // tour only.
      void tourFileKeyOfFile(saved)
        .then((key) => (ctx.session === session ? draft.follow(key) : true))
        .catch(() => false)
        .then((followed) => {
          if (!followed && ctx.session === session) draft.warnNoBackup();
        });
    },
  });

  /** The debug data a Finish left out, saved apart on a tap in the Done
   *  step (`creator-debug-save.ts`). */
  const debugSave = wireCreatorDebugSave({ ctx, seams, dom });

  /** Finish: the rebuilt zip and what it changes (`creator-finish.ts`). */
  const finish = wireCreatorFinish({
    ctx,
    arStore,
    arController,
    wizard,
    codes,
    dom,
    measuring,
    settle,
    handoff,
    previews,
    draft,
    debugSave,
    sessionLive,
    render: () => {
      renderAuthorReadout();
    },
    ...(deps.renderArEntry === undefined
      ? {}
      : { renderArEntry: deps.renderArEntry }),
    ...(deps.beforeFinish === undefined
      ? {}
      : { beforeStart: deps.beforeFinish }),
  });

  return {
    // Only with something to write (M3 review #4): a visit that only
    // looked at the code leaves instead of saving the same tour again.
    finishNow: () => {
      if (typedTextWaits()) return true;
      if (!changedSinceFinish(guardInput())) return false;
      // A finish waits for a measurement in flight (a moment). Leaving
      // would end the visit with its changes unsaved and nothing said in
      // AR, so Done stays and says so (PR #598 review).
      if (measuring.inFlight()) {
        ctx.tourDocument.finishWaits(true);
        renderAuthorReadout();
        return true;
      }
      return finish.start();
    },
    codes,
    adds,
    renderAuthorReadout,
    tickStations: () => {
      if (!creator) return;
      stations.tick();
      previews.tick(performance.now());
    },
    tickGestures: (dtS) => {
      if (creator) arEdit?.frame(dtS);
    },
    renameTour: (name) => {
      const renamed = ctx.tourDocument.rename(name);
      if (renamed.kind === "refused") return renamed.reason;
      if (renamed.kind === "renamed") {
        void renamed.backedUp.then((ok) => {
          if (!ok) draft.warnNoBackup();
        });
        renderAuthorReadout();
      }
      return null;
    },
    measuredCodeIds: () => codes.ids(),
    leaveNeedsConfirm: () => leaveNeedsConfirm(guardInput()),
    leaveQuestion: () => leaveQuestion(guardInput()),
    startAuthorPipeline: () => measuring.start(),
    creatorCanStartOnCodes: () => creator && measuring.canStartOnCodes(),
    creatorDraftDecided: () => !creator || draft.readyForAr(),
    beginAuthorVisit: () => {
      if (!creator) return;
      // The visit's wait for a first GPS fix (whether a stored code lines
      // it up) starts with the visit, scene or not.
      measuring.beginVisit();
      const scene = seams.getScene();
      if (scene === null) return;
      // Earlier visits' objects (plan §3.2): each keeps only its geo in this
      // visit, so they start in the plain frame at the scene root - placed
      // from geo, like the viewer's content - and move into the frame of
      // the code nearest them once this visit sees it (`placeEarlierObjects`,
      // M5b).
      alignmentPicks.reset();
      previews.beginVisit(scene);
      settle.placeEarlierObjects();
      editing.render();
      arEdit?.ahead();
      // The summary describes the visits up to the last Finish; this visit
      // makes it stale, and the next Finish shows it again (M3b).
      deps.summary?.hide();
    },
    endAuthorVisit: () => {
      if (!creator) return;
      // Before the settle, which reads the tour: what is being typed is in
      // it.
      arEdit?.endVisit();
      arAdd?.endVisit();
      typedTextSaid = false;
      // The settle's own changes render the readout already.
      measuring.endVisit();
      try {
        settle.settleVisit("visit-end");
      } finally {
        // The rest of the visit ends also when its settle throws: an Undo
        // or an arm left on would reach into the next visit.
        alignmentPicks.reset();
        codes.endVisit();
        settle.endVisit();
        statusExpanded = false;
        ctx.tourDocument.finishWaits(false);
        scanCardDismissed = false;
        // What the previews were made from, and the earlier visits' frame.
        previews.endVisit();
        // The open station's line and ring belong to the session, and so
        // does "New station here": an arm left for the next visit would
        // start a station the creator no longer expects.
        stations.endVisit();
        ctx.tourDocument.armNewStation(false);
        // A Move is taken back in its own visit only: after the settle above
        // nothing settles what its undo would put back.
        undo.endVisit();
        // An AR selection means nothing on the page.
        editing.endVisit();
        if (holdsTypedText()) editing.announce(TYPED_NOT_SAVED);
      }
    },
    resetFinishStep: () => {
      // A Done waiting for a measurement was for the closing tour.
      ctx.tourDocument.finishWaits(false);
      // The code in hand and the book belonged to the closing tour (M5
      // review #9). First, so nothing reset below reads them.
      codes.reset();
      // The download button, its line and the replace steps
      // (`creator-handoff.ts`).
      handoff.reset();
      // ... and the debug data's offer, with the bytes it kept.
      debugSave.reset();
      // A "keep the walk" given for the closing tour is not given for the
      // next one (S1 milestone review #9): the next open sets its own
      // default (`creator-finish.ts`).
      dom.keepScanInput.checked = false;
      // The rebuilt zip belonged to the tour that just closed, so the block
      // offering it goes away with it (M3 review #6) - otherwise a newly
      // opened tour shows a dead download button from the previous one.
      dom.finishBlock.hidden = true;
      // The offer, the draft namespace and its rejections belonged to the
      // tour that just closed.
      draft.reset();
      // The closing tour's previews, photo bytes and list (M4).
      previews.reset();
      editing.reset();
      // A step of the closing tour is nothing to take back in the next.
      undo.reset();
      settleOffer = null;
      // The summary and the visits belonged to the closing tour (M3b).
      deps.summary?.hide();
      visitLog.clear();
      // And the visit log's move boundaries and the code-spot decisions.
      settle.reset();
      measuring.reset();
    },
    forgetRefusedDraft: (tourUrl) =>
      creator ? draft.forgetRefused(tourUrl) : Promise.resolve(false),
    deleteKeptChanges: (kind) => draft.deleteKept(kind),
    presentDraftForTour: (tourUrl) => {
      if (!creator) return; // a visitor authors nothing
      // The manifest just settled: its objects join the previews and the
      // list (M4 - an author reopening a tour sees what is already there).
      previews.sync();
      editing.render();
      // Then its draft: offered, swept as spent, or started.
      draft.present(tourUrl);
      // Often the last moment with a good connection before the walk.
      if (guardInput().arAvailable) arEdit?.ahead();
    },
    gestures,
    selectInView: (tap) => {
      if (!creator || !sessionLive()) return;
      pickedInAr(pickInAr(tap));
    },
  };
}
