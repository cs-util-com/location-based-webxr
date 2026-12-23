/**
 * The AR creator page's side of the inspector's edits: the part of the
 * desktop editor's commands (`ShellEditCommands`) that a creator standing
 * in the scene uses, written into the phone's tour document. What an edit
 * writes, its name and its refusals come from the rules the desktop
 * editor's session asks (`editor/inspector-write-rules.ts`); here each
 * write is dispatched through the document's handle, logged into the
 * recording, and its outcome said.
 *
 * No edit here changes where something stands: a pose in AR is written by
 * `ar-pose-write.ts` alone.
 *
 * @see ar-edit-commands.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import type { DocumentChange } from "../creator-document.js";
import type { UndoOffer } from "../creator-undo.js";
import { refusedByDraft } from "../draft-edit-gate.js";
import type {
  ShellEditCommands,
  TypedEditOutcome,
} from "../editor/editor-shell/editor-shell.js";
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
  nameOf,
  NOT_BACKED_UP,
  SAVED_AT_NEXT_FINISH,
  SAVED_SUFFIX,
} from "../object-editing.js";
import { objectEdited, stationEdited } from "../tour-authoring-actions.js";
import type { StationEdit } from "../tour-document.js";
import type { TourViewerSession } from "../tour-viewer-session.js";

/** The edits of the inspector that AR offers. */
export type ArEditCommands = Required<
  Pick<
    ShellEditCommands,
    "station" | "text" | "block" | "view" | "pictureTag" | "model" | "scene"
  >
>;

/** What became of one edit, in the creator's words. */
export interface ArEditReport {
  /** The edit it is about, counted from 1: an edit made while an earlier
   *  one is still being saved has its own outcome. */
  readonly write: number;
  /**
   * - `saving`: in the tour, its backup still being written; one of the
   *   next two follows, or none once the edit was undone, its item deleted
   *   or the tour closed meanwhile: then the last word is that change's;
   * - `saved`, `not-backed-up`: in the tour, with or without a backup;
   * - `unchanged`, `refused`: nothing was written.
   */
  readonly kind: "saving" | "saved" | "not-backed-up" | "unchanged" | "refused";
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
  /** Says an outcome; called at once and again when the backup settled. */
  readonly report: (report: ArEditReport) => void;
  /** The tour changed: bring the previews and the panel in line. */
  readonly changed: () => void;
  /** Whether the draft can read back a record of this item
   *  (`ObjectEditing.pictureKept`: a captured photo needs its picture). */
  readonly pictureKept: (id: string) => Promise<boolean>;
  /** A size was just written: the strip's Undo offers to take it back
   *  (`creator-undo.ts`). Absent: no edit here has an Undo. The other
   *  edits have none either way: their sheet still shows what they changed. */
  readonly offerUndo?: (offer: UndoOffer) => void;
}

/** Said for an edit of the scene that is not an item's size. */
const ONLY_A_SIZE = "Only an item's size is set here.";
/** Said for a station's edit that would change a story entry's pose. */
const NO_STORY_POSE = "A story's entry is not moved or turned here.";
const NOTHING_CHANGED = "Nothing changed.";

/** Whether `edit` changes where a story's entry stands or faces. */
function posesStoryEntry(edit: StationEdit): boolean {
  return (
    edit.storyPose !== undefined || edit.character?.facingDeg !== undefined
  );
}

export function createArEditCommands(deps: ArEditCommandsDeps): ArEditCommands {
  const { ctx, report } = deps;
  const tour = ctx.tourDocument;
  let writes = 0;

  /** One edit: refused while a Finish runs or the draft question is open,
   *  else what `rule` makes of it, written and said. */
  function run(rule: () => InspectorWrite, undoable = false): TypedEditOutcome {
    writes += 1;
    const write = writes;
    const refuse = (text: string): TypedEditOutcome => {
      report({ write, kind: "refused", text });
      return "refused";
    };
    const unchanged = (): TypedEditOutcome => {
      report({ write, kind: "unchanged", text: NOTHING_CHANGED });
      return "written";
    };
    const notNow = refusedByFinish(tour.state()) ?? refusedByDraft(ctx.store);
    if (notNow !== null) return refuse(notNow);
    const made = rule();
    if (made.kind === "refused") return refuse(made.reason);
    if (made.kind === "unchanged") return unchanged();
    const { what } = made;
    if (made.kind === "item") {
      const taken = tour.edit(made.after, what);
      if (taken === null) return refuse(NOT_APPLIED);
      const { before, after } = made;
      follow(write, what, taken, {
        log: (at) => objectEdited({ before, after, ...at }),
        readable: () => deps.pictureKept(after.id),
        there: () => tour.objects().some((o) => o.object.id === after.id),
      });
      if (undoable && tour.isLastStep(taken)) {
        deps.offerUndo?.({
          target: `change the size of ${nameOf(after)}`,
          run: (written) => undoSize(after, written),
        });
      }
      return "written";
    }
    const { stationId, edit } = made;
    const taken = tour.editStation(stationId, edit, what);
    // The rule took it and the document did not: it would have left the
    // station with nothing of its own, which is no step there either.
    if (taken === null) return unchanged();
    follow(write, what, taken, {
      log: (at) => stationEdited({ stationId, edit, ...at }),
      readable: () => Promise.resolve(true),
      there: () => tour.state().stations.some((s) => s.id === stationId),
    });
    return "written";
  }

  /** The strip's Undo of a size: the document's undo, logged as the edit
   *  back to what stood before. `written`: the saved zip has the size. */
  function undoSize(
    sized: TourObject,
    written: boolean,
  ): Promise<boolean> | null {
    writes += 1;
    const write = writes;
    const refuse = (text: string): null => {
      report({ write, kind: "refused", text });
      return null;
    };
    const finish = refusedByFinish(tour.state());
    if (finish !== null) return refuse(finish);
    const undone = tour.undo();
    if (undone.kind === "nothing") return null;
    const name = nameOf(sized);
    if (undone.kind === "refused") {
      return refuse(
        undone.reason === "saving"
          ? FINISH_RUNS_WAIT
          : `The size of ${name} cannot go back: a picture this needs is no longer on this device.`,
      );
    }
    report({
      write,
      kind: "saving",
      text: `Putting back the size of ${name}…`,
    });
    const back = tour.objects().find((o) => o.object.id === sized.id)?.object;
    if (back !== undefined) {
      deps.log(
        objectEdited({
          before: sized,
          after: back,
          arVisitIndex: ctx.arSessionGeneration,
          atMs: Date.now(),
          surface: "ar",
        }),
      );
    }
    deps.changed();
    const { generation, revision } = tour.state();
    return undone.backedUp
      .catch(() => false)
      .then((ok) => {
        const done = `The size of ${name} is back as it was`;
        const next = written ? ` ${SAVED_AT_NEXT_FINISH}` : "";
        const now = tour.state();
        // After another change the last word is that change's, but for a
        // backup that failed.
        if (
          now.generation === generation &&
          (!ok || now.revision === revision)
        ) {
          report(
            ok
              ? { write, kind: "saved", text: `${done}.${next}` }
              : {
                  write,
                  kind: "not-backed-up",
                  text: `${done}, but ${NOT_BACKED_UP}${next}`,
                },
          );
        }
        return ok;
      });
  }

  /** Log an edit the tour took, and say how it ends. */
  function follow(
    write: number,
    what: string,
    taken: DocumentChange,
    item: {
      readonly log: (at: {
        readonly arVisitIndex: number;
        readonly atMs: number;
        readonly surface: "ar";
      }) => Parameters<ArEditCommandsDeps["log"]>[0];
      readonly readable: () => Promise<boolean>;
      /** Whether the tour still has what was edited. */
      readonly there: () => boolean;
    },
  ): void {
    report({ write, kind: "saving", text: `Saving ${what}…` });
    deps.log(
      item.log({
        arVisitIndex: ctx.arSessionGeneration,
        atMs: Date.now(),
        surface: "ar",
      }),
    );
    deps.changed();
    void Promise.all([taken.backedUp, item.readable().catch(() => false)]).then(
      (kept) => {
        if (!tour.stands(taken) || !item.there()) return;
        report(
          kept.every(Boolean)
            ? { write, kind: "saved", text: `Saved ${what} - ${SAVED_SUFFIX}` }
            : {
                write,
                kind: "not-backed-up",
                text: `Changed ${what}, but ${NOT_BACKED_UP}`,
              },
        );
      },
    );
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
      run(
        () =>
          edit.kind === "extent" && edit.ref.kind === "block"
            ? extentWrite(tour.state(), edit.ref.id, edit.value)
            : refusal(ONLY_A_SIZE),
        true,
      ) === "written",
  };
}
