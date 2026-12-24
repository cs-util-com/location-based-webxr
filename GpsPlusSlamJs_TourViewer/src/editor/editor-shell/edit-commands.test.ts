/**
 * Why these tests matter: the Edit menu, the object menu and the ground
 * menu's "Paste here" each offer Copy, Cut, Paste, Duplicate and Delete
 * from these states. A state that enabled a command the page then refuses
 * is a menu item that does nothing; a title that said "Paste into" for a
 * move would tell the creator the wrong thing about their tour.
 */
import { describe, expect, it } from "vitest";

import { editCommandsDoc } from "../../test-support/edit-commands-doc.js";
import {
  CUT_SAME_STATION,
  NOTHING_COPIED,
  NOTHING_SELECTED,
} from "../clipboard.js";
import {
  initialEditorViewState,
  type EditorViewState,
} from "../editor-view.js";
import { EDIT_STILL_RUNNING } from "../reading-edit-flow.js";
import {
  editCommandStates,
  NOTHING_TO_DELETE,
  NOTHING_TO_DUPLICATE,
  PASTE_HERE_NO_STATION,
  pasteHereState,
  SEVERAL_PICKED,
  pasteState,
  pasteTitle,
} from "./edit-commands.js";
import type { InspectorModel } from "./inspector-model.js";

const view = (
  selected: string | null,
  extra: Partial<EditorViewState> = {},
): EditorViewState => ({ ...initialEditorViewState, selected, ...extra });

const titleOf = (id: string) => `Station ${id}`;

/** A model of `kind`: only its kind is read here. */
const model = (kind: string, extra: object = {}) =>
  ({ kind, ...extra }) as unknown as InspectorModel;
/** A note standing in its station, as the inspector models it. */
const NOTE = model("item", {
  offset: { northM: 0, eastM: 0, upM: 0 },
  headingDeg: 0,
});

describe("editCommandStates", () => {
  it("offers nothing with nothing selected and nothing copied, saying why", () => {
    const states = editCommandStates(
      editCommandsDoc(),
      view(null),
      null,
      titleOf,
    );
    expect(states.copy).toEqual({ enabled: false, title: NOTHING_SELECTED });
    expect(states.paste).toEqual({ enabled: false, title: NOTHING_COPIED });
    expect(states.duplicate).toEqual({
      enabled: false,
      title: NOTHING_TO_DUPLICATE,
    });
    expect(states.delete).toEqual({ enabled: false, title: NOTHING_TO_DELETE });
  });

  it("offers Copy, Cut, Duplicate and Delete for a note, with their keys", () => {
    const states = editCommandStates(
      editCommandsDoc(),
      view("n"),
      NOTE,
      titleOf,
    );
    expect(states.copy).toEqual({ enabled: true, title: "Copy (Ctrl+C)" });
    expect(states.cut).toEqual({ enabled: true, title: "Cut (Ctrl+X)" });
    expect(states.delete).toEqual({
      enabled: true,
      title: "Delete the selection (Del)",
    });
  });

  // Why: a code is read-only in the editor; Delete must not offer what
  // the page would refuse.
  it("offers no Delete for a code, and Duplicate for a story or a folder", () => {
    const doc = editCommandsDoc();
    expect(
      editCommandStates(
        doc,
        view("code:x"),
        model("code", { position: null }),
        titleOf,
      ).delete.enabled,
    ).toBe(false);
    for (const kind of ["story", "folder"]) {
      expect(
        editCommandStates(doc, view("story:t"), model(kind), titleOf).duplicate,
      ).toEqual({ enabled: true, title: "Duplicate the selection (Ctrl+D)" });
    }
  });

  // Why: Duplicate and Delete act on the selection alone (the last row
  // picked), while Copy and Cut act on the whole pick: with several rows
  // picked a menu must not offer a Delete that removes one of them, which
  // need not be the row pressed.
  it("turns Duplicate and Delete off with several rows picked, Copy still on", () => {
    const states = editCommandStates(
      editCommandsDoc(),
      view("e", { picked: ["n", "e"] }),
      NOTE,
      titleOf,
    );
    expect(states.copy.enabled).toBe(true);
    expect(states.duplicate).toEqual({ enabled: false, title: SEVERAL_PICKED });
    expect(states.delete).toEqual({ enabled: false, title: SEVERAL_PICKED });
  });

  // Why: a second Paste or Duplicate while one still reads its pictures
  // makes nothing; every menu shows both off and says why.
  it("turns Paste and Duplicate off while one of them runs", () => {
    const states = editCommandStates(
      editCommandsDoc(),
      view("station:b", {
        clipboard: { mode: "copy", ids: ["n"] },
        duplicating: true,
      }),
      model("story"),
      titleOf,
    );
    expect(states.paste).toEqual({ enabled: false, title: EDIT_STILL_RUNNING });
    expect(states.duplicate).toEqual({
      enabled: false,
      title: EDIT_STILL_RUNNING,
    });
  });
});

describe("pasteState and pasteTitle", () => {
  it("titles a copy's paste into a station, and a cut's as a move", () => {
    const doc = editCommandsDoc();
    expect(
      pasteState(
        doc,
        view("station:b", { clipboard: { mode: "copy", ids: ["n"] } }),
        titleOf,
      ),
    ).toEqual({ enabled: true, title: "Paste into Station b (Ctrl+V)" });
    expect(
      pasteState(
        doc,
        view("station:b", { clipboard: { mode: "cut", ids: ["n"] } }),
        titleOf,
      ),
    ).toEqual({ enabled: true, title: "Move to Station b (Ctrl+V)" });
  });

  it("titles copied stations after a station, and cut ones as a move after it", () => {
    expect(
      pasteTitle(
        { kind: "pasteStations", afterStationId: "b", stations: ["a"] },
        titleOf,
      ),
    ).toBe("Paste after Station b (Ctrl+V)");
    expect(
      pasteTitle(
        { kind: "reorder", afterStationId: "b", order: ["b", "a"] },
        titleOf,
      ),
    ).toBe("Move after Station b (Ctrl+V)");
    expect(
      pasteTitle(
        {
          kind: "pasteStories",
          toStationId: "b",
          afterStory: null,
          stories: ["t"],
        },
        titleOf,
      ),
    ).toBe("Paste into Station b (Ctrl+V)");
  });
});

describe("pasteHereState (the ground menu's Paste here)", () => {
  // Why: "Paste here" pastes into the station whose found circle was
  // pressed, whatever is selected; outside every circle it says so in
  // its own words, not the Edit menu's "select a station".
  it("pastes into the station pressed, and says why it cannot elsewhere", () => {
    const doc = editCommandsDoc();
    const copied = view("e", { clipboard: { mode: "copy", ids: ["n"] } });
    expect(pasteHereState(doc, view(null), "station:b", titleOf)).toEqual({
      enabled: false,
      title: NOTHING_COPIED,
    });
    expect(pasteHereState(doc, copied, null, titleOf)).toEqual({
      enabled: false,
      title: PASTE_HERE_NO_STATION,
    });
    expect(pasteHereState(doc, copied, "station:a", titleOf)).toEqual({
      enabled: true,
      title: "Paste into Station a (Ctrl+V)",
    });
    expect(
      pasteHereState(doc, { ...copied, duplicating: true }, null, titleOf),
    ).toEqual({ enabled: false, title: EDIT_STILL_RUNNING });
    // A cut into the station it is in: the clipboard's own refusal.
    expect(
      pasteHereState(
        doc,
        view(null, { clipboard: { mode: "cut", ids: ["n"] } }),
        "station:a",
        titleOf,
      ),
    ).toEqual({ enabled: false, title: CUT_SAME_STATION });
  });
});
