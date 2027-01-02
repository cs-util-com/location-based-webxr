/**
 * Editing placed objects: the object list's actions - Edit text, Move to
 * the ring, Delete - and the AR selection they apply to, which lives in
 * the page's store (`creator-selection-slice.ts`) so every reader of it
 * sees the newest value.
 *
 * THE MODEL is the shared tour document (`tour-document.ts`, through the
 * page's handle `ctx.tourDocument`, `creator-document.ts`): an edit, a
 * move and a delete are its actions and an Undo is its undo - the same
 * rules, the same draft writes and the same history as the desktop
 * editor's.
 *
 * Every action is logged as a `tourAuthoring/*` action, reaches the draft
 * (the document's listener writes it; the row shows the in-progress state
 * until those writes settle, and a refused write is said, CLAUDE.md "UI
 * feedback for async actions"), and re-renders the previews.
 *
 * @see object-editing.ts.md
 */

import {
  writeArPose,
  type ArPoseChange,
  type ArPoseWrite,
} from "./ar-pose-write.js";
import {
  FINISH_RUNS_WAIT,
  finishRunning,
  refusedByFinish,
} from "./finish-status.js";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  selectAlignmentMatrix,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";
import { selectOdometryFrameMoves } from "gps-plus-slam-app-framework/state/odometry-frame-slice";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";
import { Vector3, type Object3D } from "three";

import type { CreatorObject, DocumentChange } from "./creator-document.js";
import {
  creatorSelectionActions,
  selectCreatorBusy,
  selectCreatorSelected,
  selectCreatorSelectionHeld,
  selectCreatorSheet,
} from "./creator-selection-slice.js";
import type { UndoOffer } from "./creator-undo.js";
import { refusedByDraft } from "./draft-edit-gate.js";
import { kindNoun } from "./kinds/edit-kinds.js";
import { moveNote, moveQuestion, type MoveQuestion } from "./move-question.js";
import { objectListModel, type ObjectListView } from "./object-list.js";
import { itemScale } from "./placement/item-ground.js";
import { movesWithPose } from "./placement/placement-rows.js";
import { POSE_EDIT_WORDS, type PoseEditKind } from "./pose-edit-words.js";
import {
  objectDeleted,
  objectDeleteUndone,
  objectEdited,
  objectMoved,
  objectMoveUndone,
} from "./tour-authoring-actions.js";
import { isCapturedPhoto, pinTextChange } from "./tour-document.js";
import type {
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import type { ParkedPick } from "./visit-alignment-picks.js";
import type { NuePose } from "./visit-anchoring.js";
import type { SettleAlignmentInput } from "./visit-settle.js";

const log = createLogger("ObjectEditing");

/** One object of the tour as the creator sees it now. */
export type AuthoringObject = CreatorObject;

export interface ObjectEditingDeps {
  /** Told after the selection changed (a tap, Done, a delete, a reset):
   *  the place buttons follow object mode (polish round M3). */
  readonly selectionChanged?: () => void;
  readonly ctx: TourViewerSession;
  readonly arStore: TourViewerStore;
  readonly view: ObjectListView;
  readonly getArWorldGroup: () => Object3D | null;
  /** An AR session is live. */
  readonly sessionLive: () => boolean;
  /** The placement gate (measured code, aligned, running, no Finish). */
  readonly placementAllowed: () => boolean;
  /** An object was moved in the running visit, now: the settle composes
   *  it through the first mature alignment after the MOVE (D33,
   *  `visit-alignment-picks.ts`). The moment it settled through before is
   *  parked, for an undo. Optional: without it the move settles through the
   *  end alignment. */
  readonly noteMoved?: (id: string) => ParkedPick;
  /** A Move made in `visit` waited for the draft question and landed:
   *  settle the item when that visit settled without it
   *  (`CreatorSettle.settleLate`). Absent: no visit settles. */
  readonly settleLate?: (visit: number, id: string, placed: QrGeoPose) => void;
  /** The settle's inputs as they stand (the level in hand, this visit's
   *  measurement and sighting, the GPS accuracy): what a move goes
   *  through, so it takes the same code correction (D10b). */
  readonly settleInputs: () => Omit<
    SettleAlignmentInput,
    "visit" | "alignment" | "zero"
  >;
  /** The code's frame an item standing at `geo` is drawn in now
   *  (`CreatorPreviews.drawnThrough`): what a turn of it is measured in.
   *  Absent: every one is drawn plainly. */
  readonly drawnThrough?: (geo: QrGeoPose) => readonly number[] | null;
  /** The height for the item's pose at the ring
   *  (`ArGestureLayer.heightAtRing`). Null or absent: the ring's own. */
  readonly heightAtRing?: (
    id: string,
    ringY: number,
    ringUp: number,
  ) => number | null;
  /** The stored codes' geo, for the list's distances. */
  readonly codes: () => readonly QrGeoPose[];
  /** Read a photo's picture from the open tour's file. A delete keeps it,
   *  so an Undo after a Finish wrote the delete can bring the photo back;
   *  a selection keeps it, so a Move's draft record can be read back.
   *  Absent: such an Undo is refused, and such a Move said to have no
   *  backup copy. */
  readonly loadPicture?: (image: string) => Promise<Blob>;
  /** A one-shot timer (the app's `schedule` seam): returns the cancel. */
  readonly schedule: (fn: () => void, ms: number) => () => void;
  /** The set of objects changed: bring the previews in line. */
  readonly syncPreviews: () => void;
  /** The panel should re-read state (placement count, Finish). */
  readonly renderAuthorReadout: () => void;
  /** "Edit" on the selected item's card: open the sheet about it. */
  readonly openSheet?: () => void;
  /** A delete or a move was just taken: the AR strip's persistent Undo
   *  offers it (`creator-undo.ts`). Absent: a delete is offered by the
   *  note's Undo only, a move by none. */
  readonly offerUndo?: (offer: UndoOffer) => void;
}

/** The pose edits a finger makes. */
export type GesturePoseKind = Exclude<PoseEditKind, "ring">;

/**
 * - `written`: the tour has it; the list's note and the strip's Undo follow;
 * - `asking`: a move into another station's circle, unwritten until the
 *   list's question is answered; the item is shown at its new place;
 * - `refused`: nothing was written, and the note says why.
 */
export type PoseEditOutcome = "written" | "asking" | "refused";

export interface ObjectEditing {
  /** Redraw the list if what it shows changed (cheap otherwise). */
  render(): void;
  /** Select an object (a tap in AR), or clear the selection with null. */
  select(id: string | null): void;
  /** The selected object's id, or null: object mode while it is not
   *  (polish round M3 - the place buttons step aside). */
  selected(): string | null;
  /** The tour's objects now (the document's `documentObjects`). */
  objects(): AuthoringObject[];
  /** The same as the AR scene shows them: while a finger's move waits for
   *  the answer to its question, its item stands at the new place. */
  shownObjects(): AuthoringObject[];
  /** Whether a finger's edit of the item is refused now, said in the note:
   *  a Finish runs, the draft question is open, a move waits for its
   *  answer, the item is gone, or (for a pose) the AR setup does not run. */
  refusesGesture(id: string, kind: GesturePoseKind | "size"): boolean;
  /** Write a finger's edit of an item's pose, the way "Move to the ring"
   *  is written. The caller knows that the item can do it (`ar-item.ts`). */
  editPose(
    id: string,
    change: ArPoseChange,
    kind: GesturePoseKind,
  ): PoseEditOutcome;
  /** Delete an item, as the card's menu does, with its Undo. */
  remove(id: string): void;
  /** Whether the draft can read back a record of the item `id`: false for
   *  a captured photo whose picture is not kept beside it. A picture not
   *  read yet is read first, and the photo's record saved with it. Asked
   *  once the item was edited: before, there is no record to save. */
  pictureKept(id: string): Promise<boolean>;
  /** A tour closed: the selection and outcome go. */
  reset(): void;
  /** A visit ended: the same, but a move still waiting for its answer is
   *  said to be not made. */
  endVisit(): void;
  /** Show `text` as the list's note, held as an action's outcome is: why
   *  the strip's Undo of a settle was refused (`creator-undo.ts`). */
  announce(text: string): void;
  /** Say how that Undo, or an edit in the AR sheet, ended once its draft
   *  writes did, by the rule of every action's outcome: not over a newer
   *  note unless it failed, and a report waits for it. Settles as `writes`
   *  does, false when it throws. */
  announceWritten(
    writes: Promise<boolean>,
    outcome: (ok: boolean) => WrittenOutcome,
  ): Promise<boolean>;
  /** Show the note `text` gives as the list's note, but never in place
   *  of an Undo held beside the last action's outcome, nor while an action
   *  is being written, whose outcome would replace it at once: then it
   *  waits until that hold ends (a report the creator did not cause,
   *  `creator-previews.ts`'s items not shown in AR). Worded when it is
   *  said, so an outcome within the hold (an Undo that took the item away)
   *  is in it; an empty note says nothing. */
  report(text: () => string): void;
}

/** True on the page (Finish) and in AR (Done) alike (M3 review #12). */
export const SAVED_SUFFIX = "it goes into the zip when you save the tour.";
/** Added to an undo's outcome when a Finish wrote the step it took back:
 *  the saved zip still has it. */
export const SAVED_AT_NEXT_FINISH = "The next Finish saves this in the zip.";
export const NOT_BACKED_UP =
  "this device could not save a backup copy - finish before closing the page.";

/**
 * How long an action's outcome stands against a tap that only changes the
 * selection, and how long a delete's Undo is offered (M4 review #5, #6).
 *
 * WHAT IT RESTS ON: reading the outcome, then reaching its button. The
 * outcomes run 8-17 words ("Deleted the photo - it leaves the zip on the
 * next Finish." is 11; a refused write's is 17). At 150-250 words a minute
 * that is 1.9-6.8 s to read, plus about 1-1.5 s to find and tap Undo with
 * the phone held up in AR - 3-8 s across that range; 8 s covers its slow
 * end. The common snackbar-with-action timings (4-10 s) sit around it.
 *
 * WHAT WOULD REVERSE IT: a field test in which creators reach for Undo after
 * it went (raise it, or keep Undo until the next action), or in which a held
 * note is read as describing the newly selected object (lower it).
 */
export const OUTCOME_HOLD_MS = 8_000;

/** A delete while its Undo can take it back: offered while the document
 *  stands where the delete left it (the same open, the same revision) -
 *  the document's undo takes back the LAST step, so any later change
 *  withdraws it. A Finish's write changes no revision; its AR settle's
 *  re-pose of a moved object does. */
interface Undoable {
  readonly generation: number;
  readonly revision: number;
  /** What the deleted item is called (`nameOf`): the button says it. */
  readonly name: string;
  readonly run: () => void;
}

/** How an action's draft writes ended, in words. */
export interface WrittenOutcome {
  readonly text: string;
  /** The change has no backup copy: said whatever note stands. */
  readonly failed: boolean;
}

/** The outcome of an action whose change is not the last one any more: the
 *  note of its own that it left, if it stands, goes. */
const NOTHING_TO_SAY: WrittenOutcome = { text: "", failed: false };

/** An edit of an item's pose as planned at the tap, its write still to
 *  come. */
interface PlannedEdit {
  readonly id: string;
  readonly kind: PoseEditKind;
  readonly before: TourObject;
  readonly after: TourObject;
  readonly visit: number;
  /** The placement it has goes with the edit (`ArPoseWrite`). */
  readonly unplaced: boolean;
  /** Where the item stands in the visit from now on, and what its geo went
   *  through; null for an edit of the geo alone (a lift of an item that
   *  stands there, a turn of one in a code's frame). */
  readonly placed: {
    readonly placement: NonNullable<ArPoseWrite["placement"]>;
    readonly choice: NonNullable<ArPoseWrite["choice"]>;
    readonly inputs: ReturnType<ObjectEditingDeps["settleInputs"]>;
    readonly visitAlignment: ReturnType<typeof selectAlignmentMatrix>;
    readonly zero: NonNullable<ReturnType<typeof selectZeroReference>>;
  } | null;
}

/** A Move waiting for the creator's answer: nothing is written until it
 *  comes, so a reload meanwhile finds the item where it was. Withdrawn when
 *  the document moved on or the visit ended under the question. */
interface AskedMove {
  readonly move: PlannedEdit;
  readonly question: MoveQuestion;
  readonly generation: number;
  readonly revision: number;
  /** Its row waits no longer for the answer. */
  readonly answered: () => void;
}

/** What an Undo of a delete names and logs, captured at the delete. */
interface DeletedObject {
  readonly object: TourObject;
  readonly hosted: boolean;
  /** What it is called (`nameOf`). */
  readonly name: string;
}

/** What the outcomes call an item: a short text's own text, quoted, else
 *  what it is ("the photo", "the long text"). */
function nameOf(object: TourObject): string {
  return object.kind === "shortText"
    ? `"${object.caption}"`
    : `the ${kindNoun(object.kind)}`;
}

/** `name` at the start of a sentence. */
function asSubject(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Do what follows a change that the document has. An error in it is
 *  logged, not thrown on: the change stands, so its row is still to be
 *  freed and its outcome to be said. */
export function follow(steps: () => void): void {
  try {
    steps();
  } catch (err) {
    log.error("What follows a change of the tour threw:", err);
  }
}

export function wireObjectEditing(deps: ObjectEditingDeps): ObjectEditing {
  const { ctx, arStore, view } = deps;
  const tour = ctx.tourDocument;
  let note = "";
  /** Who left the note as it stands: the action being written that is the
   *  newest to touch it, or anything else that said something since (an
   *  object of its own). Null: nothing stands. Set by `noteIs` and
   *  `whenWritten` alone. */
  let noteBy: object | null = null;
  /** The note is still within {@link OUTCOME_HOLD_MS}: a tap that only
   *  selects leaves it standing. */
  let held = false;
  let cancelHold: (() => void) | null = null;
  /** The last delete, while it can be undone: offered beside its note
   *  until the hold ends, the note changes, or the document moves on. */
  let undoable: Undoable | null = null;
  /** The actions started so far, each one's key in the store's `busy`. */
  let started = 0;
  let asking: AskedMove | null = null;

  function objects(): AuthoringObject[] {
    return tour.objects();
  }

  /** Whether the document stands where it stood at `at`: an Undoable's
   *  delete is then its last step. */
  function standsAt(
    at: Pick<ReturnType<typeof tour.state>, "generation" | "revision">,
  ): boolean {
    const { generation, revision } = tour.state();
    return generation === at.generation && revision === at.revision;
  }

  /** The selection as the page's store holds it (beside the document it
   *  names), null for one the document lacks. */
  function selectedNow(): string | null {
    return selectCreatorSelected(ctx.store.getState());
  }

  function setSelected(id: string | null): void {
    ctx.store.dispatch(creatorSelectionActions.selected({ id }));
  }

  function find(id: string): AuthoringObject | undefined {
    return objects().find((o) => o.object.id === id);
  }

  function render(): void {
    const all = objects();
    // A selection whose object went (a delete, an undo of its placement,
    // another tour) is dropped, so an undo bringing it back selects
    // nothing.
    if (
      selectCreatorSelectionHeld(ctx.store.getState()) !== null &&
      selectedNow() === null
    ) {
      setSelected(null);
    }
    // A change came after the delete (an edit, a placement, a settle's
    // re-pose) or another tour opened: the document's undo would take back
    // that, not the delete.
    if (undoable !== null && !standsAt(undoable)) {
      undoable = null;
    }
    view.render(
      objectListModel({
        entries: all,
        codes: deps.codes(),
        inAr: deps.sessionLive(),
        selectedId: selectedNow(),
        busy: selectCreatorBusy(ctx.store.getState()),
        locked: finishRunning(ctx.tourDocument.state()),
        note,
        // In AR the strip's persistent Undo is the one Undo: the
        // note says what happened, the strip takes it back.
        undo:
          finishRunning(ctx.tourDocument.state()) || deps.sessionLive()
            ? null
            : (undoable?.name ?? null),
        opening: selectCreatorSheet(ctx.store.getState()) === "opening",
        question: asking?.question ?? null,
      }),
    );
  }

  /** A report not said yet (`report`), worded when it is said; the newest
   *  one wins. */
  let pendingReport: (() => string) | null = null;
  /** The actions whose draft writes run, their outcomes still to come. */
  const writing = new Set<object>();

  /** Say the report that waits, if any, unless it has to wait on: for a
   *  held Undo or for an action's outcome. Whether something was said. */
  function sayReport(): boolean {
    if (writing.size > 0 || (held && undoable !== null)) return false;
    const text = pendingReport?.() ?? "";
    pendingReport = null;
    if (text === "") return false;
    say(text);
    return true;
  }

  /** Put `text` in the note. Cleared, it is still that of an action being
   *  written, whose outcome is to come. */
  function noteIs(text: string): void {
    note = text;
    if (text !== "") noteBy = {};
    else if (noteBy !== null && !writing.has(noteBy)) noteBy = null;
  }

  /** Say how an action's draft writes ended, once they did; `outcome` gives
   *  the words, "" when nothing is left to say. The one rule for every late
   *  outcome: it is said only while the note is the one this action left,
   *  for the creator has not read a newer one yet; a failed backup is always
   *  said. An `undo` that comes with an outcome not said stands beside the
   *  newer note. A report made meanwhile waits: said at once, the outcome would
   *  replace it before anybody read it. Of a tour closed since (another
   *  open than the action's own, `generation`) nothing is said, a failed
   *  backup neither: the list is the next tour's. */
  async function whenWritten(
    writes: Promise<boolean>,
    outcome: (
      ok: boolean,
    ) => WrittenOutcome & { readonly undo?: Undoable | null },
    generation = tour.state().generation,
  ): Promise<boolean> {
    const action = {};
    writing.add(action);
    noteBy = action;
    const ok = await writes.catch(() => false);
    writing.delete(action);
    const { text, failed, undo = null } = outcome(ok);
    if (tour.state().generation !== generation) render();
    else if (failed || noteBy === action || noteBy === null) {
      // One that stands is another action's delete; `render` lets it go once
      // that is not the last step.
      say(text, undo ?? undoable);
    } else if (undo !== null) say(note, undo);
    else render();
    // An outcome said is held, and the report follows that hold.
    if (!held) sayReport();
    return ok;
  }

  function stopHold(): void {
    cancelHold?.();
    cancelHold = null;
    held = false;
  }

  /**
   * Show `text` as the list's note, held for {@link OUTCOME_HOLD_MS}
   * against a tap that only selects (in AR every tap on the scene is one),
   * and with `undo` offered beside it for as long, beside no note too. Any later note replaces
   * both.
   */
  function say(text: string, undo: Undoable | null = null): void {
    noteIs(text);
    undoable = undo;
    stopHold();
    if (text !== "" || undo !== null) {
      held = true;
      cancelHold = deps.schedule(() => {
        cancelHold = null;
        held = false;
        if (sayReport()) return;
        if (undoable !== null) {
          undoable = null;
          render();
        }
      }, OUTCOME_HOLD_MS);
    } else if (sayReport()) {
      return;
    }
    render();
  }

  function surface(): "page" | "ar" {
    return deps.sessionLive() ? "ar" : "page";
  }

  /** The hosted photos' pictures being read (`keepPicture`), by object id:
   *  each settles true once the photo's record was saved again with the
   *  picture; false when there was none to save, or it did not land. */
  const reading = new Map<string, Promise<boolean>>();

  /** Mark `id` busy with `label`; the returned function ends that, and
   *  nothing else that runs for the same item. */
  function startBusy(id: string, label: string): () => void {
    started += 1;
    const key = started;
    ctx.store.dispatch(creatorSelectionActions.busyStarted({ key, id, label }));
    return () => {
      ctx.store.dispatch(creatorSelectionActions.busyEnded({ key }));
    };
  }

  /** Mark `id` busy with `label` until `change` is written, then say the
   *  outcome (`whenWritten`). A change that waits for the draft question
   *  tells `answered` whether it landed. */
  async function withBusy(
    id: string,
    label: string,
    change: DocumentChange,
    answered: (landed: boolean) => void,
    outcome: (ok: boolean) => WrittenOutcome,
  ): Promise<void> {
    const endBusy = startBusy(id, label);
    const { generation } = tour.state();
    // A new action: the previous outcome (and its Undo) give way to it.
    noteIs("");
    undoable = null;
    stopHold();
    render();
    if (change.landed !== undefined) {
      // The answer can take minutes: no report waits for it.
      sayReport();
      const landed = await change.landed;
      follow(() => {
        answered(landed);
      });
    }
    await whenWritten(
      change.backedUp,
      (ok) => {
        endBusy();
        return outcome(ok);
      },
      generation,
    );
  }

  /** The actions refuse while a Finish rebuilds the zip
   *  (`refusedByFinish`): said in the list's note. */
  function refusedDuringFinish(): boolean {
    const reason = refusedByFinish(ctx.tourDocument.state());
    if (reason === null) return false;
    say(reason);
    return true;
  }

  function editText(id: string, text: string): void {
    if (refusedDuringFinish()) return;
    const found = find(id);
    if (found === undefined) return;
    const before = found.object;
    if (before.kind !== "shortText") return;
    // The shared rule, through the document (`pinTextChange`), as the
    // desktop editor uses it.
    const edit = pinTextChange(tour.state(), id, text);
    if (edit.kind === "missing") return;
    if (edit.kind === "refused") {
      say(edit.reason);
      return;
    }
    if (edit.kind === "unchanged") {
      say("");
      return;
    }
    const after = edit.after;
    const label = after.kind === "shortText" ? after.caption : "";
    const changed = tour.edit(after, `the text of "${label}"`);
    if (changed === null) {
      say(`"${label}" could not be changed here.`);
      return;
    }
    const at = {
      arVisitIndex: ctx.arSessionGeneration,
      atMs: Date.now(),
      surface: surface(),
    };
    /** The document has the text: one that waited may never land. */
    const took = (): void => {
      arStore.dispatch(objectEdited({ before, after, ...at }));
      deps.syncPreviews();
      deps.renderAuthorReadout();
    };
    if (changed.landed === undefined) follow(took);
    let dropped = false;
    void withBusy(
      id,
      "Saving…",
      changed,
      (landed) => {
        dropped = !landed;
        if (landed) took();
      },
      (ok) => {
        const said = dropped
          ? `The text of ${nameOf(before)} was not changed.`
          : ok
            ? `Saved "${label}" - ${SAVED_SUFFIX}`
            : `Changed to "${label}", but ${NOT_BACKED_UP}`;
        return { text: said, failed: !ok };
      },
    );
  }

  /** The reticle in the world group's frame (odometry-NUE), or null
   *  with no surface under it. */
  function reticlePose(): NuePose | null {
    const reticle = ctx.reticle;
    const group = deps.getArWorldGroup();
    if (reticle === null || !reticle.isVisible() || group === null) {
      return null;
    }
    const p = group.worldToLocal(reticle.getWorldPosition(new Vector3()));
    return { position: [p.x, p.y, p.z], rotation: [0, 0, 0, 1] };
  }

  function shownObjects(): AuthoringObject[] {
    const all = objects();
    if (
      asking === null ||
      asking.move.kind === "ring" ||
      !standsAt(asking) ||
      asking.move.visit !== ctx.arSessionGeneration
    ) {
      return all;
    }
    const { id, after, placed } = asking.move;
    return all.map((entry) =>
      entry.object.id === id && placed !== null
        ? {
            ...entry,
            object: after,
            placed: {
              ...entry.placed,
              object: after,
              placement: placed.placement,
            },
          }
        : entry,
    );
  }

  /** A finger's edit is refused, not held, while the draft question is
   *  open: it was made against what is drawn now, and the question is out
   *  of sight in AR. Said in the note. */
  function refusedWhileDraftWaits(): boolean {
    const reason = refusedByDraft(ctx.store);
    if (reason === null) return false;
    say(reason);
    return true;
  }

  /** A second move would take the place of the question about the first,
   *  which then is neither written nor withdrawn. Said in the note. */
  function refusedWhileAsking(): boolean {
    if (asking === null) return false;
    say(`Answer the question about ${nameOf(asking.move.before)} first.`);
    return true;
  }

  function refusesGesture(id: string, kind: GesturePoseKind | "size"): boolean {
    if (
      refusedDuringFinish() ||
      refusedWhileDraftWaits() ||
      refusedWhileAsking()
    ) {
      return true;
    }
    if (find(id) === undefined) {
      say("That item is no longer in this tour.");
      return true;
    }
    if (kind !== "size") return !setupRuns(kind);
    // A size goes through no alignment; but no finger sizes what AR no
    // longer shows.
    if (deps.sessionLive()) return false;
    sayNeedsSetup("Changing the size");
    return true;
  }

  function editPose(
    id: string,
    change: ArPoseChange,
    kind: GesturePoseKind,
  ): PoseEditOutcome {
    if (refusesGesture(id, kind)) return "refused";
    const found = find(id);
    return found === undefined ? "refused" : editPoseOf(found, change, kind);
  }

  /** Whether an item's pose can be edited now: the AR setup runs and gives
   *  a placement; said in `kind`'s words when it cannot. */
  function setupRuns(kind: PoseEditKind): boolean {
    if (deps.sessionLive() && deps.placementAllowed()) return true;
    sayNeedsSetup(POSE_EDIT_WORDS[kind].doing);
    return false;
  }

  function sayNeedsSetup(doing: string): void {
    say(
      `${doing} needs the AR setup running with the code measured and GPS aligned.`,
    );
  }

  /** The list's "Move to the ring". */
  function move(id: string): void {
    if (refusedDuringFinish() || refusedWhileAsking()) return;
    const found = find(id);
    // A new pose of a card shows nothing, so the list offers it no Move.
    if (found === undefined || !movesWithPose(found.object)) return;
    if (!setupRuns("ring")) return;
    const at = reticlePose();
    if (at === null || ctx.reticle === null) {
      say(
        "Point the phone at a surface until the ring appears, then choose Move to the ring again.",
      );
      return;
    }
    // The ring lies on the ground: an item that stands in it does so there,
    // and one that hangs over it hangs there.
    const [north, up, east] = at.position;
    const { groundM = 0 } = found.object;
    const stations = tour.manifest()?.stations ?? [];
    const y =
      deps.heightAtRing?.(
        id,
        up,
        ctx.reticle.getWorldNormal(new Vector3()).y,
      ) ?? up - groundM * itemScale(stations, found.object);
    editPoseOf(found, { to: { position: [north, y, east] } }, "ring");
  }

  /**
   * THE way an item's pose is edited in AR, whoever asks for it: planned
   * through `writeArPose`, written with its placement, its settle moment
   * and its Undo, and said in `kind`'s words. A move into another
   * station's circle asks first.
   */
  function editPoseOf(
    found: AuthoringObject,
    change: ArPoseChange,
    kind: PoseEditKind,
  ): PoseEditOutcome {
    const planned = plannedEdit(found, change, kind);
    if (planned === null) {
      const kept = POSE_EDIT_WORDS[kind].notDone(nameOf(found.object));
      say(`No usable GPS alignment yet - ${kept}.`);
      return "refused";
    }
    const question =
      "to" in change
        ? moveQuestion(tour.state(), planned.id, planned.after.geo)
        : null;
    if (question === null) {
      return writeEdit(planned) ? "written" : "refused";
    }
    const { generation, revision } = tour.state();
    asking = {
      move: planned,
      question,
      generation,
      revision,
      answered: startBusy(planned.id, "Asking…"),
    };
    say("");
    // The finger put it there: it stays there while the creator reads.
    if (kind !== "ring") deps.syncPreviews();
    return "asking";
  }

  /** The edit through what the settle would go through now; null when
   *  there is no alignment or zero to go through. */
  function plannedEdit(
    found: AuthoringObject,
    change: ArPoseChange,
    kind: PoseEditKind,
  ): PlannedEdit | null {
    const state = arStore.getState();
    const visitAlignment = selectAlignmentMatrix(state);
    const zero = selectZeroReference(state);
    const visit = ctx.arSessionGeneration;
    const inputs = deps.settleInputs();
    const planned = writeArPose({
      ...inputs,
      visit,
      alignment: visitAlignment,
      zero,
      object: found.object,
      placement: found.placed?.placement,
      drawnThrough: deps.drawnThrough?.(found.object.geo) ?? null,
      odometryFrame: selectOdometryFrameMoves(state),
      change,
    });
    if (planned === null || zero === null) return null;
    const { placement, choice } = planned;
    return {
      id: found.object.id,
      kind,
      before: found.object,
      after: planned.object,
      visit,
      unplaced: planned.unplaced === true,
      placed:
        placement === null || choice === null
          ? null
          : { placement, choice, inputs, visitAlignment, zero },
    };
  }

  /** Let the question go: nothing was written. */
  function endAsking(): AskedMove | null {
    const was = asking;
    asking = null;
    was?.answered();
    return was;
  }

  /** A finger's move was withdrawn, unwritten: its item is shown at its
   *  stored place again. */
  function showStored(was: AskedMove): void {
    if (was.move.kind !== "ring") deps.syncPreviews();
  }

  /** `planned` was not made, as a clause: "the photo was not moved". */
  function notDone(planned: PlannedEdit): string {
    return POSE_EDIT_WORDS[planned.kind].notDone(nameOf(planned.before));
  }

  /** The answer to the Move's question; a document that moved on under
   *  it (or a visit that ended) withdraws the Move, unwritten. */
  function answer(yes: boolean): void {
    const was = endAsking();
    if (was === null) return;
    if (was.move.kind !== "ring" && refusedWhileDraftWaits()) {
      showStored(was);
      return;
    }
    if (
      refusedDuringFinish() ||
      !standsAt(was) ||
      ctx.arSessionGeneration !== was.move.visit
    ) {
      say(`The tour changed meanwhile - ${notDone(was.move)}.`);
      showStored(was);
      return;
    }
    if (!writeEdit(was.move, yes ? was.question.stationId : undefined)) {
      showStored(was);
    }
  }

  /** Log an edit the document has: with a placement, and with it the raw
   *  inputs its geo was computed from; else what changed of its geo. */
  function logEdit(planned: PlannedEdit, atMs: number): void {
    const { kind, before, after, visit, placed } = planned;
    if (placed === null) {
      arStore.dispatch(
        objectEdited({
          before,
          after,
          arVisitIndex: visit,
          atMs,
          surface: "ar",
        }),
      );
      return;
    }
    const { placement, choice, inputs, visitAlignment, zero } = placed;
    arStore.dispatch(
      objectMoved({
        before,
        after,
        ...(kind === "turn" || kind === "lift" ? { edit: kind } : {}),
        ...(placement.place === "geo" ? { keptPlace: true as const } : {}),
        arVisitIndex: visit,
        atMs,
        reticleOdomNue: placement.local.position,
        basis: choice.basis,
        visitAlignment,
        usedAlignment: choice.alignment,
        sighting:
          choice.basis === "code-corrected" ? (inputs.sighting ?? null) : null,
        refusedCorrection: choice.refused,
        zero,
      }),
    );
  }

  /** Whether the document took it; said in words when it did not. */
  function writeEdit(planned: PlannedEdit, joinStation?: string): boolean {
    const { id, before, after, visit, placed, kind } = planned;
    const words = POSE_EDIT_WORDS[kind];
    const name = nameOf(before);
    /** The draft's record of the edit has the picture it needs. */
    let pictured = false;
    const was = tour.state();
    // The odometry pose is kept, so the visit's own settle recomputes it
    // with the rest of the visit at its end - and the preview is rigid in
    // AR meanwhile, like a newly placed item.
    const taken =
      placed === null && !planned.unplaced
        ? tour.edit(after, words.step(name))
        : tour.move(
            after,
            words.step(name),
            placed?.placement ?? null,
            joinStation,
          );
    if (taken === null) {
      // Beyond what its station can carry (the format's bound, kilometres).
      say(`That spot is too far from its station - ${notDone(planned)}.`);
      return false;
    }
    const atMs = Date.now();
    let said: string | null = null;
    let undone = false;
    /** The document has the edit: the settle's moment, the log and the
     *  Undo follow it only now, for one that waited may never land. */
    const took = (): void => {
      pictured = picturedInDraft(after);
      // The picks are the running visit's, of the items placed in it.
      const parked =
        placed !== null && visit === ctx.arSessionGeneration
          ? deps.noteMoved?.(id)
          : undefined;
      follow(() => {
        logEdit(planned, atMs);
        deps.syncPreviews();
        deps.renderAuthorReadout();
      });
      // A turn or a lift is no move, though the visit's alignment of now
      // can give the item other coordinates than it had.
      if (kind === "ring" || kind === "move") {
        said = moveNote(was, tour.state(), id);
      }
      if (
        deps.offerUndo === undefined ||
        !tour.isLastStep(taken) ||
        // Landed after its visit: too late for that visit's settle.
        visit !== ctx.arSessionGeneration
      ) {
        parked?.forget();
        return;
      }
      deps.offerUndo({
        target: words.undo(name),
        ofVisit: true,
        run: () => {
          const writes = undoEdit(planned, parked);
          undone = writes !== null;
          return writes;
        },
        dropped: () => parked?.forget(),
      });
    };
    let dropped = false;
    const isLast = () => tour.isLastChange(taken);
    const doneNote = () => `${said ?? words.done(name)} - ${SAVED_SUFFIX}`;
    // A picture still being read: the whole record goes to the draft again
    // with it, and only then the edit has its backup copy.
    const unsaved = `${words.doneBut(name)}, but ${NOT_BACKED_UP}`;
    /** The same after another change, whose outcome is not the edit's. */
    const unsavedBefore = `${asSubject(words.step(name))} could not be backed up: ${NOT_BACKED_UP}`;
    void reading.get(id)?.then((saved) => {
      if (!saved) return;
      pictured = true;
      // The outcome was said without it, and is still the last word.
      if (note === unsaved && isLast()) say(doneNote());
      else if (note === unsavedBefore) say("", undoable);
    });
    follow(taken.held === true ? deps.syncPreviews : took);
    void withBusy(
      id,
      words.busy,
      taken,
      (landed) => {
        dropped = !landed;
        if (!landed) {
          deps.syncPreviews();
          return;
        }
        try {
          took();
        } finally {
          // Whatever `took` met: unsettled, the item keeps the tap's place.
          if (placed !== null) deps.settleLate?.(visit, id, after.geo);
        }
      },
      (ok) => {
        if (dropped) {
          return { text: `${asSubject(notDone(planned))}.`, failed: false };
        }
        // Taken back before its backup landed: the note is the undo's.
        if (undone) return NOTHING_TO_SAY;
        // After another change only a backup that failed is still said.
        if (ok && pictured) {
          return isLast()
            ? { text: doneNote(), failed: false }
            : NOTHING_TO_SAY;
        }
        return { text: isLast() ? unsaved : unsavedBefore, failed: true };
      },
    );
    return true;
  }

  /** The strip's Undo of a pose edit: the document's undo, which puts back
   *  the item's pose with its AR placement, and its parked pick with them,
   *  so the visit settles as if the item had never been touched. */
  function undoEdit(
    planned: PlannedEdit,
    parked: ParkedPick | undefined,
  ): Promise<boolean> | null {
    if (refusedDuringFinish()) return null;
    const { id } = planned;
    const words = POSE_EDIT_WORDS[planned.kind];
    const name = nameOf(planned.before);
    const before = find(id)?.object;
    const undone = tour.undo();
    if (undone.kind === "nothing") return null;
    if (undone.kind === "refused") {
      say(
        undone.reason === "saving"
          ? FINISH_RUNS_WAIT
          : `${asSubject(name)} cannot go back: a picture this needs is no longer on this device.`,
      );
      return null;
    }
    parked?.restore();
    follow(() => {
      const after = find(id)?.object;
      if (before !== undefined && after !== undefined) {
        arStore.dispatch(
          objectMoveUndone({
            before,
            after,
            arVisitIndex: ctx.arSessionGeneration,
            atMs: Date.now(),
          }),
        );
      }
      deps.syncPreviews();
      deps.renderAuthorReadout();
    });
    say(words.undoing(name));
    return whenWritten(undone.backedUp, (ok) => {
      const back = asSubject(words.undone(name));
      return {
        text: ok ? `${back}.` : `${back}, but ${NOT_BACKED_UP}`,
        failed: !ok,
      };
    });
  }

  /** Whether a draft record of `object` can be read back: a captured
   *  photo's only with its picture (`draft-persistence.ts` drops it
   *  otherwise), which the document hands to the draft with the record. */
  function picturedInDraft(object: TourObject): boolean {
    return !isCapturedPhoto(object) || tour.pictureOf(object.id) !== undefined;
  }

  function pictureKept(id: string): Promise<boolean> {
    const found = find(id);
    // With the picture at hand every write of the record takes it along.
    if (found === undefined || picturedInDraft(found.object)) {
      return Promise.resolve(true);
    }
    keepPicture(found);
    return reading.get(id) ?? Promise.resolve(false);
  }

  function remove(id: string): void {
    if (refusedDuringFinish()) return;
    const found = find(id);
    if (found === undefined) return;
    const object = found.object;
    const name = nameOf(object);
    keepPicture(found);
    const gone = tour.remove(id, `the delete of ${name}`);
    if (gone === null) return;
    const at = {
      arVisitIndex: ctx.arSessionGeneration,
      atMs: Date.now(),
      surface: surface(),
    };
    // Placed or moved in the running visit, it has no settled position yet:
    // that visit's end settles what stands then, so an undo after it would
    // bring the item back uncorrected for good.
    const unsettled = found.placed?.placement?.visit === at.arVisitIndex;
    /** An undo now takes back the delete, not a late settle after it. */
    const canUndo = () =>
      tour.isLastStep(gone) &&
      (!unsettled || at.arVisitIndex === ctx.arSessionGeneration);
    /** The document has the delete: one that waited may never land. */
    const took = (): void => {
      // The selection as held: the document lacks the object already.
      if (selectCreatorSelectionHeld(ctx.store.getState()) === id) {
        setSelected(null);
      }
      follow(() => {
        arStore.dispatch(
          objectDeleted({ object, hosted: found.hosted, ...at }),
        );
        deps.syncPreviews();
        deps.renderAuthorReadout();
      });
      // The row is gone at once; the in-progress state is the note until
      // the draft write settles.
      say(`Deleting ${name}…`);
      const deleted: DeletedObject = { object, hosted: found.hosted, name };
      // The strip's Undo offers it now, while the document stands where the
      // delete left it; the note's only beside its outcome.
      if (canUndo()) {
        deps.offerUndo?.({
          target: `delete ${name}`,
          ...(unsettled ? { ofVisit: true } : {}),
          run: (written) => undoDelete(deleted, written),
        });
      }
      void whenWritten(gone.backedUp, (ok) =>
        deletedOutcome(gone, deleted, ok, canUndo()),
      );
    };
    const { landed } = gone;
    if (landed === undefined) {
      took();
      return;
    }
    // It waits for the draft question, and keeps its row, locked: another
    // change of the item would say that it saved what the delete then takes.
    const endBusy = startBusy(id, "Deleting…");
    const { generation } = tour.state();
    say(`Deleting ${name}…`);
    void landed.then((taken) => {
      endBusy();
      if (taken) took();
      else if (tour.state().generation === generation) {
        say(`${asSubject(name)} was not deleted.`);
      }
    });
  }

  /** How a delete ended. The draft's writes are the document's
   *  (`tour-document-draft.ts`): a tombstone for an object the file carries,
   *  the record gone for one only this device had - as the desktop
   *  editor's. */
  function deletedOutcome(
    gone: DocumentChange,
    deleted: DeletedObject,
    ok: boolean,
    canUndo: boolean,
  ): WrittenOutcome & { readonly undo?: Undoable | null } {
    const { name, hosted } = deleted;
    // The confirmation only while the delete is still the last change:
    // the strip's Undo may have taken it back before its write landed,
    // and its "Restoring ..." must not be overwritten by "Deleted ...".
    // A write that did not land is still said, without an Undo.
    if (!tour.isLastChange(gone)) {
      return ok
        ? NOTHING_TO_SAY
        : {
            text: `The delete of ${name} could not be backed up: ${NOT_BACKED_UP}`,
            failed: true,
          };
    }
    const { generation, revision } = tour.state();
    // Undo is offered with the outcome whether or not it was backed up: a
    // delete the draft did not record is still a delete in memory, and the
    // next Finish.
    return {
      text: ok
        ? `Deleted ${name} - ${hosted ? "it leaves the zip when you save the tour." : "it will not be in the zip."}`
        : `Deleted ${name}, but ${NOT_BACKED_UP}`,
      failed: !ok,
      undo: canUndo
        ? {
            generation,
            revision,
            name,
            run: () => {
              // This offer stands for seconds; the strip counts Finishes.
              void undoDelete(deleted, false);
            },
          }
        : null,
    };
  }

  /**
   * Keep a photo's picture beside the document. A selected one's, because a
   * Move makes the photo a record of the draft, which is read back only
   * with its picture. A deleted one's, because an Undo after a Finish wrote
   * the delete brings the photo back as an object the file no longer
   * carries, which needs its bytes (`picturesNeeded`). A photo
   * placed on this device has them already; one the opened file carries
   * is read from it now, while it is at hand.
   */
  function keepPicture(found: AuthoringObject): void {
    const { object } = found;
    const load = deps.loadPicture;
    if (!isCapturedPhoto(object) || !found.hosted || load === undefined) return;
    if (tour.pictureOf(object.id) !== undefined) return;
    if (reading.has(object.id)) return;
    const generation = tour.state().generation;
    const kept = load(object.imageAsset.path)
      // Not into another tour's table: the side table is the open one's.
      .then((blob) =>
        tour.state().generation === generation
          ? tour.keepPicture(object.id, blob)
          : false,
      )
      .catch(() => false)
      .finally(() => {
        if (reading.get(object.id) === kept) reading.delete(object.id);
      });
    reading.set(object.id, kept);
  }

  /**
   * Put a deleted object back: the document's undo. The
   * object returns where the delete took it from (the Finish's order
   * holds), and the draft follows as for any change - the record first,
   * then the tombstone goes (`tour-document-draft.ts`), so an Undo cut
   * short leaves the object deleted rather than half restored.
   */
  function undoDelete(
    deleted: DeletedObject,
    written: boolean,
  ): Promise<boolean> | null {
    if (refusedDuringFinish()) return null;
    const undone = tour.undo();
    if (undone.kind === "nothing") return null;
    if (undone.kind === "refused") {
      say(
        undone.reason === "saving"
          ? FINISH_RUNS_WAIT
          : `${deleted.name} cannot come back: its picture is no longer on this device.`,
      );
      return null;
    }
    follow(() => {
      arStore.dispatch(
        objectDeleteUndone({
          object: deleted.object,
          hosted: deleted.hosted,
          arVisitIndex: ctx.arSessionGeneration,
          atMs: Date.now(),
          surface: surface(),
        }),
      );
      deps.syncPreviews();
      deps.renderAuthorReadout();
    });
    say(`Restoring ${deleted.name}…`);
    return whenWritten(undone.backedUp, (ok) => {
      const next = written ? ` ${SAVED_AT_NEXT_FINISH}` : "";
      return {
        text: ok
          ? `Restored ${deleted.name}.${next}`
          : `Restored ${deleted.name}, but ${NOT_BACKED_UP}${next}`,
        failed: !ok,
      };
    });
  }

  /** Select `id` (a tap in AR), or clear with null (Done, a tap on
   *  empty scene). */
  function selectObject(id: string | null): void {
    // The question stands on the selected row's card: another selection
    // ends the Move, unwritten.
    const unwritten = id === selectedNow() ? null : endAsking();
    if (unwritten !== null) {
      say(`${asSubject(notDone(unwritten.move))}.`);
      showStored(unwritten);
    }
    setSelected(id);
    const found = id === null ? undefined : find(id);
    if (found !== undefined) keepPicture(found);
    // A tap in AR is also how the creator carries on, so it must not take
    // an outcome off the screen before it could be read (M4 review #6);
    // once the hold is over it clears it.
    if (!held) noteIs("");
    render();
    deps.selectionChanged?.();
  }

  view.bind({
    edit: () => {
      deps.openSheet?.();
    },
    editText,
    move,
    remove,
    answer,
    undo: () => {
      const pending = undoable;
      undoable = null;
      // Checked again at the tap: a change that rendered nothing may have
      // landed since the button was shown.
      if (pending !== null && standsAt(pending)) pending.run();
      else render();
    },
    deselect: () => {
      selectObject(null);
    },
  });

  function reset(): void {
    asking = null;
    pendingReport = null;
    setSelected(null);
    noteIs("");
    undoable = null;
    stopHold();
    ctx.store.dispatch(creatorSelectionActions.busyCleared());
    reading.clear();
    render();
    // `selectionChanged` is not told: the page renders its whole readout
    // on every change of its store, so letting the selection go above has
    // brought the place buttons and the ring along.
  }

  return {
    render,
    remove,
    announce: (text) => {
      say(text);
    },
    announceWritten: whenWritten,
    report: (text) => {
      pendingReport = text;
      sayReport();
    },
    select: selectObject,
    selected: selectedNow,
    objects,
    shownObjects,
    refusesGesture,
    editPose,
    pictureKept,
    reset,
    endVisit: () => {
      const unanswered = asking;
      reset();
      if (unanswered !== null) {
        say(`${asSubject(notDone(unanswered.move))}.`);
      }
    },
  };
}
