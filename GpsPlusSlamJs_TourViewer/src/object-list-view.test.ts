// @vitest-environment jsdom
/**
 * Why these tests matter: AR has no window.confirm, so the list's question
 * is the only way a Move into another station's circle is answered. Hidden
 * or unwired, the Move would wait for ever, its row stuck on "Asking…".
 *
 * The selected item's card is what a creator holding the phone up at the
 * scene acts on. A row of equal buttons there is a row of wrong taps, one
 * of them Delete: the card has one main action, and the rest behind "More".
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it, vi } from "vitest";

import {
  createObjectListView,
  objectListModel,
  type ObjectListHandlers,
  type ObjectListModel,
  type ObjectListState,
} from "./object-list.js";
import { BLOCK_PLACEMENT, movesWithPose } from "./placement/placement-rows.js";

// The geodesy behind the distance is licence-gated; the store's
// construction activates it, as the page's boot does.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

const MODEL: ObjectListModel = {
  hidden: false,
  hint: "",
  heading: "",
  rows: [],
  note: "",
  undo: null,
  question: null,
};

function viewed() {
  const container = document.createElement("div");
  const view = createObjectListView(container, document);
  const answer = vi.fn();
  view.bind({ answer } as unknown as ObjectListHandlers);
  return { container, view, answer };
}

const inside = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

describe("the object list's question", () => {
  it("shows the question with both answers, and hides without one", () => {
    const { container, view, answer } = viewed();
    view.render(MODEL);
    expect(inside(container, "object-question").parentElement?.hidden).toBe(
      true,
    );
    view.render({
      ...MODEL,
      question: { text: "Change?", declined: "Or it stays." },
    });
    const asked = inside(container, "object-question");
    expect(asked.parentElement?.hidden).toBe(false);
    expect(asked.textContent).toBe("Change? Or it stays.");
    inside(container, "object-question-no").click();
    expect(answer).toHaveBeenLastCalledWith(false);
    inside(container, "object-question-yes").click();
    expect(answer).toHaveBeenLastCalledWith(true);
  });
});

describe("the note's Undo", () => {
  // Why this test matters: an older action's failed backup can stand beside
  // it, naming another change. Only the button itself says what it takes back.
  it("names what it takes back: the delete, and of which item", () => {
    const { container, view } = viewed();
    view.render({ ...MODEL, note: 'Changed to "Mill", but …', undo: '"Two"' });
    const undo = inside(container, "object-undo");
    expect(undo.hidden).toBe(false);
    expect(undo.textContent).toBe('Undo delete: "Two"');
  });
});

describe("the selected item's card in AR", () => {
  const geo = { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 };
  const item = (kind: string, view: string) =>
    ({ id: "x", kind, view, geo, caption: "Gate" }) as unknown as TourObject;
  const PIN = item("shortText", "pin");

  function card(object: TourObject, state: Partial<ObjectListState> = {}) {
    const container = document.createElement("div");
    const view = createObjectListView(container, document);
    const did: string[] = [];
    view.bind({
      edit: () => did.push("edit"),
      move: (id) => did.push(`move ${id}`),
      remove: (id) => did.push(`remove ${id}`),
      deselect: () => did.push("deselect"),
      editText: () => did.push("editText"),
      undo: () => did.push("undo"),
      answer: () => did.push("answer"),
    });
    const draw = (more: Partial<ObjectListState> = {}) => {
      view.render(
        objectListModel({
          entries: [{ object, hosted: true, changed: false }],
          codes: [geo],
          inAr: true,
          selectedId: "x",
          busy: new Map(),
          locked: false,
          note: "",
          undo: null,
          opening: false,
          ...state,
          ...more,
        }),
      );
    };
    draw();
    const find = (id: string) =>
      container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    /** The buttons that show, by their words. */
    const shown = () =>
      [...container.querySelectorAll("button")]
        .filter((b) => b.closest("[hidden]") === null)
        .map((b) => b.getAttribute("aria-label") ?? b.textContent);
    return { container, draw, did, find, shown };
  }

  const STATES: Readonly<Record<string, Partial<ObjectListState>>> = {
    free: {},
    busy: { busy: new Map([["x", "Saving…"]]) },
    locked: { locked: true },
    opening: { opening: true },
    asking: {
      busy: new Map([["x", "Asking…"]]),
      question: { text: "Change?", declined: "Or not." },
    },
  };

  // Why: swept over every kind and view and every state, so that no kind
  // added later brings a second button of the same weight, or none.
  it("has exactly one main action for every kind, view and state", () => {
    for (const [kind, views] of Object.entries(BLOCK_PLACEMENT)) {
      for (const view of Object.keys(views)) {
        for (const [name, state] of Object.entries(STATES)) {
          const { container, find, shown } = card(item(kind, view), state);
          const where = `${kind} ${view} ${name}`;
          const main = container.querySelectorAll(".object-main");
          expect(main.length, where).toBe(1);
          expect(main[0], where).toBe(find("object-edit"));
          expect(shown(), where).toEqual([
            name === "opening" ? "Opening…" : "Edit",
            "More",
            "Close",
            ...(name === "asking"
              ? ["Change station", "Keep its station"]
              : []),
          ]);
          expect(find("object-edit")!.disabled, where).toBe(name !== "free");
          expect(find("object-more")!.disabled, where).toBe(
            name === "busy" || name === "locked" || name === "asking",
          );
        }
      }
    }
  });

  it("says the item's name and how far it is, and what runs in place of that", () => {
    const { find, draw } = card(PIN);
    expect(find("object-title")!.textContent).toBe("Gate");
    expect(find("object-detail")!.textContent).toBe("0 m from the code");
    draw({ busy: new Map([["x", "Saving…"]]) });
    expect(find("object-busy")!.textContent).toBe("Saving…");
    expect(find("object-detail")).toBeNull();
  });

  // Why: X is the way out whatever runs. A card that cannot be closed while
  // a slow backup is written keeps the creator from the next item.
  it("closes by its X, whatever runs", () => {
    for (const state of Object.values(STATES)) {
      const { find, did } = card(PIN, state);
      expect(find("object-close")!.disabled).toBe(false);
      find("object-close")!.click();
      expect(did).toEqual(["deselect"]);
    }
  });

  it("opens and closes the short menu behind More, and does what is chosen", () => {
    const { find, did, shown } = card(PIN);
    const more = find("object-more")!;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.click();
    expect(find("object-more")!.getAttribute("aria-expanded")).toBe("true");
    expect(shown()).toEqual([
      "Edit",
      "More",
      "Move to the ring",
      "Delete",
      "Close",
    ]);
    find("object-more")!.click();
    expect(shown()).toEqual(["Edit", "More", "Close"]);
    for (const [id, what] of [
      ["object-move", "move x"],
      ["object-delete", "remove x"],
    ] as const) {
      find("object-more")!.click();
      find(id)!.click();
      expect(did.at(-1)).toBe(what);
      expect(shown()).toEqual(["Edit", "More", "Close"]);
    }
    find("object-edit")!.click();
    expect(did.at(-1)).toBe("edit");
  });

  // Why: a Move of what is drawn elsewhere says "Moved" and shows nothing.
  it("offers Move exactly where a new place shows", () => {
    for (const [kind, views] of Object.entries(BLOCK_PLACEMENT)) {
      for (const view of Object.keys(views)) {
        const { find, shown } = card(item(kind, view));
        find("object-more")!.click();
        expect(shown().includes("Move to the ring"), `${kind} ${view}`).toBe(
          movesWithPose(item(kind, view)),
        );
      }
    }
  });

  // Why: a menu left open over a row that is busy, or over another item,
  // would offer Delete for something the creator did not open it on.
  it("closes the menu when its item becomes busy or is let go", () => {
    for (const change of [
      { busy: new Map([["x", "Saving…"]]) },
      { selectedId: null },
    ]) {
      const { find, draw, shown } = card(PIN);
      find("object-more")!.click();
      draw(change);
      draw();
      expect(shown()).toEqual(["Edit", "More", "Close"]);
    }
  });

  it("keeps the page's rows as they are: its own text field, and Delete", () => {
    const { container, find, did, draw } = card(PIN);
    draw({ inAr: false });
    expect(
      [...container.querySelectorAll(".object-row button")].map(
        (b) => b.textContent,
      ),
    ).toEqual(["Edit text", "Delete"]);
    find("object-delete")!.click();
    expect(did).toEqual(["remove x"]);
  });
});
