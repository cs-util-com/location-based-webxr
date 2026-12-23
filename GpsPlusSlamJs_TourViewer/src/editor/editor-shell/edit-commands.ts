/**
 * The editor's five selection commands - Copy, Cut, Paste, Duplicate and
 * Delete - as data (pure): for the selection and the clipboard as they
 * are, whether each could act, and its title (what it would do, or why
 * not). The Edit menu, the object menu (a right click or a long press on
 * an object in the 3D view, a right click on a tree row) and the ground
 * menu's "Paste here" all read these, so every place a command is
 * offered agrees on when it is.
 *
 * @see edit-commands.ts.md
 */
import { copyOf, cutOf, type PasteOutcome, pasteOf } from "../clipboard.js";
import type { EditorViewState } from "../editor-view.js";
import { EDIT_STILL_RUNNING } from "../reading-edit-flow.js";
import type { TourDocumentState } from "../../tour-document.js";
import { barActions } from "./bar-actions.js";
import type { InspectorModel } from "./inspector-model.js";

/** The commands, in the menus' order. */
export const EDIT_COMMANDS = [
  "copy",
  "cut",
  "paste",
  "duplicate",
  "delete",
] as const;
export type EditCommand = (typeof EDIT_COMMANDS)[number];

/** Whether a command could act now, and its title: what it would do
 *  (with its key), or why it cannot. */
export interface EditCommandState {
  readonly enabled: boolean;
  readonly title: string;
}

/** Said by Duplicate with nothing it copies selected. */
export const NOTHING_TO_DUPLICATE = "Select something to duplicate it";
/** Said by Delete with nothing it deletes selected (none, or a code). */
export const NOTHING_TO_DELETE = "Select something to delete it";
/** Said by Duplicate and Delete with several rows picked: each acts on
 *  the selection alone (the last row picked), which need not be the row
 *  a menu was opened on. */
export const SEVERAL_PICKED =
  "Several rows are picked - select one to duplicate or delete it";

/** What a Paste that `pasteOf` allows would do, as its title, the
 *  stations by their titles (`titleOf`). */
export function pasteTitle(
  paste: Exclude<PasteOutcome, { kind: "refused" }>,
  titleOf: (stationId: string) => string,
): string {
  if (paste.kind === "reorder") {
    return `Move after ${titleOf(paste.afterStationId)} (Ctrl+V)`;
  }
  if (paste.kind === "pasteStations") {
    return `Paste after ${titleOf(paste.afterStationId)} (Ctrl+V)`;
  }
  const verb = paste.kind === "move" ? "Move to" : "Paste into";
  return `${verb} ${titleOf(paste.toStationId)} (Ctrl+V)`;
}

/** Paste for `view`'s clipboard and selection: off while a paste or a
 *  duplicate still runs (`duplicating`), else as `pasteOf` says. */
export function pasteState(
  doc: TourDocumentState,
  view: EditorViewState,
  titleOf: (stationId: string) => string,
): EditCommandState {
  if (view.duplicating) return { enabled: false, title: EDIT_STILL_RUNNING };
  const paste = pasteOf(doc, view);
  return paste.kind === "refused"
    ? { enabled: false, title: paste.reason }
    : { enabled: true, title: pasteTitle(paste, titleOf) };
}

/** Said by the ground menu's New station here where no ground has
 *  loaded under the spot (the sky, ground still loading). */
export const NEW_STATION_NO_GROUND =
  "There is no ground loaded under that spot yet";

/** Said by the ground menu's Paste here outside every station's circle. */
export const PASTE_HERE_NO_STATION =
  "No station's circle is here - press inside one to paste into it";

/** The ground menu's Paste here: the Paste of `station` (the station
 *  whose found circle was pressed, `station:<id>`) as if it were
 *  selected alone; outside every circle (null) it says so, once there is
 *  something to paste and no paste runs. */
export function pasteHereState(
  doc: TourDocumentState,
  view: EditorViewState,
  station: string | null,
  titleOf: (stationId: string) => string,
): EditCommandState {
  if (station === null && view.clipboard !== null && !view.duplicating) {
    return { enabled: false, title: PASTE_HERE_NO_STATION };
  }
  return pasteState(doc, { ...view, selected: station, picked: [] }, titleOf);
}

/**
 * Every command for `view`'s selection in `doc`, `model` the selection's
 * inspector model (null: none): Copy, Cut and Paste as `clipboard.ts`
 * says; Duplicate as the bottom bar offers it; Delete for anything but a
 * code; Paste and Duplicate off while one of them still runs; Duplicate
 * and Delete off with several rows picked.
 */
export function editCommandStates(
  doc: TourDocumentState,
  view: EditorViewState,
  model: InspectorModel | null,
  titleOf: (stationId: string) => string,
): Readonly<Record<EditCommand, EditCommandState>> {
  const copy = copyOf(doc, view);
  const cut = cutOf(doc, view);
  const several = view.picked.length > 1;
  const duplicable = barActions(model).some((a) => a.action === "duplicate");
  const deletable = model !== null && model.kind !== "code";
  return {
    copy:
      copy.kind === "refused"
        ? { enabled: false, title: copy.reason }
        : { enabled: true, title: "Copy (Ctrl+C)" },
    cut:
      cut.kind === "refused"
        ? { enabled: false, title: cut.reason }
        : { enabled: true, title: "Cut (Ctrl+X)" },
    paste: pasteState(doc, view, titleOf),
    duplicate: view.duplicating
      ? { enabled: false, title: EDIT_STILL_RUNNING }
      : several
        ? { enabled: false, title: SEVERAL_PICKED }
        : duplicable
          ? { enabled: true, title: "Duplicate the selection (Ctrl+D)" }
          : { enabled: false, title: NOTHING_TO_DUPLICATE },
    delete: several
      ? { enabled: false, title: SEVERAL_PICKED }
      : deletable
        ? { enabled: true, title: "Delete the selection (Del)" }
        : { enabled: false, title: NOTHING_TO_DELETE },
  };
}
