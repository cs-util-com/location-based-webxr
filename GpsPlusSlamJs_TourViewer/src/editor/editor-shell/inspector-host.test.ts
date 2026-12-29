// @vitest-environment jsdom
/**
 * Why these tests matter: the inspector's host decides WHEN a typed field is
 * written and to WHICH selection, what stands in a field the tour did not
 * take, and who answers a button. A field committed to the item selected
 * after it, or a half-typed value written because the inspector was drawn
 * again under the cursor, is a silent edit of the wrong thing. Two pages
 * share this one host, so its rules run here over the few inputs a page in
 * AR has and over the desktop's.
 *
 * Chromium fires `focusout` synchronously on a focused field that a draw
 * takes out of the page (`replaceChildren`), jsdom fires nothing:
 * `chromiumFocusOut` adds that.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createEmptyTourManifest,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { arInspectorModel } from "../../ar-edit/ar-inspector-model.js";
import { createArPanels } from "../../ar-edit/ar-panels.js";
import { inspectorTour } from "../../test-support/inspector-tour.js";
import { stationContent, storyOf } from "../../test-support/station-content.js";
import { tourDocumentActions } from "../../tour-document.js";
import { createTourViewerStore } from "../../tour-viewer-session.js";
import { editorViewActions, editorViewReducer } from "../editor-view.js";
import { createKindPanels } from "../kind-panels/kind-panels.js";
import { NOT_SAVED } from "./inspector-fields.js";
import {
  createInspectorHost,
  type InspectorHostDeps,
  type InspectorPress,
} from "./inspector-host.js";
import type { InspectorModel } from "./inspector-model.js";
import type { TypedEditOutcome } from "./shell-edit-commands.js";
import type { ShellPictures } from "./shell-pictures.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "../..");

function station(id: string, dLat: number, pinText = `Pin ${id}`): TourStation {
  return {
    id,
    title: `Station ${id}`,
    geo: { lat: 48.1371 + dLat, lon: 11.5754, alt: 560, headingDeg: 0 },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    ...stationContent([
      {
        id: `p${id}`,
        kind: "shortText",
        view: "pin",
        caption: pinText,
        createdAtIso: "2026-10-26T10:00:00Z",
        pose: { position: [5, 1.5, 0], rotation: [0, 0, 0, 1] },
      },
    ]),
  } as unknown as TourStation;
}

const pictures: ShellPictures = {
  show: () => undefined,
  sweep: () => undefined,
  clear: () => undefined,
};

/** Who holds the inspector: the desktop's inputs, or AR's alone. */
type Page = "desktop" | "AR";

/** The host with the inputs of `page`, drawn on each change of a real store
 *  as its page does it, the page's commands as spies. `shell` is the page
 *  around it: what it asks the host for as it closes, saves or leaves. */
function setUp(
  page: Page = "desktop",
  options: {
    /** AR: the store says the desktop's details are folded. */
    readonly folded?: boolean;
    /** AR's own list of what it shows, or another. */
    readonly shown?: (model: InspectorModel | null) => InspectorModel | null;
  } = {},
) {
  document.body.innerHTML =
    '<aside id="shell-inspector"><div></div><div></div></aside>';
  const root = document.getElementById("shell-inspector") as HTMLElement;
  const inspector = {
    root,
    head: root.children[0] as HTMLElement,
    body: root.children[1] as HTMLElement,
  };
  const store = createTourViewerStore(undefined, {
    editorView: editorViewReducer,
  });
  store.dispatch(
    tourDocumentActions.opened({
      manifest: {
        ...createEmptyTourManifest(),
        stations: [station("a", 0, "line one\nline two"), station("b", 0.0004)],
      },
    }),
  );
  const select = (id: string | null) =>
    void store.dispatch(editorViewActions.selected({ id }));
  const shared = {
    station: vi.fn(),
    text: vi.fn(),
    block: vi.fn(),
    view: vi.fn(),
    model: vi.fn((): TypedEditOutcome => "written"),
    pictureTag: vi.fn((): TypedEditOutcome => "written"),
    scene: vi.fn((): TypedEditOutcome => "written"),
  };
  const full = {
    groundItems: vi.fn((): TypedEditOutcome => "written"),
    storyTitle: vi.fn((): TypedEditOutcome => "written"),
    storyAdvance: vi.fn((): TypedEditOutcome => "written"),
    storyStep: vi.fn((): TypedEditOutcome => "written"),
    pictureViewpoint: vi.fn((): TypedEditOutcome => "written"),
  };
  const say = vi.fn<(text: string) => void>();
  const fallback = vi.fn<(press: InspectorPress) => void>();
  const loadPicture = () => Promise.reject(new Error("no pictures here"));
  const draw = () => {
    host.drawFromStore(host.inspectorModel(view()));
  };
  const view = () => store.getState().editorView;
  const common = {
    inspector,
    pictures,
    select,
    say,
    changed: draw,
    fallback,
  };
  const host =
    page === "desktop"
      ? createInspectorHost({
          ...common,
          store,
          panels: createKindPanels({
            document,
            treeRoot: null,
            edits: { ...shared, pictureViewpoint: full.pictureViewpoint },
            loadPicture,
            say,
            changed: draw,
          }),
          edits: { ...shared, ...full },
          turn: vi.fn(() => true),
          codes: () => [],
          origin: () => ({ lat: 48.1371, lng: 11.5754 }),
          groundAt: () => null,
          previewRadius: vi.fn(),
          openCardIds: () => [],
          drillsNow: () => false,
          waiting: () => null,
          selectionLeft: vi.fn(),
        })
      : createInspectorHost({
          ...common,
          // AR's page has a selection and no other view state.
          store: {
            getState: () => ({
              tourDocument: store.getState().tourDocument,
              editorView: {
                selected: view().selected,
                ...(options.folded === true
                  ? { foldedDocks: { ...view().foldedDocks, inspector: true } }
                  : {}),
              },
            }),
            draftGate: store.draftGate,
          },
          panels: createArPanels({
            document,
            commands: shared,
            loadPicture,
            say,
            changed: draw,
          }),
          edits: shared,
          shown: options.shown ?? arInspectorModel,
        });
  host.startInspector();
  const stop = store.subscribe(() => {
    host.followStore();
    draw();
  });
  stops.push(stop);
  const shell = {
    hide: () => {
      host.stopInspector();
      stop();
      host.emptyInspector();
    },
  };
  return {
    store,
    select,
    edits: { ...shared, ...full },
    say,
    fallback,
    host,
    shell,
  };
}
const stops: (() => void)[] = [];

/** The inspector's field `name`: a line (an input) or prose (a text
 *  area). */
function field(name: string): HTMLInputElement | HTMLTextAreaElement {
  const found = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `#shell-inspector [data-field="${name}"]`,
  );
  if (found === null) throw new Error(`no field ${name}`);
  return found;
}

/** Text typed into `name`, its focus kept, nothing committed. */
function typeInto(
  name: string,
  text: string,
): HTMLInputElement | HTMLTextAreaElement {
  const input = field(name);
  input.focus();
  input.value = text;
  return input;
}

const replaceChildren = Element.prototype.replaceChildren;

/** Chromium's behaviour jsdom lacks: a focused element a
 *  `replaceChildren` takes out of the page gets `focusout` at once,
 *  while it is still in the page. */
function chromiumFocusOut(): void {
  Element.prototype.replaceChildren = function (
    this: Element,
    ...nodes: (Node | string)[]
  ) {
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.contains(active)) {
      active.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    }
    replaceChildren.apply(this, nodes);
  };
}

afterEach(() => {
  Element.prototype.replaceChildren = replaceChildren;
  for (const stop of stops.splice(0)) stop();
});

/** The tour with one story, `legend`, open. */
function withStory(...at: Parameters<typeof setUp>) {
  const set = setUp(...at);
  const gate = {
    ...station("c", 0.0008),
    ...stationContent([
      storyOf(
        "legend",
        [
          {
            id: "l1",
            kind: "longText",
            view: "card",
            title: "The siege",
            body: "In 1632",
            pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
        ],
        "The legend",
      ),
    ]),
  };
  set.store.dispatch(
    tourDocumentActions.opened({
      manifest: { ...createEmptyTourManifest(), stations: [gate] },
    }),
  );
  return set;
}

const press = (key: string, on: HTMLElement) =>
  on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
const marks = () =>
  [...document.querySelectorAll("#shell-inspector .not-saved")].map(
    (mark) => mark.textContent,
  );

describe.each(["AR", "desktop"] as const)("the inspector on %s", (page) => {
  it("writes a typed line once on Enter and then leaving the field", () => {
    // Why this test matters: Enter and the blur after it are both a commit.
    // Written twice, one name typed is two undo steps.
    const { store, select, edits, shell } = setUp(page);
    edits.station.mockImplementation((stationId: string, edit: object) => {
      store.dispatch(
        tourDocumentActions.stationEdited({ stationId, edit, what: "name" }),
      );
      return "written";
    });
    select("station:a");
    press("Enter", typeInto("title", "The gate"));
    expect(edits.station.mock.calls).toEqual([["a", { title: "The gate" }]]);
    field("title").focus();
    field("title").blur();
    expect(field("title").value).toBe("The gate");
    expect(edits.station).toHaveBeenCalledTimes(1);
    shell.hide();
  });

  it("keeps a refused text, marked, and sends it again only once it changed", () => {
    // Why this test matters: the page has said why it refused. The same text
    // sent again on each blur says it again; a text taken away is typed work
    // lost; one that looks like a saved text is believed to be saved.
    const { select, edits, shell } = setUp(page);
    edits.station.mockReturnValue("refused");
    select("station:a");
    const input = typeInto("title", "Too long");
    press("Enter", input);
    input.blur();
    expect(edits.station).toHaveBeenCalledTimes(1);
    expect(field("title").value).toBe("Too long");
    expect(marks()).toEqual([NOT_SAVED]);
    edits.station.mockReturnValue("written");
    typeInto("title", "Short").blur();
    expect(edits.station).toHaveBeenCalledTimes(2);
    expect(edits.station).toHaveBeenLastCalledWith("a", { title: "Short" });
    expect(marks()).toEqual([]);
    shell.hide();
  });

  it("writes what is typed to the old selection when another is made", () => {
    // Why this test matters: both stations have a field of this name. Read
    // after the change, the text would become the other station's.
    const { select, edits, shell } = setUp(page);
    select("station:a");
    typeInto("description", "By the fountain");
    select("station:b");
    expect(edits.station.mock.calls).toEqual([
      ["a", { description: "By the fountain" }],
    ]);
    expect(field("description").value).toBe("");
    shell.hide();
  });

  describe("a press that begins while a text is typed", () => {
    /** A press on `control` with the mouse or a finger as Chromium sends it,
     *  let go at the height `to`: the button down takes the focus from the field, and a
     *  click follows only on the element that went down, still in the page. */
    const pressOn = (
      control: HTMLElement,
      { to = 100, between = () => undefined } = {},
    ) => {
      const { act } = control.dataset;
      const at = (type: string, clientY: number) =>
        new MouseEvent(type, { bubbles: true, clientX: 100, clientY });
      control.dispatchEvent(at("mousedown", 100));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      between();
      const now = button(act ?? "");
      now.dispatchEvent(at("mouseup", to));
      if (now === control) now.dispatchEvent(at("click", to));
    };
    const button = (act: string): HTMLElement => {
      const found = document.querySelector<HTMLElement>(
        `#shell-inspector [data-act="${act}"]`,
      );
      if (found === null) throw new Error(`no button ${act}`);
      return found;
    };
    /** The station `a` open, each of its edits written to the tour. */
    const typing = () => {
      const set = setUp(page);
      set.edits.station.mockImplementation(
        (stationId: string, edit: object) => {
          set.store.dispatch(
            tourDocumentActions.stationEdited({ stationId, edit, what: "x" }),
          );
          return "written";
        },
      );
      set.select("station:a");
      return set;
    };

    it("counts for the control drawn again under it, once the text is written", () => {
      // Why this test matters: the press leaves the field, the text is
      // written and the inspector drawn again, all before the button comes
      // up. The browser then sends no click, so the first tap on the X
      // after typing did nothing.
      const { store, edits, shell } = typing();
      typeInto("title", "The gate");
      const close = button("close");
      pressOn(close);
      expect(close.isConnected).toBe(false);
      expect(edits.station.mock.calls).toEqual([["a", { title: "The gate" }]]);
      expect(store.getState().editorView.selected).toBeNull();
      shell.hide();
    });

    it("counts once for a control no draw replaced", () => {
      // Why this test matters: the browser sends the click itself there. A
      // second one folds again what the first unfolded.
      const { fallback, shell } = typing();
      const mystery = document.createElement("button");
      mystery.dataset["act"] = "mystery";
      document.getElementById("shell-inspector")?.append(mystery);
      pressOn(mystery);
      expect(fallback).toHaveBeenCalledTimes(1);
      shell.hide();
    });

    it("does nothing once it was moved away or another selection is shown", () => {
      // Why this test matters: a press dragged off a button is taken back,
      // and one that began for one place must never act on another.
      const { store, select, shell } = typing();
      typeInto("title", "The gate");
      pressOn(button("close"), { to: 140 });
      expect(store.getState().editorView.selected).toBe("station:a");
      typeInto("title", "The arch");
      pressOn(button("close"), { between: () => select("station:b") });
      expect(store.getState().editorView.selected).toBe("station:b");
      shell.hide();
    });
  });

  it("counts a text that is not in the tour until it is written or given up", () => {
    // Why this test matters: the page asks before it is left on this answer
    // alone. Without it the text is gone with the page and no word is said.
    const { select, edits, host, shell } = setUp(page);
    edits.station.mockReturnValue("refused");
    select("station:a");
    expect(host.holdsText()).toBe(false);
    const input = typeInto("title", "Too long");
    expect([host.isTyping(), host.holdsText()]).toEqual([true, true]);
    input.blur();
    expect([host.isTyping(), host.holdsText()]).toEqual([false, true]);
    // Kept for its station while another one shows.
    select("station:b");
    expect(host.holdsText()).toBe(true);
    select("station:a");
    expect(field("title").value).toBe("Too long");
    press("Escape", field("title"));
    expect(field("title").value).toBe("Station a");
    expect(host.holdsText()).toBe(false);
    shell.hide();
  });

  it("gives a button it does not know to the page", () => {
    // Why this test matters: what a page alone answers reaches it here. A
    // button dropped on the way is dead, and nobody is told.
    const { select, edits, say, fallback, shell } = setUp(page);
    select("station:a");
    const button = document.createElement("button");
    button.dataset["act"] = "mystery";
    document.getElementById("shell-inspector")?.append(button);
    button.click();
    expect(fallback.mock.calls).toEqual([
      [{ act: "mystery", button, selected: "station:a", inCard: false }],
    ]);
    expect(edits.station).not.toHaveBeenCalled();
    expect(say).not.toHaveBeenCalled();
    shell.hide();
  });
});

/** The names of `T` that may be left out. */
type LeftOut<T> = {
  [K in keyof T]-?: undefined extends T[K] ? K : never;
}[keyof T];

describe("a page with every part", () => {
  it("cannot leave one out unnoticed", () => {
    // Why this test matters: the desktop's shell hands in some twenty inputs.
    // One forgotten there is a dead button or a wait that never ends, and
    // only the type can say so. Held by the type check of the tests.
    type Full = Extract<InspectorHostDeps, { readonly shown?: undefined }>;
    expectTypeOf<LeftOut<Full>>().toEqualTypeOf<"fileNameOf" | "shown">();
    expectTypeOf<LeftOut<Full["edits"]>>().toEqualTypeOf<never>();
  });
});

describe("a page without every write", () => {
  const COMMANDLESS = "it cannot be changed on this page";

  it("draws in AR no field that AR cannot write", () => {
    // Why this test matters: a field without its command takes a text in and
    // cannot give it to the tour.
    const { store, select, edits, say, shell } = setUp("AR");
    const tour = inspectorTour();
    store.dispatch(tourDocumentActions.opened({ manifest: tour }));
    let typed = 0;
    for (const id of [
      `station:${tour.stations[0]?.id ?? ""}`,
      ...["shortText", "longText", "picture", "video", "audio", "model"].map(
        (kind) => `free-${kind}`,
      ),
    ]) {
      select(id);
      const names = [
        ...document.querySelectorAll<HTMLElement>(
          "#shell-inspector [data-field]",
        ),
      ].map((f) => f.dataset["field"] ?? "");
      expect(names.length, id).toBeGreaterThan(0);
      for (const name of names) {
        typeInto(name, "7").blur();
        typed += 1;
      }
    }
    expect(say).not.toHaveBeenCalled();
    const { station, text, block, model, scene } = edits;
    const sent = [station, text, block, model, scene].flatMap(
      (command) => command.mock.calls,
    );
    expect(sent).toHaveLength(typed);
    shell.hide();
  });

  it("says and keeps a text for which it has no command", () => {
    // Why this test matters: a page that shows a story and forgot its title's
    // command would otherwise take the typing and lose it in silence.
    const { select, say, host, shell } = withStory("AR", {
      shown: (model) => model,
    });
    select("story:legend");
    typeInto("story-title", "Better").blur();
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0]?.[0]).toContain(COMMANDLESS);
    expect(field("story-title").value).toBe("Better");
    expect(marks()).toEqual([NOT_SAVED]);
    expect(host.holdsText()).toBe(true);
    shell.hide();
  });
});

describe("the way up and the buttons in AR", () => {
  /** The tour of every kind, each free item inside `depth` plain folders. */
  function tourInFolders(depth: number) {
    const tour = inspectorTour();
    const stations = tour.stations.map((st): TourStation => {
      let children = st.children;
      for (let n = depth; n > 0; n--) {
        children = children.map((child) =>
          child.kind === "folder" && child.role === "story"
            ? child
            : ({
                id: `folder-${String(n)}-${child.id}`,
                kind: "folder",
                title: `Group ${String(n)}`,
                children: [child],
              } as unknown as TourStation["children"][number]),
        );
      }
      return { ...st, children };
    });
    return { ...tour, stations };
  }
  const openIn = (depth: number) => {
    const set = setUp("AR");
    const manifest = tourInFolders(depth);
    set.store.dispatch(tourDocumentActions.opened({ manifest }));
    const station = manifest.stations.find((st) =>
      JSON.stringify(st.children).includes('"free-picture"'),
    );
    return { ...set, manifest, stationId: `station:${station?.id ?? ""}` };
  };
  const button = (act: string) =>
    document.querySelector<HTMLButtonElement>(
      `#shell-inspector button[data-act="${act}"]`,
    );
  const levels = () =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "#shell-inspector .crumbs [data-act]",
      ),
    ].map((b) => b.dataset["act"]);

  // Why this test matters: AR shows nothing for a plain folder. A level that
  // leads there takes the inspector away under the finger, and the creator
  // stands in the scene with nothing to go back from. Swept over how deep.
  it.each([0, 1, 2])(
    "goes from a picture %i folders deep up to its station",
    (depth) => {
      const { store, select, stationId, shell } = openIn(depth);
      select("free-picture");
      // Nor to the whole tour: AR has no list of it.
      expect(levels()).toEqual([`nav:${stationId}`]);
      expect(button("back")?.getAttribute("aria-label")).toMatch(
        /^Back to (?!the list|Group)/,
      );
      button("back")?.click();
      expect(store.getState().editorView.selected).toBe(stationId);
      expect(document.getElementById("shell-inspector")?.hidden).toBe(false);
      shell.hide();
    },
  );

  it("draws no way up where there is none", () => {
    // Why this test matters: a line that only repeats the item's name takes
    // a row of a low sheet, and looks like a button that does nothing.
    const { select, stationId, shell } = openIn(0);
    select(stationId);
    expect(document.querySelector("#shell-inspector .crumbs")).toBeNull();
    shell.hide();
  });

  it("draws neither the fold nor the way back to a list", () => {
    // Why this test matters: both are the desktop's docks'. In AR there is
    // no list beside the inspector and nothing it folds to.
    const { select, stationId, shell } = openIn(0);
    for (const id of [stationId, "free-picture"]) {
      select(id);
      expect(button("fold"), id).toBeNull();
      // No "Deselect (Esc)" either: a phone has no Esc.
      expect(button("close")?.getAttribute("aria-label"), id).toBe("Close");
    }
    select(stationId);
    expect(button("back")).toBeNull();
    shell.hide();
  });

  it("shows the details although the desktop's are folded", () => {
    // Why this test matters: both pages may read one view state. Folded in
    // AR, the details are gone with no button to unfold them.
    const { select, shell } = setUp("AR", { folded: true });
    select("station:a");
    const root = document.getElementById("shell-inspector");
    expect(root?.classList.contains("collapsed")).toBe(false);
    shell.hide();
  });

  it.each([0, 1])(
    "answers every drawn button or gives it to the page, %i folders deep",
    (depth) => {
      // Why this test matters: a button that nobody answers looks broken,
      // and nothing but pressing it shows that.
      const { store, select, edits, say, fallback, manifest, shell } =
        openIn(depth);
      const root = document.getElementById("shell-inspector") as HTMLElement;
      // A chip that is pressed already, or a button that is off, has
      // nothing to do.
      const drawn = () => [
        ...root.querySelectorAll<HTMLButtonElement>(
          'button[data-act]:not(:disabled, [aria-pressed="true"])',
        ),
      ];
      const heard = () =>
        [...Object.values(edits), say, fallback].reduce(
          (sum, spy) => sum + spy.mock.calls.length,
          0,
        );
      const now = () =>
        JSON.stringify([
          heard(),
          store.getState().editorView.selected,
          root.innerHTML,
        ]);
      const dead: string[] = [];
      for (const id of [
        ...manifest.stations.map((st) => `station:${st.id}`),
        ...["shortText", "longText", "picture", "video", "audio", "model"].map(
          (kind) => `free-${kind}`,
        ),
      ]) {
        select(id);
        const count = drawn().length;
        expect(count, id).toBeGreaterThan(0);
        for (let k = 0; k < count; k++) {
          select(null);
          select(id);
          const pressed = drawn()[k];
          const before = now();
          pressed?.click();
          if (now() === before) {
            dead.push(`${id} ${pressed?.dataset["act"] ?? String(k)}`);
          }
        }
      }
      expect(dead).toEqual([]);
      const given = fallback.mock.calls.map(([{ act }]) => act);
      expect([...new Set(given)].sort()).toEqual(["delete"]);
      shell.hide();
    },
  );
});

describe("the inspector's typed fields", () => {
  it("are written to the selection they were typed for when the selection changes", () => {
    const { select, edits, shell } = setUp();
    select("station:a");
    typeInto("description", "By the fountain");
    select("station:b");
    expect(edits.station).toHaveBeenCalledTimes(1);
    expect(edits.station).toHaveBeenCalledWith("a", {
      description: "By the fountain",
    });
    shell.hide();
  });

  // Why: a block's other text fields reach the page as block field
  // edits for the block they were typed for, never as a station's or a
  // pin text's.
  it("write a short text's description as a block field of that block", () => {
    const { select, edits, shell } = setUp();
    select("pa");
    typeInto("description", "Under the arch");
    select("station:b");
    expect(edits.block).toHaveBeenCalledWith(
      "pa",
      "description",
      "Under the arch",
    );
    expect(edits.station).not.toHaveBeenCalled();
    expect(edits.text).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: the page refuses a text over the format's cap (its toast says
  // so). The field was reset to the tour's value before the edit was
  // sent, so the creator's typing was wiped by the refusal; it must stay
  // in the field to be shortened. A written edit still shows the tour's
  // value, as the draw gives it.
  it("keep the typed text in the field when the page refuses the edit", () => {
    const cases = [
      { selection: "pa", name: "description", text: "x".repeat(161) },
      { selection: "pb", name: "title", text: "A pin text the page refuses" },
      { selection: "station:a", name: "title", text: "A name it refuses" },
    ] as const;
    for (const { selection, name, text } of cases) {
      const { select, edits, shell } = setUp();
      edits.block.mockReturnValue("refused");
      edits.text.mockReturnValue("refused");
      edits.station.mockReturnValue("refused");
      select(selection);
      const input = typeInto(name, text);
      input.blur();
      const sent =
        edits.block.mock.calls.length +
        edits.text.mock.calls.length +
        edits.station.mock.calls.length;
      expect(sent, `${selection} ${name}`).toBe(1);
      expect(input.value, `${selection} ${name}`).toBe(text);
      shell.hide();
    }
  });

  it("show the tour's value again when the page writes the edit", () => {
    const { select, edits, shell } = setUp();
    edits.block.mockReturnValue("written");
    select("pa");
    const description = typeInto("description", "Under the arch");
    description.blur();
    expect(edits.block).toHaveBeenCalledTimes(1);
    // The fake page wrote nothing to the store, so the tour's value is
    // still the empty one.
    expect(description.value).toBe("");
    shell.hide();
  });

  it("are not written by a draw of the inspector while typing, and keep the text and the focus", () => {
    chromiumFocusOut();
    const { store, select, edits, shell } = setUp();
    select("station:a");
    typeInto("description", "By the foun");
    // Another change of the station (here its radius from elsewhere)
    // draws the inspector again under the cursor.
    store.dispatch(
      tourDocumentActions.stationEdited({
        stationId: "a",
        edit: { foundRadiusM: 30 },
        what: "radius",
      }),
    );
    // Drawn again: the folded Place says the new radius.
    expect(
      document.querySelector("#shell-inspector .disc .sum")?.textContent,
    ).toMatch(/^r 30 m/);
    expect(edits.station).not.toHaveBeenCalled();
    expect(field("description").value).toBe("By the foun");
    expect(document.activeElement).toBe(field("description"));
    shell.hide();
  });

  // Why: Chromium fires focusout before the focus moves on, and the
  // commit draws the inspector again at once: that takes the control the
  // focus was moving to out of the page, and Chromium then drops the
  // focus to the page (Tab lost the creator's place, and the next plain
  // key was the page's: T toggled the top view). The shell hands the
  // focus on to that control as drawn again, found by its name.
  it("hand the focus on to the control it was moving to when the commit draws the inspector again", () => {
    const { store, select, edits, shell } = setUp();
    edits.station.mockImplementation((...args: unknown[]) => {
      store.dispatch(
        tourDocumentActions.stationEdited({
          stationId: args[0] as string,
          edit: args[1] as { description: string },
          what: "description",
        }),
      );
    });
    select("station:a");
    const typed = typeInto("description", "By the fountain");
    const name = field("title");
    typed.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: name }),
    );
    expect(edits.station).toHaveBeenCalledTimes(1);
    // Drawn again: a new field under the same name, and it has the focus.
    expect(field("title")).not.toBe(name);
    expect(document.activeElement).toBe(field("title"));
    shell.hide();
  });

  // Why: Tab selects the text of the field it lands on, so typing replaces
  // the value. The field drawn again gets a plain focus, which selects
  // nothing, so a Tab after an edit left the old value to type into. A press
  // on a field keeps its plain focus: a click means a place in the text.
  it.each([
    ["Tab", true],
    ["a press", false],
  ])("selects the field the focus lands on after %s only", (_how, byTab) => {
    const { store, select, edits, shell } = setUp();
    edits.station.mockImplementation((...args: unknown[]) => {
      store.dispatch(
        tourDocumentActions.stationEdited({
          stationId: args[0] as string,
          edit: args[1] as { description: string },
          what: "description",
        }),
      );
    });
    select("station:a");
    const typed = typeInto("description", "By the fountain");
    if (byTab) {
      typed.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      );
    }
    typed.dispatchEvent(
      new FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: field("title"),
      }),
    );
    const next = field("title") as HTMLInputElement;
    expect(document.activeElement).toBe(next);
    expect(next.value.length).toBeGreaterThan(0);
    expect(next.selectionEnd! - next.selectionStart!).toBe(
      byTab ? next.value.length : 0,
    );
    shell.hide();
  });
});

describe("the inspector's Escape and its text of several lines", () => {
  it("puts the tour's value back on Escape, and leaving the field then writes nothing", () => {
    const { select, edits, shell } = setUp();
    select("station:a");
    const input = typeInto("description", "Not this");
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(input.value).toBe("");
    input.blur();
    expect(edits.station).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: a description is prose, so Enter starts a new line there and
  // must not write the field (it did while the description was a one-line
  // input); leaving it writes the lines.
  it("takes Enter in a description as a new line, and writes the lines when it is left", () => {
    const { select, edits, shell } = setUp();
    select("station:a");
    const area = typeInto("description", "line one");
    expect(area).toBeInstanceOf(HTMLTextAreaElement);
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    area.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(edits.station).not.toHaveBeenCalled();
    area.value = "line one\nline two";
    area.blur();
    expect(edits.station).toHaveBeenCalledWith("a", {
      description: "line one\nline two",
    });
    shell.hide();
  });

  // Why: a description of several lines from a tour written elsewhere
  // stays editable here, and an untouched one is not written back (its
  // line ends read as typed text would make every focus an edit).
  it("writes nothing for a description of several lines that is focused and left", () => {
    const { store, select, edits, shell } = setUp();
    store.dispatch(
      tourDocumentActions.stationEdited({
        stationId: "a",
        edit: { description: "one\r\ntwo" },
        what: "description",
      }),
    );
    select("station:a");
    const area = field("description");
    expect(area.readOnly).toBe(false);
    area.focus();
    area.blur();
    select("station:b");
    shell.hide();
    expect(edits.station).not.toHaveBeenCalled();
  });

  it("writes nothing for a pin text of several lines that is focused and left", () => {
    const { select, edits, shell } = setUp();
    select("pa");
    const input = field("title");
    input.focus();
    input.blur();
    select("station:b");
    shell.hide();
    expect(edits.text).not.toHaveBeenCalled();
  });

  // Why: a pin text of several lines is typed in a text area, where Enter
  // starts a new line rather than committing; leaving it writes the text,
  // its lines kept, as that pin's text - the page's one pin text edit,
  // whose rules (its cap, its refusal) are the page's.
  it("writes a pin text of several lines as typed, its lines kept, when the text area is left", () => {
    const { select, edits, shell } = setUp();
    select("pa");
    const area = typeInto("title", "The gate\nnorth side");
    expect(area).toBeInstanceOf(HTMLTextAreaElement);
    area.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(edits.text).not.toHaveBeenCalled();
    area.blur();
    expect(edits.text).toHaveBeenCalledTimes(1);
    expect(edits.text).toHaveBeenCalledWith("pa", "The gate\nnorth side");
    shell.hide();
  });
});

describe("a story's name", () => {
  // Why: Enter commits a one-line field and leaving it commits it again.
  // A refused text stays in the field, so the second commit sent the same
  // refused text a second time and the creator read the same refusal
  // twice. A refusal is said once; a changed text is sent again. A story's
  // name is such a field (a pin's text is typed in a text area, where
  // Enter starts a new line and commits nothing).
  it("sends a refused story name once when Enter is followed by leaving the field", () => {
    const { edits, select, shell } = withStory();
    edits.storyTitle.mockReturnValue("refused");
    select("story:legend");
    const title = document.querySelector<HTMLInputElement>(
      '#shell-inspector [data-field="story-title"]',
    );
    if (title === null) throw new Error("no title");
    title.focus();
    title.value = "A name the page refuses";
    title.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    // Enter alone committed it, so the blur below meets the guard.
    expect(edits.storyTitle).toHaveBeenCalledTimes(1);
    title.blur();
    expect(edits.storyTitle).toHaveBeenCalledTimes(1);
    expect(title.value).toBe("A name the page refuses");
    title.focus();
    title.value = "A shorter name";
    title.blur();
    expect(edits.storyTitle).toHaveBeenCalledTimes(2);
    expect(edits.storyTitle).toHaveBeenLastCalledWith(
      "legend",
      "A shorter name",
    );
    shell.hide();
  });
});

describe("what the host loads", () => {
  /** Every specifier `source` imports or passes on; a type's too when asked. */
  function imports(source: string, types: boolean): string[] {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
    return [
      ...code.matchAll(
        /^\s*(?:import|export)\s+(type\s+)?(?:[\w*{][^;"]*?\sfrom\s+)?"([^"]+)"/gm,
      ),
      ...code.matchAll(/\bimport(\()\s*"([^"]+)"/g),
    ].flatMap(([, how, from]) =>
      from === undefined || (!types && how?.startsWith("type") === true)
        ? []
        : [from],
    );
  }
  const at = (file: string, from: string) =>
    from.startsWith(".")
      ? path.posix.join(path.posix.dirname(file), from).replace(/\.js$/, ".ts")
      : from;
  const sourceOf = (file: string) => {
    const full = path.join(SRC, file);
    return file.endsWith(".ts") && existsSync(full)
      ? readFileSync(full, "utf8")
      : "";
  };
  const HOST = "editor/editor-shell/inspector-host.ts";
  const LEFT_OUT =
    /^editor3d\/|editor-kit|dockview|\/dock-[\w-]+\.ts$|\/editor-shell\.ts$/;

  it("is neither the 3D view, a dock, the editor kit nor the desktop's shell", () => {
    // Why this test matters: a phone in AR loads what this module loads. One
    // import too many brings the desktop's editor along, and nobody sees it.
    const by = new Map([[HOST, "the page"]]);
    for (const [file] of by) {
      for (const from of imports(sourceOf(file), false)) {
        const to = at(file, from);
        if (!by.has(to)) by.set(to, file);
      }
    }
    expect([...by].filter(([file]) => LEFT_OUT.test(file))).toEqual([]);
    // The walk went on to the inspector's parts.
    expect([...by.keys()]).toContain("editor/editor-shell/range-slider.ts");
  });

  it("names none of them for a type either", () => {
    // Why this test matters: a type taken from the shell ties the two again,
    // and is how the next value import starts.
    const named = imports(sourceOf(HOST), true).map((from) => at(HOST, from));
    expect(named).toContain("editor/editor-shell/shell-edit-commands.ts");
    expect(named.filter((file) => LEFT_OUT.test(file))).toEqual([]);
  });
});

// Why: a typed height and "Put on the ground" are written by one call. Taken
// for the other, a typed height shows visitors what is under the ground.
it("says that a height was typed by hand", () => {
  const { store, select, edits, shell } = setUp("desktop");
  const pin: Parameters<typeof stationContent>[0][number] = {
    ...{ id: "p1", kind: "shortText", view: "pin", caption: "Fountain" },
    createdAtIso: "2026-10-25T10:00:00Z",
    pose: { position: [4, 1.5, -2], rotation: [0, 0, 0, 1] },
  };
  store.dispatch(
    tourDocumentActions.opened({
      manifest: {
        ...createEmptyTourManifest(),
        stations: [{ ...station("c", 0.0008), ...stationContent([pin]) }],
      },
    }),
  );
  select("p1");
  document
    .querySelector<HTMLElement>('#shell-inspector [data-act="position"]')
    ?.click();
  press("Enter", typeInto("height", "2"));
  expect(edits.groundItems.mock.calls).toEqual([
    [[{ id: "p1", alt: expect.any(Number) as number, byHand: true }]],
  ]);
  shell.hide();
});
