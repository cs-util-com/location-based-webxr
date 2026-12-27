// @vitest-environment jsdom
/**
 * Why these tests matter: the shell decides WHEN a typed field is written
 * and to WHICH selection, and when a "Put on the ground" that waits for
 * the ground is called off. None of that is visible in the pure modules
 * (`inspector-edits.ts`, `ground-wait.ts`): a field committed to the
 * station selected after it, a wait that writes to the station the
 * creator left, or a half-typed value written because the inspector was
 * drawn again under the cursor would each be a silent edit of the wrong
 * thing. So the real shell runs here on the page's own markup
 * (`edit.html`) and a real store, with the page's commands as spies.
 *
 * The browser part this needs: Chromium fires `focusout` synchronously on
 * a focused field that a draw takes out of the page (`replaceChildren`),
 * while jsdom fires nothing. `chromiumFocusOut` reproduces that one
 * behaviour, so a draw while typing is tested as the browser runs it; the
 * e2e (`editor3d-inspector.spec.js`) checks the same in Chromium itself.
 */
import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createEmptyTourManifest,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { documentObjects, tourDocumentActions } from "../../tour-document.js";
import type * as TourDocument from "../../tour-document.js";
import { createTourViewerStore } from "../../tour-viewer-session.js";
import { editorViewActions, editorViewReducer } from "../editor-view.js";
import type { DockHost, mountDockHost } from "./dock-host.js";
import { BOTTOM_PANEL_IDS, type DockPanelId } from "./dock-layout.js";
import {
  createEditorShell,
  type EditorShellDeps,
  type TypedEditOutcome,
} from "./editor-shell.js";
import { createFolderCommands, NOTHING_TO_GROUP } from "../folder-commands.js";
import { EDIT_STILL_RUNNING } from "../reading-edit-flow.js";
import { PASTE_HERE_NO_STATION, SEVERAL_PICKED } from "./edit-commands.js";
import {
  NOTHING_COPIED,
  NOTHING_SELECTED,
  NOTHING_TO_CUT,
} from "../clipboard.js";
import {
  stationContent,
  storyOf,
  stationBlocks,
} from "../../test-support/station-content.js";

/** How often the tour to write is rebuilt (`manifestToWrite`): the
 *  readout's tick must not pay for it with nothing to show. */
const manifests = vi.hoisted(() => ({ built: 0 }));
vi.mock("../../tour-document.js", async (importOriginal) => {
  const actual = await importOriginal<typeof TourDocument>();
  return {
    ...actual,
    manifestToWrite: (...args: Parameters<typeof actual.manifestToWrite>) => {
      manifests.built += 1;
      return actual.manifestToWrite(...args);
    },
  };
});

const packageRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const PAGE = new DOMParser().parseFromString(
  readFileSync(resolve(packageRoot, "edit.html"), "utf8"),
  "text/html",
);

const AT = "2026-10-26T10:00:00Z";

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
        createdAtIso: AT,
        pose: { position: [5, 1.5, 0], rotation: [0, 0, 0, 1] },
      },
    ]),
  } as unknown as TourStation;
}

/** The ground the fake view has loaded: null until `ground.m` is set. */
const ground: { m: number | null } = { m: null };

function fakeView() {
  return {
    flyTo: vi.fn(() => true),
    lookFrom: vi.fn(() => true),
    frame: vi.fn(),
    setTop: vi.fn(),
    zoom: vi.fn(),
    northUp: vi.fn(),
    readout: () => ({
      tiltDeg: 40,
      headingDeg: 0,
      top: false,
      drawCalls: 0,
      triangles: 0,
      frameMs: 16,
      worstFrameMs: 16,
      slowFrames: 0,
      frameCount: 0,
      recentFrameMs: [],
      mapLoad: { waiting: 0, failed: 0, givenUp: 0, ceilingWaitS: 0 },
    }),
    setLayers: vi.fn(),
    centre: () => ({ lat: 48.1371, lon: 11.5754, alt: 560 }),
    turn: vi.fn(() => true),
    previewRadius: vi.fn(),
    groundAt: () => ground.m,
    origin: () => ({ lat: 48.1371, lng: 11.5754 }),
    mapTiles: vi.fn(() => [
      {
        key: "15/17000/11000",
        status: "failed" as const,
        note: "Request failed",
        ms: null,
      },
    ]),
    retryMap: vi.fn(() => ({ tiles: 1, refused: null, retry: 1 })),
    lastMapRetry: vi.fn(() => null),
  };
}

/** The docking as the shell drives it, its groups the default layout's: a
 *  desk's list, its details with the files, the bottom panes (hidden); a
 *  phone's one group of them all. Which panel shows, hides and folds is
 *  worked out as `dock-host.ts` does it; nothing is laid out, and the
 *  page's elements stay where they are. */
function fakeDocking() {
  interface Group {
    readonly ids: readonly DockPanelId[];
    active: DockPanelId;
    visible: boolean;
    folded: boolean;
    resting: boolean;
  }
  const group = (ids: readonly DockPanelId[], visible = true): Group => ({
    ids,
    active: ids[0] ?? "view",
    visible,
    folded: false,
    resting: false,
  });
  let groups: Group[] = [];
  let onChange = () => undefined as void;
  const of = (id: DockPanelId): Group => {
    const found = groups.find((g) => g.ids.includes(id));
    if (found === undefined) throw new Error(`No docked panel "${id}"`);
    return found;
  };
  const set = (id: DockPanelId, change: Partial<Group>) => {
    Object.assign(of(id), change);
    onChange();
  };
  const host = {
    reveal: vi.fn((id: DockPanelId) => {
      set(id, { visible: true, folded: false, resting: false, active: id });
    }),
    hidePane: vi.fn((id: DockPanelId) => {
      set(id, { visible: false });
    }),
    conceal: vi.fn((id: DockPanelId, instead?: DockPanelId) => {
      if (of(id).active === id) set(id, { active: instead ?? id });
    }),
    groupShown: (id: DockPanelId) =>
      of(id).visible && !of(id).folded && !of(id).resting,
    activeIn: (id: DockPanelId) => of(id).active,
    fold: vi.fn((id: DockPanelId, folded: boolean) => {
      if (of(id).folded !== folded) set(id, { folded });
    }),
    folded: (id: DockPanelId) => of(id).folded,
    rest: vi.fn((id: DockPanelId, resting: boolean) => {
      const at = of(id);
      if (resting && (at.folded || at.active !== id)) return;
      if (resting && at.ids.includes("list")) return;
      if (at.resting !== resting) set(id, { resting });
    }),
    badge: vi.fn(),
    restored: () => false,
    content: () => document.createElement("div"),
    keyboard: vi.fn(),
    dispose: vi.fn(),
  } satisfies DockHost;
  const mount: typeof mountDockHost = (deps) => {
    onChange = deps.onChange;
    groups =
      window.innerWidth <= 700
        ? [group(["list", "details", "files", ...BOTTOM_PANEL_IDS])]
        : [
            group(["list"]),
            group(["details", "files"]),
            group(BOTTOM_PANEL_IDS, false),
          ];
    return host;
  };
  return { host, load: () => Promise.resolve({ mountDockHost: mount }) };
}

/** The shell on the page's markup, its view shown and its panels docked. */
async function setUp() {
  document.body.replaceChildren(
    ...[...PAGE.body.childNodes].map((n) => document.importNode(n, true)),
  );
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
    store.dispatch(editorViewActions.selected({ id }));
  const edits = {
    station: vi.fn(),
    text: vi.fn(),
    block: vi.fn(),
    view: vi.fn(),
    model: vi.fn((): "written" => "written"),
    scene: vi.fn((): TypedEditOutcome => "written"),
    groundItems: vi.fn(
      (
        _items: Parameters<EditorShellDeps["edits"]["groundItems"]>[0],
      ): TypedEditOutcome => "written",
    ),
    addItem: vi.fn(),
    addStory: vi.fn(),
    addToStory: vi.fn(),
    addStepToStory: vi.fn(),
    addCharacter: vi.fn(),
    storyTitle: vi.fn((): TypedEditOutcome => "written"),
    storyAdvance: vi.fn(() => "written" as const),
    storyStep: vi.fn(() => "written" as const),
    narration: vi.fn(() =>
      Promise.resolve({ kind: "refused" as const, reason: "none" }),
    ),
    editNarration: vi.fn(() => Promise.resolve("written" as const)),
  };
  const say = vi.fn();
  const docking = fakeDocking();
  const deps: EditorShellDeps = {
    store,
    select,
    step: vi.fn(),
    codes: () => [],
    loadPicture: () => Promise.reject(new Error("no pictures here")),
    dialogOpen: () => false,
    stations: {
      add: vi.fn(),
      reorder: vi.fn(),
      moveChild: vi.fn(),
      split: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
    },
    clipboard: { copy: vi.fn(), cut: vi.fn(), paste: vi.fn() },
    edits,
    // The real folder commands on the real store: the tree's Group and
    // Ungroup are tested through to the tour.
    folders: createFolderCommands({
      getState: () => store.getState().tourDocument,
      dispatch: (action) => store.dispatch(action),
      before: () => undefined,
      changed: () => undefined,
      say: (text) => {
        say(text);
      },
    }),
    say,
    dock: () => docking.load(),
    reload: vi.fn(),
  };
  const shell = createEditorShell(deps);
  const view = fakeView();
  shell.show(view);
  await vi.advanceTimersByTimeAsync(0);
  return { store, select, edits, deps, shell, view, host: docking.host };
}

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

/** No picture is in view here: the cards' pictures are not the subject. */
class NoObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", NoObserver);
  vi.useFakeTimers();
  ground.m = null;
});

afterEach(() => {
  Element.prototype.replaceChildren = replaceChildren;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the tree's add", () => {
  // Why: the globe's view has no place for a station high above a ground
  // that has not loaded (the place under the camera would be kilometres
  // in the air); the "+" then says why instead of adding one there.
  it("adds a station at the view's centre, and says why when the view has none", async () => {
    const { deps, shell } = await setUp();
    const add = () => {
      document.getElementById("tree-add")?.click();
    };
    add();
    expect(deps.stations.add).toHaveBeenCalledWith(
      { lat: 48.1371, lon: 11.5754, alt: 560 },
      "centre",
    );
    shell.show({ ...fakeView(), centre: () => null });
    add();
    expect(deps.stations.add).toHaveBeenCalledTimes(1);
    expect(deps.say).toHaveBeenCalledWith(
      "Come closer to the ground to add a station here",
    );
    shell.hide();
  });
});

describe("the tree's add in place", () => {
  /** The station's "+" as the tree draws it now. */
  const plus = (id: string) =>
    document.querySelector<HTMLElement>(`#tree-body [data-add="${id}"]`);
  const menu = () => document.getElementById("tree-add-menu");

  // Why: a row's "+" adds to that station, from its type menu, and the
  // new row shows in place: the station unfolds. The add selects what it
  // made, which draws the tree again from inside the action; the focus
  // must come back to the station's "+" drawn again, not fall to the
  // page, so the next add is one key away.
  it("adds the kind chosen to the row's station, unfolded, the focus on its + after the add's own redraw", async () => {
    const { edits, select, store, shell } = await setUp();
    edits.addItem.mockImplementation((id: string) => {
      select(`p${id}`);
    });
    const before = plus("b");
    before?.click();
    expect(menu()?.hidden).toBe(false);
    expect(before?.getAttribute("aria-expanded")).toBe("true");
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="longText"]')
      ?.click();
    expect(edits.addItem).toHaveBeenCalledWith("b", "longText");
    expect(store.getState().editorView.openStations).toContain("b");
    expect(menu()?.hidden).toBe(true);
    const after = plus("b");
    expect(after).not.toBe(before);
    expect(document.activeElement).toBe(after);
    expect(after?.getAttribute("aria-expanded")).toBe("false");
    shell.hide();
  });

  // Why: the menu's Escape is its own - it closes the menu and stops
  // there, the selection kept (the page's Escape drops it).
  it("closes on Escape with the selection kept and the focus on the +", async () => {
    const { edits, select, store, shell } = await setUp();
    select("station:a");
    plus("a")?.click();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(menu()?.hidden).toBe(true);
    expect(store.getState().editorView.selected).toBe("station:a");
    expect(document.activeElement).toBe(plus("a"));
    expect(edits.addItem).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: an empty station's line offers "Add content", the same menu for
  // the same station - never a second way to add.
  it("opens the same menu from an empty station's Add content", async () => {
    const { edits, store, shell } = await setUp();
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [{ ...station("c", 0), ...stationContent([]) }],
        },
      }),
    );
    store.dispatch(editorViewActions.stationFolded({ id: "c", open: true }));
    document.querySelector<HTMLElement>('#tree-body [data-fill="c"]')?.click();
    expect(menu()?.hidden).toBe(false);
    expect(menu()?.getAttribute("aria-label")).toBe("Add to Station c");
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="shortText"]')
      ?.click();
    expect(edits.addItem).toHaveBeenCalledWith("c", "shortText");
    shell.hide();
  });
});

describe("the Ctrl+K palette", () => {
  const ctrlK = (target: EventTarget = document.body) => {
    const event = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
  };
  const palette = () => document.getElementById("add-palette");
  const input = () =>
    document.getElementById("add-palette-input") as HTMLInputElement;
  const typeQuery = (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const enter = () =>
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

  // Why: Ctrl+K adds by kind and place in one query, its place the
  // selection's station when the query names none - an item selected
  // counts as its station - and Chrome's own Ctrl+K (the address bar's
  // search) must not run instead.
  it("opens on Ctrl+K and adds to the selection's station, an item's station for a selected item", async () => {
    const { edits, select, shell } = await setUp();
    select("pb");
    const event = ctrlK();
    expect(event.defaultPrevented).toBe(true);
    expect(palette()?.hidden).toBe(false);
    expect(document.activeElement).toBe(input());
    typeQuery("long");
    enter();
    expect(edits.addItem).toHaveBeenCalledWith("b", "longText");
    expect(palette()?.hidden).toBe(true);
    ctrlK();
    typeQuery("pin 1");
    enter();
    expect(edits.addItem).toHaveBeenLastCalledWith("a", "shortText");
    shell.hide();
  });

  // Why: its New station is the tree's "+" - the same place, the same
  // words when the view has none.
  it("adds a new station at the view's centre", async () => {
    const { deps, shell } = await setUp();
    ctrlK();
    typeQuery("new station");
    enter();
    expect(deps.stations.add).toHaveBeenCalledWith(
      { lat: 48.1371, lon: 11.5754, alt: 560 },
      "centre",
    );
    shell.hide();
  });

  // Why: a line field (the tree's search, a name) has no Ctrl+K of its
  // own, so the palette opens there too and the browser's own Ctrl+K
  // (the address bar's search) never runs; in a text of several lines
  // Ctrl+K is the field's (the long-text writer's Link key), and over a
  // dialog it is the dialog's; and the palette is gone with the view.
  it("opens from a line field, leaves Ctrl+K to a text area and to a dialog, and closes with the view", async () => {
    const { deps, select, shell } = await setUp();
    const search = document.getElementById("tree-search");
    search?.focus();
    const inSearch = ctrlK(search ?? document.body);
    expect(inSearch.defaultPrevented).toBe(true);
    expect(palette()?.hidden).toBe(false);
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(palette()?.hidden).toBe(true);
    select("station:a");
    const area = field("description");
    expect(area).toBeInstanceOf(HTMLTextAreaElement);
    area.focus();
    const typed = ctrlK(area);
    expect(typed.defaultPrevented).toBe(false);
    expect(palette()?.hidden).toBe(true);
    (deps as { dialogOpen: () => boolean }).dialogOpen = () => true;
    ctrlK();
    expect(palette()?.hidden).toBe(true);
    (deps as { dialogOpen: () => boolean }).dialogOpen = () => false;
    ctrlK();
    expect(palette()?.hidden).toBe(false);
    shell.hide();
    expect(palette()?.hidden).toBe(true);
  });

  // Why: a touch tablet has neither the keyboard's Ctrl+K nor a mouse
  // for a row's "+": the top bar's Add is the palette's button, and at a
  // phone's width, where the bar has no room for it, the Edit menu's.
  it("opens from the top bar's Add and from the Edit menu's", async () => {
    const { shell } = await setUp();
    for (const id of ["studio-add", "edit-add"]) {
      const add = document.getElementById(id);
      expect(add?.getAttribute("aria-keyshortcuts"), id).toBe("Control+K");
      add?.click();
      expect(palette()?.hidden, id).toBe(false);
      expect(document.activeElement, id).toBe(input());
      input().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      expect(palette()?.hidden, id).toBe(true);
    }
    shell.hide();
  });

  // Why: the palette gives the focus back where it found it, and the Edit
  // menu's Add closes as the palette opens: with the item hidden the
  // focus fell to the page, so a keyboard lost its place on Escape.
  it("gives the focus back to the Edit button, not to the item its menu hides", async () => {
    const { shell } = await setUp();
    const item = document.getElementById("edit-add");
    item?.focus();
    item?.click();
    expect(document.activeElement).toBe(input());
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(document.activeElement).toBe(
      document.getElementById("edit-menu-btn"),
    );
    shell.hide();
  });

  // Why: the palette opened over the help is the topmost layer, so
  // Escape closes it first - the help goes on the next Escape.
  it("closes on Escape before the help it was opened over", async () => {
    const { shell } = await setUp();
    document.getElementById("studio-help")?.click();
    const help = document.getElementById("shell-help");
    expect(help?.classList.contains("show")).toBe(true);
    ctrlK();
    expect(palette()?.hidden).toBe(false);
    input().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(palette()?.hidden).toBe(true);
    expect(help?.classList.contains("show")).toBe(true);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(help?.classList.contains("show")).toBe(false);
    shell.hide();
  });
});

describe("the tree's search and its Fold every station", () => {
  /** The stations the tree lists now. */
  const listed = () =>
    [...document.querySelectorAll<HTMLElement>("#tree-body .card")].map(
      (c) => c.dataset["station"],
    );

  // Why: the search is typed into a field the tree never redraws, so it
  // keeps its focus and its text while the list under it follows each
  // letter; Escape empties it before it drops the selection, and a
  // station's draw from the store keeps what is searched.
  it("lists what is typed as it is typed, and Escape empties it first", async () => {
    const { select, store, shell } = await setUp();
    select("station:a");
    const search = document.getElementById("tree-search") as HTMLInputElement;
    search.focus();
    search.value = "pin b";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(listed()).toEqual(["b"]);
    expect(document.activeElement).toBe(search);
    // A draw from the store (a fold) keeps the search.
    store.dispatch(editorViewActions.stationFolded({ id: "a", open: true }));
    expect(listed()).toEqual(["b"]);
    search.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(search.value).toBe("");
    expect(listed()).toEqual(["a", "b"]);
    expect(store.getState().editorView.selected).toBe("station:a");
    shell.hide();
  });

  /** `text` typed into the tree's search. */
  const search = (text: string): HTMLInputElement => {
    const field = document.getElementById("tree-search") as HTMLInputElement;
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return field;
  };

  // Why: a search belongs to the tour it was typed over; another tour
  // opened under it would otherwise list only what matches a word typed
  // for the last one, or nothing.
  it("is emptied when another tour opens", async () => {
    const { store, shell } = await setUp();
    const field = search("pin b");
    expect(listed()).toEqual(["b"]);
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [station("a", 0), station("b", 0.0004)],
        },
      }),
    );
    expect(field.value).toBe("");
    expect(listed()).toEqual(["a", "b"]);
    shell.hide();
  });

  // Why: with a search the list hides stations, so a drop among those
  // shown would put the hidden ones in an order nobody saw; the drag is
  // refused, and saying why keeps it from looking broken.
  it("refuses a drag while it filters, and says why", async () => {
    const { deps, shell } = await setUp();
    const grips = () => [
      ...document.querySelectorAll<HTMLElement>("#tree-body .grip"),
    ];
    expect(grips().map((g) => g.dataset["drag"])).toEqual(["a", "b"]);
    search("station");
    expect(grips().map((g) => g.dataset["drag"])).toEqual([
      undefined,
      undefined,
    ]);
    expect(grips().every((g) => g.classList.contains("off"))).toBe(true);
    grips()[0]?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(deps.say).toHaveBeenCalledWith(
      "Clear the search to change the order of the stations",
    );
    shell.hide();
  });

  // Why: a station the search unfolded (it found items of it) is open
  // without the store saying so, so its arrow must fold it all the same
  // - and a new search starts with every found station unfolded again.
  it("folds a station it unfolded on that station's arrow", async () => {
    const { store, shell } = await setUp();
    search("pin b");
    const card = () => document.querySelector("#tree-body .card");
    expect(card()?.classList.contains("open")).toBe(true);
    document
      .querySelector<HTMLElement>('#tree-body [data-unfold="b"]')
      ?.click();
    expect(card()?.classList.contains("open")).toBe(false);
    expect(store.getState().editorView.openStations).not.toContain("b");
    document
      .querySelector<HTMLElement>('#tree-body [data-unfold="b"]')
      ?.click();
    expect(card()?.classList.contains("open")).toBe(true);
    document
      .querySelector<HTMLElement>('#tree-body [data-unfold="b"]')
      ?.click();
    search("pin");
    expect(card()?.classList.contains("open")).toBe(true);
    shell.hide();
  });

  // Why: an item added while a search runs would be made and not shown
  // (its name, "New pin 2", matches no word typed): the add empties the
  // search, so the new row is in the list.
  it("is emptied by an add, so what was added shows", async () => {
    const { edits, shell } = await setUp();
    const field = search("pin b");
    document.querySelector<HTMLElement>('#tree-body [data-add="b"]')?.click();
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="shortText"]')
      ?.click();
    expect(edits.addItem).toHaveBeenCalledWith("b", "shortText");
    expect(field.value).toBe("");
    expect(listed()).toEqual(["a", "b"]);
    shell.hide();
  });

  // Why: every way the page makes a station ends in this call, a copied
  // item's too: what is new is selected and said, and its name matches
  // nothing typed, so a search left running would hide it. On the 2D map the tree is not
  // drawn, so the search is emptied for the next time it shows.
  it("is emptied at the page's word, drawn if the tree shows", async () => {
    const { shell } = await setUp();
    const field = search("pin b");
    shell.clearSearch();
    expect(field.value).toBe("");
    expect(listed()).toEqual(["a", "b"]);
    search("pin b");
    shell.hide();
    shell.clearSearch();
    expect(field.value).toBe("");
  });

  // Why: an unfolded station lists all its items; with several unfolded
  // the list gets long, and one press folds them all back to a line each.
  it("folds every unfolded station in one press", async () => {
    const { store, shell } = await setUp();
    for (const id of ["a", "b"]) {
      store.dispatch(editorViewActions.stationFolded({ id, open: true }));
    }
    expect(document.querySelectorAll("#tree-body .card.open")).toHaveLength(2);
    document.getElementById("tree-collapse")?.click();
    expect(store.getState().editorView.openStations).toEqual([]);
    expect(document.querySelectorAll("#tree-body .card.open")).toHaveLength(0);
    shell.hide();
  });
});

describe("the inspector's typed fields", () => {
  it("are written to the selection they were typed for when the selection changes", async () => {
    const { select, edits, shell } = await setUp();
    select("station:a");
    typeInto("description", "By the fountain");
    select("station:b");
    expect(edits.station).toHaveBeenCalledTimes(1);
    expect(edits.station).toHaveBeenCalledWith("a", {
      description: "By the fountain",
    });
    shell.hide();
  });

  // Why (B2c): a block's other text fields reach the page as block field
  // edits for the block they were typed for, never as a station's or a
  // pin text's.
  it("write a short text's description as a block field of that block", async () => {
    const { select, edits, shell } = await setUp();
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
  it("keep the typed text in the field when the page refuses the edit", async () => {
    const cases = [
      { selection: "pa", name: "description", text: "x".repeat(161) },
      { selection: "pb", name: "title", text: "A pin text the page refuses" },
      { selection: "station:a", name: "title", text: "A name it refuses" },
    ] as const;
    for (const { selection, name, text } of cases) {
      const { select, edits, shell } = await setUp();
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

  it("show the tour's value again when the page writes the edit", async () => {
    const { select, edits, shell } = await setUp();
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

  it("are written when the view hides", async () => {
    const { select, edits, shell } = await setUp();
    select("station:a");
    typeInto("description", "By the fountain");
    shell.hide();
    expect(edits.station).toHaveBeenCalledTimes(1);
    expect(edits.station).toHaveBeenCalledWith("a", {
      description: "By the fountain",
    });
  });

  it("are not written by a draw of the inspector while typing, and keep the text and the focus", async () => {
    chromiumFocusOut();
    const { store, select, edits, shell } = await setUp();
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

  it("are not written by the readout's draw when the ground arrives while typing", async () => {
    chromiumFocusOut();
    const { select, edits, shell } = await setUp();
    select("station:a");
    typeInto("description", "By the foun");
    ground.m = 500;
    vi.advanceTimersByTime(250);
    expect(
      document.querySelector('[data-act="ground-items"]')?.textContent,
    ).toContain("1 off");
    expect(edits.station).not.toHaveBeenCalled();
    expect(field("description").value).toBe("By the foun");
    shell.hide();
  });

  // Why: Chromium fires focusout before the focus moves on, and the
  // commit draws the inspector again at once: that takes the control the
  // focus was moving to out of the page, and Chromium then drops the
  // focus to the page (Tab lost the creator's place, and the next plain
  // key was the page's: T toggled the top view). The shell hands the
  // focus on to that control as drawn again, found by its name.
  it("hand the focus on to the control it was moving to when the commit draws the inspector again", async () => {
    const { store, select, edits, shell } = await setUp();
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
  ])(
    "selects the field the focus lands on after %s only",
    async (_how, byTab) => {
      const { store, select, edits, shell } = await setUp();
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
    },
  );
});

describe("the inspector's Escape and its text of several lines", () => {
  it("puts the tour's value back on Escape, and leaving the field then writes nothing", async () => {
    const { select, edits, shell } = await setUp();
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
  it("takes Enter in a description as a new line, and writes the lines when it is left", async () => {
    const { select, edits, shell } = await setUp();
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
  it("writes nothing for a description of several lines that is focused and left", async () => {
    const { store, select, edits, shell } = await setUp();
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

  it("writes nothing for a pin text of several lines that is focused and left", async () => {
    const { select, edits, shell } = await setUp();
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
  it("writes a pin text of several lines as typed, its lines kept, when the text area is left", async () => {
    const { select, edits, shell } = await setUp();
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

describe("Put items on the ground, waiting for the ground", () => {
  it("is called off by a selection change: ground that arrives later writes nothing", async () => {
    const { select, edits, shell } = await setUp();
    select("station:a");
    document
      .querySelector<HTMLButtonElement>('[data-act="ground-items"]')
      ?.click();
    expect(
      document.querySelector('[data-act="ground-items"]')?.textContent,
    ).toContain("Waiting for the ground");
    select("station:b");
    ground.m = 500;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(edits.groundItems).not.toHaveBeenCalled();
    expect(edits.scene).not.toHaveBeenCalled();
    shell.hide();
  });

  it("writes once the ground arrives when the selection stays", async () => {
    const { select, edits, shell } = await setUp();
    select("station:a");
    document
      .querySelector<HTMLButtonElement>('[data-act="ground-items"]')
      ?.click();
    ground.m = 500;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(edits.groundItems).toHaveBeenCalledTimes(1);
    expect(edits.groundItems.mock.calls[0]?.[0]).toEqual([
      { id: "pa", alt: 500 },
    ]);
    shell.hide();
  });
});

describe("the readout's tick", () => {
  // Why: the tick runs five times a second while the 3D view shows; with
  // nothing selected the inspector has nothing to show, and rebuilding
  // the whole tour to find that out cost a manifest build each time.
  it("builds no tour while nothing is selected, and does while something is", async () => {
    const { select, shell } = await setUp();
    manifests.built = 0;
    vi.advanceTimersByTime(1_000);
    expect(manifests.built).toBe(0);
    select("station:a");
    manifests.built = 0;
    vi.advanceTimersByTime(1_000);
    expect(manifests.built).toBeGreaterThanOrEqual(5);
    shell.hide();
  });
});

/** The tour of `setUp` with a model in station b: two notes, one
 *  section, a clip that does not play by itself. */
function withModel(
  store: Awaited<ReturnType<typeof setUp>>["store"],
  view = "hotspots",
  noted = true,
): void {
  const b = station("b", 0.0004);
  store.dispatch(
    tourDocumentActions.opened({
      manifest: {
        ...createEmptyTourManifest(),
        assets: [{ id: "glb", path: "content/m.glb", kind: "model" }],
        stations: [
          station("a", 0),
          {
            ...b,
            ...stationContent([
              {
                id: "m",
                kind: "model",
                view: view as "placed",
                asset: "glb",
                sizeM: 2,
                createdAtIso: AT,
                pose: { position: [3, 0, 0], rotation: [0, 0, 0, 1] },
                animation: { name: "Swing", autoplay: false },
                annotations: noted
                  ? [
                      { position: [0, 1, 0], normal: [0, 1, 0], title: "Top" },
                      {
                        position: [0.5, 0, 0],
                        normal: [1, 0, 0],
                        title: "Side",
                        text: "The bell's side",
                      },
                    ]
                  : [],
                sections: [
                  { name: "Frame", position: [0, 0.5, 0], normal: [0, 0, 1] },
                ],
              },
            ]),
          },
        ],
      },
    }),
  );
}

function press(act: string): void {
  const b = document.querySelector<HTMLButtonElement>(
    `#shell-inspector [data-act="${act}"]`,
  );
  if (b === null) throw new Error(`no button ${act}`);
  b.click();
}

// Why: the 3D inspector's model parts reach the page as model edits of
// the model they were typed or pressed for, and the buttons that wait for
// a click on the model only ask the 3D view to wait (the store's pick),
// pressed again they stop. A wrong index here would edit another note.
describe("the inspector's model parts", () => {
  it("write a note's title and text, a section's name and the clip's name as model edits", async () => {
    const { store, select, edits, shell } = await setUp();
    withModel(store);
    select("m");
    typeInto("note-title:1", "Bell side");
    typeInto("note-text:0", "The crown");
    typeInto("section-name:0", "Oak frame");
    typeInto("anim-name", "Ring");
    select("station:a");
    expect(edits.model.mock.calls).toEqual([
      [
        "m",
        { kind: "note-text", index: 1, field: "title", value: "Bell side" },
      ],
      ["m", { kind: "note-text", index: 0, field: "text", value: "The crown" }],
      ["m", { kind: "section-name", index: 0, value: "Oak frame" }],
      ["m", { kind: "animation", name: "Ring", autoplay: false }],
    ]);
    shell.hide();
  });

  // Why this test matters: a model's notes are drawn only in the
  // Hotspots view, so a creator who wrote notes and chose another view
  // would otherwise wonder where they went.
  it("tells a model with notes in another view that its notes show only in Hotspots", async () => {
    const hint = "Its notes show only in Hotspots";
    const note = (): string =>
      document.querySelector("#shell-inspector .mview .note")?.textContent ??
      "";
    for (const [view, noted, shows] of [
      ["placed", true, true],
      ["toy", true, true],
      ["hotspots", true, false],
      ["placed", false, false],
    ] as const) {
      const { store, select, shell } = await setUp();
      withModel(store, view, noted);
      select("m");
      expect(note().includes(hint), `${view} ${String(noted)}`).toBe(shows);
      shell.hide();
    }
  });

  it("choose a view, flip a section, turn autoplay and delete parts as model edits", async () => {
    const { store, select, edits, shell } = await setUp();
    withModel(store);
    select("m");
    press("view:cutaway");
    press("section-flip:0");
    press("anim-autoplay");
    press("note-delete:1");
    press("section-delete:0");
    expect(edits.model.mock.calls).toEqual([
      ["m", { kind: "view", view: "cutaway" }],
      [
        "m",
        {
          kind: "section-place",
          index: 0,
          at: { position: [0, 0.5, 0], normal: [0, 0, -1] },
        },
      ],
      ["m", { kind: "animation", name: "Swing", autoplay: true }],
      ["m", { kind: "note-delete", index: 1 }],
      ["m", { kind: "section-delete", index: 0 }],
    ]);
    shell.hide();
  });

  it("ask the 3D view for a click on the model, and stop asking when pressed again", async () => {
    const { store, select, edits, shell } = await setUp();
    withModel(store);
    select("m");
    press("note-add");
    expect(store.getState().editorView.modelPick).toEqual({ what: "note-add" });
    expect(
      document.querySelector('#shell-inspector [data-act="note-add"]')
        ?.textContent,
    ).toBe("Click the model...");
    press("note-add");
    expect(store.getState().editorView.modelPick).toBeNull();
    press("note-place:1");
    expect(store.getState().editorView.modelPick).toEqual({
      what: "note-place",
      index: 1,
    });
    // Placing a note again brings it into focus.
    expect(store.getState().editorView.modelFocus).toEqual({
      part: "note",
      index: 1,
    });
    press("section-add");
    expect(store.getState().editorView.modelPick).toEqual({
      what: "section-add",
    });
    expect(edits.model).not.toHaveBeenCalled();
    shell.hide();
  });

  it("marks the note in focus, and a press of its number takes the focus away", async () => {
    const { store, select, shell } = await setUp();
    withModel(store);
    select("m");
    press("note:1");
    const marked = () =>
      [...document.querySelectorAll("#shell-inspector .anno.on")].map(
        (e) => (e as HTMLElement).dataset["note"],
      );
    expect(marked()).toEqual(["1"]);
    press("note:1");
    expect(marked()).toEqual([]);
    shell.hide();
  });
});

// Why these tests matter: a story character's chips must reach the page
// as an edit of HIS station for HIM - his view, or how the step showing
// him moves on - and the chip already pressed must write nothing (a
// second click would otherwise be an undo step that changed nothing).
describe("a story character's chips", () => {
  async function withCharacter() {
    const set = await setUp();
    const gate = {
      ...station("c", 0.0008),
      ...stationContent([
        storyOf("story-1", [
          {
            id: "w1",
            kind: "character",
            view: "speak",
            name: "Wendel",
            image: "cut",
            caption: "Good day",
            pose: { position: [2, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
        ]),
      ]),
    };
    set.store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [station("a", 0), gate],
        },
      }),
    );
    set.select("w1");
    return set;
  }
  const click = (act: string) => {
    const b = document.querySelector<HTMLButtonElement>(
      `#shell-inspector [data-act="${act}"]`,
    );
    if (b === null) throw new Error(`no ${act}`);
    b.click();
  };

  it("write his view and how his step moves on as his station's edit", async () => {
    const { edits, shell } = await withCharacter();
    click("character-view:w1:two-stations");
    click("character-advance:w1:lineEnd");
    expect(edits.station.mock.calls).toEqual([
      ["c", { character: { block: "w1", view: "two-stations" } }],
      ["c", { character: { block: "w1", advance: "lineEnd" } }],
    ]);
    expect(edits.model).not.toHaveBeenCalled();
    shell.hide();
  });

  it("write nothing for the chip already pressed", async () => {
    const { edits, shell } = await withCharacter();
    click("character-view:w1:speak");
    click("character-advance:w1:tap");
    expect(edits.station).not.toHaveBeenCalled();
    shell.hide();
  });
});

// Why these tests matter: a story's folder works through the tree's own
// clicks. Its arrow, its name and its + each mean one thing; one that did
// another's job (a + that added to the station, a name that folded a
// selected station) puts a creator's work in the wrong place.
describe("a story's folder in the tree", () => {
  async function withStory(steps?: readonly unknown[]) {
    const set = await setUp();
    const gate = {
      ...station("c", 0.0008),
      ...stationContent([
        storyOf(
          "legend",
          (steps as Parameters<typeof storyOf>[1] | undefined) ?? [
            {
              id: "l1",
              kind: "longText",
              view: "card",
              title: "The siege",
              body: "In 1632",
              pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
              advance: { mode: "tap" },
            },
            {
              id: "c1",
              kind: "choice",
              prompt: "Which way?",
              options: [
                { id: "o1", label: "Back", goto: "l1" },
                { id: "o2", label: "On" },
              ],
            },
            {
              id: "q1",
              kind: "quiz",
              question: "How old?",
              points: 1,
              answer: {
                type: "single",
                options: [
                  { id: "a", label: "Old" },
                  { id: "b", label: "New" },
                ],
                correct: "a",
              },
            },
          ],
          "The legend",
        ),
      ]),
    };
    set.store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [station("a", 0), gate],
        },
      }),
    );
    set.store.dispatch(
      editorViewActions.stationFolded({ id: "c", open: true }),
    );
    return set;
  }
  const tree = (selector: string) => {
    const found = document.querySelector<HTMLElement>(`#tree-body ${selector}`);
    if (found === null) throw new Error(`no ${selector}`);
    return found;
  };
  const inspectorAct = (act: string) => {
    const found = document.querySelector<HTMLElement>(
      `#shell-inspector [data-act="${act}"]`,
    );
    if (found === null) throw new Error(`no ${act}`);
    return found;
  };

  // Why: Back goes one level up, editor-wide - from a step to its story,
  // from the story to its station, from the station to the list - and the
  // crumb goes to any level above at once.
  it("goes one level up on Back, and to any level by the crumb", async () => {
    const { store, shell } = await withStory();
    const selected = () => store.getState().editorView.selected;
    store.dispatch(editorViewActions.selected({ id: "l1" }));
    inspectorAct("back").click();
    expect(selected()).toBe("story:legend");
    inspectorAct("back").click();
    expect(selected()).toBe("station:c");
    inspectorAct("back").click();
    expect(selected()).toBeNull();
    store.dispatch(editorViewActions.selected({ id: "l1" }));
    inspectorAct("nav:station:c").click();
    expect(selected()).toBe("station:c");
    inspectorAct("nav:").click();
    expect(selected()).toBeNull();
    shell.hide();
  });

  it("folds by its arrow, and selects by its name, unfolding only its holders", async () => {
    const { store, shell } = await withStory();
    tree('[data-select="story:legend"]').click();
    expect(store.getState().editorView.selected).toBe("story:legend");
    expect(store.getState().editorView.openStories).toEqual([]);
    tree('[data-folder="legend"]').click();
    expect(store.getState().editorView.openStories).toEqual(["legend"]);
    expect(tree('[data-select="l1"]').textContent).toContain("The siege");
    tree('[data-folder="legend"]').click();
    expect(store.getState().editorView.openStories).toEqual([]);
    shell.hide();
  });

  it("opens its story's menu from its +, and adds into the story", async () => {
    const { edits, shell } = await withStory();
    tree('[data-storyadd="legend"]').click();
    const menu = document.getElementById("tree-add-menu");
    expect(menu?.querySelector(".mhead")?.textContent).toBe(
      'Add to the story "The legend"',
    );
    menu?.querySelector<HTMLElement>('[data-kind="shortText"]')?.click();
    expect(edits.addToStory).toHaveBeenCalledWith("legend", "shortText");
    expect(edits.addItem).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: a choice and a quiz are steps only a story holds; its menu's
  // Choice and Quiz must reach the story's own add, never an item's.
  it("adds a choice and a quiz from the story's menu", async () => {
    const { edits, shell } = await withStory();
    for (const kind of ["choice", "quiz"] as const) {
      tree('[data-storyadd="legend"]').click();
      document
        .querySelector<HTMLElement>(`#tree-add-menu [data-kind="${kind}"]`)
        ?.click();
      expect(edits.addStepToStory).toHaveBeenLastCalledWith("legend", kind);
    }
    expect(edits.addToStory).not.toHaveBeenCalled();
    shell.hide();
  });

  it("adds a story from the station's +, into that station", async () => {
    const { edits, shell } = await withStory();
    tree('[data-add="c"]').click();
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="story"]')
      ?.click();
    expect(edits.addStory).toHaveBeenCalledWith("c");
    shell.hide();
  });

  it("offers a story's Add entry from its inspector, in the same menu", async () => {
    const { edits, select, shell } = await withStory();
    select("story:legend");
    inspectorAct("add-entry").click();
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="longText"]')
      ?.click();
    expect(edits.addToStory).toHaveBeenCalledWith("legend", "longText");
    shell.hide();
  });

  // Why: a step card dragged by its grip moves the step in its story
  // through the page's move command, once per drop (one undo step), to
  // the slot it was dropped at; a flick that starts on a grip, as a
  // finger scrolling the cards does, moves nothing.
  it("moves a step to where its card is dropped, and not for a flick", async () => {
    const { deps, select, shell } = await withStory();
    select("story:legend");
    const cards = [
      ...document.querySelectorAll<HTMLElement>("#shell-inspector .scard"),
    ];
    expect(cards).toHaveLength(3);
    for (const [i, card] of cards.entries()) {
      vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
        top: 100 + i * 40,
        bottom: 140 + i * 40,
        height: 40,
        left: 0,
        right: 200,
        width: 200,
      } as DOMRect);
    }
    const grip = cards[0]?.querySelector(".grip") as HTMLElement;
    const touch = (to: EventTarget, type: string, y: number, at: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientY: y,
        button: 0,
      });
      Object.defineProperty(event, "pointerId", { value: 7 });
      Object.defineProperty(event, "pointerType", { value: "touch" });
      Object.defineProperty(event, "timeStamp", { value: at });
      to.dispatchEvent(event);
    };
    // Rested, then past the last card: the end of the story.
    touch(grip, "pointerdown", 120, 1000);
    touch(window, "pointermove", 121, 1300);
    touch(window, "pointermove", 215, 1320);
    expect(cards[0]?.classList.contains("dragging")).toBe(true);
    expect(cards[2]?.classList.contains("drop-after")).toBe(true);
    touch(window, "pointerup", 215, 1340);
    expect(deps.stations.moveChild).toHaveBeenCalledTimes(1);
    expect(deps.stations.moveChild).toHaveBeenCalledWith("l1", {
      place: "story",
      story: "legend",
      index: 3,
    });
    // A flick from the grip: no move.
    touch(grip, "pointerdown", 120, 2000);
    touch(window, "pointermove", 215, 2016);
    touch(window, "pointerup", 215, 2032);
    expect(deps.stations.moveChild).toHaveBeenCalledTimes(1);
    shell.hide();
  });

  // Why: the story's preview is the page's (the visitor's panel in a
  // dialog): the inspector's button hands it the story and the button the
  // focus goes back to.
  it("hands a story's preview to the page", async () => {
    const { deps, select, shell } = await withStory();
    const previewStory = vi.fn();
    Object.assign(deps, { previewStory });
    select("story:legend");
    const button = inspectorAct("preview-story");
    button.click();
    expect(previewStory).toHaveBeenCalledWith("legend", button);
    shell.hide();
  });

  // Why: the story's pill is how a creator finds out whether the story
  // works. Pressed while valid it says so; pressed with a problem it goes
  // to the step the Problems tab's row goes to (the loop's first) and says
  // what is wrong, so the press is never silent and never a dead end.
  it("says the story is valid, or goes to its problem, from the pill", async () => {
    const { deps, select, shell } = await withStory();
    select("story:legend");
    expect(inspectorAct("story-check").textContent).toBe("Story valid");
    inspectorAct("story-check").click();
    expect(deps.say).toHaveBeenLastCalledWith(
      "The story is valid: every path of it can reach the end.",
    );
    shell.hide();
    const loop = await withStory([
      {
        id: "l1",
        kind: "longText",
        view: "card",
        title: "The siege",
        body: "In 1632",
        pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        advance: { mode: "tap" },
      },
      {
        id: "c1",
        kind: "choice",
        prompt: "Again?",
        options: [
          { id: "o1", label: "Yes", goto: "l1" },
          { id: "o2", label: "Once more", goto: "l1" },
        ],
      },
    ]);
    loop.select("story:legend");
    expect(inspectorAct("story-check").textContent).toBe("1 problem");
    inspectorAct("story-check").click();
    expect(loop.store.getState().editorView.selected).toBe("l1");
    expect(loop.deps.say).toHaveBeenLastCalledWith(
      expect.stringContaining("loop that no answer can leave"),
    );
    loop.shell.hide();
  });

  // Why: a step can go between two others: the gap before a card opens
  // the story's menu for that place, and its add carries the place.
  it("inserts a step before a card from the gap above it", async () => {
    vi.stubGlobal("innerWidth", 1280);
    const { edits, select, shell } = await withStory();
    select("story:legend");
    inspectorAct("insert:1").click();
    expect(
      document.querySelector("#tree-add-menu .mhead")?.textContent,
    ).toContain("as step 2");
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="quiz"]')
      ?.click();
    expect(edits.addStepToStory).toHaveBeenLastCalledWith("legend", "quiz", 1);
    inspectorAct("insert:0").click();
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="longText"]')
      ?.click();
    expect(edits.addToStory).toHaveBeenLastCalledWith("legend", "longText", 0);
    shell.hide();
  });

  // Why: on a phone (700 px or less) a step's card is the way into its
  // step, as the entries' rows were: a press selects the step, unfolding
  // its folder, and Back comes up to the story again.
  it("goes from a story's card to its step on a phone, unfolding its folder", async () => {
    vi.stubGlobal("innerWidth", 390);
    const { store, select, shell } = await withStory();
    select("story:legend");
    inspectorAct("card:l1").click();
    expect(store.getState().editorView.selected).toBe("l1");
    expect(store.getState().editorView.openStories).toEqual(["legend"]);
    select("story:legend");
    inspectorAct("card-show:l1").click();
    expect(store.getState().editorView.selected).toBe("l1");
    shell.hide();
  });

  // Why: on a desktop a card opens in place, the story staying selected,
  // and every control inside it is its step's: a typed question writes
  // that step, its Delete deletes that step. A jump chip opens the step it
  // names beside it, and a second press on a head closes its card.
  it("opens a card in place on a desktop, its controls its step's", async () => {
    vi.stubGlobal("innerWidth", 1280);
    const { store, edits, deps, select, shell } = await withStory();
    select("story:legend");
    inspectorAct("card:c1").click();
    expect(store.getState().editorView.selected).toBe("story:legend");
    const question = document.querySelector<HTMLTextAreaElement>(
      '#shell-inspector [data-card="c1"] [data-field="step:prompt"]',
    );
    if (question === null) throw new Error("no question");
    question.focus();
    question.value = "Up or down?";
    question.blur();
    expect(edits.storyStep).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "c1", prompt: "Up or down?" }),
    );
    inspectorAct("card-show:l1").click();
    const open = () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "#shell-inspector .scard.open",
        ),
      ].map((c) => c.dataset["card"]);
    expect(open()).toEqual(["l1", "c1"]);
    document
      .querySelector<HTMLElement>(
        '#shell-inspector [data-card="c1"] [data-act="delete"]',
      )
      ?.click();
    expect(deps.stations.remove).toHaveBeenCalledWith("c1");
    expect(store.getState().editorView.selected).toBe("story:legend");
    inspectorAct("card:c1").click();
    expect(open()).toEqual(["l1"]);
    shell.hide();
  });

  // Why: a loop no answer can leave is warned on its cards, and its fix
  // is one click: the loop's last choice's last answer ends the story,
  // written as the whole step (one undo step).
  it("lets a loop's last answer end the story in one click", async () => {
    vi.stubGlobal("innerWidth", 1280);
    const { edits, select, shell } = await withStory([
      {
        id: "l1",
        kind: "longText",
        view: "card",
        title: "The siege",
        body: "In 1632",
        pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        advance: { mode: "tap" },
      },
      {
        id: "c1",
        kind: "choice",
        prompt: "Again?",
        options: [
          { id: "o1", label: "Yes", goto: "l1" },
          { id: "o2", label: "Sure", goto: "l1" },
        ],
      },
    ]);
    select("story:legend");
    expect(
      document.querySelectorAll("#shell-inspector .scard.bad"),
    ).toHaveLength(2);
    const fix = inspectorAct("card-fix:c1");
    expect(fix.textContent).toBe('Let "Sure" end the story');
    fix.click();
    expect(edits.storyStep).toHaveBeenLastCalledWith({
      id: "c1",
      kind: "choice",
      prompt: "Again?",
      options: [
        { id: "o1", label: "Yes", goto: "l1" },
        { id: "o2", label: "Sure", end: true },
      ],
    });
    shell.hide();
  });

  it("writes a typed title and how an entry moves on as the story's edits", async () => {
    const { edits, select, shell } = await withStory();
    select("story:legend");
    const title = document.querySelector<HTMLInputElement>(
      '#shell-inspector [data-field="story-title"]',
    );
    if (title === null) throw new Error("no title");
    title.focus();
    title.value = "Better";
    title.blur();
    expect(edits.storyTitle).toHaveBeenCalledWith("legend", "Better");
    select("l1");
    inspectorAct("entry-advance:l1:auto").click();
    expect(edits.storyAdvance).toHaveBeenCalledWith("l1", {
      mode: "auto",
      afterS: 5,
    });
    shell.hide();
  });

  // Why: Enter commits a one-line field and leaving it commits it again.
  // A refused text stays in the field, so the second commit sent the same
  // refused text a second time and the creator read the same refusal
  // twice. A refusal is said once; a changed text is sent again. A story's
  // name is such a field (a pin's text is typed in a text area, where
  // Enter starts a new line and commits nothing).
  it("sends a refused story name once when Enter is followed by leaving the field", async () => {
    const { edits, select, shell } = await withStory();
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

  // Why: every control of a choice's and a quiz's inspector writes the
  // whole step through one command, so each is one undo step; a jump
  // picked, an answer added, the right answer ticked and the points typed
  // must each reach it as the step they make, and points that are no
  // whole number are said and never written.
  it("writes each control of a choice and a quiz as the whole step", async () => {
    const { edits, select, deps, shell } = await withStory();
    const last = () => edits.storyStep.mock.calls.at(-1)?.at(0) as unknown;
    select("c1");
    const question = document.querySelector<HTMLTextAreaElement>(
      '#shell-inspector [data-field="step:prompt"]',
    );
    if (question === null) throw new Error("no question");
    question.focus();
    question.value = "Up or down?";
    question.blur();
    expect(last()).toMatchObject({ id: "c1", prompt: "Up or down?" });
    const pick = inspectorAct("step-goto:o2") as HTMLSelectElement;
    pick.value = ":end";
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    expect(last()).toMatchObject({
      options: [
        { id: "o1", label: "Back", goto: "l1" },
        { id: "o2", label: "On", end: true },
      ],
    });
    inspectorAct("step-add").click();
    expect(last()).toMatchObject({
      options: [{ id: "o1" }, { id: "o2" }, { id: "a1", label: "Answer 3" }],
    });
    expect((inspectorAct("step-remove:o1") as HTMLButtonElement).disabled).toBe(
      true,
    );
    select("q1");
    inspectorAct("step-right:b").click();
    expect(last()).toMatchObject({ id: "q1", answer: { correct: "b" } });
    const points = document.querySelector<HTMLInputElement>(
      '#shell-inspector [data-field="step:points"]',
    );
    if (points === null) throw new Error("no points");
    const calls = edits.storyStep.mock.calls.length;
    points.focus();
    points.value = "1.5";
    points.blur();
    expect(edits.storyStep.mock.calls.length).toBe(calls);
    expect(deps.say).toHaveBeenCalledWith(
      "Points are a whole number, 0 or more.",
    );
    points.focus();
    points.value = "4";
    points.blur();
    expect(last()).toMatchObject({ id: "q1", points: 4 });
    shell.hide();
  });

  it("writes nothing for the moves-on chip already pressed", async () => {
    const { edits, select, shell } = await withStory();
    select("l1");
    inspectorAct("entry-advance:l1:tap").click();
    expect(edits.storyAdvance).not.toHaveBeenCalled();
    shell.hide();
  });

  it("deletes a story through the page's one delete", async () => {
    const { deps, select, shell } = await withStory();
    select("story:legend");
    inspectorAct("delete").click();
    expect(deps.stations.remove).toHaveBeenCalledWith("story:legend");
    shell.hide();
  });
});

describe("the tree during the approach", () => {
  /** The shell shown again on a view that opens on its approach. */
  async function onApproach() {
    const set = await setUp();
    set.shell.hide();
    set.shell.show(fakeView(), { approach: true });
    return set;
  }
  const treeFolded = (store: Awaited<ReturnType<typeof setUp>>["store"]) =>
    store.getState().editorView.foldedDocks.tree;
  const treeRoot = () => document.getElementById("shell-tree")!;

  it("folds the tree for the flight and unfolds it, animated, at the landing", async () => {
    // Why: the flight is the view's to show, so the rail is a tab during
    // it; at the landing it opens with a short animation, and the class
    // that runs it goes when the animation ends (a later unfold of the
    // creator's must not replay it).
    const { store, shell } = await onApproach();
    expect(treeFolded(store)).toBe(true);
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(false);
    expect(treeRoot().classList.contains("unfolding")).toBe(true);
    const end = new Event("animationend") as AnimationEvent;
    Object.defineProperty(end, "animationName", { value: "dock-unfold" });
    treeRoot().dispatchEvent(end);
    expect(treeRoot().classList.contains("unfolding")).toBe(false);
  });

  it("unfolds at once, without the animation, under reduced motion", async () => {
    // Why: reduced motion skips the animation, never the unfold.
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
    }));
    const { store, shell } = await onApproach();
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(false);
    expect(treeRoot().classList.contains("unfolding")).toBe(false);
  });

  it("lands only once, and not at all on a view opened without an approach", async () => {
    // Why: a creator who folds the rail after the landing keeps it folded;
    // nothing but the approach's own landing unfolds it, and only once.
    const { store, shell } = await setUp();
    expect(treeFolded(store)).toBe(false);
    store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: true }),
    );
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(true);
    shell.hide();
    shell.show(fakeView(), { approach: true });
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(false);
    store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: true }),
    );
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(true);
  });

  it("leaves the tree as the creator set it during the flight", async () => {
    // Why: a creator who opens and folds the rail mid-flight has decided;
    // the landing must not undo that.
    const { store, shell } = await onApproach();
    document.getElementById("tree-fold")!.click();
    expect(treeFolded(store)).toBe(false);
    document.getElementById("tree-fold")!.click();
    expect(treeFolded(store)).toBe(true);
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(true);
  });

  it("keeps the tree a tab when the creator takes the camera mid-flight", async () => {
    // Why: a takeover (a click, a wheel, "+") can come at any height; the
    // owner found the rail unfolding over the whole globe senseless. The
    // hold ends, so a later landing call does nothing; the creator opens
    // the rail.
    const { store, shell } = await onApproach();
    shell.approachEnded("taken");
    expect(treeFolded(store)).toBe(true);
    expect(treeRoot().classList.contains("unfolding")).toBe(false);
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(true);
    shell.hide();
    expect(treeFolded(store)).toBe(true);
  });

  it("opens the list at the landing on a phone", async () => {
    // Why: a phone opens on the list, so a landing ends there too; no tab
    // stands for the tree on a phone.
    vi.stubGlobal("innerWidth", 600);
    const { store, shell } = await onApproach();
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(false);
  });

  it("keeps a tree the creator had folded when the view closes mid-flight", async () => {
    // Why: closing mid-flight gives back the fold the tree had at the
    // open, not an unfolded tree; a creator who had folded the rail must
    // not find it opened by a flight they left.
    const set = await setUp();
    set.store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: true }),
    );
    set.shell.hide();
    set.shell.show(fakeView(), { approach: true });
    expect(treeFolded(set.store)).toBe(true);
    set.shell.hide();
    expect(treeFolded(set.store)).toBe(true);
  });

  it("gives the fold back when the view closes mid-flight", async () => {
    // Why: the fold was the approach's, not the creator's; the next open
    // (without an approach) starts with the tree as the creator left it.
    const { store, shell } = await onApproach();
    shell.hide();
    expect(treeFolded(store)).toBe(false);
    shell.show(fakeView());
    shell.approachEnded("landed");
    expect(treeFolded(store)).toBe(false);
  });
});

// Why: a Save (Ctrl+S, the bar's button) writes the tour as the store
// holds it, and typing that has not been left or paused on yet - in an
// inspector field or in a long text's writer - is not in it. The page asks
// the shell to write that typing first (`flush`); without it a Save while
// typing saved the text without its last words.
describe("a save while typing", () => {
  it("writes the field being typed in when the page flushes", async () => {
    const { select, edits, shell } = await setUp();
    select("station:a");
    typeInto("description", "By the fountain");
    shell.flush();
    expect(edits.station).toHaveBeenCalledWith("a", {
      description: "By the fountain",
    });
    shell.hide();
  });

  it("says a field is being typed in only while its text differs from the tour's", async () => {
    // Why: the page asks before the tab closes and holds its autosave on
    // `dirty`; a field merely focused, or typed back to the tour's text,
    // must not hold a save or ask, and one being typed in must.
    const { select, shell } = await setUp();
    select("station:a");
    expect(shell.dirty()).toBe(false);
    const input = typeInto("description", "By the fountain");
    expect(shell.dirty()).toBe(true);
    input.value = input.defaultValue;
    expect(shell.dirty()).toBe(false);
    shell.hide();
  });

  it("writes a long text's typing that has not paused yet when the page flushes", async () => {
    const { store, select, edits, shell } = await setUp();
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...station("a", 0),
              ...stationContent([
                {
                  id: "essay",
                  kind: "longText",
                  view: "reading",
                  title: "Essay",
                  body: "Old words.",
                  createdAtIso: AT,
                  pose: { position: [3, 0, 0], rotation: [0, 0, 0, 1] },
                },
              ]),
            },
          ],
        },
      }),
    );
    select("essay");
    const area = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="long-text-writer"]',
    );
    if (area === null) throw new Error("no writer");
    area.value = "Old words. New ones";
    area.dispatchEvent(new Event("input", { bubbles: true }));
    expect(edits.block).not.toHaveBeenCalled();
    shell.flush();
    expect(edits.block).toHaveBeenCalledWith(
      "essay",
      "body",
      "Old words. New ones",
    );
    shell.hide();
  });
});

// Why: the preview's head names the view the visitor sees the text in;
// the dock hands it the selected text's view on every draw, so a text
// set to a reading stand must not be headed "Reading sign".
describe("the long text's preview", () => {
  it("names the selected text's view in its head", async () => {
    const { store, select, shell } = await setUp();
    const essay = (id: string, view: string) =>
      ({
        id,
        kind: "longText",
        view,
        title: "Essay",
        body: "Words.",
        createdAtIso: AT,
        pose: { position: [3, 0, 0], rotation: [0, 0, 0, 1] },
      }) as unknown as TourBlock;
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...station("a", 0),
              ...stationContent([
                essay("stand", "lectern"),
                essay("card", "card"),
              ]),
            },
          ],
        },
      }),
    );
    const head = () => document.querySelector(".lw-vn")?.textContent;
    select("stand");
    expect(head()).toBe("Reading stand");
    select("card");
    expect(head()).toBe("Station card");
    shell.hide();
  });
});

describe("the page keys next to a toolbar", () => {
  // Why: a toolbar moves its focus by the arrows, Home and End. Home on a
  // toolbar button reframed the whole tour behind the writer's toolbar.
  it("leaves Home on a toolbar button to the toolbar, and frames the tour on Home elsewhere", async () => {
    const { shell, view } = await setUp();
    const bar = document.createElement("div");
    bar.setAttribute("role", "toolbar");
    const bold = document.createElement("button");
    bar.append(bold);
    const plain = document.createElement("button");
    document.body.append(bar, plain);
    const home = () =>
      new KeyboardEvent("keydown", {
        key: "Home",
        code: "Home",
        bubbles: true,
      });
    bold.dispatchEvent(home());
    expect(view.frame).not.toHaveBeenCalled();
    plain.dispatchEvent(home());
    expect(view.frame).toHaveBeenCalledWith(null);
    shell.hide();
  });
});

describe("the bottom panel", () => {
  // Why: the panel's rules and drawing are tested on their own; what only
  // the shell can get wrong is the wiring - the tour's problems reaching
  // the toggle as the tour changes, a problem's row selecting its item and
  // flying to it, the view's tick feeding the numbers, and the page's key
  // handler handing it its keys.
  it("lists the open tour's problems, selects and flies to one, and takes Ctrl+J", async () => {
    const { store, shell, view, edits, deps, host } = await setUp();
    const far = station("c", 0.0008);
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...far,
              ...stationContent([
                {
                  ...(stationBlocks(far)[0] as object),
                  id: "far",
                  pose: { position: [40, 1.5, 0], rotation: [0, 0, 0, 1] },
                } as unknown as TourBlock,
              ]),
            },
          ],
        },
      }),
    );
    const badge = document.querySelector(
      '#shell-toggles [data-tab="problems"] .badge',
    );
    expect(badge?.textContent).toBe("1");
    const ctrlJ = new KeyboardEvent("keydown", {
      code: "KeyJ",
      key: "j",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlJ);
    expect(host.reveal).toHaveBeenLastCalledWith("problems");
    document
      .querySelector<HTMLButtonElement>("#shell-pane-problems .prow")
      ?.click();
    expect(store.getState().editorView.selected).toBe("far");
    expect(view.flyTo).toHaveBeenCalledWith("far");
    // The row's fix link writes its edit as one step and says so.
    document
      .querySelector<HTMLButtonElement>("#shell-pane-problems .prow .fix")
      ?.click();
    expect(edits.scene).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "pose",
        ref: { kind: "block", id: "far" },
      }),
    );
    expect(deps.say).toHaveBeenCalledWith(
      expect.stringMatching(/^Moved ".+" inside its station's circle$/),
    );
    // A refused edit (the page's toast says why) is not announced as done.
    edits.scene.mockReturnValueOnce("refused");
    vi.mocked(deps.say).mockClear();
    document
      .querySelector<HTMLButtonElement>("#shell-pane-problems .prow .fix")
      ?.click();
    expect(edits.scene).toHaveBeenCalledTimes(2);
    expect(deps.say).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: the Map loading tab reads the shown view's tiles and asks it to
  // retry; without the wiring the table stays empty and Retry does nothing.
  it("lists the view's map tiles and asks it to retry", async () => {
    const { shell, view } = await setUp();
    document
      .querySelector<HTMLButtonElement>('#shell-toggles [data-tab="tiles"]')
      ?.click();
    vi.advanceTimersByTime(400);
    expect(
      document.querySelector("#shell-pane-tiles table.tiles td.k")?.textContent,
    ).toBe("15/17000/11000");
    document
      .querySelector<HTMLButtonElement>('.tools [data-retry="map"]')
      ?.click();
    expect(view.retryMap).toHaveBeenCalledTimes(1);
    shell.hide();
    expect(
      document
        .querySelector('#shell-toggles [data-tab="tiles"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("feeds the view's numbers to the Performance tab on its tick", async () => {
    const { shell } = await setUp();
    document
      .querySelector<HTMLButtonElement>('#shell-toggles [data-tab="perf"]')
      ?.click();
    vi.advanceTimersByTime(400);
    expect(
      document.querySelector("#shell-pane-perf .nums")?.textContent,
    ).toContain("Average16.0 ms");
    shell.hide();
  });

  // Why: the bottom bar's hint moved into the help; it must still follow
  // the selection.
  it("says in the help what the selection's click does", async () => {
    const { select, shell } = await setUp();
    const hint = () => document.getElementById("shell-help-hint")?.textContent;
    const none = hint();
    select("station:a");
    expect(hint()).not.toBe(none);
    expect(hint()).not.toBe("");
    shell.hide();
  });
});

describe("the inspector's station extras", () => {
  const openStation = (store: Awaited<ReturnType<typeof setUp>>["store"]) => {
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
  };
  const openPlace = () => {
    document
      .querySelector<HTMLButtonElement>(
        '#shell-inspector [data-act="position"]',
      )
      ?.click();
  };

  // Why: the ring is the 3D view's, the number the inspector's: the drag
  // must reach both, and the tour only once, at the release.
  it("follows the radius slider in the view and writes once", async () => {
    const { store, edits, shell, view } = await setUp();
    openStation(store);
    openPlace();
    const slider = document.querySelector<HTMLInputElement>(
      "#shell-inspector input[type=range]",
    ) as HTMLInputElement;
    slider.value = "40";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(view.previewRadius).toHaveBeenLastCalledWith("a", 40);
    expect(edits.station).not.toHaveBeenCalled();
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    expect(edits.station.mock.calls).toEqual([["a", { foundRadiusM: 40 }]]);
    expect(view.previewRadius).toHaveBeenLastCalledWith("a", null);
    shell.hide();
  });

  // Why: Escape during a drag drops the selection, and the slider with it;
  // no release ever comes, so the ring must be given back here.
  it("gives the ring back when the selection goes during a drag", async () => {
    const { store, select, edits, shell, view } = await setUp();
    openStation(store);
    openPlace();
    const slider = document.querySelector<HTMLInputElement>(
      "#shell-inspector input[type=range]",
    ) as HTMLInputElement;
    slider.value = "40";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    select(null);
    expect(view.previewRadius).toHaveBeenLastCalledWith("a", null);
    expect(edits.station).not.toHaveBeenCalled();
    shell.hide();
  });

  // Why: a tap on a listed item is the tree's tap: selected and flown to.
  it("selects and flies to an item of Contents", async () => {
    const { store, shell, view } = await setUp();
    openStation(store);
    document
      .querySelector<HTMLButtonElement>('#shell-inspector [data-act="goto:pa"]')
      ?.click();
    expect(store.getState().editorView.selected).toBe("pa");
    expect(view.flyTo).toHaveBeenCalledWith("pa");
    shell.hide();
  });

  it("folds Contents and keeps it folded for the next station", async () => {
    const { store, shell } = await setUp();
    openStation(store);
    const contents = () =>
      document.querySelector<HTMLButtonElement>(
        '#shell-inspector [data-act="contents"]',
      );
    contents()?.click();
    expect(contents()?.getAttribute("aria-expanded")).toBe("false");
    store.dispatch(editorViewActions.selected({ id: "station:b" }));
    expect(contents()?.getAttribute("aria-expanded")).toBe("false");
    shell.hide();
  });

  // Why: the add menu is the tree's, so the button must open that one
  // menu, for this station, and the choice must add there.
  it("opens the type menu from Add content, adding to the station", async () => {
    const { store, edits, shell } = await setUp();
    openStation(store);
    document
      .querySelector<HTMLButtonElement>(
        '#shell-inspector [data-act="add-content"]',
      )
      ?.click();
    const item = [
      ...document.querySelectorAll<HTMLElement>(
        '#tree-add-menu [role="menuitem"]',
      ),
    ][0];
    item?.click();
    expect(edits.addItem).toHaveBeenCalledWith("a", "shortText");
    shell.hide();
  });
});

describe("on a phone", () => {
  const act = (name: string) =>
    document.querySelector<HTMLButtonElement>(
      `#inspector-head [data-act="${name}"]`,
    );

  beforeEach(() => {
    vi.stubGlobal("innerWidth", 390);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Why: the list and the details are tabs of a phone's one group, so a
  // tap must bring the details forward and the back arrow the list again.
  it("turns to the details on a tap and back to the list by the arrow", async () => {
    const { store, shell, host } = await setUp();
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    expect(host.activeIn("list")).toBe("details");
    act("back")?.click();
    expect(store.getState().editorView.selected).toBeNull();
    expect(host.activeIn("list")).toBe("list");
    shell.hide();
  });

  // Why: the Select mode is a phone's way to tick several rows; were the
  // first tick to bring up its details, the list would be gone before the
  // second.
  it("keeps the list while rows are ticked in the Select mode", async () => {
    const { store, shell, host } = await setUp();
    store.dispatch(editorViewActions.selectModeSet({ on: true }));
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    store.dispatch(editorViewActions.selected({ id: "station:b" }));
    expect(host.activeIn("list")).toBe("list");
    store.dispatch(editorViewActions.selectModeSet({ on: false }));
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    expect(host.activeIn("list")).toBe("details");
    shell.hide();
  });

  // Why: the tree is out of sight under the details, so the menu's way
  // back is the button that opened it, and the add draws that button away.
  it("keeps the focus in sight when the details open the add menu", async () => {
    const { store, edits, select, shell } = await setUp();
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    const opener = () =>
      document.querySelector<HTMLButtonElement>(
        '#shell-inspector [data-act="add-content"]',
      );
    opener()?.focus();
    opener()?.click();
    const item = document.querySelector<HTMLElement>(
      '#tree-add-menu [role="menuitem"]',
    );
    item?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(document.activeElement).toBe(opener());
    opener()?.click();
    edits.addItem.mockImplementation(() => {
      select("pa");
    });
    item?.click();
    expect(document.activeElement).toBe(act("close"));
    shell.hide();
  });

  // Why: List is the top bar's way to the list from any tab, and out of a
  // folded group; it drops the selection as the back arrow does.
  it("shows the list on List, a selection dropped and a fold undone", async () => {
    const { store, shell, host } = await setUp();
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    document.getElementById("tree-fold")?.click();
    expect(host.groupShown("list")).toBe(false);
    document.getElementById("studio-list")?.click();
    expect(store.getState().editorView.selected).toBeNull();
    expect(host.groupShown("list")).toBe(true);
    expect(host.activeIn("list")).toBe("list");
    shell.hide();
  });
});

describe("on a phone's side", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Why: the prototype keeps both panels at 844 px, the map between them.
  it("keeps the list open beside the details", async () => {
    vi.stubGlobal("innerWidth", 844);
    const { store, shell } = await setUp();
    store.dispatch(editorViewActions.selected({ id: "station:a" }));
    expect(store.getState().editorView.foldedDocks.tree).toBe(false);
    shell.hide();
  });

  // Why: upright, a folded group is every panel's; turned to a width where
  // the list has a side of its own, a creator expects it there.
  it("unfolds the list when the phone turns", async () => {
    vi.stubGlobal("innerWidth", 390);
    const { store, shell } = await setUp();
    document.getElementById("tree-fold")?.click();
    expect(store.getState().editorView.foldedDocks.tree).toBe(true);
    vi.stubGlobal("innerWidth", 844);
    window.dispatchEvent(new Event("resize"));
    expect(store.getState().editorView.foldedDocks.tree).toBe(false);
    shell.hide();
  });
});

describe("the inspector's Delete, declined", () => {
  // Why: a station's delete asks first, as a story's does. Answered no,
  // the station stays selected, and the focus must stay on the Delete the
  // creator pressed: moved to a tree card it reads as the delete done, and
  // the next key acts on another row. Answered yes, the focus moves on.
  it.each([
    ["declined", false],
    ["confirmed", true],
  ])("a %s delete: the focus stays on Delete only for a no", async (_, yes) => {
    const { deps, select, shell } = await setUp();
    vi.mocked(deps.stations.remove).mockImplementation(() => {
      if (yes) select(null);
    });
    select("station:a");
    const del = document.querySelector<HTMLButtonElement>(
      '#shell-inspector [data-act="delete"]',
    );
    if (del === null) throw new Error("no Delete in the inspector");
    del.focus();
    del.click();
    expect(deps.stations.remove).toHaveBeenCalledWith("station:a");
    // On Delete after a no only.
    expect(document.activeElement === del).toBe(!yes);
    shell.hide();
  });
});

describe("the tree's plain folders", () => {
  /** A station "w" with three pins p, q and r, unfolded. */
  async function setUpFolders() {
    const made = await setUp();
    const pin = (id: string, x: number) =>
      ({
        id,
        kind: "shortText",
        view: "pin",
        caption: `Pin ${id}`,
        createdAtIso: AT,
        pose: { position: [x, 1.5, 0], rotation: [0, 0, 0, 1] },
      }) as const;
    made.store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...station("w", 0),
              ...stationContent([pin("p", 1), pin("q", 3), pin("r", 5)]),
            },
          ],
        },
      }),
    );
    made.store.dispatch(
      editorViewActions.stationFolded({ id: "w", open: true }),
    );
    return made;
  }
  const row = (id: string) => {
    const found = document.querySelector<HTMLElement>(
      `#tree-body [data-select="${id}"]`,
    );
    if (found === null) throw new Error(`no row ${id}`);
    return found;
  };
  const click = (target: HTMLElement, init: MouseEventInit = {}) => {
    target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, detail: 1, ...init }),
    );
  };
  const bar = () => document.getElementById("tree-selbar") as HTMLElement;
  const folderIds = (store: Awaited<ReturnType<typeof setUp>>["store"]) =>
    documentObjects(store.getState().tourDocument).flatMap((o) =>
      (o.object.folder ?? []).slice(0, 1),
    );

  // Why: Ctrl+click is the mouse's way to pick several rows, Ctrl+G groups
  // them, and the new folder's name is typed at once; each step must reach
  // the tour as the creator sees it in the tree.
  it("picks with Ctrl+click, groups with Ctrl+G and names the folder", async () => {
    const { store, deps, shell } = await setUpFolders();
    click(row("p"));
    click(row("q"), { ctrlKey: true });
    expect(store.getState().editorView.picked).toEqual(["p", "q"]);
    expect(bar().hidden).toBe(false);
    expect(bar().querySelector(".cnt")?.textContent).toBe("2 selected");
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true }),
    );
    expect(deps.say).toHaveBeenCalledWith(
      "Grouped 2 items into a folder - type its name",
    );
    const name = document.querySelector<HTMLInputElement>(
      "#tree-body input.renin",
    );
    expect(name?.value).toBe("Folder 1");
    expect(document.activeElement).toBe(name);
    if (name === null) throw new Error("no name field");
    name.value = "Benches";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    name.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    const folder = document.querySelector<HTMLElement>("#tree-body .gfolder");
    expect(folder?.querySelector(".nm")?.textContent).toBe("Benches");
    expect(folder?.querySelector(".meta")?.textContent).toBe("2 items");
    expect(
      [
        ...document.querySelectorAll<HTMLElement>("#tree-body .kid.infolder"),
      ].map((k) => k.dataset["select"]),
    ).toEqual(["p", "q"]);
    expect(new Set(folderIds(store)).size).toBe(1);
    shell.hide();
  });

  // Why: a selected folder moves its items along, so the tree marks them
  // with the folder's band; an item picked on its own is not marked, it
  // shows its own selection instead.
  it("marks a selected folder's items as moving with it", async () => {
    const { shell, store } = await setUpFolders();
    click(row("p"));
    click(row("q"), { ctrlKey: true });
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true }),
    );
    document
      .querySelector<HTMLInputElement>("#tree-body input.renin")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    const banded = () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "#tree-body .kid.infolder.ctx",
        ),
      ].map((k) => k.dataset["select"]);
    expect(banded()).toEqual(["p", "q"]);
    // Picked beside its folder, an item shows its own selection instead.
    click(row("p"), { ctrlKey: true });
    expect(store.getState().editorView.picked).toContain("p");
    expect(banded()).toEqual(["q"]);
    shell.hide();
  });

  // Why: on a phone a folder's tap keeps the list, as the chosen
  // tree-first arrangement does: its band shows which items move with it
  // and its 3D handles move, turn and scale it. Were its details to cover
  // the list, the band could never be seen there. An item's tap still
  // brings its details forward.
  it("keeps the list and the band on a phone when a folder is selected", async () => {
    vi.stubGlobal("innerWidth", 390);
    try {
      const { shell, store, host } = await setUpFolders();
      click(row("p"));
      click(row("q"), { ctrlKey: true });
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true }),
      );
      document
        .querySelector<HTMLInputElement>("#tree-body input.renin")
        ?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      const folder = store.getState().editorView.selected ?? "";
      expect(folder.startsWith("folder:")).toBe(true);
      // Back to the list, then the folder's row tapped there.
      document.getElementById("studio-list")?.click();
      expect(store.getState().editorView.selected).toBeNull();
      const name = document.querySelector<HTMLElement>(
        "#tree-body .gfolder button.fname",
      );
      if (name === null) throw new Error("no folder row");
      click(name);
      expect(store.getState().editorView.selected).toBe(folder);
      const inspector = document.getElementById("shell-inspector");
      expect(host.activeIn("list")).toBe("list");
      expect(inspector?.hidden).toBe(true);
      expect(
        [
          ...document.querySelectorAll<HTMLElement>(
            "#tree-body .kid.infolder.ctx",
          ),
        ].map((k) => k.dataset["select"]),
      ).toEqual(["p", "q"]);
      store.dispatch(editorViewActions.selected({ id: "r" }));
      expect(host.activeIn("list")).toBe("details");
      expect(inspector?.hidden).toBe(false);
      shell.hide();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Why: a selected folder names itself above the view and says what its
  // gizmo does; its inspector reaches the pivot's centring and picks its
  // items in one press.
  it("hints a selected folder, reaches its pivot's centring and selects its items", async () => {
    const { store, shell, deps } = await setUpFolders();
    const hint = document.getElementById("shell-scene-hint") as HTMLElement;
    expect(hint.hidden).toBe(true);
    click(row("p"));
    click(row("r"), { ctrlKey: true });
    bar().querySelector<HTMLElement>('[data-selbar="group"]')?.click();
    document
      .querySelector<HTMLInputElement>("#tree-body input.renin")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    const folder = store.getState().editorView.selected ?? "";
    expect(folder.startsWith("folder:")).toBe(true);
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toContain("2 items move, turn and scale together");
    const act = (name: string) => {
      const found = document.querySelector<HTMLButtonElement>(
        `#shell-inspector [data-act="${name}"]`,
      );
      if (found === null) throw new Error(`no act ${name}`);
      return found;
    };
    // Grouping stood the pivot at the items' centre already: the press
    // reaches the folder commands, which say so (the move itself is
    // tested there).
    act("pivot-centre").click();
    expect(deps.say).toHaveBeenLastCalledWith(
      'The pivot of "Folder 1" already stands at its items\' centre',
    );
    act("select-items").click();
    expect(store.getState().editorView.picked).toEqual(["p", "r"]);
    store.dispatch(editorViewActions.selected({ id: "q" }));
    expect(hint.hidden).toBe(true);
    shell.hide();
  });

  // Why: Shift+click picks the rows between, as a file explorer does, and
  // Ungroup takes a folder apart with its items left picked.
  it("picks a range with Shift+click, and ungroups from the bar", async () => {
    const { store, shell } = await setUpFolders();
    click(row("p"));
    click(row("r"), { shiftKey: true });
    expect(store.getState().editorView.picked).toEqual(["p", "q", "r"]);
    bar().querySelector<HTMLElement>('[data-selbar="group"]')?.click();
    const folder = store.getState().editorView.selected ?? "";
    expect(folder.startsWith("folder:")).toBe(true);
    // The name field left as it was: the folder keeps "Folder 1".
    document
      .querySelector<HTMLInputElement>("#tree-body input.renin")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    expect(
      bar().querySelector<HTMLButtonElement>('[data-selbar="ungroup"]')
        ?.disabled,
    ).toBe(false);
    bar().querySelector<HTMLElement>('[data-selbar="ungroup"]')?.click();
    expect(folderIds(store)).toEqual([]);
    expect(store.getState().editorView.picked).toEqual(["p", "q", "r"]);
    expect(document.querySelector("#tree-body .gfolder")).toBeNull();
    shell.hide();
  });

  // Why: a phone has no Ctrl or Shift; the Select mode's taps and a long
  // press are its way to pick several rows.
  it("ticks rows in the Select mode and after a long press", async () => {
    const { store, shell } = await setUpFolders();
    document.getElementById("tree-select")?.click();
    expect(store.getState().editorView.selectMode).toBe(true);
    expect(
      document.getElementById("tree-body")?.classList.contains("selmode"),
    ).toBe(true);
    click(row("p"));
    click(row("q"));
    click(row("p"));
    expect(store.getState().editorView.picked).toEqual(["q"]);
    expect(bar().querySelector('[data-selbar="done"]')).not.toBeNull();
    bar().querySelector<HTMLElement>('[data-selbar="done"]')?.click();
    expect(store.getState().editorView.selectMode).toBe(false);
    const target = row("r");
    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 3,
        pointerType: "touch",
        clientX: 10,
        clientY: 10,
      }),
    );
    vi.advanceTimersByTime(600);
    expect(store.getState().editorView.selectMode).toBe(true);
    expect(store.getState().editorView.picked).toEqual(["q", "r"]);
    // The click that ends the press is spent: r stays ticked.
    target.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 3 }),
    );
    click(target);
    expect(store.getState().editorView.picked).toEqual(["q", "r"]);
    shell.hide();
  });

  // Why: in the Select mode only items and folders take a tick. A tap on
  // a station's row (no tick to give) ends the Select mode and selects
  // that row alone, as the chosen tree design does - never a selection
  // hidden behind a mode that still shows ticks.
  it("ends the Select mode on a tap of a row that takes no tick, selecting it alone", async () => {
    const { store, shell } = await setUpFolders();
    document.getElementById("tree-select")?.click();
    click(row("p"));
    click(row("q"));
    expect(store.getState().editorView.picked).toEqual(["p", "q"]);
    click(row("station:w"));
    expect(store.getState().editorView.selectMode).toBe(false);
    expect(store.getState().editorView.picked).toEqual([]);
    expect(store.getState().editorView.selected).toBe("station:w");
    shell.hide();
  });

  // Why: Ctrl+G with nothing picked is no refusal of a folder rule; the
  // line says what to do instead of a wrong reason.
  it("says to pick items first on Ctrl+G with nothing selected", async () => {
    const { deps, store, shell } = await setUpFolders();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true }),
    );
    expect(deps.say).toHaveBeenCalledWith(NOTHING_TO_GROUP);
    expect(folderIds(store)).toEqual([]);
    shell.hide();
  });

  // Why: the tree redraws on any store change (an autosave, a selection
  // elsewhere) while a folder's name is typed. A redraw replaces the name
  // field; a browser that reports the removed field's focus loss would
  // write the half-typed name, and a refocus without the caret would put
  // the next keys at the end. The field must come back as typed, focused,
  // with its caret where it was, and nothing written until Enter.
  it("keeps a half-typed folder name, its focus and its caret across a tree redraw", async () => {
    const { store, shell } = await setUpFolders();
    click(row("p"));
    click(row("q"), { ctrlKey: true });
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true }),
    );
    const field = () => {
      const found = document.querySelector<HTMLInputElement>(
        "#tree-body input.renin",
      );
      if (found === null) throw new Error("no name field");
      return found;
    };
    // The format's cap, so the field cannot take a name the reader drops.
    expect(field().maxLength).toBe(80);
    field().value = "Bnches";
    field().dispatchEvent(new Event("input", { bubbles: true }));
    field().setSelectionRange(1, 1);
    // A removed focused element reports its focus loss (as Chrome does).
    const original = Element.prototype.replaceChildren;
    const patched: typeof original = function (this: Element, ...nodes) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && this.contains(active)) {
        active.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      }
      original.apply(this, nodes);
    };
    Element.prototype.replaceChildren = patched;
    try {
      store.dispatch(editorViewActions.folderFolded({ id: "x", folded: true }));
    } finally {
      Element.prototype.replaceChildren = original;
    }
    const titles = () =>
      [...document.querySelectorAll("#tree-body .gfolder .nm")].map(
        (n) => n.textContent,
      );
    expect(field().value).toBe("Bnches");
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(1);
    expect(field().selectionEnd).toBe(1);
    expect(titles()).toEqual([]);
    field().setRangeText("e", 1, 1, "end");
    field().dispatchEvent(new Event("input", { bubbles: true }));
    field().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(titles()).toEqual(["Benches"]);
    shell.hide();
  });

  // Why: a phone has no Ctrl+C, X or V and its Edit menu sits behind a
  // fold, so the picks' own bar must copy and cut them, and the bottom bar
  // must paste once a target is selected - offered only when it would.
  it("copies and cuts the picks from their bar, and pastes from the bottom bar onto a valid target", async () => {
    const { store, deps, shell } = await setUpFolders();
    click(row("p"));
    click(row("q"), { ctrlKey: true });
    const selbar = (what: string) =>
      bar().querySelector<HTMLButtonElement>(`[data-selbar="${what}"]`);
    expect(selbar("copy")?.disabled).toBe(false);
    expect(selbar("cut")?.disabled).toBe(false);
    selbar("copy")?.click();
    expect(deps.clipboard.copy).toHaveBeenCalledOnce();
    selbar("cut")?.click();
    expect(deps.clipboard.cut).toHaveBeenCalledOnce();

    const paste = () =>
      document.querySelector<HTMLButtonElement>(
        '#shell-acts [data-bar="paste"]',
      );
    store.dispatch(editorViewActions.selected({ id: "station:w" }));
    expect(paste()).toBeNull();
    store.dispatch(editorViewActions.copied({ ids: ["p"] }));
    expect(paste()?.title).toBe("Paste into Station w (Ctrl+V)");
    paste()?.click();
    expect(deps.clipboard.paste).toHaveBeenCalledOnce();
    // While a paste or a duplicate still runs, another would make
    // nothing: the bar offers none.
    store.dispatch(editorViewActions.duplicatingChanged({ duplicating: true }));
    expect(paste()).toBeNull();
    store.dispatch(
      editorViewActions.duplicatingChanged({ duplicating: false }),
    );
    expect(paste()).not.toBeNull();
    store.dispatch(editorViewActions.selected({ id: null }));
    expect(paste()).toBeNull();
    shell.hide();
  });
});

describe("the add menu's Character", () => {
  const plus = (id: string) =>
    document.querySelector<HTMLElement>(`#tree-body [data-add="${id}"]`);
  // Why: the add menu's Character runs the maker first, so the shell hands
  // the place over and adds nothing itself; the station still unfolds so
  // the character shows once he is added.
  it("hands a Character over with its station, unfolded", async () => {
    const { edits, store } = await setUp();
    plus("b")?.click();
    document
      .querySelector<HTMLElement>('#tree-add-menu [data-kind="character"]')
      ?.click();
    expect(edits.addCharacter).toHaveBeenCalledWith({
      kind: "station",
      id: "b",
    });
    expect(edits.addItem).not.toHaveBeenCalled();
    expect(store.getState().editorView.openStations).toContain("b");
  });
});

describe("a phone's keyboard over the panels", () => {
  // Why: docked, the list sits in a pane of its own; a keyboard watcher
  // hosted by the list's parent would not see the details' fields, and a
  // field typed into would stay under the keyboard. The watcher is hosted
  // by the 3D view, which holds every panel wherever it sits.
  it("brings a details field into sight while the list sits in a pane of its own", async () => {
    const { shell, view, select } = await setUp();
    shell.hide();
    const pane = document.createElement("div");
    document.getElementById("view3d")?.append(pane);
    const tree = document.getElementById("shell-tree");
    if (tree === null) throw new Error("no tree");
    pane.append(tree);
    const viewport = Object.assign(new EventTarget(), {
      height: window.innerHeight,
      offsetTop: 0,
      scale: 1,
    });
    Object.defineProperty(window, "visualViewport", {
      value: viewport,
      configurable: true,
    });
    const scrolled = vi.fn();
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    try {
      shell.show(view);
      select("station:a");
      const title = field("title");
      title.focus();
      viewport.height = window.innerHeight - 300;
      viewport.dispatchEvent(new Event("resize"));
      expect(document.body.dataset["keyboard"]).toBe("up");
      expect(scrolled.mock.contexts).toContain(title);
    } finally {
      Element.prototype.scrollIntoView = scroll;
      Reflect.deleteProperty(window, "visualViewport");
      shell.hide();
    }
  });
});

describe("docked folds and counts", () => {
  /** A docking whose list and details share one group: one fold for both,
   *  as when a creator drags one into the other's group. */
  function sharedGroupDock(kept = false) {
    let shut = kept;
    let onChange = () => undefined as void;
    const host = {
      fold: vi.fn((_id: string, folded: boolean) => {
        if (folded === shut) return;
        shut = folded;
        onChange();
      }),
      folded: () => shut,
      rest: vi.fn(),
      reveal: vi.fn(() => {
        if (!shut) return;
        shut = false;
        onChange();
      }),
      badge: vi.fn(),
      content: () => document.createElement("div"),
      groupShown: () => !shut,
      activeIn: vi.fn((_id: DockPanelId): DockPanelId | null => null),
      conceal: vi.fn(),
      hidePane: vi.fn(),
      restored: () => kept,
      keyboard: vi.fn(),
      dispose: vi.fn(),
    } satisfies DockHost;
    const mount: typeof mountDockHost = (deps) => {
      onChange = deps.onChange;
      return host;
    };
    return { host, load: () => Promise.resolve({ mountDockHost: mount }) };
  }

  async function docked() {
    const made = await setUp();
    const dock = sharedGroupDock();
    made.shell.hide();
    Object.assign(made.deps, { dock: dock.load });
    made.shell.show(made.view);
    await vi.advanceTimersByTimeAsync(0);
    return { ...made, host: dock.host };
  }

  // Why: two panels in one group fold together. Were the store and the
  // docking to hear their own echoes, the list's fold would fold the
  // details, whose fold in the store would then unfold the group again -
  // a flip-flop a creator sees as a fold that will not stay.
  it("a fold of one panel in a shared group is the other's too, and stays", async () => {
    const { store, host, shell } = await docked();
    store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: true }),
    );
    expect(store.getState().editorView.foldedDocks).toEqual({
      tree: true,
      inspector: true,
    });
    expect(host.folded()).toBe(true);
    expect(host.fold).toHaveBeenCalledTimes(1);
    // Revealing a panel is the one way to unfold: the store follows.
    shell.reveal("details");
    expect(host.reveal).toHaveBeenCalledWith("details");
    expect(store.getState().editorView.foldedDocks).toEqual({
      tree: false,
      inspector: false,
    });
    expect(host.fold).toHaveBeenCalledTimes(1);
    shell.hide();
  });

  // Why: the docking refuses a fold it cannot make (a floating group, a
  // size not yet known). The store must not keep the fold then: the
  // details were marked folded with no rail to unfold them by.
  it("a fold the docking refuses leaves the store unfolded", async () => {
    const { store, host, shell } = await docked();
    host.fold.mockImplementation(() => undefined);
    store.dispatch(
      editorViewActions.dockFolded({ dock: "inspector", folded: true }),
    );
    expect(host.fold).toHaveBeenCalledWith("details", true);
    expect(host.folded()).toBe(false);
    expect(store.getState().editorView.foldedDocks).toEqual({
      tree: false,
      inspector: false,
    });
    // A later fold the docking takes still reaches it.
    host.fold.mockRestore();
    store.dispatch(
      editorViewActions.dockFolded({ dock: "inspector", folded: true }),
    );
    expect(host.folded()).toBe(true);
    expect(store.getState().editorView.foldedDocks.inspector).toBe(true);
    shell.hide();
  });

  // Why: where the details share a group with the list (a phone's one
  // group), a tap on a row must bring the details forward, and so must a
  // tap on another row while the list is the tab in front. The details'
  // own draw unhides them, so a check made after it never saw them hidden
  // and the details stayed behind the list. Another tab in front (Files at
  // a desk) stays there for a new selection: the picks draw the details
  // behind it.
  it("a selection, and a new one from the list in front, bring the details forward", async () => {
    const { host, shell, select } = await docked();
    select("station:a");
    expect(host.reveal).toHaveBeenLastCalledWith("details");
    host.reveal.mockClear();
    select("station:a");
    expect(host.reveal).not.toHaveBeenCalled();
    host.activeIn.mockReturnValue("files");
    select("station:b");
    expect(host.reveal).not.toHaveBeenCalled();
    host.activeIn.mockReturnValue("list");
    select("station:a");
    expect(host.reveal).toHaveBeenLastCalledWith("details");
    shell.hide();
  });

  // Why: docked, a folded rail shows the tour's problem count on the
  // Problems tab it holds; the count must follow the tour as it changes
  // and go when the problems are fixed.
  it("gives the docking the tour's problem count as it changes", async () => {
    const { store, shell, host } = await docked();
    expect(host.badge).not.toHaveBeenCalledWith("problems", expect.anything());
    const far = station("c", 0.0008);
    const open = (stations: TourStation[]) => {
      store.dispatch(
        tourDocumentActions.opened({
          manifest: { ...createEmptyTourManifest(), stations },
        }),
      );
    };
    open([
      {
        ...far,
        ...stationContent([
          {
            ...(stationBlocks(far)[0] as object),
            id: "far",
            pose: { position: [40, 1.5, 0], rotation: [0, 0, 0, 1] },
          } as unknown as TourBlock,
        ]),
      },
    ]);
    expect(host.badge).toHaveBeenLastCalledWith("problems", {
      count: 1,
      bad: false,
      label: "0 errors, 1 warning, 0 notes",
    });
    open([station("a", 0)]);
    expect(host.badge).toHaveBeenLastCalledWith("problems", null);
    shell.hide();
  });

  // Why: a kept layout is the creator's own arrangement. Its folds must
  // reach the store when the panels dock, not be undone by the store's
  // (unfolded) sides - else a reload would unfold every kept rail.
  it("takes a kept layout's folds into the store rather than undoing them", async () => {
    const made = await setUp();
    const dock = sharedGroupDock(true);
    made.shell.hide();
    Object.assign(made.deps, { dock: dock.load });
    expect(made.store.getState().editorView.foldedDocks.tree).toBe(false);
    made.shell.show(made.view);
    await vi.advanceTimersByTimeAsync(0);
    expect(dock.host.fold).not.toHaveBeenCalled();
    expect(made.store.getState().editorView.foldedDocks).toMatchObject({
      tree: true,
      inspector: true,
    });
    made.shell.hide();
  });

  // Why: while the docking loads there is no panel to show; a toggle
  // pressed or a file dropped then must not be a silent no-op.
  it("shows the panel asked for before the panels dock, once they do", async () => {
    const made = await setUp();
    const dock = sharedGroupDock();
    made.shell.hide();
    made.shell.reveal("problems");
    Object.assign(made.deps, { dock: dock.load });
    made.shell.show(made.view);
    made.shell.reveal("files");
    expect(dock.host.reveal).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(dock.host.reveal).toHaveBeenLastCalledWith("files");
    });
    made.shell.hide();
  });

  // Why: the shelf hands its count to the shell before the docking has
  // loaded; a count dropped then would leave the Files tab silent about
  // files that failed until the next change.
  it("keeps a tab's count for when the panels dock", async () => {
    const made = await setUp();
    const dock = sharedGroupDock();
    made.shell.hide();
    const badge = { count: 2, bad: true, label: "2 files not optimized" };
    made.shell.badge("files", badge);
    Object.assign(made.deps, { dock: dock.load });
    made.shell.show(made.view);
    await vi.waitFor(() => {
      expect(dock.host.badge).toHaveBeenCalledWith("files", badge);
    });
    made.shell.hide();
  });
});

describe("details with nothing to show", () => {
  // Why: with nothing selected the column says only that something can be
  // selected; on a wide phone that is a third of the screen. It
  // opens with the first selection and goes with the last, and none of
  // that is a fold of the creator's.
  it("stand on their rail until something is selected, and again after", async () => {
    const { store, select, shell, host } = await setUp();
    const mine = () => store.getState().editorView.foldedDocks.inspector;
    expect(host.groupShown("details")).toBe(false);
    select("station:a");
    expect(host.groupShown("details")).toBe(true);
    expect(host.activeIn("details")).toBe("details");
    select("station:b");
    expect(host.groupShown("details")).toBe(true);
    expect(mine()).toBe(false);
    select(null);
    expect(host.groupShown("details")).toBe(false);
    expect(mine()).toBe(false);
    shell.hide();
  });

  // Why: a creator who wants the room folds the column over a selection;
  // the next selection must not open it again.
  it("stay shut over a selection once the creator folded them", async () => {
    const { store, select, shell, host } = await setUp();
    select("station:a");
    document
      .querySelector<HTMLElement>('#inspector-head [data-act="fold"]')
      ?.click();
    select(null);
    select("station:b");
    expect(store.getState().editorView.foldedDocks.inspector).toBe(true);
    expect(host.groupShown("details")).toBe(false);
    shell.hide();
  });

  // Why: the readout draws several times a second; a column opened from
  // its rail with nothing selected must not shut under the pointer.
  it("stay open where the creator opened them with nothing selected", async () => {
    const { shell, host } = await setUp();
    shell.reveal("details");
    await vi.advanceTimersByTimeAsync(2000);
    expect(host.groupShown("details")).toBe(true);
    shell.hide();
  });

  // Why: the shelf put away leaves the details in its place, empty when
  // nothing is selected.
  it("rest when the files in front of them are put away", async () => {
    const { select, shell, host } = await setUp();
    shell.reveal("files");
    expect(host.groupShown("files")).toBe(true);
    shell.conceal("files", "details");
    expect(host.groupShown("details")).toBe(false);
    select("station:a");
    shell.reveal("files");
    shell.conceal("files", "details");
    expect(host.groupShown("details")).toBe(true);
    shell.hide();
  });

  // Why: Problems can be dragged into the details' column. Put away there
  // it uncovers the details; put away anywhere else it says nothing about
  // a column the creator holds open.
  it("rest behind Problems put away in their column, and not otherwise", async () => {
    const { shell, host } = await setUp();
    const problems = document.querySelector<HTMLElement>(
      '#shell-toggles [data-tab="problems"]',
    );
    shell.reveal("details");
    problems?.click();
    problems?.click();
    expect(host.hidePane).toHaveBeenCalledWith("problems");
    expect(host.groupShown("details")).toBe(true);
    problems?.click();
    shell.reveal("files");
    host.hidePane.mockImplementation(() => {
      host.conceal("files", "details");
    });
    problems?.click();
    expect(host.groupShown("details")).toBe(false);
    shell.hide();
  });
});

describe("panels that cannot be docked", () => {
  /** The shell shown again with a docking that ends as `load` does. */
  async function shownWith(load: NonNullable<EditorShellDeps["dock"]>) {
    const made = await setUp();
    made.shell.hide();
    const reload = vi.fn();
    const dock = vi.fn(load);
    Object.assign(made.deps, { dock, reload });
    made.shell.show(made.view);
    await vi.advanceTimersByTimeAsync(0);
    return { ...made, dock, reload };
  }
  const notice = () => document.querySelector<HTMLElement>(".dock-failed");

  // Why: there is no other layout to show the panels in, so a docking
  // library that does not load must be said where the panels would be, with
  // the one thing that helps. Asked again on every resize it would fail
  // again at once (the browser keeps a failed import's answer).
  it("are said once, in their place, with a button that reloads the page", async () => {
    const { shell, dock, reload } = await shownWith(() =>
      Promise.reject(new Error("offline")),
    );
    expect(notice()?.textContent).toContain(
      "The panels could not be loaded. Please reload the page.",
    );
    window.dispatchEvent(new Event("resize"));
    await vi.advanceTimersByTimeAsync(0);
    expect(dock).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".dock-failed")).toHaveLength(1);
    notice()?.querySelector("button")?.click();
    expect(reload).toHaveBeenCalledTimes(1);
    shell.hide();
    expect(notice()).toBeNull();
  });

  // Why: a library that loads but cannot lay the panels out leaves the
  // creator with as little as one that never came.
  it("are said as well when the docking throws while it lays them out", async () => {
    const { shell } = await shownWith(() =>
      Promise.resolve({
        mountDockHost: () => {
          throw new Error("no layout");
        },
      }),
    );
    expect(notice()).not.toBeNull();
    shell.hide();
  });

  /** A docking whose `method` throws once the layout stands. */
  function brokenAfterMount(method: "badge" | "folded") {
    const { host, load } = fakeDocking();
    const broken = {
      ...host,
      [method]: () => {
        throw new Error("broken host");
      },
    } satisfies DockHost;
    return {
      host,
      load: async () => {
        const { mountDockHost: mount } = await load();
        return {
          mountDockHost: ((deps) => {
            mount(deps);
            return broken;
          }) satisfies typeof mountDockHost,
        };
      },
    };
  }

  // Why: a step after the layout stands (a tab's count, a fold) can throw
  // too. The notice then says there are no panels, so the panels must not
  // stay half set up under it: a live layout would cover the notice's
  // place, and the shell would go on driving a host nobody sees.
  it.each(["badge", "folded"] as const)(
    "take the whole layout down when a step after the mount throws (%s)",
    async (method) => {
      const dock = brokenAfterMount(method);
      const made = await setUp();
      made.shell.hide();
      made.shell.badge("files", { count: 1, bad: false, label: "1 file" });
      Object.assign(made.deps, { dock: dock.load });
      dock.host.dispose.mockClear();
      made.shell.show(made.view);
      await vi.advanceTimersByTimeAsync(0);
      expect(notice()).not.toBeNull();
      expect(dock.host.dispose).toHaveBeenCalledTimes(1);
      expect(document.querySelector(".dock-empty")).toBeNull();
      // Nothing drives the dead host any more.
      dock.host.fold.mockClear();
      dock.host.reveal.mockClear();
      made.store.dispatch(
        editorViewActions.dockFolded({ dock: "tree", folded: true }),
      );
      made.shell.reveal("details");
      expect(dock.host.fold).not.toHaveBeenCalled();
      expect(dock.host.reveal).not.toHaveBeenCalled();
      made.shell.hide();
      expect(dock.host.dispose).toHaveBeenCalledTimes(1);
    },
  );

  // Why: the bar's switches show and hide the panels. With no panels to
  // come they would take a press and do nothing, so they are off and say
  // why; Assets shows a docked panel as the four others do.
  it("turn the bar's panel switches off, and say why on them", async () => {
    const { shell } = await shownWith(() =>
      Promise.reject(new Error("offline")),
    );
    const switches = document.querySelectorAll<HTMLButtonElement>(
      "#shell-toggles button, #shelf-toggle",
    );
    expect(switches).toHaveLength(5);
    for (const button of switches) {
      expect(button.disabled, button.textContent ?? "").toBe(true);
      expect(button.title).toContain("could not be loaded");
    }
    shell.hide();
  });

  const placeLeft = () =>
    document.getElementById("view3d")?.style.getPropertyValue("--s-place-left");

  // Why: the flight to the tour folds the list and unfolds it as it lands,
  // often while the panels still load. The place kept free must follow, or
  // the view jumps aside when the panels appear.
  it("have their place follow a fold made while the docking still loads", async () => {
    const { shell, store } = await shownWith(
      () => new Promise(() => undefined),
    );
    expect(placeLeft()).toBe("210px");
    store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: true }),
    );
    expect(placeLeft()).toBe("34px");
    store.dispatch(
      editorViewActions.dockFolded({ dock: "tree", folded: false }),
    );
    expect(placeLeft()).toBe("210px");
    shell.hide();
  });

  // Why: the details' column rests while nothing is selected, so the view
  // stands against its rail from the start. A phone's one group holds the
  // list and stays open: its place is the whole group's.
  it("keep only a rail free for a desk's details with nothing selected", async () => {
    const place = (side: string) =>
      document
        .getElementById("view3d")
        ?.style.getPropertyValue(`--s-place-${side}`);
    const { shell, select } = await shownWith(
      () => new Promise(() => undefined),
    );
    expect(place("right")).toBe("34px");
    select("station:a");
    expect(place("right")).not.toBe("34px");
    select(null);
    expect(place("right")).toBe("34px");
    vi.stubGlobal("innerWidth", 390);
    window.dispatchEvent(new Event("resize"));
    expect(place("bottom")).not.toBe("34px");
    shell.hide();
  });

  // Why: details asked for before there is a panel are opened as after the
  // load, although nothing is selected.
  it("open the details asked for while they loaded", async () => {
    const { host, load } = fakeDocking();
    let arrive = () => undefined as void;
    const { shell } = await shownWith(async () => {
      await new Promise<void>((then) => {
        arrive = then;
      });
      return load();
    });
    shell.reveal("details");
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.groupShown("details")).toBe(true);
    shell.hide();
  });

  // Why: until the library is there the creator sees no notice, only the
  // panels' empty place.
  it("say nothing while the docking still loads", async () => {
    const { shell } = await shownWith(() => new Promise(() => undefined));
    expect(notice()).toBeNull();
    expect(placeLeft()).toBe("210px");
    shell.hide();
  });
});

describe("framing an item the page just made", () => {
  // Why: choosing an item flies the view to it; one just added from a file
  // lands where the creator may not be looking, so the page frames it the
  // same way - on the item, else on its station - and with no view shown
  // nothing happens.
  it("flies to the item, else to its station, and does nothing hidden", async () => {
    const { store, shell, view } = await setUp();
    const at = station("c", 0.0008);
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...at,
              ...stationContent([
                {
                  ...(stationBlocks(at)[0] as object),
                  id: "new-video",
                } as unknown as TourBlock,
              ]),
            },
          ],
        },
      }),
    );
    shell.frame("new-video");
    expect(view.flyTo).toHaveBeenLastCalledWith("new-video");
    view.flyTo.mockReturnValue(false);
    shell.frame("new-video");
    expect(view.flyTo).toHaveBeenLastCalledWith("station:c");
    view.flyTo.mockClear();
    shell.hide();
    shell.frame("new-video");
    expect(view.flyTo).not.toHaveBeenCalled();
  });
});

describe("the Edit menu's Copy, Paste, Duplicate and Delete", () => {
  const item = (id: string) => document.getElementById(id) as HTMLElement;
  const disabled = (id: string) =>
    item(id).getAttribute("aria-disabled") === "true";

  // Why: the Edit menu offers what the keys do, and only what they would
  // do with the selection as it is: an item a click cannot act on is
  // disabled the menu pattern's way and its title says why, and an item
  // that can act calls the page's own command for the selection.
  it("enables each item for what the selection allows, and its click runs the page's command", async () => {
    const { shell, store, select, deps } = await setUp();
    expect(disabled("edit-copy")).toBe(true);
    expect(item("edit-copy").title).toBe(NOTHING_SELECTED);
    expect(disabled("edit-paste")).toBe(true);
    expect(item("edit-paste").title).toBe(NOTHING_COPIED);
    expect(disabled("edit-duplicate")).toBe(true);
    expect(disabled("edit-delete")).toBe(true);

    select("station:a");
    expect(disabled("edit-copy")).toBe(false);
    expect(disabled("edit-duplicate")).toBe(false);
    expect(disabled("edit-delete")).toBe(false);
    item("edit-duplicate").click();
    expect(deps.stations.duplicate).toHaveBeenCalledWith("station:a");
    item("edit-delete").click();
    expect(deps.stations.remove).toHaveBeenCalledWith("station:a");

    select("pa");
    expect(disabled("edit-copy")).toBe(false);
    expect(item("edit-copy").title).toBe("Copy (Ctrl+C)");
    item("edit-copy").click();
    expect(deps.clipboard.copy).toHaveBeenCalledOnce();

    store.dispatch(editorViewActions.copied({ ids: ["pa"] }));
    select("station:b");
    expect(disabled("edit-paste")).toBe(false);
    expect(item("edit-paste").title).toBe("Paste into Station b (Ctrl+V)");
    item("edit-paste").click();
    expect(deps.clipboard.paste).toHaveBeenCalledOnce();

    // A copied station goes after the selected one.
    store.dispatch(editorViewActions.copied({ ids: ["station:a"] }));
    expect(item("edit-paste").title).toBe("Paste after Station b (Ctrl+V)");
    shell.hide();
  });

  // Why: Cut is the menu's as Ctrl+X is the page's: offered for what
  // the selection allows, and what it cut stays visible, dimmed in the
  // tree, until a Paste moves it - whose title says it moves, not copies.
  it("offers Cut, dims what is cut, and titles a Paste of it as a move", async () => {
    const { shell, store, select, deps } = await setUp();
    expect(disabled("edit-cut")).toBe(true);
    expect(item("edit-cut").title).toBe(NOTHING_TO_CUT);
    select("pa");
    expect(disabled("edit-cut")).toBe(false);
    expect(item("edit-cut").title).toBe("Cut (Ctrl+X)");
    item("edit-cut").click();
    expect(deps.clipboard.cut).toHaveBeenCalledOnce();

    store.dispatch(editorViewActions.stationFolded({ id: "a", open: true }));
    store.dispatch(editorViewActions.copied({ ids: ["pa"], mode: "cut" }));
    const row = (id: string) =>
      document.querySelector<HTMLElement>(`#tree-body [data-select="${id}"]`);
    expect(row("pa")?.dataset["cut"]).toBe("true");
    expect(row("station:a")?.dataset["cut"]).toBeUndefined();
    select("station:b");
    expect(disabled("edit-paste")).toBe(false);
    expect(item("edit-paste").title).toBe("Move to Station b (Ctrl+V)");

    store.dispatch(
      editorViewActions.copied({ ids: ["station:a"], mode: "cut" }),
    );
    expect(row("station:a")?.dataset["cut"]).toBe("true");
    expect(row("pa")?.dataset["cut"]).toBeUndefined();
    expect(item("edit-paste").title).toBe("Move after Station b (Ctrl+V)");
    store.dispatch(editorViewActions.clipboardCleared());
    expect(row("station:a")?.dataset["cut"]).toBeUndefined();
    shell.hide();
  });

  // Why: Ctrl+D copies a plain folder and a story whole, so the menu's
  // Duplicate must offer the same for them, not only for a station or a
  // note.
  it("offers Duplicate for a plain folder and a story, as Ctrl+D does", async () => {
    const { shell, store, select, deps } = await setUp();
    store.dispatch(
      tourDocumentActions.opened({
        manifest: {
          ...createEmptyTourManifest(),
          stations: [
            {
              ...station("a", 0),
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
            },
            station("b", 0.0008),
          ],
        },
      }),
    );
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["pb"],
        what: "group",
      }),
    );
    for (const id of ["folder:grp", "story:legend"]) {
      select(id);
      expect(disabled("edit-duplicate")).toBe(false);
      expect(item("edit-duplicate").title).toBe(
        "Duplicate the selection (Ctrl+D)",
      );
      item("edit-duplicate").click();
      expect(deps.stations.duplicate).toHaveBeenLastCalledWith(id);
    }
    shell.hide();
  });

  // Why: a second Paste or Duplicate while one still reads its pictures
  // makes nothing (the page's `duplicating` flag), so the menu shows both
  // disabled meanwhile and says why, rather than offering a click that
  // does nothing.
  it("disables Paste and Duplicate while a paste or a duplicate runs, saying so", async () => {
    const { shell, store, select } = await setUp();
    store.dispatch(editorViewActions.copied({ ids: ["pa"] }));
    select("station:b");
    expect(disabled("edit-paste")).toBe(false);
    store.dispatch(editorViewActions.duplicatingChanged({ duplicating: true }));
    for (const id of ["edit-paste", "edit-duplicate"]) {
      expect(disabled(id)).toBe(true);
      expect(item(id).title).toBe(EDIT_STILL_RUNNING);
    }
    store.dispatch(
      editorViewActions.duplicatingChanged({ duplicating: false }),
    );
    expect(disabled("edit-paste")).toBe(false);
    expect(disabled("edit-duplicate")).toBe(false);
    shell.hide();
  });
});

describe("the context menus", () => {
  const item = (id: string) => document.getElementById(id) as HTMLElement;
  const disabled = (id: string) =>
    item(id).getAttribute("aria-disabled") === "true";
  const why = (id: string) =>
    item(id).querySelector<HTMLElement>(".why")?.textContent ?? "";
  const open = (id: string) => !item(id).hidden;
  const row = (id: string) =>
    document.querySelector<HTMLElement>(
      `#tree-body [data-select="${id}"]`,
    ) as HTMLElement;
  const rightClick = (on: Element) => {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 30,
    });
    on.dispatchEvent(event);
    return event;
  };

  // Why: a right click on a tree row is the object menu for that row: it
  // selects the row (so the menu and the inspector speak of the same
  // thing) and offers what the Edit menu offers for it, each command the
  // page's own.
  it("opens the object menu for a right-clicked row, selected, with the Edit menu's states", async () => {
    const { shell, store, deps } = await setUp();
    const event = rightClick(row("station:b"));
    expect(event.defaultPrevented).toBe(true);
    expect(open("object-menu")).toBe(true);
    expect(store.getState().editorView.selected).toBe("station:b");
    expect(document.activeElement).toBe(item("object-copy"));
    expect(disabled("object-copy")).toBe(false);
    expect(disabled("object-paste")).toBe(true);
    expect(why("object-paste")).toBe(NOTHING_COPIED);
    item("object-duplicate").click();
    expect(open("object-menu")).toBe(false);
    expect(deps.stations.duplicate).toHaveBeenCalledWith("station:b");
    shell.hide();
  });

  // Why: with several rows picked the menu acts on the pick, as the Edit
  // menu does; a right click on one of them must not narrow it to one.
  // Duplicate and Delete act on one thing (the last row picked, not the
  // one pressed), so with a pick they are off and say why: a Delete
  // offered on A that deleted B would lose the wrong part of the tour.
  it("keeps the pick when the row right-clicked is among it", async () => {
    const { shell, store, deps } = await setUp();
    store.dispatch(
      editorViewActions.picked({ ids: ["station:a", "station:b"] }),
    );
    rightClick(row("station:a"));
    expect(store.getState().editorView.picked).toEqual([
      "station:a",
      "station:b",
    ]);
    expect(open("object-menu")).toBe(true);
    expect(disabled("object-copy")).toBe(false);
    for (const id of ["object-duplicate", "object-delete"]) {
      expect(disabled(id)).toBe(true);
      expect(why(id)).toBe(SEVERAL_PICKED);
    }
    item("object-delete").click();
    item("object-duplicate").click();
    expect(deps.stations.remove).not.toHaveBeenCalled();
    expect(deps.stations.duplicate).not.toHaveBeenCalled();
    expect(open("object-menu")).toBe(true);
    shell.hide();
  });

  // Why: a finger's long press on a row is the Select mode's; the menu
  // the browser raises for it must not open the object menu over the
  // ticks.
  it("opens nothing for a touch's contextmenu on a row", async () => {
    const { shell } = await setUp();
    row("station:b").dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 4,
        pointerType: "touch",
      }),
    );
    rightClick(row("station:b"));
    expect(open("object-menu")).toBe(false);
    shell.hide();
  });

  // Why: the keyboard's right click (the context-menu key, Shift+F10)
  // opens the focused row's menu with the focus in it, so the
  // contextmenu event the same key raises next lands on the menu's
  // focused item: the browser's own menu must not open over the app's,
  // and the app's stays open with the focus where it was. Escape gives
  // the focus back to the row.
  it("opens a row's menu from the context-menu key and Shift+F10", async () => {
    const { shell, store } = await setUp();
    for (const init of [
      { key: "ContextMenu" },
      { key: "F10", shiftKey: true },
    ]) {
      const target = row("station:a");
      target.focus();
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
      expect(open("object-menu")).toBe(true);
      expect(store.getState().editorView.selected).toBe("station:a");
      expect(document.activeElement).toBe(item("object-copy"));
      expect(rightClick(item("object-copy")).defaultPrevented).toBe(true);
      expect(open("object-menu")).toBe(true);
      expect(document.activeElement).toBe(item("object-copy"));
      item("object-menu").dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
      );
      expect(open("object-menu")).toBe(false);
      // The selection drew the tree again: the row is a new element.
      expect(document.activeElement).toBe(row("station:a"));
    }
    shell.hide();
  });

  // Why: a key-open leaves no window in which the row's own right click
  // is ignored: a mouse right click on another row straight after it
  // opens that row's menu.
  it("opens a right-clicked row's menu straight after a key opened one", async () => {
    const { shell, store } = await setUp();
    const target = row("station:a");
    target.focus();
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ContextMenu",
      }),
    );
    item("object-menu").dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
    );
    expect(rightClick(row("station:b")).defaultPrevented).toBe(true);
    expect(open("object-menu")).toBe(true);
    expect(store.getState().editorView.selected).toBe("station:b");
    shell.hide();
  });

  // Why: the 3D view's object menu is the same menu for the object
  // pressed there.
  it("opens the object menu for an object pressed in the 3D view", async () => {
    const { shell, store, deps } = await setUp();
    shell.objectMenu({ x: 10, y: 10 }, "pa");
    expect(store.getState().editorView.selected).toBe("pa");
    expect(disabled("object-delete")).toBe(false);
    item("object-copy").click();
    expect(deps.clipboard.copy).toHaveBeenCalledOnce();
    shell.hide();
  });

  // Why: the object menu's commands act on the live selection, so a
  // selection that changes while it shows (a paste landing selects its
  // copy) must close it: a Delete still offered for the object it was
  // opened on would otherwise remove the pasted copy instead.
  it("closes the object menu when the selection changes while it shows", async () => {
    const { shell, store, select, deps } = await setUp();
    rightClick(row("station:b"));
    expect(open("object-menu")).toBe(true);
    select("pa");
    expect(open("object-menu")).toBe(false);
    for (const id of [
      "object-copy",
      "object-cut",
      "object-duplicate",
      "object-delete",
    ]) {
      item(id).click();
    }
    expect(deps.stations.remove).not.toHaveBeenCalled();
    expect(deps.stations.duplicate).not.toHaveBeenCalled();
    expect(deps.clipboard.copy).not.toHaveBeenCalled();
    expect(deps.clipboard.cut).not.toHaveBeenCalled();
    expect(store.getState().editorView.selected).toBe("pa");
    shell.hide();
  });

  // Why: the ground menu's Paste here pastes into the station whose
  // circle was pressed, whatever was selected; outside every circle, and
  // while a paste still runs, it says why it cannot. New station here
  // still needs the ground loaded.
  it("offers Paste here into the station pressed, and says why not elsewhere", async () => {
    const { shell, store, select, deps } = await setUp();
    store.dispatch(editorViewActions.copied({ ids: ["pa"] }));
    select("pa");
    shell.groundMenu({ x: 5, y: 5 }, null, "station:b");
    expect(open("scene-menu")).toBe(true);
    expect(disabled("scene-new-station")).toBe(true);
    expect(why("scene-new-station")).toBe(
      "There is no ground loaded under that spot yet",
    );
    expect(disabled("scene-paste")).toBe(false);
    expect(item("scene-paste").title).toBe("Paste into Station b (Ctrl+V)");
    item("scene-paste").click();
    expect(store.getState().editorView.selected).toBe("station:b");
    expect(deps.clipboard.paste).toHaveBeenCalledOnce();

    shell.groundMenu({ x: 5, y: 5 }, { lat: 48, lon: 11, alt: 500 }, null);
    expect(disabled("scene-new-station")).toBe(false);
    expect(disabled("scene-paste")).toBe(true);
    expect(why("scene-paste")).toBe(PASTE_HERE_NO_STATION);
    item("scene-new-station").click();
    expect(deps.stations.add).toHaveBeenCalledWith(
      { lat: 48, lon: 11, alt: 500 },
      "here",
    );

    store.dispatch(editorViewActions.duplicatingChanged({ duplicating: true }));
    shell.groundMenu({ x: 5, y: 5 }, null, "station:b");
    expect(why("scene-paste")).toBe(EDIT_STILL_RUNNING);
    item("scene-paste").click();
    expect(deps.clipboard.paste).toHaveBeenCalledOnce();
    shell.hide();
  });
});
