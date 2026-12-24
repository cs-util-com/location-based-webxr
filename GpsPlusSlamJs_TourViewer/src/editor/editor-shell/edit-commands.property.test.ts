/**
 * Why these tests matter: every menu that offers Copy, Cut and Paste
 * (the Edit menu, the object menu, the ground menu's "Paste here") reads
 * `editCommandStates`; the page's commands act by `clipboard.ts`. For any
 * selection, pick and clipboard, a command must be enabled exactly when
 * its clipboard rule would act, and a disabled one must say that rule's
 * reason, or a menu offers a click the page then refuses.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { copyOf, cutOf, pasteOf } from "../clipboard.js";
import {
  initialEditorViewState,
  type EditorViewState,
} from "../editor-view.js";
import { EDIT_STILL_RUNNING } from "../reading-edit-flow.js";
import {
  editCommandStates,
  pasteHereState,
  pasteState,
  pasteTitle,
  SEVERAL_PICKED,
} from "./edit-commands.js";
import type { InspectorModel } from "./inspector-model.js";
import { editCommandsDoc } from "../../test-support/edit-commands-doc.js";

const IDS = [
  "station:a",
  "station:b",
  "station:gone",
  "n",
  "e",
  "story:t",
  "code:x",
  "gone",
];

const idArb = fc.constantFrom(...IDS);

const viewArb = fc.record({
  selected: fc.option(idArb, { nil: null }),
  picked: fc.uniqueArray(idArb, { maxLength: 3 }),
  clipboard: fc.option(
    fc.record({
      mode: fc.constantFrom("copy" as const, "cut" as const),
      ids: fc.uniqueArray(idArb, { minLength: 1, maxLength: 3 }),
    }),
    { nil: null },
  ),
  duplicating: fc.boolean(),
});

describe("editCommandStates (properties)", () => {
  it("enables Copy, Cut and Paste exactly when clipboard.ts would act, else says its reason", () => {
    const doc = editCommandsDoc();
    fc.assert(
      fc.property(viewArb, (parts) => {
        const view: EditorViewState = { ...initialEditorViewState, ...parts };
        const states = editCommandStates(doc, view, null, (id) => id);
        const copy = copyOf(doc, view);
        expect(states.copy.enabled).toBe(copy.kind === "copy");
        expect(states.copy.title).toBe(
          copy.kind === "refused" ? copy.reason : "Copy (Ctrl+C)",
        );
        const cut = cutOf(doc, view);
        expect(states.cut.enabled).toBe(cut.kind === "cut");
        expect(states.cut.title).toBe(
          cut.kind === "refused" ? cut.reason : "Cut (Ctrl+X)",
        );
        const paste = pasteOf(doc, view);
        expect(states.paste.enabled).toBe(
          !view.duplicating && paste.kind !== "refused",
        );
        expect(states.paste.title).toBe(
          view.duplicating
            ? EDIT_STILL_RUNNING
            : paste.kind === "refused"
              ? paste.reason
              : pasteTitle(paste, (id) => id),
        );
        // With no model there is nothing to duplicate or delete.
        expect(states.duplicate.enabled).toBe(false);
        expect(states.delete.enabled).toBe(false);
      }),
    );
  });

  // Why: Duplicate and Delete act on one thing, the selection (the last
  // row picked); with several rows picked a menu offering them would act
  // on a row other than the one the creator pressed. For any pick of two
  // or more, both are off whatever the selection, Duplicate saying a run
  // first, else the pick; with fewer, the pick never turns them off.
  it("never offers Duplicate or Delete with several rows picked", () => {
    const doc = editCommandsDoc();
    const note = {
      kind: "item",
      offset: { northM: 0, eastM: 0, upM: 0 },
      headingDeg: 0,
    } as unknown as InspectorModel;
    fc.assert(
      fc.property(viewArb, (parts) => {
        const view: EditorViewState = { ...initialEditorViewState, ...parts };
        const states = editCommandStates(doc, view, note, (id) => id);
        const several = view.picked.length > 1;
        expect(states.delete).toEqual(
          several
            ? { enabled: false, title: SEVERAL_PICKED }
            : { enabled: true, title: "Delete the selection (Del)" },
        );
        expect(states.duplicate).toEqual({
          enabled: !several && !view.duplicating,
          title: view.duplicating
            ? EDIT_STILL_RUNNING
            : several
              ? SEVERAL_PICKED
              : "Duplicate the selection (Ctrl+D)",
        });
      }),
    );
  });

  // Why: the ground menu's Paste here is the Edit menu's Paste with the
  // pressed station selected; it must never offer a paste the page's
  // Paste of that selection would refuse, nor refuse one it would make.
  it("Paste here with a station is the Paste of that station selected", () => {
    const doc = editCommandsDoc();
    fc.assert(
      fc.property(
        viewArb,
        fc.constantFrom("station:a", "station:b", "station:gone"),
        (parts, station) => {
          const view: EditorViewState = { ...initialEditorViewState, ...parts };
          expect(pasteHereState(doc, view, station, (id) => id)).toEqual(
            pasteState(
              doc,
              { ...view, selected: station, picked: [] },
              (id) => id,
            ),
          );
        },
      ),
    );
  });
});
