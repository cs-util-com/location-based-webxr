/**
 * The creator's list of placed objects: every object the tour will carry -
 * the hosted zip's and this device's - with Edit text, Move to the ring
 * (in AR) and Delete.
 *
 * Two halves:
 * - {@link objectListModel} - PURE: what the list shows for a given state
 *   (which rows, their words, which actions). Unit-tested.
 * - {@link createObjectListView} - the DOM: builds rows from a model and
 *   reports taps to the handlers the creator setup binds. Covered by the
 *   Playwright suite (this package's unit tests run without a DOM).
 *
 * The list lives in the setup panel, so it is on the page (desktop: list,
 * edit, delete need no AR) and inside the AR overlay. In AR it shows ONLY
 * the object selected by a tap (`object-pick.ts`): the overlay is the
 * screen and cannot be scrolled, so every further row would push the
 * panel's controls off it (a collapsed disclosure of all rows did exactly
 * that on a 360x640 phone - its buttons still took layout).
 *
 * @see object-list.ts.md
 */

import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { KIND_EDIT, type KindLook } from "./kinds/edit-kinds.js";
import { blockPlacement } from "./placement/placement-rows.js";
import { codeDistanceLine, objectTitle } from "./object-describe.js";

/** One object as the list sees it. */
export interface ObjectListEntry {
  readonly object: TourObject;
  /** The zip the tour was opened from (or the last Finish) carries its id. */
  readonly hosted: boolean;
  /** Placed, edited or moved on this device and not yet in that zip. */
  readonly changed: boolean;
}

/** What the list is drawn from. Everything here changes on an explicit
 *  event (a tap, a session start or end, a Finish), never per store
 *  dispatch: a redraw while the creator types would close the keyboard. */
export interface ObjectListState {
  readonly entries: readonly ObjectListEntry[];
  /** The stored codes' geo, for each object's distance to the nearest. */
  readonly codes: readonly QrGeoPose[];
  /** An AR session is live (the overlay shows the selection first). */
  readonly inAr: boolean;
  /** The object a tap in AR selected; null for none. */
  readonly selectedId: string | null;
  /** An action in flight per object id, as its button's busy label. */
  readonly busy: ReadonlyMap<string, string>;
  /** Actions are locked (a Finish is rebuilding the zip). */
  readonly locked: boolean;
  /** The last action's outcome, or a failure. */
  readonly note: string;
  /** The last delete can still be undone (M4 review #5). */
  readonly undo: boolean;
  /** A move waiting for the creator's answer (`move-question.ts`); nothing
   *  is written until it comes. Absent: none. */
  readonly question?: ObjectListQuestion | null;
}

/** What the list asks, with its two answers beneath. */
interface ObjectListQuestion {
  readonly text: string;
  readonly declined: string;
}

interface ObjectRowModel {
  readonly id: string;
  readonly kind: KindLook;
  /** The object's name (`objectTitle`). */
  readonly title: string;
  /** On the page: kind, where it stands (in the zip, changed, new) and the
   *  distance to the code. In AR only the distance. */
  readonly detail: string;
  /**
   * In AR: drawn compact - the title and the detail on one line of text,
   * and ONE line of buttons with short labels. The full row put Edit,
   * Move, Delete and Done below the first screen of a 360x640 phone with
   * the code's re-measure offered (ar-layout.spec.js, 2026-10-01).
   */
  readonly compact: boolean;
  readonly selected: boolean;
  /** The busy label of an action in flight on this row, or null. */
  readonly busy: string | null;
  /** Edit text: pins only (a photo's caption is shown nowhere). */
  readonly canEditText: boolean;
  /** Move to the ring: every item whose drawing follows its pose
   *  ({@link movesWithPose}), and only in AR (the page has no ring). */
  readonly canMove: boolean;
  /** Close: let the selection go, back to placing - the selected row in AR
   *  only (H1's object bar, polish round M3). */
  readonly canDeselect: boolean;
  /** Every action is off while the row is busy or the list is locked. */
  readonly enabled: boolean;
}

export interface ObjectListModel {
  readonly hidden: boolean;
  /** "Objects in this tour (3)" on the page; "" in AR, where every line
   *  over the camera costs the creator part of the view. */
  readonly heading: string;
  /** In AR: how to select; on the page: where moving happens. */
  readonly hint: string;
  /** Every row on the page; in AR only the selected one (or none). */
  readonly rows: readonly ObjectRowModel[];
  readonly note: string;
  /** Offer Undo beside the note: the delete it reports can be undone. */
  readonly undo: boolean;
  /** Asked above the note, with its answers. */
  readonly question: ObjectListQuestion | null;
}

/** Said in AR while nothing is selected - a tap picks along its own ray
 *  (`object-pick.ts`); "aim the ring" read as the new selection ring (M3
 *  review #12). */
export const SELECT_HINT = "Tap an item to select it.";
/** Said on the page when an item could be moved in AR. */
const MOVE_HINT =
  "To move an item, start the AR setup, select it, point the ring at its new place and tap Move.";

function standing(entry: ObjectListEntry): string {
  if (!entry.changed) return "in the zip";
  return entry.hosted
    ? "changed, not yet in the zip"
    : "new, not yet in the zip";
}

/** The world shows it: the placement rows say. */
function standsInWorld(object: TourObject): boolean {
  return blockPlacement(object.kind, object.view)?.posed === true;
}

/** Whether a new pose shows: the world shows the item, and not where its
 *  viewpoint says (a row that is `linedUp`, on an item with one). */
export function movesWithPose(object: TourObject): boolean {
  if (!standsInWorld(object)) return false;
  const linedUp = blockPlacement(object.kind, object.view)?.linedUp === true;
  return !(linedUp && "viewpoint" in object && object.viewpoint !== undefined);
}

/** Every object's row: no kind or view is left out, so every item of the
 *  tour can be found, edited and deleted here. Its distance is said only
 *  for a view the world shows (a card stands nowhere), and its Move is
 *  offered only where a new pose shows. */
function rowOf(entry: ObjectListEntry, state: ObjectListState): ObjectRowModel {
  const { object } = entry;
  const posed = standsInWorld(object);
  const busy = state.busy.get(object.id) ?? null;
  const title = objectTitle(object);
  const distance = posed ? codeDistanceLine(object, state.codes) : "";
  return {
    id: object.id,
    kind: KIND_EDIT[object.kind].look,
    title,
    detail: state.inAr
      ? distance
      : [
          KIND_EDIT[object.kind].label,
          standing(entry),
          ...(distance === "" ? [] : [distance]),
        ].join(" · "),
    compact: state.inAr,
    selected: object.id === state.selectedId,
    busy,
    canEditText: object.kind === "shortText",
    canMove: state.inAr && movesWithPose(object),
    canDeselect: state.inAr && object.id === state.selectedId,
    enabled: busy === null && !state.locked,
  };
}

/** What the list shows for `state` (pure). */
export function objectListModel(state: ObjectListState): ObjectListModel {
  const rows = state.entries.map((entry) => rowOf(entry, state));
  const count = rows.length;
  const heading = `Objects in this tour (${String(count)})`;
  const movable = state.entries.some((entry) => movesWithPose(entry.object));
  if (!state.inAr) {
    return {
      hidden: count === 0 && state.note === "",
      heading,
      hint: movable ? MOVE_HINT : "",
      rows,
      note: state.note,
      undo: state.undo,
      question: state.question ?? null,
    };
  }
  const selected = rows.filter((row) => row.selected);
  return {
    hidden: count === 0 && state.note === "",
    heading: "",
    hint: selected.length === 0 && count > 0 ? SELECT_HINT : "",
    rows: selected,
    note: state.note,
    undo: state.undo,
    question: state.question ?? null,
  };
}

/** What the list's buttons do; bound once by the creator setup. */
export interface ObjectListHandlers {
  editText(id: string, text: string): void;
  move(id: string): void;
  remove(id: string): void;
  /** Undo the last delete (the note's "Undo"). */
  undo(): void;
  /** Close: let the selection go (polish round M3, Q-HUD - an object is
   *  selected by a tap on it; the Previous / Next chooser is gone). */
  deselect(): void;
  /** The question answered: yes, change the station; no, keep it. */
  answer(yes: boolean): void;
}

/** The list as the creator setup drives it. */
export interface ObjectListView {
  bind(handlers: ObjectListHandlers): void;
  render(model: ObjectListModel): void;
}

/**
 * The DOM view over `container` (`#object-list`). Redraws only when the
 * model changed, and keeps an open inline editor's text across a redraw.
 */
export function createObjectListView(
  container: HTMLElement,
  doc: Document,
): ObjectListView {
  let handlers: ObjectListHandlers | null = null;
  let lastKey = "";
  /** The row whose text is being edited, and its typed value. */
  let editing: { id: string; value: string } | null = null;
  let current: ObjectListModel | null = null;

  function button(
    label: string,
    testId: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "btn btn--prose";
    b.textContent = label;
    b.dataset["testid"] = testId;
    b.addEventListener("click", onClick);
    return b;
  }

  /** A row's text: the title and the detail - in AR on ONE line. */
  function rowText(row: ObjectRowModel): HTMLElement[] {
    const title = doc.createElement("span");
    title.className = "object-title";
    title.dataset["testid"] = "object-title";
    title.textContent = row.title;
    const detail = doc.createElement("span");
    detail.className = "object-detail hint--dim";
    detail.dataset["testid"] = "object-detail";
    detail.textContent = row.detail;
    if (!row.compact) return [title, detail];
    const line = doc.createElement("div");
    line.className = "object-line";
    line.append(title, detail);
    return [line];
  }

  /**
   * A row's buttons. In AR (compact) short labels - the accessible name
   * keeps the full one, which contains the visible word (WCAG 2.5.3 "label
   * in name"), and Close last for the selected row in AR.
   */
  function rowButtons(row: ObjectRowModel): HTMLButtonElement[] {
    const labelled = (
      short: string,
      full: string,
      testId: string,
      onClick: () => void,
    ): HTMLButtonElement => {
      const b = button(row.compact ? short : full, testId, onClick);
      if (row.compact && short !== full) b.setAttribute("aria-label", full);
      b.disabled = !row.enabled;
      return b;
    };
    const out: HTMLButtonElement[] = [];
    if (row.canEditText) {
      out.push(
        labelled("Edit", "Edit text", "object-edit", () => {
          editing = { id: row.id, value: row.title };
          redraw();
        }),
      );
    }
    if (row.canMove) {
      out.push(
        labelled("Move", "Move to the reticle", "object-move", () => {
          handlers?.move(row.id);
        }),
      );
    }
    out.push(
      labelled("Delete", "Delete", "object-delete", () => {
        handlers?.remove(row.id);
      }),
    );
    if (row.canDeselect) {
      out.push(
        // "Close", not "Done": the AR button's Done is the way out of AR
        // (polish round M3, Q-Done), and two Dones on one screen read as
        // the same thing.
        labelled("Close", "Close this object's actions", "object-close", () => {
          handlers?.deselect();
        }),
      );
    }
    return out;
  }

  function rowElement(row: ObjectRowModel): HTMLLIElement {
    const li = doc.createElement("li");
    li.className = row.compact ? "object-row object-row-compact" : "object-row";
    li.dataset["testid"] = "object-row";
    li.dataset["objectId"] = row.id;
    if (row.selected) li.dataset["selected"] = "true";
    li.append(...rowText(row));
    const actions = doc.createElement("div");
    actions.className = "object-actions";
    if (editing?.id === row.id && row.enabled) {
      const input = doc.createElement("input");
      input.className = "input";
      input.type = "text";
      input.autocomplete = "off";
      input.value = editing.value;
      input.dataset["testid"] = "object-edit-input";
      input.addEventListener("input", () => {
        if (editing !== null) editing = { id: row.id, value: input.value };
      });
      actions.append(
        input,
        button("Save the text", "object-edit-save", () => {
          const value = input.value;
          editing = null;
          handlers?.editText(row.id, value);
        }),
        button("Cancel", "object-edit-cancel", () => {
          editing = null;
          redraw();
        }),
      );
      li.append(actions);
      return li;
    }
    actions.append(...rowButtons(row));
    if (row.busy !== null) {
      const busy = doc.createElement("span");
      busy.className = "object-busy";
      busy.dataset["testid"] = "object-busy";
      busy.textContent = row.busy;
      actions.append(busy);
    }
    li.append(actions);
    return li;
  }

  /** The parts that persist across redraws: the live region must stay the
   *  same element, or a screen reader announces nothing. */
  const heading = doc.createElement("p");
  heading.className = "object-list-heading";
  heading.dataset["testid"] = "object-list-heading";
  const hint = doc.createElement("p");
  hint.className = "hint--dim";
  hint.dataset["testid"] = "object-list-hint";
  const body = doc.createElement("div");
  const note = doc.createElement("p");
  note.className = "object-list-note";
  note.dataset["testid"] = "object-list-note";
  note.setAttribute("aria-live", "polite");
  // Undo sits with the outcome it undoes (M4 review #5), outside the live
  // region so a screen reader announces the outcome, not the button.
  const undo = button("Undo", "object-undo", () => {
    handlers?.undo();
  });
  const noteLine = doc.createElement("div");
  noteLine.className = "object-list-note-line";
  noteLine.append(note, undo);
  // The overlay's own question: window.confirm is unavailable in an XR
  // session, as window.prompt is for the pin's label.
  const asked = doc.createElement("p");
  asked.className = "object-list-note";
  asked.dataset["testid"] = "object-question";
  asked.setAttribute("aria-live", "polite");
  const answers = doc.createElement("div");
  answers.className = "object-actions";
  answers.append(
    button("Change station", "object-question-yes", () => {
      handlers?.answer(true);
    }),
    button("Keep its station", "object-question-no", () => {
      handlers?.answer(false);
    }),
  );
  const question = doc.createElement("div");
  question.append(asked, answers);
  container.replaceChildren(heading, hint, body, question, noteLine);

  function redraw(): void {
    const model = current;
    if (model === null) return;
    // An open editor keeps its typed text across the redraw.
    const typed = body.querySelector<HTMLInputElement>(
      '[data-testid="object-edit-input"]',
    );
    if (editing !== null && typed !== null) {
      editing = { id: editing.id, value: typed.value };
    }
    container.hidden = model.hidden;
    heading.textContent = model.heading;
    heading.hidden = model.heading === "";
    hint.textContent = model.hint;
    hint.hidden = model.hint === "";
    note.textContent = model.note;
    undo.hidden = !model.undo;
    question.hidden = model.question === null;
    asked.textContent =
      model.question === null
        ? ""
        : `${model.question.text} ${model.question.declined}`;
    body.replaceChildren();
    const list = doc.createElement("ul");
    list.className = "object-rows";
    for (const row of model.rows) list.append(rowElement(row));
    body.append(list);
  }

  return {
    bind(bound) {
      handlers = bound;
    },
    render(model) {
      const key = JSON.stringify(model);
      if (key === lastKey) return;
      lastKey = key;
      current = model;
      // An editor whose row went away (deleted, list locked) closes.
      if (
        editing !== null &&
        !model.rows.some((row) => row.id === editing?.id && row.enabled)
      ) {
        editing = null;
      }
      redraw();
    },
  };
}
