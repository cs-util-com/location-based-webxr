/**
 * The AR creator page's side of the inspector's edits: the part of the
 * desktop editor's commands (`ShellEditCommands`) that a creator standing
 * in the scene uses, written into the phone's tour document. What an edit
 * writes, its name and its refusals come from the rules the desktop
 * editor's session asks (`editor/inspector-write-rules.ts`); here each
 * write is dispatched through the document's handle, logged into the
 * recording, and its outcome said.
 *
 * No edit here changes where something stands, but for a view that lies on the
 * ground: it raises an item that was pushed into it. Every other pose in AR is
 * written by `ar-pose-write.ts` alone.
 *
 * @see ar-edit-commands.ts.md
 */
import type { DocumentChange } from "../creator-document.js";
import type { UndoOffer } from "../creator-undo.js";
import { refusedByDraft } from "../draft-edit-gate.js";
import type {
  ShellEditCommands,
  TypedEditOutcome,
} from "../editor/editor-shell/shell-edit-commands.js";
import {
  blockFieldWrite,
  blockViewWrite,
  extentWrite,
  modelWrite,
  NOT_APPLIED,
  pictureTagWrite,
  pinTextWrite,
  stationWrite,
  type InspectorWrite,
} from "../editor/inspector-write-rules.js";
import { FINISH_RUNS_WAIT, refusedByFinish } from "../finish-status.js";
import {
  NOT_BACKED_UP,
  SAVED_AT_NEXT_FINISH,
  SAVED_SUFFIX,
  type ObjectEditing,
  type WrittenOutcome,
} from "../object-editing.js";
import { objectEdited, stationEdited } from "../tour-authoring-actions.js";
import type { StationEdit, StationFrame } from "../tour-document.js";
import type { TourViewerSession } from "../tour-viewer-session.js";
import type { VisitPlacement } from "../visit-settle.js";

/** The edits of the inspector that AR offers. */
export type ArEditCommands = Required<
  Pick<
    ShellEditCommands,
    "station" | "text" | "block" | "view" | "pictureTag" | "model" | "scene"
  >
>;

/** What became of one edit at once, in the creator's words. */
export interface ArEditReport {
  /**
   * - `saving`: in the tour, its backup still being written. How that ended
   *   follows through `ArEditCommandsDeps.written`;
   * - `unchanged`, `refused`: nothing was written.
   */
  readonly kind: "saving" | "unchanged" | "refused";
  readonly text: string;
}

export interface ArEditCommandsDeps {
  readonly ctx: Pick<
    TourViewerSession,
    "store" | "tourDocument" | "arSessionGeneration"
  >;
  /** The recording's store: each edit that landed is dispatched to it. */
  readonly log: (
    action: ReturnType<typeof objectEdited> | ReturnType<typeof stationEdited>,
  ) => void;
  /** Says what became of an edit at once. */
  readonly report: (report: ArEditReport) => void;
  /** Says how the edit just reported as `saving` ended, once its draft
   *  writes did (`ObjectEditing.announceWritten`, the one rule for late
   *  outcomes). The words are empty for an edit that is gone by then. */
  readonly written: ObjectEditing["announceWritten"];
  /** The tour changed: bring the previews and the panel in line. */
  readonly changed: () => void;
  /** Whether the draft can read back a record of this item
   *  (`ObjectEditing.pictureKept`: a captured photo needs its picture). */
  readonly pictureKept: (id: string) => Promise<boolean>;
  /** An edit was just written: the page's one Undo offers to take it
   *  back (`creator-undo.ts`). Absent: no edit here has an Undo. */
  readonly offerUndo?: (offer: UndoOffer) => void;
}

/** Said for an edit of the scene that is not an item's size. */
const ONLY_A_SIZE = "Only an item's size is set here.";
/** Said for a station's edit that would change a story entry's pose. */
const NO_STORY_POSE = "A story's entry is not moved or turned here.";
const NOTHING_CHANGED = "Nothing changed.";
/** The outcome of an edit that another change took away: that change has
 *  the last word. */
const NOTHING_TO_SAY: WrittenOutcome = { text: "", failed: false };

/** Whether `edit` changes where a story's entry stands or faces. */
function posesStoryEntry(edit: StationEdit): boolean {
  return (
    edit.storyPose !== undefined || edit.character?.facingDeg !== undefined
  );
}

/** The edit that puts back what `edit` changed of `frame`, an absent text
 *  as null; null when it changes more than the station's own texts and
 *  radius. */
function stationEditBack(
  frame: StationFrame,
  edit: StationEdit,
): StationEdit | null {
  const own = {
    title: frame.title ?? null,
    description: frame.description ?? null,
    foundRadiusM: frame.foundRadiusM,
  } satisfies StationEdit;
  const names = Object.keys(edit);
  if (!names.every((name) => name in own)) return null;
  return Object.fromEntries(
    Object.entries(own).filter(([name]) => names.includes(name)),
  );
}

/** What the recording is told with each edit: where and when it was made. */
interface EditedAt {
  readonly arVisitIndex: number;
  readonly atMs: number;
  readonly surface: "ar";
}
type EditLog = Parameters<ArEditCommandsDeps["log"]>[0];

export function createArEditCommands(deps: ArEditCommandsDeps): ArEditCommands {
  const { ctx, report } = deps;
  const tour = ctx.tourDocument;
  const now = (): EditedAt => ({
    arVisitIndex: ctx.arSessionGeneration,
    atMs: Date.now(),
    surface: "ar",
  });

  /** One edit: refused while a Finish runs or the draft question is open,
   *  else what `rule` makes of it, written and said. */
  function run(rule: () => InspectorWrite): TypedEditOutcome {
    const refuse = (text: string): TypedEditOutcome => {
      report({ kind: "refused", text });
      return "refused";
    };
    const unchanged = (): TypedEditOutcome => {
      report({ kind: "unchanged", text: NOTHING_CHANGED });
      return "written";
    };
    const notNow = refusedByFinish(tour.state()) ?? refusedByDraft(ctx.store);
    if (notNow !== null) return refuse(notNow);
    const made = rule();
    if (made.kind === "refused") return refuse(made.reason);
    if (made.kind === "unchanged") return unchanged();
    const { what } = made;
    if (made.kind === "item") {
      const { before, after } = made;
      const raised = placementRaised(after.id, after.geo.alt - before.geo.alt);
      const taken =
        raised === null
          ? tour.edit(after, what)
          : tour.move(after, what, raised);
      if (taken === null) return refuse(NOT_APPLIED);
      follow(what, taken, {
        log: (at) => objectEdited({ before, after, ...at }),
        readable: () => deps.pictureKept(after.id),
        there: () => tour.objects().some((o) => o.object.id === after.id),
      });
      offer(what, taken, (at) => {
        const back = tour
          .objects()
          .find((o) => o.object.id === after.id)?.object;
        return back === undefined
          ? null
          : objectEdited({ before: after, after: back, ...at });
      });
      return "written";
    }
    const { stationId, edit } = made;
    const frame = tour.state().stations.find((s) => s.id === stationId);
    const taken = tour.editStation(stationId, edit, what);
    // The rule took it and the document did not: it would have left the
    // station with nothing of its own, which is no step there either.
    if (taken === null) return unchanged();
    follow(what, taken, {
      log: (at) => stationEdited({ stationId, edit, ...at }),
      readable: () => Promise.resolve(true),
      there: () => tour.state().stations.some((s) => s.id === stationId),
    });
    const back = frame === undefined ? null : stationEditBack(frame, edit);
    if (back !== null) {
      offer(what, taken, (at) =>
        stationEdited({ stationId, edit: back, ...at }),
      );
    }
    return "written";
  }

  /** The placement of the item `id` for an edit that raises it by `byM`; null
   *  where its place needs none: not raised, or standing at its geo. One
   *  placed in this visit stands at its placement, and the visit's end makes
   *  its geo from that. */
  function placementRaised(id: string, byM: number): VisitPlacement | null {
    const was = tour.objects().find((o) => o.object.id === id)
      ?.placed?.placement;
    if (
      byM === 0 ||
      was?.visit !== ctx.arSessionGeneration ||
      was.place === "geo"
    ) {
      return null;
    }
    const [north, up, east] = was.local.position;
    return {
      ...was,
      local: { ...was.local, position: [north, up + byM, east] },
    };
  }

  /** Offer the edit just `taken` to the page's one Undo. `back`: the action
   *  that logs the way back, asked once it is undone. */
  function offer(
    what: string,
    taken: DocumentChange,
    back: (at: EditedAt) => EditLog | null,
  ): void {
    if (!tour.isLastStep(taken)) return;
    deps.offerUndo?.({
      target: what,
      run: (written) => undoEdit(what, back, written),
    });
  }

  /** The Undo of an edit: the document's undo, logged as the edit back to
   *  what stood before. `written`: the saved zip has the edit. */
  function undoEdit(
    what: string,
    back: (at: EditedAt) => EditLog | null,
    written: boolean,
  ): Promise<boolean> | null {
    const refuse = (text: string): null => {
      report({ kind: "refused", text });
      return null;
    };
    const finish = refusedByFinish(tour.state());
    if (finish !== null) return refuse(finish);
    const undone = tour.undo();
    if (undone.kind === "nothing") return null;
    if (undone.kind === "refused") {
      return refuse(
        undone.reason === "saving"
          ? FINISH_RUNS_WAIT
          : `Could not undo ${what}: a picture this needs is no longer on this device.`,
      );
    }
    report({ kind: "saving", text: `Undoing ${what}…` });
    const { generation, revision } = tour.state();
    const ended = deps.written(undone.backedUp, (ok) => {
      const stands = tour.state();
      // After another change the last word is that change's, but for a
      // backup that failed.
      if (
        stands.generation !== generation ||
        (ok && stands.revision !== revision)
      ) {
        return NOTHING_TO_SAY;
      }
      const done = `Undone: ${what}`;
      const next = written ? ` ${SAVED_AT_NEXT_FINISH}` : "";
      return ok
        ? { text: `${done}.${next}`, failed: false }
        : { text: `${done}, but ${NOT_BACKED_UP}${next}`, failed: true };
    });
    const action = back(now());
    if (action !== null) deps.log(action);
    deps.changed();
    return ended;
  }

  /** Log an edit the tour took, and say how it ends. */
  function follow(
    what: string,
    taken: DocumentChange,
    item: {
      readonly log: (at: EditedAt) => EditLog;
      readonly readable: () => Promise<boolean>;
      /** Whether the tour still has what was edited. */
      readonly there: () => boolean;
    },
  ): void {
    report({ kind: "saving", text: `Saving ${what}…` });
    const kept = Promise.all([
      taken.backedUp,
      item.readable().catch(() => false),
    ]);
    void deps.written(
      kept.then((all) => all.every(Boolean)),
      (ok) => {
        if (!tour.stands(taken) || !item.there()) return NOTHING_TO_SAY;
        return ok
          ? { text: `Saved ${what} - ${SAVED_SUFFIX}`, failed: false }
          : { text: `Changed ${what}, but ${NOT_BACKED_UP}`, failed: true };
      },
    );
    deps.log(item.log(now()));
    deps.changed();
  }

  const refusal = (reason: string): InspectorWrite => ({
    kind: "refused",
    reason,
  });

  return {
    station: (stationId, edit) =>
      run(() =>
        posesStoryEntry(edit)
          ? refusal(NO_STORY_POSE)
          : stationWrite(tour.state(), stationId, edit),
      ),
    text: (id, text) => run(() => pinTextWrite(tour.state(), id, text)),
    block: (id, field, value) =>
      run(() => blockFieldWrite(tour.state(), id, field, value)),
    view: (id, view) => run(() => blockViewWrite(tour.state(), id, view)),
    pictureTag: (id, shown) =>
      run(() => pictureTagWrite(tour.state(), id, shown)),
    // A model here was placed in an earlier session, so its view counts as
    // the creator's: no note switches it.
    model: (id, edit) => run(() => modelWrite(tour.state(), id, edit, true)),
    scene: (edit) =>
      run(() =>
        edit.kind === "extent" && edit.ref.kind === "block"
          ? extentWrite(tour.state(), edit.ref.id, edit.value, edit.groundStays)
          : refusal(ONLY_A_SIZE),
      ),
  };
}
